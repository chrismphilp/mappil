import { memo, useCallback, useEffect, useRef, type PointerEvent } from 'react';
import { getMap } from '../../data/maps';
import type { FeedbackState } from '../../types/game.types';
import { createGlobeScene } from './globeScene';
import { positionRegionLabel } from './positionRegionLabel';

interface GlobeProps {
  regionsFound: string[];
  skippedRegions: string[];
  feedback: FeedbackState | null;
  paused: boolean;
  onRegionClick: (region: string) => void;
  onReady: (software: boolean) => void;
  onError: () => void;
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
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<ReturnType<typeof createGlobeScene> | undefined>(undefined);
  const label = useRef<HTMLDivElement>(null);
  const hoverTimer = useRef<number | undefined>(undefined);
  const hideLabel = useCallback(() => {
    window.clearTimeout(hoverTimer.current);
    if (label.current) label.current.hidden = true;
  }, []);
  useEffect(() => hideLabel, [hideLabel, regionsFound, paused]);

  useEffect(() => {
    const element = canvas.current!;
    const view = createGlobeScene(element, getMap(), onReady);
    element.addEventListener('webglcontextlost', onError);
    window.addEventListener('resize', hideLabel);
    scene.current = view;
    return () => {
      window.removeEventListener('resize', hideLabel);
      element.removeEventListener('webglcontextlost', onError);
      view.dispose();
      scene.current = undefined;
    };
  }, [onReady, onError, hideLabel]);

  useEffect(() => {
    scene.current?.setPaused(paused);
  }, [paused, onReady, onError]);

  useEffect(() => {
    scene.current?.update(regionsFound, skippedRegions);
  }, [regionsFound, skippedRegions, onReady, onError]);

  useEffect(() => {
    const view = scene.current;
    if (feedback) view?.focus(feedback);
    return () => view?.stopFlight();
  }, [feedback, onReady, onError]);

  const touchIds = useRef(new Set<number>());
  const down = useRef<{ id: number; x: number; y: number; time: number } | null>(null);

  function pick(target: Element, clientX: number, clientY: number) {
    const rect = target.getBoundingClientRect();
    return scene.current?.select(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      1 - ((clientY - rect.top) / rect.height) * 2,
    );
  }

  function pointerDown(e: PointerEvent) {
    hideLabel();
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
      onWheelCapture={hideLabel}
      onPointerLeave={hideLabel}
      onPointerCancelCapture={(e) => {
        down.current = null;
        touchIds.current.delete(e.pointerId);
      }}
    >
      <canvas ref={canvas} className="block h-full w-full" aria-label="Interactive world globe" />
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
