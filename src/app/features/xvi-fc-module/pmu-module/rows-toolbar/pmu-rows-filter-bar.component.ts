import { Component, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { debounceTime, map } from 'rxjs';

export interface PmuRowsFilterOption {
  value: string;
  label: string;
}

export interface PmuRowsFilter {
  key: string;
  label: string;
  options: readonly PmuRowsFilterOption[];
}

/** The trimmed search and each dropdown's pick ('' or missing means All). */
export interface PmuRowsFilterValue {
  search: string;
  filters: Partial<Record<string, string>>;
}

export const EMPTY_PMU_ROWS_FILTER: PmuRowsFilterValue = { search: '', filters: {} };

/** Search box plus optional dropdowns above a PMU review page's row table, styled like the PMU worklist's filters. */
@Component({
  selector: 'app-pmu-rows-filter-bar',
  standalone: true,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatSelectModule],
  templateUrl: './pmu-rows-filter-bar.component.html',
  styleUrl: './pmu-rows-filter-bar.component.scss',
})
export class PmuRowsFilterBarComponent {
  readonly filters = input<readonly PmuRowsFilter[]>([]);
  readonly searchPlaceholder = input('Name or census code');

  /** Search (after a 300 ms pause in typing) or a dropdown changed. */
  readonly changed = output<PmuRowsFilterValue>();
  /** Reset clicked: search and dropdowns are already cleared; the page also drops its sort. */
  readonly cleared = output<void>();

  readonly search = new FormControl('', { nonNullable: true });
  /** Keys appear only once picked, so an untouched dropdown shows All. */
  readonly picked = signal<Partial<Record<string, string>>>({});
  /** Last search sent, so a pause on the same text (or a reset) never refetches. */
  private lastSearch = '';

  constructor() {
    this.search.valueChanges
      .pipe(
        map((value) => value.trim()),
        debounceTime(300),
        takeUntilDestroyed(),
      )
      .subscribe((value) => {
        if (value === this.lastSearch) return;
        this.lastSearch = value;
        this.emit();
      });
  }

  pick(key: string, value: string): void {
    this.picked.update((current) => ({ ...current, [key]: value }));
    this.emit();
  }

  onReset(): void {
    // Emitting replaces text still waiting in the debounce; the '' then matches `lastSearch`, so nothing refetches.
    this.lastSearch = '';
    this.search.setValue('');
    this.picked.set({});
    this.cleared.emit();
  }

  private emit(): void {
    this.changed.emit({ search: this.lastSearch, filters: { ...this.picked() } });
  }
}
