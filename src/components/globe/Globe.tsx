import { memo, useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { PerspectiveCamera } from 'three';
import GlobeGL, { type GlobeMethods } from 'react-globe.gl';
import { useReducedMotion } from 'framer-motion';
import { getGeoJsonData } from '../../data/maps';
import { createRegionLayer } from './regionLayer';

interface GlobeProps {
  regionsFound: string[];
  skippedRegions: string[];
  flyToRegion: string | null;
  paused: boolean;
  onRegionClick: (region: string) => void;
  onReady: () => void;
  onError: () => void;
}

function getViewportDimensions() {
  return {
    width: window.innerWidth,
    height: window.innerHeight,
  };
}

function getTargetPixelRatio() {
  const hasCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const maxPixelRatio = window.innerWidth < 768 || hasCoarsePointer ? 1 : 1.5;

  return Math.min(window.devicePixelRatio || 1, maxPixelRatio);
}

function Globe({
  regionsFound,
  skippedRegions,
  flyToRegion,
  paused,
  onRegionClick,
  onReady,
  onError,
}: GlobeProps) {
  const globeRef = useRef<GlobeMethods | undefined>(undefined);
  const layer = useRef<ReturnType<typeof createRegionLayer> | undefined>(undefined);
  const label = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState(getViewportDimensions);
  const reducedMotion = useReducedMotion();
  const flight = useRef(0);
  const hoverTimer = useRef<number | undefined>(undefined);
  const hideLabel = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    if (label.current) label.current.hidden = true;
  }, []);
  useEffect(() => hideLabel, [hideLabel, regionsFound, paused]);

  const updateCameraClipping = useCallback(() => {
    const globe = globeRef.current;
    const camera = globe?.camera?.();
    if (!(camera instanceof PerspectiveCamera)) return;

    const globeRadius = globe?.getGlobeRadius?.() ?? 100;
    const visibleRadius = globeRadius * 1.35;
    const distance = camera.position.length();
    const nextNear = Math.max(0.05, distance - visibleRadius);
    const nextFar = distance + visibleRadius;

    if (Math.abs(camera.near - nextNear) > 0.01 || Math.abs(camera.far - nextFar) > 0.1) {
      camera.near = nextNear;
      camera.far = nextFar;
      camera.updateProjectionMatrix();
    }
  }, []);
  const blueTexture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 2;
    canvas.height = 2;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0f172a'; // A slightly blue, deep dark color to serve as oceans
      ctx.fillRect(0, 0, 2, 2);
    }
    return canvas.toDataURL('image/png');
  }, []);

  const handleZoom = useCallback(
    ({ altitude }: { altitude: number }) => {
      const globe = globeRef.current;
      if (globe) globe.controls().autoRotate = !reducedMotion && !flight.current && altitude >= 1.8;
      updateCameraClipping();
    },
    [reducedMotion, updateCameraClipping],
  );

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    const renderer = globe.renderer();
    const controls = globe.controls();
    // Keep the camera outside both the land and the near clipping plane.
    controls.minDistance = globe.getGlobeRadius() * 1.01;
    controls.autoRotateSpeed = 0.4;
    controls.enableDamping = true;
    controls.rotateSpeed = 0.5;
    controls.zoomSpeed = 0.6;
    renderer.setPixelRatio(getTargetPixelRatio());
    layer.current = createRegionLayer(getGeoJsonData(), globe.getGlobeRadius());
    globe.scene().add(layer.current.group);
    let frameId = 0;
    const onResize = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        setDimensions(getViewportDimensions());
        const ratio = getTargetPixelRatio();
        if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio);
      });
    };
    renderer.domElement.addEventListener('webglcontextlost', onError);
    window.addEventListener('resize', onResize);
    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('webglcontextlost', onError);
      layer.current?.dispose();
    };
  }, [onError]);

  useEffect(() => {
    const camera = globeRef.current?.camera();
    if (!(camera instanceof PerspectiveCamera)) return;
    // At the default orbit the globe spans ~64% of the viewport height.
    // Reserve 70% of that height in width, keeping a margin on tall phones.
    // Changing the projection preserves the user's orbit and pinch distance.
    camera.zoom = Math.min(1, dimensions.width / (dimensions.height * 0.7));
    camera.updateProjectionMatrix();
  }, [dimensions]);

  useEffect(() => {
    layer.current?.update(regionsFound, skippedRegions);
  }, [regionsFound, skippedRegions, onError]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    const sync = () => {
      if (paused || document.hidden) {
        cancelAnimationFrame(flight.current);
        flight.current = 0;
        hideLabel();
        globe.pauseAnimation();
      } else {
        // Consume the elapsed time while paused without a one-frame rotation jump.
        globe.controls().autoRotate = false;
        globe.resumeAnimation();
        handleZoom(globe.pointOfView());
      }
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => document.removeEventListener('visibilitychange', sync);
  }, [paused, handleZoom, hideLabel]);

  const stopFlight = useCallback(() => {
    cancelAnimationFrame(flight.current);
    flight.current = 0;
    const globe = globeRef.current;
    hideLabel();
    if (globe) handleZoom(globe.pointOfView());
  }, [handleZoom, hideLabel]);

  useEffect(() => {
    if (!flyToRegion || paused || document.hidden) return;
    const globe = globeRef.current;
    if (!globe) return;
    const focus = getGeoJsonData().features.find((f) => f.properties.name_long === flyToRegion)
      ?.properties.focus;
    if (!focus) return;
    const { lat, lng, width, height } = focus;
    const extent = Math.max(height, (width * window.innerHeight) / window.innerWidth);
    const camera = globe.camera();
    const scale = camera instanceof PerspectiveCamera ? camera.zoom : 1;
    const altitude = Math.min(1.7, Math.max(0.14, extent * 0.045) * scale);
    if (reducedMotion) {
      globe.pointOfView({ lat, lng, altitude });
      return;
    }
    // Use the short arc across the date line. A new gesture or skip cancels this flight.
    const start = globe.pointOfView();
    const delta = ((lng - start.lng + 540) % 360) - 180;
    const startTime = performance.now();
    globe.controls().autoRotate = false;
    const move = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startTime) / 950));
      const blend = t * t * (3 - 2 * t);
      globe.pointOfView({
        lat: start.lat + (lat - start.lat) * blend,
        lng: start.lng + delta * blend,
        altitude: start.altitude + (altitude - start.altitude) * blend,
      });
      flight.current = t < 1 ? requestAnimationFrame(move) : 0;
    };
    flight.current = requestAnimationFrame(move);
    return stopFlight;
  }, [flyToRegion, paused, reducedMotion, stopFlight]);

  const touchIds = useRef(new Set<number>());
  const down = useRef<{ id: number; x: number; y: number; time: number } | null>(null);

  function pick(target: Element, clientX: number, clientY: number) {
    const globe = globeRef.current;
    if (!globe) return;
    const rect = target.getBoundingClientRect();
    return layer.current?.select(
      globe.camera(),
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
  }

  function pointerDown(e: PointerEvent) {
    stopFlight();
    if (e.pointerType === 'touch') touchIds.current.add(e.pointerId);
    down.current =
      touchIds.current.size > 1 || e.button !== 0
        ? null
        : { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp };
  }

  function moved(start: { x: number; y: number }, e: PointerEvent) {
    const threshold = e.pointerType === 'touch' ? 12 : 6;
    return Math.hypot(e.clientX - start.x, e.clientY - start.y) >= threshold;
  }

  function pointerUp(e: PointerEvent) {
    const start = down.current;
    down.current = null;
    touchIds.current.delete(e.pointerId);
    if (
      paused ||
      !start ||
      start.id !== e.pointerId ||
      e.timeStamp - start.time >= 600 ||
      moved(start, e)
    )
      return;
    const region = pick(e.currentTarget, e.clientX, e.clientY);
    if (region) onRegionClick(region);
  }

  function pointerMove(e: PointerEvent) {
    const start = down.current;
    if (start && moved(start, e)) down.current = null;
    hideLabel();
    if (paused || e.buttons || e.pointerType !== 'mouse' || !regionsFound.length) return;
    // Raycast only when the mouse rests, never on the drag path.
    const { currentTarget, clientX, clientY } = e;
    hoverTimer.current = window.setTimeout(() => {
      const tooltip = label.current;
      const name = pick(currentTarget, clientX, clientY);
      if (!tooltip || !name || !regionsFound.includes(name)) return;
      tooltip.hidden = false;
      tooltip.textContent = name + (skippedRegions.includes(name) ? ' · Skipped' : ' ✓');
      tooltip.style.transform = 'translate(' + (clientX + 12) + 'px,' + (clientY + 10) + 'px)';
      hoverTimer.current = window.setTimeout(hideLabel, 1500);
    }, 80);
  }

  return (
    <div
      className="relative z-10 h-full w-full"
      onPointerDownCapture={pointerDown}
      onPointerMoveCapture={pointerMove}
      onPointerUpCapture={pointerUp}
      onWheelCapture={stopFlight}
      onPointerLeave={hideLabel}
      onPointerCancelCapture={(e) => {
        down.current = null;
        touchIds.current.delete(e.pointerId);
      }}
    >
      <GlobeGL
        ref={globeRef}
        globeImageUrl={blueTexture}
        rendererConfig={{ antialias: false, alpha: true, powerPreference: 'high-performance' }}
        animateIn={false}
        width={dimensions.width}
        height={dimensions.height}
        backgroundColor="rgba(0,0,0,0)"
        globeCurvatureResolution={4}
        showAtmosphere
        atmosphereColor="#3b82f6"
        atmosphereAltitude={0.2}
        enablePointerInteraction={false}
        onGlobeReady={onReady}
        onZoom={handleZoom}
      />
      <div
        hidden
        ref={label}
        className="pointer-events-none absolute left-0 top-0 rounded-lg bg-slate-900/90 px-3 py-1 text-sm text-white"
      />
    </div>
  );
}

export default memo(Globe);
