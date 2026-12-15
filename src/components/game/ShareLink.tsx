import { ChallengeType, ShareState } from '../../types/game.types';

const SHARE_MESSAGES = {
  [ShareState.CANCELLED]: 'Sharing cancelled. Your link is still available.',
  [ShareState.ERROR]: 'Could not copy automatically. Select the link to copy it.',
  [ShareState.COPIED]: 'Link copied.',
  [ShareState.SHARED]: 'Link shared.',
};

export function challengeShareLabel(state: ShareState, type?: ChallengeType) {
  if (state === ShareState.SHARING) return 'Generating...';
  if (state === ShareState.SHARED) return 'Link shared';
  if (state === ShareState.COPIED) return 'Link copied';
  if (type === ChallengeType.FRIEND) return 'Share Rematch Link';
  return 'Challenge A Friend';
}

export default function ShareLink({ url, state }: { url: string; state: ShareState }) {
  if (!url || state === ShareState.IDLE || state === ShareState.SHARING) return null;

  return (
    <label className="block space-y-2 rounded-xl border border-white/10 bg-slate-950/50 p-3 text-sm sm:col-span-2">
      <span role="status">{SHARE_MESSAGES[state]}</span>
      <input
        value={url}
        readOnly
        onFocus={(event) => event.target.select()}
        className="block w-full rounded-lg bg-slate-800 px-3 py-2 text-cyan-200"
      />
    </label>
  );
}
