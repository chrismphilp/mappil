import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent,
} from 'react';
import { PerspectiveCamera } from 'three';
import GlobeGL, { type GlobeMethods } from 'react-globe.gl';
import { useReducedMotion } from 'framer-motion';
import { getGeoJsonData } from '../../data/maps';
import type { FeedbackState } from '../../types/game.types';
import { getAnswerView } from './answerView';
import { positionRegionLabel } from './positionRegionLabel';
import { createRegionLayer } from './regionLayer';

interface GlobeProps {
  regionsFound: string[];
  skippedRegions: string[];
  feedback: FeedbackState | null;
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
  let maxPixelRatio = 1.5;
  if (window.innerWidth < 768 || hasCoarsePointer) maxPixelRatio = 1;

  return Math.min(window.devicePixelRatio || 1, maxPixelRatio);
}

function Globe({
  regionsFound,
  skippedRegions,
  feedback,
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
  useEffect(() => hideLabel, [hideLabel, regionsFound, paused, dimensions]);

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

  useLayoutEffect(() => {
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
    if (!globe || !paused) return;
    const renderer = globe.renderer();
    // globe.gl resizes asynchronously. Changing the drawing buffer clears it,
    // so paint the new size once even when the animation loop is stopped.
    const resize = new MutationObserver(() => {
      renderer.render(globe.scene(), globe.camera());
    });
    resize.observe(renderer.domElement, { attributes: true, attributeFilter: ['width', 'height'] });
    return () => resize.disconnect();
  }, [paused]);

  useEffect(() => {
    const globe = globeRef.current;
    if (!globe) return;
    const sync = () => {
      globe.controls().enabled = !paused && !document.hidden;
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
    if (!feedback) return;
    const globe = globeRef.current;
    if (!globe?.controls().enabled) return;
    const camera = globe.camera();
    if (!(camera instanceof PerspectiveCamera)) return;
    const start = globe.pointOfView();
    const target = getAnswerView(start, feedback, camera, getGeoJsonData());
    if (!target) return;
    if (reducedMotion) {
      globe.pointOfView(target);
      return;
    }
    // Use the short arc across the date line. A new gesture or skip cancels this flight.
    const delta = ((target.lng - start.lng + 540) % 360) - 180;
    let duration = 500;
    if (feedback.outcome === 'skip') duration = 950;
    const startTime = performance.now();
    globe.controls().autoRotate = false;
    const move = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - startTime) / duration));
      const blend = t * t * (3 - 2 * t);
      globe.pointOfView({
        lat: start.lat + (target.lat - start.lat) * blend,
        lng: start.lng + delta * blend,
        altitude: start.altitude + (target.altitude - start.altitude) * blend,
      });
      if (t < 1) flight.current = requestAnimationFrame(move);
      else flight.current = 0;
    };
    flight.current = requestAnimationFrame(move);
    return stopFlight;
  }, [feedback, reducedMotion, stopFlight]);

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
    down.current = null;
    if (touchIds.current.size > 1 || e.button !== 0) return;
    down.current = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp };
  }

  function moved(start: { x: number; y: number }, e: PointerEvent) {
    const distance = Math.hypot(e.clientX - start.x, e.clientY - start.y);
    if (e.pointerType === 'touch') return distance >= 12;
    return distance >= 6;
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
      let suffix = ' ✓';
      if (skippedRegions.includes(name)) suffix = ' · Skipped';
      tooltip.textContent = name + suffix;
      positionRegionLabel(tooltip, clientX, clientY);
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
        role="tooltip"
        className="pointer-events-none absolute left-0 top-0 w-max max-w-[calc(100%-1rem)] rounded-lg bg-slate-900/90 px-3 py-1 text-sm text-white"
      />
    </div>
  );
}

export default memo(Globe);
