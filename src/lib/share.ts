import { ShareState } from '../types/game.types';

export async function shareChallengeLink(title: string, text: string, url: string): Promise<ShareState> {
  if (!navigator.share || !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent)) {
    return copyLink(text, url);
  }

  try {
    await navigator.share({ title, text, url });
    return ShareState.SHARED;
  } catch (error) {
    if ((error as Error).name === 'AbortError') return ShareState.CANCELLED;
    return copyLink(text, url);
  }
}

async function copyLink(text: string, url: string): Promise<ShareState> {
  try {
    await navigator.clipboard.writeText(text + ' ' + url);
    return ShareState.COPIED;
  } catch {
    return ShareState.ERROR;
  }
}
