import { SEARCH_SORT_VALUES, type SearchSort } from "@cartracker/domain";
import { SORT_LABELS } from "../search/format.ts";

export type ViewMode = "grid" | "list";

export interface ResultsToolbarProps {
  sort: SearchSort;
  view: ViewMode;
  onSortChange: (sort: SearchSort) => void;
  onViewChange: (view: ViewMode) => void;
}

export function ResultsToolbar({ sort, view, onSortChange, onViewChange }: ResultsToolbarProps) {
  return (
    <div className="results-toolbar">
      <div className="field toolbar-field">
        <label htmlFor="results-sort">Sort by</label>
        <select
          id="results-sort"
          value={sort}
          onChange={(event) => {
            onSortChange(event.target.value as SearchSort);
          }}
        >
          {SEARCH_SORT_VALUES.map((value) => (
            <option key={value} value={value}>
              {SORT_LABELS[value]}
            </option>
          ))}
        </select>
      </div>

      <fieldset className="view-toggle">
        <legend className="visually-hidden">Results layout</legend>
        <button
          type="button"
          className={view === "grid" ? "toggle-button is-active" : "toggle-button"}
          aria-pressed={view === "grid"}
          onClick={() => onViewChange("grid")}
        >
          Grid
        </button>
        <button
          type="button"
          className={view === "list" ? "toggle-button is-active" : "toggle-button"}
          aria-pressed={view === "list"}
          onClick={() => onViewChange("list")}
        >
          List
        </button>
      </fieldset>
    </div>
  );
}
