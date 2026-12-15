export default function LoadingOverlay({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-slate-950 px-6 text-center font-sans"
    >
      <span
        aria-hidden="true"
        className="h-14 w-14 rounded-full border-4 border-slate-800 border-t-blue-400 motion-safe:animate-spin"
      />
      <span className="text-sm font-semibold uppercase tracking-[0.18em] text-cyan-300">
        {label}
      </span>
      <p className="max-w-sm text-lg font-medium leading-relaxed text-slate-100">
        Drag to rotate the globe. Pinch or scroll to zoom, then select the country shown.
      </p>
    </div>
  );
}
