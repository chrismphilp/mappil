import { ShareState } from '../../types/game.types';

export default function ShareLink({ url, state }: { url: string; state: ShareState }) {
  if (!url || state === ShareState.IDLE || state === ShareState.SHARING) return null;

  return (
    <label className="block space-y-2 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm sm:col-span-2">
      <span role="status">
        {state === ShareState.CANCELLED
          ? 'Sharing cancelled. Your link is still available.'
          : state === ShareState.ERROR
            ? 'Could not copy automatically. Select the link to copy it.'
            : state === ShareState.COPIED
              ? 'Link copied.'
              : 'Link shared.'}
      </span>
      <input
        value={url}
        readOnly
        onFocus={(event) => event.target.select()}
        className="block w-full rounded-lg bg-slate-800 px-3 py-2 text-cyan-200"
      />
    </label>
  );
}
