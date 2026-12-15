import { ChallengeType, ContinentFilter, Difficulty, GameMode } from '../types/game.types';
import {
  PersonalBestFlag,
  PlayerProfile,
  PlayerSummary,
  RecordRunResult,
  RulesetBest,
  RulesetReference,
  RunRecord,
} from '../types/profile.types';
import { buildRulesetIdentity, buildRulesetKey } from './ruleset';
import {
  getUsernameValidationMessage,
  sanitizeStoredUsername,
  validateUsername,
} from './usernameModeration';

export const PLAYER_ID_STORAGE_KEY = 'mappil_player_id';
export const USERNAME_STORAGE_KEY = 'mappil_username';
export const PROFILE_STORAGE_KEY = 'mappil_profile_v1';
const CURRENT_PROFILE_VERSION = 1 as const;
const RECENT_RUN_LIMIT = 15;
const RECORDED_RUN_ID_LIMIT = 100;

interface RecordCompletedRunInput {
  runId: string;
  username?: string;
  difficulty: Difficulty;
  continent: ContinentFilter;
  gameMode: GameMode;
  challengeId?: string;
  challengeType?: ChallengeType;
  isDailyChallenge?: boolean;
  score: number;
  baseScore: number;
  bonusScore: number;
  maxPossibleScore: number;
  errors: number;
  bestStreak: number;
  durationSecs: number;
  totalRegions: number;
  correctAnswers: number;
  skippedCount: number;
  firstTryCount: number;
  secondTryCount: number;
  thirdTrySaveCount: number;
}

function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID();
  }

  return `player_${Math.random().toString(36).slice(2, 10)}`;
}

function createSummary(): PlayerSummary {
  return {
    totalRuns: 0,
    totalRegionsFound: 0,
    cumulativePlayTimeSecs: 0,
    bestOverallStreak: 0,
    totalPerfectRuns: 0,
    totalFlawlessRuns: 0,
    favoriteRulesetKey: null,
    lastPlayedAt: null,
  };
}

function createDefaultProfile(playerId: string, username = ''): PlayerProfile {
  const now = new Date().toISOString();
  const safeUsername = sanitizeStoredUsername(username);

  return {
    version: CURRENT_PROFILE_VERSION,
    playerId,
    username: safeUsername,
    createdAt: now,
    updatedAt: now,
    summary: createSummary(),
    personalBests: {},
    recentRuns: [],
    recordedRunIds: [],
  };
}

let sessionProfile: PlayerProfile | undefined;

export function isSessionOnly() {
  return sessionProfile !== undefined;
}

function persistProfile(profile: PlayerProfile): PlayerProfile {
  const safeUsername = sanitizeStoredUsername(profile.username);
  let nextProfile = profile;
  if (safeUsername !== profile.username) {
    nextProfile = { ...profile, username: safeUsername };
  }

  if (sessionProfile) {
    sessionProfile = nextProfile;
    return nextProfile;
  }
  try {
    // Commit the complete record first. A quota failure leaves the previous save intact.
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(nextProfile));
    localStorage.setItem(PLAYER_ID_STORAGE_KEY, nextProfile.playerId);
    localStorage.setItem(USERNAME_STORAGE_KEY, nextProfile.username);
  } catch {
    sessionProfile = nextProfile;
  }
  return nextProfile;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isDifficulty(value: unknown): value is Difficulty {
  return Object.values(Difficulty).includes(value as Difficulty);
}

function isContinentFilter(value: unknown): value is ContinentFilter {
  return Object.values(ContinentFilter).includes(value as ContinentFilter);
}

function isGameMode(value: unknown): value is GameMode {
  return Object.values(GameMode).includes(value as GameMode);
}

function isChallengeSource(value: unknown): value is RulesetReference['challengeSource'] {
  return value === 'free_play' || value === 'daily' || value === 'friend';
}

function isPersonalBestFlag(value: unknown): value is PersonalBestFlag {
  return [
    'highest_score',
    'fewest_errors',
    'best_streak',
    'fastest_clean_clear',
    'highest_bonus_score',
  ].includes(value as PersonalBestFlag);
}

function sanitizeNumber(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return value;
}

function sanitizeNonNegativeInteger(value: unknown, fallback = 0): number {
  return Math.max(0, Math.round(sanitizeNumber(value, fallback)));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0;
}

function optionalString(value: unknown) {
  if (isNonEmptyString(value)) return value;
}

function readList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return [];
}

function readObject(value: unknown): Record<string, unknown> {
  if (isObject(value)) return value;
  return {};
}

