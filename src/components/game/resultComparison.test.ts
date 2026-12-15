import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildComparisonRows } from './resultComparison';

const previousBest = {
  highestScore: 150,
  fewestErrors: 2,
  bestStreak: 4,
  fastestCleanClearSecs: null,
};
const run = {
  previousBest,
  score: 180,
  errors: 1,
  bestStreak: 3,
  skippedCount: 0,
  durationSecs: 65,
};

test('more points and fewer errors both improve the result', () => {
  const rows = buildComparisonRows(run);
  assert.deepEqual(
    rows.map(({ label, delta, tone }) => [label, delta, tone]),
    [
      ['Score', '+30', 'better'],
      ['Errors', '-1', 'better'],
      ['Best Streak', '-1', 'worse'],
    ],
  );
});

test('compares clean finishes only when either run qualifies', () => {
  const clean = { ...run, errors: 0 };
  assert.deepEqual(buildComparisonRows(clean)[3], {
    label: 'Clean Clear',
    previous: 'None',
    current: '1:05',
    delta: 'First clean clear',
    tone: 'better',
  });
  const timed = { ...clean, previousBest: { ...previousBest, fastestCleanClearSecs: 65 } };
  assert.equal(buildComparisonRows(timed)[3].delta, 'Matched');
  assert.equal(buildComparisonRows({ ...timed, durationSecs: 60 })[3].delta, '5s faster');
  assert.equal(buildComparisonRows({ ...timed, durationSecs: 77 })[3].delta, '12s slower');
  assert.equal(buildComparisonRows({ ...timed, skippedCount: 1 })[3].delta, 'Need a clean clear');
});
