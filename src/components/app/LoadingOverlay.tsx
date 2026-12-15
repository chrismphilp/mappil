import { FC, memo } from 'react';

const SPINNER_SIZE = 80;
const STROKE_WIDTH = 4;
const RADIUS = (SPINNER_SIZE - STROKE_WIDTH) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const INDETERMINATE_ARC = CIRCUMFERENCE * 0.28;

interface LoadingOverlayProps {
  label: string;
  progress?: number;
}

function spinnerState(progress?: number) {
  if (typeof progress !== 'number') {
    return {
      className: 'animate-spin',
      dash: `${INDETERMINATE_ARC} ${CIRCUMFERENCE}`,
      offset: 0,
      pct: null,
    };
  }

  const fraction = Math.max(0, Math.min(progress, 1));
  return {
    className: '-rotate-90',
    dash: CIRCUMFERENCE,
    offset: CIRCUMFERENCE * (1 - fraction),
    pct: Math.round(fraction * 100),
    style: { transition: 'stroke-dashoffset 150ms ease-out' },
  };
}

const LoadingOverlay: FC<LoadingOverlayProps> = ({ label, progress }) => {
  const { className, dash, offset, pct, style } = spinnerState(progress);

  return (
    <div role="status" className="fixed inset-0 bg-slate-950 flex flex-col items-center justify-center z-50">
      <svg
        width={SPINNER_SIZE}
        height={SPINNER_SIZE}
        className={className}
      >
        <circle
          cx={SPINNER_SIZE / 2}
          cy={SPINNER_SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="#1e293b"
          strokeWidth={STROKE_WIDTH}
        />
        <circle
          cx={SPINNER_SIZE / 2}
          cy={SPINNER_SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="#3b82f6"
          strokeWidth={STROKE_WIDTH}
          strokeLinecap="round"
          strokeDasharray={dash}
          strokeDashoffset={offset}
          style={style}
        />
      </svg>
      <div className="mt-4 flex flex-col items-center gap-1">
        <span className="text-slate-200 text-sm font-semibold uppercase tracking-[0.18em]">
          {label}
        </span>
        {pct !== null && (
          <span className="text-slate-400 text-sm tabular-nums">{pct}%</span>
        )}
      </div>
    </div>
  );
};

export default memo(LoadingOverlay);
