import { Component, computed, input, output } from '@angular/core';

/** "Showing a–b of N rows" with Prev / Next, under a PMU review page's row table. */
@Component({
  selector: 'app-pmu-rows-pager',
  standalone: true,
  templateUrl: './pmu-rows-pager.component.html',
})
export class PmuRowsPagerComponent {
  readonly page = input.required<number>();
  readonly limit = input.required<number>();
  readonly total = input.required<number>();
  /** Rows on the current page. */
  readonly shown = input.required<number>();
  readonly loading = input(false);

  readonly pageChange = output<number>();

  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit())));
  readonly start = computed(() => (this.total() === 0 ? 0 : (this.page() - 1) * this.limit() + 1));
  readonly end = computed(() => Math.min((this.page() - 1) * this.limit() + this.shown(), this.total()));
  readonly hasPrev = computed(() => this.page() > 1);
  readonly hasNext = computed(() => this.page() < this.totalPages());
}
