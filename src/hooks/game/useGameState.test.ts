import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import {
  ActionType,
  ChallengeType,
  ContinentFilter,
  Difficulty,
  GameMode,
  type GameState,
} from '../../types/game.types';
import { loadGeoJson } from '../../data/maps';
import { buildInitialState, gameStateReducer } from './useGameState';

const ORIGINAL_DATE_NOW = Date.now;
const ORIGINAL_FETCH = globalThis.fetch;
const TEST_GEOJSON = {
  features: [
    {
      geometry: { type: 'Polygon', coordinates: [[]] },
      properties: {
        focus: { lat: 0, lng: 0, width: 1, height: 1 },
        continent: ContinentFilter.EUROPE,
        name_long: 'France',
        pop_est: 68_000_000,
      },
    },
    {
      geometry: { type: 'Polygon', coordinates: [[]] },
      properties: {
        focus: { lat: 0, lng: 0, width: 1, height: 1 },
        continent: ContinentFilter.EUROPE,
        name_long: 'Spain',
        pop_est: 48_000_000,
      },
    },
    {
      geometry: { type: 'Polygon', coordinates: [[]] },
      properties: {
        focus: { lat: 0, lng: 0, width: 1, height: 1 },
        continent: ContinentFilter.EUROPE,
        name_long: 'Germany',
        pop_est: 84_000_000,
      },
    },
  ],
};

function createState(overrides: Partial<GameState> = {}): GameState {
  return {
    ...buildInitialState({
      difficulty: Difficulty.MEDIUM,
      continent: ContinentFilter.WORLD,
      gameMode: GameMode.QUICK,
    }),
    regionToFind: 'France',
    regionsToFind: ['Spain'],
    startTime: 1_000,
    ...overrides,
  };
}

beforeEach(async () => {
  Date.now = () => 5_000;
  globalThis.fetch = async () =>
    ({
      ok: true,
      headers: {
        get: () => null,
      },
      body: null,
      text: async () => JSON.stringify(TEST_GEOJSON),
    }) as unknown as Response;
  await loadGeoJson();
});

afterEach(() => {
  Date.now = ORIGINAL_DATE_NOW;
  globalThis.fetch = ORIGINAL_FETCH;
});

describe('gameStateReducer completion sequencing', () => {
  it('holds the completion modal until final correct feedback clears', () => {
    const state = createState({
      regionToFind: 'France',
      regionsToFind: [],
    });

    const completedState = gameStateReducer(state, {
      type: ActionType.SELECT_REGION,
      region: 'France',
    });

    assert.equal(completedState.gameOver, true);
    assert.equal(completedState.completionPhase, 'showing_final_feedback');
    assert.equal(completedState.feedback?.outcome, 'correct');
    assert.equal(completedState.endTime, 5_000);

    const postFeedbackState = gameStateReducer(completedState, {
      type: ActionType.CLEAR_FEEDBACK,
    });

    assert.equal(postFeedbackState.feedback, null);
    assert.equal(postFeedbackState.completionPhase, 'complete');
    assert.equal(postFeedbackState.endTime, 5_000);
  });

  it('marks a final skip as game over before completion becomes ready', () => {
    const state = createState({
      regionToFind: 'France',
      regionsToFind: [],
    });

    const completedState = gameStateReducer(state, {
      type: ActionType.SKIP_REGION,
    });

    assert.equal(completedState.gameOver, true);
    assert.equal(completedState.completionPhase, 'showing_final_feedback');
    assert.equal(completedState.feedback?.outcome, 'skip');
    assert.equal(completedState.endTime, 5_000);
  });

  it('keeps non-final answers in the active phase', () => {
    const state = createState({
      regionToFind: 'France',
      regionsToFind: ['Spain'],
    });

    const nextState = gameStateReducer(state, {
      type: ActionType.SELECT_REGION,
      region: 'France',
    });

    assert.equal(nextState.gameOver, false);
    assert.equal(nextState.completionPhase, 'active');
    assert.equal(nextState.feedback?.outcome, 'correct');
    assert.equal(nextState.regionToFind, 'Spain');
    assert.equal(nextState.endTime, null);
  });

  it('resets completion state for a new run', () => {
    const completedState = createState({
      gameOver: true,
      completionPhase: 'complete',
      feedback: null,
      endTime: 5_000,
    });

    const resetState = gameStateReducer(completedState, {
      type: ActionType.RESET_GAME,
    });

    assert.equal(resetState.gameOver, false);
    assert.equal(resetState.completionPhase, 'active');
    assert.equal(resetState.feedback, null);
    assert.equal(resetState.endTime, null);
  });
});

describe('replays and practice', () => {
  it('reproduces the original prompt order when a completed run is shared', () => {
    const rules = {
      difficulty: Difficulty.MEDIUM,
      continent: ContinentFilter.WORLD,
      gameMode: GameMode.QUICK,
    };
    const original = buildInitialState(rules);
    const friend = buildInitialState({
      ...rules,
      seed: original.seed,
      challengeId: 'friend:ABCDEF',
      challengeType: ChallengeType.FRIEND,
    });
    const prompts = (run: GameState) => [run.regionToFind, ...run.regionsToFind];
    assert.match(original.seed!, /^v2-/);
    assert.deepEqual(prompts(friend), prompts(original));
    assert.deepEqual(
      prompts(gameStateReducer(friend, { type: ActionType.RESET_GAME })),
      prompts(original),
    );
    assert.notEqual(gameStateReducer(original, { type: ActionType.RESET_GAME }).seed, original.seed);
  });

  it('practises manual skips and exhausted attempts without carrying over the daily run', () => {
    let state = createState({
      challengeId: 'daily:today',
      challengeType: ChallengeType.DAILY,
      isDailyChallenge: true,
      regionsToFind: ['Spain', 'Germany'],
    });
    state = gameStateReducer(state, { type: ActionType.SKIP_REGION });
    for (let i = 0; i < 3; i++)
      state = gameStateReducer(state, { type: ActionType.SELECT_REGION, region: 'Germany' });
    state = gameStateReducer(state, { type: ActionType.SELECT_REGION, region: 'Germany' });
    assert.equal(state.gameOver, true);
    assert.equal(state.correctAnswers, 1);
    assert.deepEqual([...state.skippedRegions].sort(), ['France', 'Spain']);
    const practice = gameStateReducer(state, { type: ActionType.PRACTISE_MISSED });
    assert.deepEqual([practice.regionToFind, ...practice.regionsToFind].sort(), ['France', 'Spain']);
    assert.deepEqual(practice.skippedRegions, []);
    assert.deepEqual(practice.practiceRegions, state.skippedRegions);
    assert.equal(practice.challengeId, undefined);
    assert.equal(practice.challengeType, undefined);
    assert.ok(!practice.isDailyChallenge);
    assert.equal(practice.score, 0);
  });
});