function sanitizeRulesetReference(value: unknown): RulesetReference | null {
  if (!isObject(value)) return null;
  const { difficulty, continent, gameMode, challengeSource } = value;
  if (!isDifficulty(difficulty) || !isContinentFilter(continent)) return null;
  if (!isGameMode(gameMode) || !isChallengeSource(challengeSource)) return null;

  const ruleset = {
    difficulty,
    continent,
    gameMode,
    challengeSource,
    challengeId: optionalString(value.challengeId),
    modifier: optionalString(value.modifier),
  };
  return { key: optionalString(value.key) ?? buildRulesetKey(ruleset), ...ruleset };
}

function readCleanTime(value: unknown) {
  if (value === null) return null;
  return sanitizeNonNegativeInteger(value);
}

function sanitizeRulesetBest(value: unknown): RulesetBest | null {
  if (!isObject(value)) {
    return null;
  }

  const ruleset = sanitizeRulesetReference(value.ruleset);
  if (!ruleset) {
    return null;
  }

  return {
    ruleset,
    highestScore: sanitizeNonNegativeInteger(value.highestScore),
    fewestErrors: sanitizeNonNegativeInteger(value.fewestErrors),
    bestStreak: sanitizeNonNegativeInteger(value.bestStreak),
    fastestCleanClearSecs: readCleanTime(value.fastestCleanClearSecs),
    highestBonusScore: sanitizeNonNegativeInteger(value.highestBonusScore),
    totalRuns: Math.max(1, sanitizeNonNegativeInteger(value.totalRuns, 1)),
    updatedAt: optionalString(value.updatedAt) ?? new Date().toISOString(),
  };
}

function sanitizeRunRecord(value: unknown): RunRecord | null {
  if (!isObject(value)) {
    return null;
  }

  const id = optionalString(value.id);
  const ruleset = sanitizeRulesetReference(value.ruleset);

  if (!id || !ruleset) {
    return null;
  }

  return {
    id,
    completedAt: optionalString(value.completedAt) ?? new Date().toISOString(),
    ruleset,
    score: sanitizeNonNegativeInteger(value.score),
    baseScore: sanitizeNonNegativeInteger(value.baseScore),
    bonusScore: sanitizeNonNegativeInteger(value.bonusScore),
    maxPossibleScore: sanitizeNonNegativeInteger(value.maxPossibleScore),
    errors: sanitizeNonNegativeInteger(value.errors),
    bestStreak: sanitizeNonNegativeInteger(value.bestStreak),
    durationSecs: sanitizeNonNegativeInteger(value.durationSecs),
    totalRegions: sanitizeNonNegativeInteger(value.totalRegions),
    correctAnswers: sanitizeNonNegativeInteger(value.correctAnswers),
    skippedCount: sanitizeNonNegativeInteger(value.skippedCount),
    firstTryCount: sanitizeNonNegativeInteger(value.firstTryCount),
    secondTryCount: sanitizeNonNegativeInteger(value.secondTryCount),
    thirdTrySaveCount: sanitizeNonNegativeInteger(value.thirdTrySaveCount),
    personalBestFlags: readList(value.personalBestFlags).filter(isPersonalBestFlag),
  };
}

function getFavouriteRulesetKey(personalBests: Record<string, RulesetBest>): string | null {
  const entries = Object.values(personalBests);
  if (entries.length === 0) return null;

  return entries
    .slice()
    .sort((a, b) => b.totalRuns - a.totalRuns || a.ruleset.key.localeCompare(b.ruleset.key))[0]
    .ruleset.key;
}

function sanitizeSummary(
  value: unknown,
  favoriteRulesetKey: string | null,
  lastPlayedAt: string | null,
): PlayerSummary {
  if (!isObject(value)) {
    return {
      ...createSummary(),
      favoriteRulesetKey,
      lastPlayedAt,
    };
  }

  return {
    totalRuns: sanitizeNonNegativeInteger(value.totalRuns),
    totalRegionsFound: sanitizeNonNegativeInteger(value.totalRegionsFound),
    cumulativePlayTimeSecs: sanitizeNonNegativeInteger(value.cumulativePlayTimeSecs),
    bestOverallStreak: sanitizeNonNegativeInteger(value.bestOverallStreak),
    totalPerfectRuns: sanitizeNonNegativeInteger(value.totalPerfectRuns),
    totalFlawlessRuns: sanitizeNonNegativeInteger(value.totalFlawlessRuns),
    favoriteRulesetKey,
    lastPlayedAt: optionalString(value.lastPlayedAt) ?? lastPlayedAt,
  };
}

function cleanClearTime(run: RunRecord) {
  if (run.errors || run.skippedCount) return null;
  return run.durationSecs;
}

