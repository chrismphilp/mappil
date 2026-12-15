import { useReducer, useCallback, useEffect, useRef } from 'react';
import {
  ActionType,
  ChallengeType,
  ContinentFilter,
  Difficulty,
  FeedbackState,
  GameAction,
  GameMode,
  GameState,
} from '../../types/game.types';
import { getFilteredRegions } from '../../data/maps';
import { SeededRandom } from '../../lib/seededRandom';
import {
  SCORING_RULES,
  addBreakdownPoints,
  calculateMaxPossibleScore,
  createEmptyScoreBreakdown,
  getStreakState,
  getStreakBonus,
} from '../../lib/scoring';

const QUICK_PLAY_COUNT = 10;
const ATTEMPT_BONUSES = ['firstTryBonus', 'recoveryBonus', 'clutchSaveBonus'] as const;
const FEEDBACK_DURATION = { correct: 650, wrong: 650, skip: 1600 };

function createRunId(): string {
  return `run_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export interface RunConfig {
  difficulty: Difficulty;
  continent: ContinentFilter;
  gameMode: GameMode;
  challengeId?: string;
  challengeType?: ChallengeType;
  seed?: string;
  isDailyChallenge?: boolean;
  practiceRegions?: string[];
}

export function buildInitialState(config: RunConfig): GameState {
  // A seed is assigned before the first prompt so sharing can reproduce the run.
  const seed = config.seed ?? 'v2-' + createRunId();
  const legacy = config.challengeType === ChallengeType.FRIEND && !seed.startsWith('v2-');
  const pool = config.practiceRegions ?? getFilteredRegions(config.difficulty, config.continent, legacy);
  let regions = new SeededRandom(seed).shuffle(pool);

  if (config.gameMode === GameMode.QUICK && regions.length > QUICK_PLAY_COUNT) {
    regions = regions.slice(0, QUICK_PLAY_COUNT);
  }

  const [first, ...remaining] = regions;

  return {
    runId: createRunId(),
    regionsToFind: remaining,
    regionToFind: first,
    selectedRegion: undefined,
    regionsFound: [],
    difficulty: config.difficulty,
    continent: config.continent,
    gameMode: config.gameMode,
    challengeId: config.challengeId,
    challengeType: config.challengeType,
    seed,
    skippedRegions: [],
    practiceRegions: config.practiceRegions,
    isDailyChallenge: config.isDailyChallenge,
    score: 0,
    baseScore: 0,
    bonusScore: 0,
    maxPossibleScore: calculateMaxPossibleScore(regions.length),
    scoreBreakdown: createEmptyScoreBreakdown(),
    correctAnswers: 0,
    firstTryCount: 0,
    secondTryCount: 0,
    thirdTrySaveCount: 0,
    errors: 0,
    currentGuessErrors: 0,
    skippedCount: 0,
    streak: 0,
    bestStreak: 0,
    gameOver: false,
    completionPhase: 'active',
    feedback: null,
    startTime: null,
    endTime: null,
  };
}

function ensureStarted(state: GameState): GameState {
  if (state.startTime !== null) return state;
  return { ...state, startTime: Date.now() };
}

function createFeedback(input: Partial<FeedbackState> & Pick<FeedbackState, 'outcome' | 'streak' | 'scoreDelta'>): FeedbackState {
  return {
    outcome: input.outcome,
    streak: input.streak,
    scoreDelta: input.scoreDelta,
    skippedRegion: input.skippedRegion ?? null,
    wasFirstTry: input.wasFirstTry ?? false,
    wasThirdTrySave: input.wasThirdTrySave ?? false,
    streakMilestone: input.streakMilestone ?? false,
  };
}

function markRunOver(state: GameState): GameState {
  if (state.completionPhase === 'showing_final_feedback' || state.completionPhase === 'complete') {
    return state;
  }

  return {
    ...state,
    gameOver: true,
    completionPhase: 'showing_final_feedback',
    endTime: state.endTime ?? Date.now(),
  };
}

function finalizeRun(state: GameState): GameState {
  const completedState = markRunOver(state);

  if (!completedState.feedback) return completedState;

  let nextState = completedState;
  let scoreDelta = completedState.feedback.scoreDelta;
  const feedback = completedState.feedback;

  if (completedState.skippedCount === 0) {
    nextState = {
      ...nextState,
      bonusScore: nextState.bonusScore + SCORING_RULES.noSkipFinishBonus,
      scoreBreakdown: addBreakdownPoints(
        nextState.scoreBreakdown,
        'noSkipFinish',
        SCORING_RULES.noSkipFinishBonus,
      ),
    };
    scoreDelta += SCORING_RULES.noSkipFinishBonus;
  }

  if (completedState.errors === 0 && completedState.skippedCount === 0) {
    nextState = {
      ...nextState,
      bonusScore: nextState.bonusScore + SCORING_RULES.flawlessFinishBonus,
      scoreBreakdown: addBreakdownPoints(
        nextState.scoreBreakdown,
        'flawlessFinish',
        SCORING_RULES.flawlessFinishBonus,
      ),
    };
    scoreDelta += SCORING_RULES.flawlessFinishBonus;
  }

  return {
    ...nextState,
    score: nextState.baseScore + nextState.bonusScore,
    feedback: createFeedback({
      outcome: feedback.outcome,
      streak: feedback.streak,
      scoreDelta,
      skippedRegion: feedback.skippedRegion,
      wasFirstTry: feedback.wasFirstTry,
      wasThirdTrySave: feedback.wasThirdTrySave,
      streakMilestone: feedback.streakMilestone,
    }),
  };
}

function scoreCorrectAnswer(state: GameState): {
  baseScore: number;
  bonusScore: number;
  score: number;
  scoreBreakdown: GameState['scoreBreakdown'];
  correctAnswers: number;
  firstTryCount: number;
  secondTryCount: number;
  thirdTrySaveCount: number;
  streak: number;
  bestStreak: number;
  feedback: FeedbackState;
} {
  let newStreak = state.streak + 1;
  if (state.currentGuessErrors > 0) newStreak = 1;
  const nextStreakState = getStreakState(newStreak);
  const previousStreakState = getStreakState(state.streak);
  const streakBonus = getStreakBonus(newStreak);
  const attemptBonus = ATTEMPT_BONUSES[state.currentGuessErrors] ?? 'clutchSaveBonus';
  const attemptPoints = SCORING_RULES[attemptBonus];
  const baseScore = state.baseScore + SCORING_RULES.correctAnswer;
  const bonusScore = state.bonusScore + attemptPoints + streakBonus;
  const scoreDelta = SCORING_RULES.correctAnswer + attemptPoints + streakBonus;
  let scoreBreakdown = addBreakdownPoints(
    state.scoreBreakdown,
    'correctAnswers',
    SCORING_RULES.correctAnswer,
  );
  scoreBreakdown = addBreakdownPoints(scoreBreakdown, attemptBonus, attemptPoints);
  if (streakBonus > 0) {
    scoreBreakdown = addBreakdownPoints(scoreBreakdown, 'streakBonus', streakBonus);
  }

  const wasFirstTry = attemptBonus === 'firstTryBonus';
  const wasThirdTrySave = attemptBonus === 'clutchSaveBonus';
  return {
    baseScore,
    bonusScore,
    score: baseScore + bonusScore,
    scoreBreakdown,
    correctAnswers: state.correctAnswers + 1,
    firstTryCount: state.firstTryCount + Number(wasFirstTry),
    secondTryCount: state.secondTryCount + Number(attemptBonus === 'recoveryBonus'),
    thirdTrySaveCount: state.thirdTrySaveCount + Number(wasThirdTrySave),
    streak: newStreak,
    bestStreak: Math.max(state.bestStreak, newStreak),
    feedback: createFeedback({
      outcome: 'correct',
      streak: newStreak,
      scoreDelta,
      wasFirstTry,
      wasThirdTrySave,
      streakMilestone:
        nextStreakState.key !== 'cold' && nextStreakState.key !== previousStreakState.key,
    }),
  };
}

function skipCurrentRegion(state: GameState): GameState {
  if (state.gameOver || !state.regionToFind) return state;

  const skippedRegion = state.regionToFind;
  const activeState = ensureStarted(state);
  const remaining = activeState.regionsToFind;
  const baseState = {
    ...activeState,
    selectedRegion: undefined,
    regionsFound: [skippedRegion, ...activeState.regionsFound],
    errors: activeState.errors + 1,
    currentGuessErrors: 0,
    skippedCount: activeState.skippedCount + 1,
    skippedRegions: [...activeState.skippedRegions, skippedRegion],
    streak: 0,
    feedback: createFeedback({
      outcome: 'skip',
      streak: 0,
      scoreDelta: 0,
      skippedRegion,
    }),
  };

  if (remaining.length === 0) {
    return markRunOver({
      ...baseState,
      regionsToFind: [],
      regionToFind: undefined,
    });
  }

  return {
    ...baseState,
    regionsToFind: remaining.slice(1),
    regionToFind: remaining[0],
  };
}

function replaySeed(state: GameState) {
  if (state.challengeId) return state.seed;
}

function recordCorrectAnswer(state: GameState, region: string) {
  const [next, ...remaining] = state.regionsToFind;
  const nextState: GameState = {
    ...state,
    ...scoreCorrectAnswer(state),
    selectedRegion: region,
    regionsFound: [region, ...state.regionsFound],
    regionToFind: next,
    regionsToFind: remaining,
    currentGuessErrors: 0,
    gameOver: state.regionsToFind.length === 0,
  };
  if (nextState.gameOver) return finalizeRun(nextState);
  return nextState;
}

export function gameStateReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case ActionType.SELECT_REGION: {
      if (state.gameOver || !state.regionToFind) return state;
      if (state.regionsFound.includes(action.region)) return state;

      const activeState = ensureStarted(state);

      if (action.region === activeState.regionToFind) {
        return recordCorrectAnswer(activeState, action.region);
      }

      if (activeState.currentGuessErrors >= 2) {
        return skipCurrentRegion(activeState);
      }

      return {
        ...activeState,
        selectedRegion: action.region,
        errors: activeState.errors + 1,
        currentGuessErrors: activeState.currentGuessErrors + 1,
        streak: 0,
        feedback: createFeedback({
          outcome: 'wrong',
          streak: 0,
          scoreDelta: 0,
        }),
      };
    }

    case ActionType.SKIP_REGION:
      return skipCurrentRegion(state);

    case ActionType.CHANGE_DIFFICULTY:
      return buildInitialState({
        difficulty: action.difficulty,
        continent: state.continent,
        gameMode: state.gameMode,
      });

    case ActionType.CHANGE_CONTINENT:
      return buildInitialState({
        difficulty: state.difficulty,
        continent: action.continent,
        gameMode: state.gameMode,
      });

    case ActionType.CHANGE_GAME_MODE:
      return buildInitialState({
        difficulty: state.difficulty,
        continent: state.continent,
        gameMode: action.gameMode,
      });

    case ActionType.CHANGE_RULESET:
      return buildInitialState({
        difficulty: action.difficulty,
        continent: action.continent,
        gameMode: action.gameMode,
      });

    case ActionType.PRACTISE_MISSED:
      if (!state.gameOver || !state.skippedRegions.length) return state;
      return buildInitialState({
        difficulty: state.difficulty,
        continent: state.continent,
        gameMode: state.gameMode,
        practiceRegions: state.skippedRegions,
      });

    case ActionType.RESET_GAME:
      return buildInitialState({
        difficulty: state.difficulty,
        continent: state.continent,
        gameMode: state.gameMode,
        challengeId: state.challengeId,
        challengeType: state.challengeType,
        seed: replaySeed(state),
        practiceRegions: state.practiceRegions,
        isDailyChallenge: state.isDailyChallenge,
      });

    case ActionType.CLEAR_FEEDBACK:
      if (state.gameOver && state.completionPhase === 'showing_final_feedback') {
        return {
          ...state,
          feedback: null,
          completionPhase: 'complete',
        };
      }

      return { ...state, feedback: null };

    default:
      return state;
  }
}

export function useGameState(
  initialContinent: ContinentFilter = ContinentFilter.WORLD,
  initialDifficulty: Difficulty = Difficulty.MEDIUM,
  initialGameMode: GameMode = GameMode.QUICK,
  challengeId?: string,
  challengeType?: ChallengeType,
  seed?: string,
  isDailyChallenge?: boolean,
) {
  const [state, dispatch] = useReducer(gameStateReducer, null, () =>
    buildInitialState({
      difficulty: initialDifficulty,
      continent: initialContinent,
      gameMode: initialGameMode,
      challengeId,
      challengeType,
      seed,
      isDailyChallenge,
    }),
  );
  const feedbackTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const selectRegion = useCallback((region: string) => {
    dispatch({ type: ActionType.SELECT_REGION, region });
  }, []);

  const skipRegion = useCallback(() => {
    dispatch({ type: ActionType.SKIP_REGION });
  }, []);

  const changeDifficulty = useCallback((difficulty: Difficulty) => {
    dispatch({ type: ActionType.CHANGE_DIFFICULTY, difficulty });
  }, []);

  const changeContinent = useCallback((continent: ContinentFilter) => {
    dispatch({ type: ActionType.CHANGE_CONTINENT, continent });
  }, []);

  const changeGameMode = useCallback((gameMode: GameMode) => {
    dispatch({ type: ActionType.CHANGE_GAME_MODE, gameMode });
  }, []);

  const changeRuleset = useCallback(
    (difficulty: Difficulty, continent: ContinentFilter, gameMode: GameMode) => {
      dispatch({
        type: ActionType.CHANGE_RULESET,
        difficulty,
        continent,
        gameMode,
      });
    },
    [],
  );

  const resetGame = useCallback(() => {
    dispatch({ type: ActionType.RESET_GAME });
  }, []);

  const practiseMissed = useCallback(() => {
    dispatch({ type: ActionType.PRACTISE_MISSED });
  }, []);

  const clearFeedback = useCallback(() => {
    dispatch({ type: ActionType.CLEAR_FEEDBACK });
  }, []);

  useEffect(() => {
    if (state.feedback) {
      clearTimeout(feedbackTimer.current);
      const delay = FEEDBACK_DURATION[state.feedback.outcome];
      feedbackTimer.current = setTimeout(clearFeedback, delay);
    }

    return () => clearTimeout(feedbackTimer.current);
  }, [state.feedback, clearFeedback]);

  let totalRegions = state.regionsFound.length + state.regionsToFind.length;
  if (state.regionToFind) totalRegions += 1;
  let progress = 0;
  if (totalRegions) progress = state.regionsFound.length / totalRegions;
  let durationSecs = 0;
  if (state.startTime !== null && state.endTime !== null) {
    durationSecs = Math.floor((state.endTime - state.startTime) / 1000);
  }

  return {
    state,
    selectRegion,
    skipRegion,
    changeDifficulty,
    changeContinent,
    changeGameMode,
    changeRuleset,
    resetGame,
    practiseMissed,
    clearFeedback,
    progress,
    totalRegions,
    durationSecs,
  };
}
