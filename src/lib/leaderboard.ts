import { getSupabase } from './supabase';
import { invokeSupabaseFunction } from './supabaseFunctions';
import { isMissingSupabaseColumnError } from './supabaseSchemaCompat';
import { getSafeDisplayUsername } from './usernameModeration';

export const LEADERBOARD_LIMIT = 20;
const PAGE_SIZE = 500;

export interface ScoreEntry {
  id: string;
  created_at: string;
  player_id?: string | null;
  username: string;
  display_username?: string | null;
  username_redacted?: boolean | null;
  score: number;
  errors: number;
  best_streak: number;
  total_regions: number;
  duration_secs: number;
  challenge_id?: string | null;
  challenge_source?: string | null;
  is_daily_challenge?: boolean | null;
  rank?: number;
  isCurrentPlayer?: boolean;
}

export interface LeaderboardResult {
  entries: ScoreEntry[];
  playerEntry: ScoreEntry | null;
  playerGap: LeaderboardGap | null;
  totalPlayers: number;
}

export interface LeaderboardGap {
  aboveEntry: ScoreEntry;
  scoreDelta: number;
  errorsDelta: number;
  durationDelta: number;
  streakDelta: number;
}

export interface SubmitScoreParams {
  player_id?: string;
  username: string;
  score: number;
  errors: number;
  best_streak: number;
  total_regions: number;
  difficulty: string;
  continent: string;
  game_mode: string;
  duration_secs: number;
  challenge_id?: string;
  challenge_source: string;
  ruleset_key: string;
  seed?: string;
  is_daily_challenge?: boolean;
}

interface SubmitScoreResponse {
  ok: true;
}

const SCORE_MODERATED_COLUMNS = ['display_username', 'username_redacted'] as const;

const LEADERBOARD_SELECT = `
      id,
      created_at,
      player_id,
      username,
      display_username,
      username_redacted,
      score,
      errors,
      best_streak,
      total_regions,
      duration_secs,
      challenge_id,
      challenge_source,
      is_daily_challenge
    `;

const LEGACY_LEADERBOARD_SELECT = `
      id,
      created_at,
      player_id,
      username,
      score,
      errors,
      best_streak,
      total_regions,
      duration_secs,
      challenge_id,
      challenge_source,
      is_daily_challenge
    `;

function buildLeaderboardGap(
  currentEntry: ScoreEntry,
  aboveEntry: ScoreEntry,
): LeaderboardGap {
  return {
    aboveEntry,
    scoreDelta: Math.max(0, aboveEntry.score - currentEntry.score),
    errorsDelta: Math.max(0, currentEntry.errors - aboveEntry.errors),
    durationDelta: Math.max(0, currentEntry.duration_secs - aboveEntry.duration_secs),
    streakDelta: Math.max(0, aboveEntry.best_streak - currentEntry.best_streak),
  };
}

export async function submitScore(params: SubmitScoreParams): Promise<void> {
  await invokeSupabaseFunction<SubmitScoreResponse, SubmitScoreParams>(
    'submit-score',
    params,
    'Failed to submit score.',
  );
}

export function getScoreEntryDisplayName(entry: ScoreEntry): string {
  return getSafeDisplayUsername({
    displayUsername: entry.display_username,
    rawUsername: entry.username,
    isRedacted: entry.username_redacted,
  });
}

export async function fetchLeaderboard(
  difficulty?: string,
  continent?: string,
  gameMode?: string,
  challengeId?: string,
  currentPlayerId?: string,
): Promise<LeaderboardResult> {
  const supabase = await getSupabase();
  const standings = await supabase.rpc('leaderboard_standings', {
    p_difficulty: difficulty ?? null,
    p_continent: continent ?? null,
    p_game_mode: gameMode ?? null,
    p_challenge_id: challengeId ?? null,
    p_player_id: currentPlayerId ?? null,
  });
  if (!standings.error) {
    const rows = standings.data as (ScoreEntry & { total_players: number })[];
    return buildResult(rows, currentPlayerId, rows[0]?.total_players ?? 0);
  }
  if (!['PGRST202', '42883'].includes(standings.error.code)) throw standings.error;

  // Compatibility for deployments awaiting the migration. Keep only one row
  // per player while paging, including when one player fills an entire page.
  const buildQuery = (selectColumns: string, offset: number) => {
    let query = supabase.from('scores').select(selectColumns);

    if (challengeId) {
      query = query.eq('challenge_id', challengeId);
    } else {
      query = query.or(
        'challenge_source.eq.free_play,and(challenge_source.is.null,challenge_id.is.null)',
      );
      if (difficulty) {
        query = query.eq('difficulty', difficulty);
      }
      if (continent) {
        query = query.eq('continent', continent);
      }
      if (gameMode) {
        query = query.eq('game_mode', gameMode);
      }
    }

    return query
      .order('score', { ascending: false })
      .order('errors', { ascending: true })
      .order('duration_secs', { ascending: true })
      .order('best_streak', { ascending: false })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .range(offset, offset + PAGE_SIZE - 1);
  };

  const best = new Map<string, ScoreEntry>();
  let columns = LEADERBOARD_SELECT;
  for (let offset = 0; ; offset += PAGE_SIZE) {
    let page = await buildQuery(columns, offset);
    if (page.error && isMissingSupabaseColumnError(page.error, SCORE_MODERATED_COLUMNS)) {
      columns = LEGACY_LEADERBOARD_SELECT;
      page = await buildQuery(columns, offset);
    }
    if (page.error) throw page.error;
    const rows = page.data as unknown as ScoreEntry[];
    for (const entry of rows) {
      const identity = entry.player_id || 'legacy:' + entry.username.trim().toLowerCase();
      if (!best.has(identity)) best.set(identity, entry);
    }
    if (rows.length < PAGE_SIZE) break;
  }
  return buildResult([...best.values()], currentPlayerId, best.size);
}

function buildResult(rows: ScoreEntry[], currentPlayerId: string | undefined, totalPlayers: number): LeaderboardResult {
  const rankedEntries = rows.map((entry, index) => ({
    ...entry,
    rank: entry.rank ?? index + 1,
    isCurrentPlayer: !!currentPlayerId && entry.player_id === currentPlayerId,
  }));

  const playerIndex = currentPlayerId
    ? rankedEntries.findIndex((entry) => entry.player_id === currentPlayerId)
    : -1;
  const playerEntry = playerIndex >= 0 ? rankedEntries[playerIndex] : null;
  const playerGap =
    playerIndex > 0
      ? buildLeaderboardGap(rankedEntries[playerIndex], rankedEntries[playerIndex - 1])
      : null;

  return {
    entries: rankedEntries.slice(0, LEADERBOARD_LIMIT),
    playerEntry,
    playerGap,
    totalPlayers,
  };
}
