import { getSupabase } from './supabase';
import { invokeSupabaseFunction } from './supabaseFunctions';
import { isMissingSupabaseColumnError } from './supabaseSchemaCompat';
import { getSafeDisplayUsername } from './usernameModeration';
import { ContinentFilter, Difficulty, GameMode } from '../types/game.types';

export interface FriendChallenge {
  id: string;
  created_at: string;
  created_by_username: string;
  created_by_display_username?: string | null;
  username_redacted?: boolean | null;
  seed: string;
  difficulty: Difficulty;
  continent: ContinentFilter;
  game_mode: GameMode;
}

interface CreateFriendChallengeResponse {
  id: string;
  seed?: string;
}

const FRIEND_CHALLENGE_MODERATED_COLUMNS = [
  'created_by_display_username',
  'username_redacted',
] as const;

const FRIEND_CHALLENGE_SELECT = `
      id,
      created_at,
      created_by_username,
      created_by_display_username,
      username_redacted,
      seed,
      difficulty,
      continent,
      game_mode
    `;

const LEGACY_FRIEND_CHALLENGE_SELECT = `
      id,
      created_at,
      created_by_username,
      seed,
      difficulty,
      continent,
      game_mode
    `;

export async function createFriendChallenge(
  username: string,
  difficulty: Difficulty,
  continent: ContinentFilter,
  gameMode: GameMode,
  seed?: string,
): Promise<string> {
  const response = await invokeSupabaseFunction<
    CreateFriendChallengeResponse,
    {
      username: string;
      difficulty: Difficulty;
      continent: ContinentFilter;
      game_mode: GameMode;
      seed?: string;
    }
  >(
    'create-friend-challenge',
    {
      username,
      difficulty,
      continent,
      game_mode: gameMode,
      seed,
    },
    'Failed to create challenge link.',
  );

  if (seed && seed !== response.seed) {
    throw new Error('This server cannot yet replay your exact run. Try again later.');
  }
  return response.id;
}

export async function getFriendChallenge(id: string): Promise<FriendChallenge | null> {
  const supabase = await getSupabase();
  const primaryResult = await supabase
    .from('friend_challenges')
    .select(FRIEND_CHALLENGE_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (!primaryResult.error && primaryResult.data) {
    return primaryResult.data as FriendChallenge;
  }

  if (!primaryResult.error) return null;
  if (
    !isMissingSupabaseColumnError(
      primaryResult.error,
      FRIEND_CHALLENGE_MODERATED_COLUMNS,
    )
  ) {
    throw primaryResult.error;
  }

  const fallbackResult = await supabase
    .from('friend_challenges')
    .select(LEGACY_FRIEND_CHALLENGE_SELECT)
    .eq('id', id)
    .maybeSingle();

  if (fallbackResult.error) throw fallbackResult.error;
  if (!fallbackResult.data) {
    return null;
  }

  return fallbackResult.data as FriendChallenge;
}

export function getFriendChallengeDisplayName(challenge: FriendChallenge): string {
  return getSafeDisplayUsername({
    displayUsername: challenge.created_by_display_username,
    rawUsername: challenge.created_by_username,
    isRedacted: challenge.username_redacted,
  });
}
