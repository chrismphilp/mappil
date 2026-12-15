import { ContinentFilter } from '../../types/game.types';

interface OptionSelectorProps<T extends string> {
  label: string;
  options: Record<string, T>;
  selected: T;
  onChange: (value: T) => void;
}

function optionLabel(value: string) {
  if (value === ContinentFilter.NORTH_AMERICA) return 'N. America';
  if (value === ContinentFilter.SOUTH_AMERICA) return 'S. America';
  return value;
}

export default function OptionSelector<T extends string>({
  label,
  options,
  selected,
  onChange,
}: OptionSelectorProps<T>) {
  return (
    <fieldset className="game-options shrink-0">
      <legend>{label}</legend>
      <div className="flex flex-wrap gap-2">
        {Object.values(options).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={selected === option}
            onClick={() => onChange(option)}
          >
            {optionLabel(option)}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
