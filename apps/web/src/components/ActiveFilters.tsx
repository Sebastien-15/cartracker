import type { FilterChip, FilterChipKey } from "../search/filters.ts";

export interface ActiveFiltersProps {
  chips: readonly FilterChip[];
  onRemove: (key: FilterChipKey) => void;
}

export function ActiveFilters({ chips, onRemove }: ActiveFiltersProps) {
  if (chips.length === 0) return null;

  return (
    <section className="active-filters" aria-label="Active filters">
      <h2>Active filters</h2>
      <ul className="chip-list">
        {chips.map((chip) => (
          <li key={chip.key} className="filter-chip">
            <span>{chip.label}</span>
            <button
              type="button"
              className="chip-remove"
              aria-label={chip.removeLabel}
              onClick={() => onRemove(chip.key)}
            >
              <span aria-hidden="true">×</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
