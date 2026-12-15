import type { RulesetBest } from '../../types/profile.types';

export interface ComparisonRow {
  label: string;
  previous: string;
  current: string;
  delta: string;
  tone: 'better' | 'worse' | 'tied';
}

export function formatDuration(secs: number | null): string {
  if (secs === null) return 'None';
  const minutes = Math.floor(secs / 60);
  const seconds = secs % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function compareMetric(
  label: string,
  previous: number,
  current: number,
  goal: 'higher' | 'lower',
  unit = '',
): ComparisonRow {
  const row = { label, previous: previous + unit, current: current + unit };
  const change = current - previous;
  if (!change) return { ...row, delta: 'Matched', tone: 'tied' };

  let delta = String(change);
  if (change > 0) delta = '+' + delta;
  const improved = (goal === 'higher' && change > 0) || (goal === 'lower' && change < 0);
  if (improved) return { ...row, delta, tone: 'better' };
  return { ...row, delta, tone: 'worse' };
}

function compareCleanTime(previous: number | null, current: number | null): ComparisonRow | null {
  if (previous === null && current === null) return null;
  const row = {
    label: 'Clean Clear',
    previous: formatDuration(previous),
    current: formatDuration(current),
  };
  if (previous === null) return { ...row, delta: 'First clean clear', tone: 'better' };
  if (current === null) return { ...row, delta: 'Need a clean clear', tone: 'worse' };
  if (previous === current) return { ...row, delta: 'Matched', tone: 'tied' };
  if (current < previous) return { ...row, delta: `${previous - current}s faster`, tone: 'better' };
  return { ...row, delta: `${current - previous}s slower`, tone: 'worse' };
}

interface ResultMetrics {
  previousBest: Pick<
    RulesetBest,
    'highestScore' | 'fewestErrors' | 'bestStreak' | 'fastestCleanClearSecs'
  >;
  score: number;
  errors: number;
  bestStreak: number;
  durationSecs: number;
  skippedCount: number;
}

export function buildComparisonRows(result: ResultMetrics): ComparisonRow[] {
  const { previousBest, score, errors, bestStreak, skippedCount, durationSecs } = result;
  const rows = [
    compareMetric('Score', previousBest.highestScore, score, 'higher', ' pts'),
    compareMetric('Errors', previousBest.fewestErrors, errors, 'lower'),
    compareMetric('Best Streak', previousBest.bestStreak, bestStreak, 'higher'),
  ];
  let cleanTime = null;
  if (!errors && !skippedCount) cleanTime = durationSecs;
  const timeRow = compareCleanTime(previousBest.fastestCleanClearSecs, cleanTime);
  if (timeRow) rows.push(timeRow);
  return rows;
}
