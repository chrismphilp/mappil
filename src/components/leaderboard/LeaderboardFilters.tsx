import { ContinentFilter, Difficulty, GameMode } from '../../types/game.types';
import OptionSelector from '../game/OptionSelector';
import type { LeaderboardTone } from './leaderboardUtils';

interface LeaderboardFiltersProps {
  tone: LeaderboardTone;
  contextLabel: string;
  filterGameMode: GameMode;
  filterDifficulty: Difficulty;
  filterContinent: ContinentFilter;
  onChangeGameMode: (value: GameMode) => void;
  onChangeDifficulty: (value: Difficulty) => void;
  onChangeContinent: (value: ContinentFilter) => void;
}

const challengeStyles = {
  daily: 'border-amber-400/30 bg-amber-400/12 text-amber-100',
  friend: 'border-fuchsia-400/30 bg-fuchsia-400/12 text-fuchsia-100',
};

export default function LeaderboardFilters({
  tone,
  contextLabel,
  filterGameMode,
  filterDifficulty,
  filterContinent,
  onChangeGameMode,
  onChangeDifficulty,
  onChangeContinent,
}: LeaderboardFiltersProps) {
  if (tone !== 'free') {
    return (
      <div
        className={`inline-flex max-w-full rounded-full border px-4 py-2 text-xs font-semibold ${challengeStyles[tone]}`}
      >
        <span className="truncate">{contextLabel}</span>
      </div>
    );
  }

  return (
    <div className="leaderboard-filters space-y-4 rounded-3xl border border-white/8 bg-slate-950/35 p-4">
      <OptionSelector
        label="Mode"
        options={GameMode}
        selected={filterGameMode}
        onChange={onChangeGameMode}
      />
      <OptionSelector
        label="Difficulty"
        options={Difficulty}
        selected={filterDifficulty}
        onChange={onChangeDifficulty}
      />
      <OptionSelector
        label="Region"
        options={ContinentFilter}
        selected={filterContinent}
        onChange={onChangeContinent}
      />
    </div>
  );
}