function sanitizeProfile(
  value: unknown,
  fallbackPlayerId: string,
  fallbackUsername: string,
): PlayerProfile {
  const now = new Date().toISOString();
  const profile = readObject(value);
  const playerId = optionalString(profile.playerId) ?? fallbackPlayerId;
  let username = fallbackUsername;
  if (typeof profile.username === 'string') username = profile.username;

  const recentRuns = readList(profile.recentRuns)
    .map(sanitizeRunRecord)
    .filter((run) => run !== null);
  const uniqueRecentRuns = Array.from(
    new Map(recentRuns.map((run) => [run.id, run])).values(),
  ).slice(0, RECENT_RUN_LIMIT);

  const personalBests = Object.fromEntries(
    Object.values(readObject(profile.personalBests))
      .map(sanitizeRulesetBest)
      .filter((best) => best !== null)
      .map((best) => [best.ruleset.key, best]),
  );
  const favoriteRulesetKey = getFavouriteRulesetKey(personalBests);
  const savedIds = readList(profile.recordedRunIds).filter(isNonEmptyString);
  const recordedRunIds = Array.from(
    new Set([...savedIds, ...uniqueRecentRuns.map((run) => run.id)]),
  ).slice(0, RECORDED_RUN_ID_LIMIT);
  const lastPlayedAt = uniqueRecentRuns[0]?.completedAt ?? null;

  return {
    version: CURRENT_PROFILE_VERSION,
    playerId,
    username: sanitizeStoredUsername(username),
    createdAt: optionalString(profile.createdAt) ?? now,
    updatedAt: optionalString(profile.updatedAt) ?? now,
    summary: sanitizeSummary(profile.summary, favoriteRulesetKey, lastPlayedAt),
    personalBests,
    recentRuns: uniqueRecentRuns,
    recordedRunIds,
  };
}

export function loadPlayerProfile(): PlayerProfile {
  if (sessionProfile) return sessionProfile;
  let storedId, storedName, saved;
  try {
    storedId = localStorage.getItem(PLAYER_ID_STORAGE_KEY);
    storedName = localStorage.getItem(USERNAME_STORAGE_KEY);
    saved = localStorage.getItem(PROFILE_STORAGE_KEY);
  } catch {
    sessionProfile = createDefaultProfile(generateLocalId());
    return sessionProfile;
  }
  const playerId = storedId || generateLocalId();
  const username = sanitizeStoredUsername(storedName ?? '');
  if (!saved) return persistProfile(createDefaultProfile(playerId, username));

  let profile: PlayerProfile;
  try {
    profile = sanitizeProfile(JSON.parse(saved), playerId, username);
  } catch {
    profile = createDefaultProfile(playerId, username);
  }
  if (JSON.stringify(profile) !== saved || storedName !== profile.username || storedId !== profile.playerId) {
    return persistProfile(profile);
  }
  return profile;
}

export function updatePlayerUsername(username: string): PlayerProfile {
  const validation = validateUsername(username, { allowEmpty: true });

  if (!validation.ok) {
    throw new Error(getUsernameValidationMessage(validation.code));
  }

  const profile = loadPlayerProfile();
  if (profile.username === validation.normalized) return profile;
  const nextProfile: PlayerProfile = {
    ...profile,
    username: validation.normalized,
    updatedAt: new Date().toISOString(),
  };

  return persistProfile(nextProfile);
}

export function clearLocalProgress(): PlayerProfile {
  const { playerId } = loadPlayerProfile();
  const resetProfile = createDefaultProfile(playerId, '');
  return persistProfile(resetProfile);
}

function getRulesetReference(input: RecordCompletedRunInput): RulesetReference {
  const identity = buildRulesetIdentity({
    difficulty: input.difficulty,
    continent: input.continent,
    gameMode: input.gameMode,
    challengeId: input.challengeId,
    challengeType: input.challengeType,
    isDailyChallenge: input.isDailyChallenge,
  });

  return {
    key: buildRulesetKey(identity),
    difficulty: identity.difficulty,
    continent: identity.continent,
    gameMode: identity.gameMode,
    challengeSource: identity.challengeSource,
    challengeId: identity.challengeId,
    modifier: identity.modifier,
  };
}

function buildRunRecord(input: RecordCompletedRunInput, completedAt: string): RunRecord {
  const ruleset = getRulesetReference(input);

  return {
    id: input.runId,
    completedAt,
    ruleset,
    score: input.score,
    baseScore: input.baseScore,
    bonusScore: input.bonusScore,
    maxPossibleScore: input.maxPossibleScore,
    errors: input.errors,
    bestStreak: input.bestStreak,
    durationSecs: input.durationSecs,
    totalRegions: input.totalRegions,
    correctAnswers: input.correctAnswers,
    skippedCount: input.skippedCount,
    firstTryCount: input.firstTryCount,
    secondTryCount: input.secondTryCount,
    thirdTrySaveCount: input.thirdTrySaveCount,
    personalBestFlags: [],
  };
}

