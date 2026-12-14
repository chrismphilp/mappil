import { ShareState } from '../types/game.types';

export async function shareChallengeLink(title: string, text: string, url: string): Promise<ShareState> {
  if (navigator.share && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
    try {
      await navigator.share({ title, text, url });
      return ShareState.SHARED;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return ShareState.CANCELLED;
    }
  }

  try {
    await navigator.clipboard.writeText(text + ' ' + url);
    return ShareState.COPIED;
  } catch {
    return ShareState.ERROR;
  }
}
