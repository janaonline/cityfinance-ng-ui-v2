import { NgTemplateOutlet } from '@angular/common';
import { Component, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';

import { IUserLoggedInDetails } from '../../core/models/login/userLoggedInDetails';
import { AuthService } from '../../core/services/auth.service';
import { isReportAvailable, reportRole } from './property-tax-report.access';
import {
  PropertyTaxFilterOptions,
  PropertyTaxReportFilters,
  PropertyTaxReportService,
  PropertyTaxSummary,
  PropertyTaxUlbRow,
} from './property-tax-report.service';
import { ReportSelectComponent } from './report-select/report-select.component';

/** A state's ULB list longer than this ends with a "Back to top" row. */
export const BACK_TO_TOP_MIN_ROWS = 20;

const NO_FILTERS: PropertyTaxReportFilters = { states: [], cities: [], years: [] };

interface StateUlbs {
  rows: PropertyTaxUlbRow[];
  loading: boolean;
  error: string;
}

/** The column the table is sorted by: the State / ULB name, or a year (its index in `years`). */
export type SortKey = 'name' | number;
export interface TableSort {
  key: SortKey;
  dir: 'asc' | 'desc';
}
/** A to Z by name, until a column heading is clicked. */
export const DEFAULT_SORT: TableSort = { key: 'name', dir: 'asc' };

const nameOrder = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

/**
 * Sorts rows (states or ULBs) by the column: names A to Z or Z to A; a year's figures low to high or high to
 * low, N/A always last. Rows that tie stay A to Z.
 */
export function sortRows<T extends { name: string; values: (number | null)[] }>(
  rows: readonly T[],
  sort: TableSort,
): T[] {
  const sign = sort.dir === 'asc' ? 1 : -1;
  const byName = (a: T, b: T) => nameOrder.compare(a.name, b.name);
  return [...rows].sort((a, b) => {
    if (sort.key === 'name') return sign * byName(a, b);
    const va = a.values[sort.key] ?? null;
    const vb = b.values[sort.key] ?? null;
    if (va === vb) return byName(a, b);
    if (va === null) return 1;
    if (vb === null) return -1;
    return sign * (va - vb) || byName(a, b);
  });
}

const amountFormat = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Report: Property Tax collection (Property Tax + Water Tax + Sewerage Tax, ₹ crore) by state and ULB,
 * with the same figures as the Excel download. MoHUA sees every state; a State user only their own.
 * Each figure comes from the first source that has it: Real-Time API or ULB Data Hub (Excel Upload),
 * XVFC Property Tax form, AFS.
 */
@Component({
  selector: 'app-property-tax-report',
  imports: [MatTooltipModule, NgTemplateOutlet, ReportSelectComponent],
  templateUrl: './property-tax-report.component.html',
  styleUrl: './property-tax-report.component.scss',
})
export class PropertyTaxReportComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly reports = inject(PropertyTaxReportService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Set when the page can't be used at all (no access, or the options failed to load). */
  readonly blockedMessage = signal('');
  readonly isMohua = signal(false);
  /** A State user's own state (their State filter is fixed to it). */
  readonly ownState = signal('');

  readonly options = signal<PropertyTaxFilterOptions | null>(null);
  readonly draftStates = signal<string[]>([]);
  readonly draftCities = signal<string[]>([]);

  /** The filters the table and the download currently use. */
  readonly applied = signal<PropertyTaxReportFilters>(NO_FILTERS);
  readonly summary = signal<PropertyTaxSummary | null>(null);
  /** True from the start: the first load (filter options, then the report) can take a few seconds. */
  readonly loading = signal(true);
  readonly error = signal('');
  readonly ulbs = signal<Record<string, StateUlbs>>({});
  readonly expanded = signal<ReadonlySet<string>>(new Set());
  readonly sort = signal<TableSort>(DEFAULT_SORT);

  readonly downloading = signal(false);
  readonly downloadError = signal('');

  readonly stateOptions = computed(() => (this.options()?.states ?? []).map((s) => s.name));
  /** ULBs of the picked states (MoHUA picks a state first; a State user's list is their own state's). */
  readonly cityOptions = computed(() => {
    const states = this.options()?.states ?? [];
    const picked = new Set(this.draftStates());
    if (this.isMohua() && !picked.size) return [];
    // Names can repeat across states; the API matches a name within the picked states, so list it once.
    return [...new Set(states.filter((s) => !picked.size || picked.has(s.name)).flatMap((s) => s.cities))];
  });
  readonly cityDisabled = computed(() => this.isMohua() && !this.draftStates().length);

  readonly years = computed(() => this.summary()?.years ?? []);
  /** One state shown (picked, or a State user's own): its ULBs are listed straight away. */
  readonly singleState = computed(() => {
    const states = this.summary()?.states ?? [];
    return states.length === 1 ? states[0].name : '';
  });
  readonly singleCity = computed(() => (this.applied().cities.length === 1 ? this.applied().cities[0] : ''));
  /** Several states picked (not all of India): the breadcrumb and title say how many. */
  readonly pickedStatesCount = computed(() =>
    this.applied().states.length > 1 && !this.singleState() ? (this.summary()?.states.length ?? 0) : 0,
  );
  readonly title = computed(() => {
    if (this.singleState() && this.singleCity()) return `${this.singleCity()}: property tax collection`;
    if (this.singleState()) return `${this.singleState()}: property tax collection by ULB`;
    if (this.pickedStatesCount()) return `Property tax collection, ${this.pickedStatesCount()} states`;
    return 'Property tax collection, State-wise';
  });
  readonly yearRange = computed(() => {
    const years = this.years();
    if (!years.length) return '';
    return years.length === 1 ? years[0] : `${years[0]} to ${years[years.length - 1]}`;
  });
  readonly totalLabel = computed(() => (this.isMohua() && !this.applied().states.length ? 'All India total' : 'Total'));
  readonly sortedStates = computed(() => sortRows(this.summary()?.states ?? [], this.sort()));
  /** Each loaded state's ULBs, in the table's sort order. */
  readonly sortedUlbs = computed(() => {
    const sort = this.sort();
    return Object.fromEntries(
      Object.entries(this.ulbs()).map(([state, entry]) => [state, sortRows(entry.rows, sort)]),
    ) as Partial<Record<string, PropertyTaxUlbRow[]>>;
  });

  readonly showTotal = computed(() => (this.summary()?.states.length ?? 0) > 1);

  ngOnInit(): void {
    void this.initialize();
  }

  private async initialize(): Promise<void> {
    await firstValueFrom(this.authService.waitForAuthReady());
    const user = this.authService.getCurrentUserSnapshot();
    const role = reportRole(user);
    if (!role || !isReportAvailable(user)) {
      this.loading.set(false);
      this.blockedMessage.set(
        role === 'STATE'
          ? 'The Property Tax report is not available for your state yet.'
          : 'Your account does not have access to the Property Tax report.',
      );
      return;
    }
    this.isMohua.set(role === 'MOHUA');
    this.ownState.set(role === 'STATE' ? stateNameOf(user) : '');

    try {
      this.options.set(await firstValueFrom(this.reports.getFilterOptions()));
    } catch (error) {
      console.error('Property Tax report filter options could not be loaded:', error);
      this.loading.set(false);
      this.blockedMessage.set('The report could not be loaded. Please refresh the page or try again later.');
      return;
    }
    await this.run();
  }

  /** A column heading: sorts by it (names A to Z, figures high to low first); again reverses the order. */
  sortBy(key: SortKey): void {
    const current = this.sort();
    if (current.key === key) {
      this.sort.set({ key, dir: current.dir === 'asc' ? 'desc' : 'asc' });
    } else {
      this.sort.set({ key, dir: key === 'name' ? 'asc' : 'desc' });
    }
  }

  ariaSort(key: SortKey): 'ascending' | 'descending' | 'none' {
    const sort = this.sort();
    if (sort.key !== key) return 'none';
    return sort.dir === 'asc' ? 'ascending' : 'descending';
  }

  sortIcon(key: SortKey): string {
    const sort = this.sort();
    if (sort.key !== key) return '↕';
    return sort.dir === 'asc' ? '▲' : '▼';
  }

  /** A state's footer row: while its ULBs load or failed, or "Back to top" under a long list. */
  showFooter(state: string): boolean {
    const entry = this.ulbs()[state];
    return !!entry && (entry.loading || !!entry.error || entry.rows.length > BACK_TO_TOP_MIN_ROWS);
  }

  setStates(states: string[]): void {
    this.draftStates.set(states);
    // Keep only the picked ULBs that still belong to a picked state.
    const allowed = new Set(this.cityOptions());
    this.draftCities.set(this.draftCities().filter((c) => allowed.has(c)));
  }

  /** Applies the filters in the bar and reloads the table. */
  async run(): Promise<void> {
    const filters: PropertyTaxReportFilters = {
      states: this.isMohua() ? [...this.draftStates()] : [],
      cities: [...this.draftCities()],
      years: [], // every report year (no Year filter on this page)
    };
    this.applied.set(filters);
    this.ulbs.set({});
    this.expanded.set(new Set());
    this.error.set('');
    this.downloadError.set('');
    this.loading.set(true);
    try {
      const summary = await firstValueFrom(this.reports.getSummary(filters));
      if (this.applied() !== filters) return; // a newer run started meanwhile
      this.summary.set(summary);
      this.scrollTableToStart();
      if (summary.states.length === 1) await this.toggleState(summary.states[0].name);
    } catch (error) {
      console.error('Property Tax report could not be loaded:', error);
      if (this.applied() === filters) this.error.set('The report could not be loaded. Please try again.');
    } finally {
      if (this.applied() === filters) this.loading.set(false);
    }
  }

  async reset(): Promise<void> {
    this.draftStates.set([]);
    this.draftCities.set([]);
    await this.run();
  }

  /** Breadcrumb "India": back to every state. */
  async showAllStates(): Promise<void> {
    if (!this.isMohua()) return;
    await this.reset();
  }

  /** Breadcrumb state: drop the City filter. */
  async backToState(): Promise<void> {
    this.draftCities.set([]);
    await this.run();
  }

  isExpanded(state: string): boolean {
    return this.expanded().has(state);
  }

  async toggleState(state: string): Promise<void> {
    const next = new Set(this.expanded());
    if (next.has(state)) {
      // A State user only ever has their own state: its ULBs always stay open.
      if (!this.isMohua()) return;
      next.delete(state);
      this.expanded.set(next);
      return;
    }
    next.add(state);
    this.expanded.set(next);
    if (!this.ulbs()[state]) await this.loadUlbs(state);
  }

  /** Loads every ULB of a state. */
  async loadUlbs(state: string): Promise<void> {
    const filters = this.applied();
    const current = this.ulbs()[state];
    if (current?.loading) return;
    this.patchUlbs(state, { rows: current?.rows ?? [], loading: true, error: '' });
    try {
      const list = await firstValueFrom(this.reports.getUlbs(filters, state));
      if (this.applied() !== filters) return;
      this.patchUlbs(state, { rows: list.rows, loading: false, error: '' });
    } catch (error) {
      console.error(`ULBs of ${state} could not be loaded:`, error);
      if (this.applied() === filters) {
        this.patchUlbs(state, { rows: current?.rows ?? [], loading: false, error: 'These ULBs could not be loaded.' });
      }
    }
  }

  /** "Back to top": scrolls the table so the state's own row sits just under the sticky header. */
  scrollToState(state: string): void {
    const root = this.host.nativeElement;
    const wrap = root.querySelector<HTMLElement>('.ptr-table-wrap');
    const row = Array.from(root.querySelectorAll<HTMLElement>('tr[data-state]')).find(
      (r) => r.dataset['state'] === state,
    );
    if (!wrap || !row) return;
    const header = root.querySelector<HTMLElement>('.ptr-table thead')?.offsetHeight ?? 0;
    wrap.scrollTo({ top: Math.max(0, row.offsetTop - header), behavior: 'smooth' });
    wrap.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    row.querySelector<HTMLElement>('button.ptr-drill')?.focus({ preventScroll: true });
  }

  /** A new run starts the table at its first year and first row (not where the last run was scrolled to). */
  private scrollTableToStart(): void {
    this.host.nativeElement.querySelector<HTMLElement>('.ptr-table-wrap')?.scrollTo({ top: 0, left: 0 });
  }

  async download(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.downloadError.set('');
    try {
      await this.reports.download(this.applied());
    } catch (error) {
      console.error('Property Tax report download failed:', error);
      this.downloadError.set(
        (error as { status?: number })?.status === 429
          ? 'Too many downloads in a minute. Please wait a moment and try again.'
          : 'The report could not be downloaded. Please try again.',
      );
    } finally {
      this.downloading.set(false);
    }
  }

  formatAmount(value: number | null): string {
    if (value === null) return 'N/A';
    // A real but tiny amount would round to "0.00" and read as zero.
    if (value > 0 && value < 0.005) return '<0.01';
    return amountFormat.format(value);
  }

  /** "1 ULB", "2 ULBs". */
  ulbCount(count: number): string {
    return `${count} ${count === 1 ? 'ULB' : 'ULBs'}`;
  }

  private patchUlbs(state: string, entry: StateUlbs): void {
    this.ulbs.set({ ...this.ulbs(), [state]: entry });
  }
}

function stateNameOf(user: IUserLoggedInDetails | null): string {
  const name = (user as (IUserLoggedInDetails & { stateName?: string }) | null)?.stateName;
  return typeof name === 'string' ? name.trim() : '';
}