function buildUpdatedRulesetBest(
  existingBest: RulesetBest | null,
  run: RunRecord,
): { best: RulesetBest; newBests: PersonalBestFlag[]; tiedBests: PersonalBestFlag[] } {
  const newBests: PersonalBestFlag[] = [];
  const tiedBests: PersonalBestFlag[] = [];

  function recordBest(
    flag: PersonalBestFlag,
    current: number,
    previous: number | null | undefined,
    choose: (a: number, b: number) => number,
  ) {
    if (previous === current) {
      tiedBests.push(flag);
      return current;
    }
    if (previous != null && choose(current, previous) === previous) return previous;
    newBests.push(flag);
    return current;
  }

  const highestScore = recordBest('highest_score', run.score, existingBest?.highestScore, Math.max);
  const fewestErrors = recordBest('fewest_errors', run.errors, existingBest?.fewestErrors, Math.min);
  const bestStreak = recordBest('best_streak', run.bestStreak, existingBest?.bestStreak, Math.max);
  const highestBonusScore = recordBest(
    'highest_bonus_score',
    run.bonusScore,
    existingBest?.highestBonusScore,
    Math.max,
  );
  const cleanTime = cleanClearTime(run);
  let fastestCleanClearSecs = existingBest?.fastestCleanClearSecs ?? null;
  if (cleanTime !== null) {
    fastestCleanClearSecs = recordBest(
      'fastest_clean_clear',
      cleanTime,
      fastestCleanClearSecs,
      Math.min,
    );
  }

  return {
    best: {
      ruleset: run.ruleset,
      highestScore,
      fewestErrors,
      bestStreak,
      fastestCleanClearSecs,
      highestBonusScore,
      totalRuns: (existingBest?.totalRuns ?? 0) + 1,
      updatedAt: run.completedAt,
    },
    newBests,
    tiedBests,
  };
}

function profileForRun(username?: string) {
  if (username) return updatePlayerUsername(username);
  return loadPlayerProfile();
}

export function recordCompletedRun(input: RecordCompletedRunInput): RecordRunResult {
  const profile = profileForRun(input.username);
  const completedAt = new Date().toISOString();
  const run = buildRunRecord(input, completedAt);
  const ruleset = run.ruleset;

  if (profile.recordedRunIds.includes(run.id)) {
    const existingRun = profile.recentRuns.find((recentRun) => recentRun.id === run.id) ?? run;
    const personalBest = profile.personalBests[ruleset.key] ?? buildUpdatedRulesetBest(null, existingRun).best;

    return {
      profile,
      run: existingRun,
      previousBest: profile.personalBests[ruleset.key] ?? null,
      personalBest,
      newBests: [],
      tiedBests: [],
    };
  }

  const previousBest = profile.personalBests[ruleset.key] ?? null;
  const { best, newBests, tiedBests } = buildUpdatedRulesetBest(previousBest, run);
  run.personalBestFlags = newBests;

  const nextPersonalBests = {
    ...profile.personalBests,
    [ruleset.key]: best,
  };

  const nextProfile: PlayerProfile = {
    ...profile,
    version: CURRENT_PROFILE_VERSION,
    updatedAt: completedAt,
    summary: {
      totalRuns: profile.summary.totalRuns + 1,
      totalRegionsFound: profile.summary.totalRegionsFound + input.correctAnswers,
      cumulativePlayTimeSecs: profile.summary.cumulativePlayTimeSecs + input.durationSecs,
      bestOverallStreak: Math.max(profile.summary.bestOverallStreak, input.bestStreak),
      totalPerfectRuns: profile.summary.totalPerfectRuns + Number(input.errors === 0),
      totalFlawlessRuns: profile.summary.totalFlawlessRuns + Number(cleanClearTime(run) !== null),
      favoriteRulesetKey: getFavouriteRulesetKey(nextPersonalBests),
      lastPlayedAt: completedAt,
    },
    personalBests: nextPersonalBests,
    recentRuns: [run, ...profile.recentRuns.filter((recentRun) => recentRun.id !== run.id)].slice(
      0,
      RECENT_RUN_LIMIT,
    ),
    recordedRunIds: [run.id, ...profile.recordedRunIds.filter((recordedRunId) => recordedRunId !== run.id)].slice(
      0,
      RECORDED_RUN_ID_LIMIT,
    ),
  };

  persistProfile(nextProfile);

  return {
    profile: nextProfile,
    run,
    previousBest,
    personalBest: best,
    newBests,
    tiedBests,
  };
}
