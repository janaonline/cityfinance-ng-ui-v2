import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatMenuModule } from '@angular/material/menu';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, ParamMap, Params, Router, RouterLink, convertToParamMap } from '@angular/router';
import {
  EMPTY,
  Subject,
  catchError,
  combineLatest,
  debounceTime,
  filter,
  groupBy,
  map,
  mergeMap,
  switchMap,
  tap,
} from 'rxjs';
import { AmountDisplayModeService } from '../../../../../core/services/amount-display-mode.service';
import { AmountDisplayToggleComponent } from '../../../../../shared/components/amount-display-toggle/amount-display-toggle.component';
import { BackButtonComponent } from '../../../shared/back-navigation/back-button.component';
import { rememberPlace } from '../../../shared/back-navigation/back-navigation.service';
import { MohuaPageLoaderComponent } from '../../page-loader/page-loader.component';
import { findRouteParam } from '../../route-params.util';
import { ExemptionRequestCardComponent } from '../exemption-request-card/exemption-request-card.component';
import {
  ULB_ELIGIBILITY_AUTO_EXEMPT_STATUS,
  ULB_ELIGIBILITY_EXEMPTION_STATUSES,
  ULB_ELIGIBILITY_FILTERS,
  ULB_ELIGIBILITY_LETTER_STATUSES,
  ULB_ELIGIBILITY_NO_ALLOCATION,
  ULB_ELIGIBILITY_NOT_IN_LETTER,
  ULB_ELIGIBILITY_PAGE_SIZE,
  ULB_ELIGIBILITY_SORT_FIELDS,
  ClaimLettersStateRow,
  UlbEligibility,
  UlbEligibilityBatch,
  UlbEligibilityFilter,
  UlbEligibilityRow,
  UlbEligibilitySortField,
  claimLettersPageName,
  claimStatusBadgeClass,
  claimStatusLabel,
  formatOrdinal,
} from '../claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission.service';

const LOAD_ERROR = 'Could not load the claim eligibility. Please try again.';
const SEARCH_DEBOUNCE_MS = 300;
/** Embedded: a new State loads only once the user stops on it, so clicking through the Overview's bubbles doesn't
 *  start a whole-State check on the server for each (a cancelled request still runs there to the end). */
const HOST_STATE_SWITCH_DELAY_MS = 300;
/** Letter amounts are in lakh, so this page defaults to lakh too. */
const AMOUNT_UNIT = 'lakh';

/** A letter status as one icon in its colour; the label is the tooltip. Draft (2) has no badge class of its own. */
const STATUS_ICON: Readonly<Record<string, string>> = {
  'cs-badge--good': 'bi-check-circle-fill ue-status--good',
  'cs-badge--bad': 'bi-arrow-return-left ue-status--bad',
  'cs-badge--review': 'bi-hourglass-split ue-status--review',
};
const DRAFT_STATUS = 2;
const EXEMPTION_UNDER_REVIEW = 5;
const EXEMPTION_APPROVED = 7;
type EligibilityBadge = 'ELIGIBLE' | 'UNDER_REVIEW' | 'EXEMPTED' | 'AUTO_EXEMPTED' | 'INELIGIBLE';
const BADGE_LABELS: Record<EligibilityBadge, string> = {
  ELIGIBLE: 'Eligible',
  UNDER_REVIEW: 'Exemption under review',
  EXEMPTED: 'Exempted',
  AUTO_EXEMPTED: 'Newly Formed ULB',
  INELIGIBLE: 'Ineligible',
};
const DRAFT_ICON = 'bi-pencil-fill ue-status--draft';

/** Singular or plural for the summary: "1 ULB is" / "4 ULBs are". */
const ulbNoun = (n: number): string => (n === 1 ? 'ULB' : 'ULBs');
const isAre = (n: number): string => (n === 1 ? 'is' : 'are');

/** The page's filters, kept in the URL so a link can open it pre-filtered (e.g. `?batch=2`); embedded, kept here. */
interface Filters {
  /** The ULB column: name contains. */
  name: string;
  /** The Code column: the shown code contains. */
  code: string;
  eligibility: UlbEligibilityFilter | null;
  /** Only inside the Exemption bucket. */
  exemptionStatus: number | null;
  batch: string | null;
  letterStatus: number | null;
  /** Condition column filters: column key to the exact cell text. */
  cells: Readonly<Record<string, string>>;
  sortBy: UlbEligibilitySortField | null;
  sortOrder: 'asc' | 'desc';
  page: number;
}

/** Embedded: the State shown and its filters, as query params would carry them. */
interface EmbeddedPlace {
  stateId: string;
  query: Params;
}

type FilterKey = 'name' | 'code' | 'eligibility' | 'exemptionStatus' | 'batch';
type TextFilterKey = 'name' | 'code';

/** One string per filter set, so two sets compare by content (the column filters are an object). */
const filtersKey = (f: Filters): string =>
  JSON.stringify({ ...f, cells: Object.entries(f.cells).sort(([a], [b]) => a.localeCompare(b)) });

const sameFilters = (a: Filters, b: Filters | null): boolean => !!b && filtersKey(a) === filtersKey(b);

/** The API's own limits (its query DTO): a link outside them would get a 400, so they are dropped or cut here. */
const BATCH_PATTERN = /^(NONE|[1-9]|10)$/;
const TEXT_FILTER_MAX_LENGTH = 100;
const MAX_CELL_FILTERS = 30;
const CELL_FILTER_MAX_LENGTH = 200;

/** `KEY:value` params (the URL's and the API's form) as column key to value; a later one on a key wins. */
function readCellFilters(params: readonly string[]): Record<string, string> {
  const cells: Record<string, string> = {};
  for (const param of params.slice(0, MAX_CELL_FILTERS)) {
    const separator = param.indexOf(':');
    if (separator > 0 && param.length <= CELL_FILTER_MAX_LENGTH) {
      cells[param.slice(0, separator)] = param.slice(separator + 1);
    }
  }
  return cells;
}

const cellParams = (cells: Readonly<Record<string, string>>): string[] =>
  Object.entries(cells).map(([key, value]) => `${key}:${value}`);

function readFilters(q: ParamMap): Filters {
  const eligibility = ULB_ELIGIBILITY_FILTERS.find((f) => f === q.get('eligibility')) ?? null;
  const exemptionStatus = Number(q.get('exemptionStatus'));
  // Letter status filter hidden 2026-12-03, so an old link can't filter with no pill to show it:
  // const letterStatus = Number(q.get('letterStatus'));
  // The Failed condition filter was removed (2026-12-14), so an old link's `condition` is ignored the same way.
  const page = Number(q.get('page'));
  const batch = q.get('batch');
  const sortBy = ULB_ELIGIBILITY_SORT_FIELDS.find((f) => f === q.get('sortBy')) ?? null;
  return {
    name: (q.get('name') ?? '').slice(0, TEXT_FILTER_MAX_LENGTH),
    code: (q.get('code') ?? '').slice(0, TEXT_FILTER_MAX_LENGTH),
    eligibility,
    exemptionStatus:
      eligibility === 'EXEMPTION' && ULB_ELIGIBILITY_EXEMPTION_STATUSES.some((s) => s.status === exemptionStatus)
        ? exemptionStatus
        : null,
    batch: batch && BATCH_PATTERN.test(batch) ? batch : null,
    // letterStatus: ULB_ELIGIBILITY_LETTER_STATUSES.some((s) => s.status === letterStatus) ? letterStatus : null,
    letterStatus: null,
    cells: readCellFilters(q.getAll('cell')),
    sortBy,
    sortOrder: sortBy && q.get('sortOrder') === 'desc' ? 'desc' : 'asc',
    page: Number.isInteger(page) && page > 1 ? page : 1,
  };
}

/**
 * Every ULB of one State, live: the claim letter's condition columns, Eligible or Ineligible, and the letter holding
 * it. Read-only, the same for MoHUA and PMU. The API caches the condition check for 15 minutes; Refresh rebuilds it.
 * Routed (`claims-submission/:stateId/ulb-eligibility`), or embedded in the Overview with the `hostStateId` input.
 */
@Component({
  selector: 'app-mohua-ulb-eligibility',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    RouterLink,
    BackButtonComponent,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatMenuModule,
    MatProgressBarModule,
    MatTooltipModule,
    AmountDisplayToggleComponent,
    MohuaPageLoaderComponent,
    ExemptionRequestCardComponent,
  ],
  templateUrl: './ulb-eligibility.component.html',
  styleUrl: './ulb-eligibility.component.scss',
})
export class UlbEligibilityComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(ClaimsSubmissionService);
  private readonly amounts = inject(AmountDisplayModeService);
  private readonly destroyRef = inject(DestroyRef);

  /** Parent (MoHUA or PMU module) route; links are built from it. */
  readonly mohuaRoute = this.route.parent;
  readonly yearId = findRouteParam(this.route.snapshot, 'yearId');
  /** Its filter is commented out in the template (2026-12-03); kept with its label and counts for restoring. */
  readonly letterStatuses = ULB_ELIGIBILITY_LETTER_STATUSES;
  readonly exemptionStatuses = ULB_ELIGIBILITY_EXEMPTION_STATUSES;
  readonly badgeLabels = BADGE_LABELS;
  readonly notInLetter = ULB_ELIGIBILITY_NOT_IN_LETTER;
  /** Embedded: the filters as the user left them, until used. Routed, the URL has them. */
  private place: EmbeddedPlace | null = rememberPlace<EmbeddedPlace | null>('ulb-eligibility', {
    name: () => (this.embedded() ? null : 'Claim Eligibility'),
    save: () => (this.embedded() ? (this.place ?? { stateId: this.stateId(), query: this.localQuery }) : null),
  });

  /** Set by a host page (the Overview): the State comes from it, the filters stay here and never reach the host's
   *  URL, and a State picked in the menu goes back out through `stateChange`. Unset, the page is routed. */
  readonly hostStateId = input<string | undefined>(undefined);
  /** Embedded: the host's States list for the State menu (the Overview already has it); null shows only this State. */
  readonly hostStates = input<readonly Pick<ClaimLettersStateRow, 'stateId' | 'name'>[] | null>(null);
  readonly stateChange = output<string>();
  /** Off where the host page is about one State (the State page): the State pill shows, disabled. */
  readonly canSwitchState = input(true);
  /** Off where the host gives the section its own heading (the State page's toggle); Open full page stays. */
  readonly showHeading = input(true);
  readonly embedded = computed(() => this.hostStateId() !== undefined);
  /** Embedded only: the filters as query params would carry them, so `readFilters` validates both alike. */
  private localQuery: Params = {};
  /** The filters the rows on screen were loaded with. */
  private dataFilters: Filters | null = null;

  readonly stateId = signal('');
  /** Routed, read from the URL in ngOnInit; embedded, they start empty. */
  readonly filters = signal<Filters>(readFilters(convertToParamMap({})));
  /** What the ULB and Code filter boxes show; the filters catch up after the debounce. */
  readonly nameText = signal('');
  readonly codeText = signal('');
  readonly data = signal<UlbEligibility | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** Embedded: a newly selected State is waiting out the switch delay; the progress bar shows meanwhile. */
  readonly switchingState = signal(false);
  /** Routed only; embedded, the host passes its list in. */
  private readonly fetchedStates = signal<readonly Pick<ClaimLettersStateRow, 'stateId' | 'name'>[]>([]);
  /** A–Z here; the Claims list they come from puts States with a received letter first. */
  readonly states = computed(() =>
    (this.embedded() ? (this.hostStates() ?? []) : this.fetchedStates())
      .map((s) => ({ stateId: s.stateId, name: s.name }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );

  readonly parentName = computed(() => claimLettersPageName(this.data()?.stateName));
  readonly installmentLabel = computed(() => `${formatOrdinal(this.data()?.installment ?? 1)} installment`);
  /** Anything Reset would clear, the sort included. */
  readonly hasFilters = computed(() => {
    const f = this.filters();
    return !!(
      f.name ||
      f.code ||
      f.eligibility ||
      f.batch ||
      f.letterStatus !== null ||
      Object.keys(f.cells).length ||
      f.sortBy
    );
  });
  readonly exemptionStatusLabel = computed(
    () => this.exemptionStatuses.find((s) => s.status === this.filters().exemptionStatus)?.label ?? 'All',
  );
  readonly exemptionStatusCounts = computed(
    () => new Map(this.data()?.counts.exemptionStatuses.map((s) => [s.status, s.count]) ?? []),
  );
  /** The year after the design year starts: ULBs formed after 31 March of it are not part of XVI FC. */
  readonly cutoffYear = computed(() => Number(this.data()?.designYearLabel.split('-')[0]) + 1 || null);
  readonly conditionLabels = computed(() => new Map(this.data()?.conditions.map((c) => [c.key, c.label]) ?? []));

  /** Batch choices counted over the rows passing the other filters. A deep-linked batch with no ULBs still shows. */
  readonly batchOptions = computed(() => {
    const counts = this.data()?.batchOptions;
    if (!counts) return [];
    const options = counts.batches.map((b) => ({
      value: String(b.batchNumber),
      label: `Batch ${b.batchNumber}`,
      count: b.count,
    }));
    const selected = this.filters().batch;
    if (selected && selected !== ULB_ELIGIBILITY_NOT_IN_LETTER && !options.some((o) => o.value === selected)) {
      options.push({ value: selected, label: `Batch ${selected}`, count: 0 });
    }
    return [...options, { value: ULB_ELIGIBILITY_NOT_IN_LETTER, label: 'Not in a letter', count: counts.notInLetter }];
  });

  readonly letterStatusLabel = computed(
    () => this.letterStatuses.find((s) => s.status === this.filters().letterStatus)?.label ?? 'All',
  );
  /** Each condition column's filter choices (State-wide counts); a picked value no longer listed (an old link)
   *  still shows, so the filter can be seen and cleared. */
  readonly cellChoices = computed(() => {
    const picked = this.filters().cells;
    const choices = new Map<string, { value: string; count: number }[]>();
    for (const option of this.data()?.columnOptions ?? []) choices.set(option.key, option.values);
    for (const [key, value] of Object.entries(picked)) {
      const values = choices.get(key) ?? [];
      if (!values.some((v) => v.value === value)) choices.set(key, [...values, { value, count: 0 }]);
    }
    return choices;
  });
  /** The State ticked in the menu: the host's pick when embedded, so the tick moves before a switch's wait ends. */
  readonly pickedStateId = computed(() => this.hostStateId() ?? this.stateId());
  /** The State menu; just the current State if the list failed to load. */
  readonly stateOptions = computed(() => {
    const listed = this.states();
    const d = this.data();
    return listed.length ? listed : d ? [{ stateId: this.stateId(), name: d.stateName }] : [];
  });

  /** The State in one sentence and two bullets, always for the whole State (filters change only the table). */
  readonly summary = computed(() => {
    const c = this.data()?.counts;
    if (!c) return null;
    const lead = !c.ineligible
      ? `All ${c.total} ULBs are eligible.`
      : !c.eligible
        ? `None of the ${c.total} ULBs is eligible yet.`
        : `${c.eligible} of ${c.total} ULBs ${isAre(c.eligible)} eligible; ${c.ineligible} ${isAre(c.ineligible)} ineligible.`;
    const batches = c.batches.map((b) => `Batch ${b.batchNumber} (${b.count} ${ulbNoun(b.count)})`).join(', ');
    const bullets = [
      c.inLetter
        ? `${c.inLetter} ${ulbNoun(c.inLetter)} ${isAre(c.inLetter)} in claim letters: ${batches}.`
        : 'No ULB is in a claim letter yet.',
    ];
    if (c.eligible) {
      const n = c.eligibleNotInLetter;
      bullets.push(
        n
          ? `${n} eligible ${ulbNoun(n)} ${isAre(n)} not in any claim letter yet.`
          : 'Every eligible ULB is in a claim letter.',
      );
    }
    const exempt = c.buckets.exemption;
    if (exempt) {
      const byStatus = this.exemptionStatusCounts();
      let counted = 0;
      const parts = this.exemptionStatuses.flatMap((s) => {
        const n = byStatus.get(s.status) ?? 0;
        counted += n;
        return n ? [`${n} ${s.label.toLowerCase()}`] : [];
      });
      // Per status, a ULB counts once (the same rows that status filter shows), so the parts can sum past `exempt`.
      const more = counted > exempt ? ' (a ULB can have more than one)' : '';
      const exemptions = `${exempt} ${ulbNoun(exempt)} ${exempt === 1 ? 'has' : 'have'} an exemption${more}`;
      bullets.push(`${exemptions}: ${parts.join(', ')}.`);
    }
    return { lead, bullets };
  });

  readonly letterStatusCounts = computed(
    () => new Map(this.data()?.counts.letterStatuses.map((s) => [s.status, s.count]) ?? []),
  );

  /** Embedded: the routed page's query params for the same view (Open full page); only the filters set. */
  readonly fullPageQuery = computed<Params>(() => {
    const f = this.filters();
    const cell = cellParams(f.cells);
    const query: Params = {
      name: f.name || null,
      code: f.code || null,
      eligibility: f.eligibility,
      exemptionStatus: f.exemptionStatus,
      batch: f.batch,
      cell: cell.length ? cell : null,
      sortBy: f.sortBy,
      sortOrder: f.sortBy && f.sortOrder === 'desc' ? 'desc' : null,
      page: f.page > 1 ? f.page : null,
    };
    return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== null));
  });

  private readonly request$ = new Subject<boolean>();
  private readonly textInput$ = new Subject<{ key: TextFilterKey; value: string }>();

  constructor() {
    // Embedded: each State the host passes in starts fresh. A State picked here comes back through this input too.
    // The first loads at once; a switch waits, and a newer pick (or going back to the shown one) cancels the wait.
    effect((onCleanup) => {
      const stateId = this.hostStateId();
      if (!stateId) return;
      untracked(() => {
        if (!this.stateId()) {
          this.showHostState(stateId);
          return;
        }
        if (stateId === this.stateId()) {
          this.switchingState.set(false);
          return;
        }
        this.switchingState.set(true);
        const timer = setTimeout(() => this.showHostState(stateId), HOST_STATE_SWITCH_DELAY_MS);
        onCleanup(() => clearTimeout(timer));
      });
    });

    // One request at a time: a newer one cancels an older one still in flight. `true` rebuilds the cached check.
    this.request$
      .pipe(
        tap(() => {
          this.loading.set(true);
          this.error.set(null);
        }),
        switchMap((refresh) => {
          const f = this.filters();
          const shown = this.dataFilters;
          return this.service
            .getUlbEligibility(this.stateId(), this.yearId, {
              name: f.name.trim() || undefined,
              code: f.code.trim() || undefined,
              eligibility: f.eligibility ?? undefined,
              exemptionStatus: f.exemptionStatus ?? undefined,
              batch: f.batch ?? undefined,
              letterStatus: f.letterStatus ?? undefined,
              cell: cellParams(f.cells),
              sortBy: f.sortBy ?? undefined,
              sortOrder: f.sortBy ? f.sortOrder : undefined,
              page: f.page,
              limit: ULB_ELIGIBILITY_PAGE_SIZE,
              refresh,
            })
            .pipe(
              map((data) => ({ data, f })),
              catchError((err: unknown) => {
                this.error.set(err instanceof HttpErrorResponse ? (err.error?.message ?? LOAD_ERROR) : LOAD_ERROR);
                // The rows on screen belong to other filters than the pills now show, so they go; a failed refresh
                // or retry of the same filters keeps them.
                if (!sameFilters(f, shown)) this.data.set(null);
                this.loading.set(false);
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ data, f }) => {
        this.data.set(data);
        this.dataFilters = f;
        this.loading.set(false);
      });

    // Each text box waits for a pause on its own. Compared with the applied filter, not the last value typed, so the
    // same word works again after a Reset.
    this.textInput$
      .pipe(
        groupBy(({ key }) => key),
        mergeMap((typed) =>
          typed.pipe(
            debounceTime(SEARCH_DEBOUNCE_MS),
            map(({ key, value }) => ({ key, value: value.trim() })),
            filter(({ key, value }) => value !== this.filters()[key]),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(({ key, value }) => this.setFilter(key, value));
  }

  /** The route is read here, not in the constructor: only now is it known whether a host passed the State in (on the
   *  host's route there is no `stateId`). */
  ngOnInit(): void {
    // Embedded, the host's URL may carry its own query params; none of them are this page's filters.
    if (this.embedded()) return;
    this.filters.set(readFilters(this.route.snapshot.queryParamMap));
    this.nameText.set(this.filters().name);
    this.codeText.set(this.filters().code);
    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([params, query]) => {
        // On a State change the router emits the new query params before the new State id; skip that mixed pair.
        if (params.get('stateId') !== this.route.snapshot.paramMap.get('stateId')) return;
        const stateId = params.get('stateId') ?? '';
        if (stateId !== this.stateId()) this.data.set(null);
        this.stateId.set(stateId);
        // The text boxes are not synced back from the URL: that would overwrite what the user is still typing.
        // They are set on load, and Reset and a State change clear them themselves.
        this.filters.set(readFilters(query));
        this.request$.next(false);
      });

    this.service
      .getStates(this.yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => this.fetchedStates.set(result.states),
        // The dropdown then shows only the current State, from the page data.
        error: () => this.fetchedStates.set([]),
      });
  }

  /** The ULB or Code filter box; applied after a pause in typing. */
  onTextFilter(key: TextFilterKey, value: string): void {
    (key === 'name' ? this.nameText : this.codeText).set(value);
    this.textInput$.next({ key, value });
  }

  /** Any filter change goes back to page 1. Empty values leave the URL. Leaving a bucket drops its status filter. */
  setFilter(key: FilterKey, value: string | number | null): void {
    this.applyQuery({
      [key]: value === '' ? null : value,
      ...(key === 'eligibility' && { exemptionStatus: null }),
      page: null,
    });
  }

  /** A condition column's filter: one of its cell texts, or '' for all. Back to page 1. */
  setCellFilter(key: string, value: string): void {
    const cells: Record<string, string> = { ...this.filters().cells };
    if (value) cells[key] = value;
    else delete cells[key];
    const cell = cellParams(cells);
    this.applyQuery({ cell: cell.length ? cell : null, page: null });
  }

  /** A header click: ascending, then descending, then back to the default order. Back to page 1. */
  sort(field: UlbEligibilitySortField): void {
    const { sortBy, sortOrder } = this.filters();
    const next = sortBy !== field ? 'asc' : sortOrder === 'asc' ? 'desc' : null;
    this.applyQuery({ sortBy: next ? field : null, sortOrder: next === 'desc' ? 'desc' : null, page: null });
  }

  /** `aria-sort` for a sortable header. */
  ariaSort(field: UlbEligibilitySortField): 'ascending' | 'descending' | 'none' {
    const { sortBy, sortOrder } = this.filters();
    return sortBy !== field ? 'none' : sortOrder === 'desc' ? 'descending' : 'ascending';
  }

  sortIcon(field: UlbEligibilitySortField): string {
    const sort = this.ariaSort(field);
    return sort === 'ascending'
      ? 'bi-arrow-up'
      : sort === 'descending'
        ? 'bi-arrow-down'
        : 'bi-arrow-down-up ue-sort__idle';
  }

  /** Every filter and the sort. Also drops `search` and `condition` an older link may still carry. */
  resetFilters(): void {
    this.clearTextFilters();
    this.applyQuery({
      name: null,
      code: null,
      search: null,
      eligibility: null,
      exemptionStatus: null,
      batch: null,
      letterStatus: null,
      condition: null,
      cell: null,
      sortBy: null,
      sortOrder: null,
      page: null,
    });
  }

  /**
   * As the State's claim letter shows it: "Exemption under review" while any request is with MoHUA, "Exempted" once
   * approved. A returned request exempts nothing, so its ULB stays Ineligible. "Newly Formed ULB" when the ULB relies
   * only on a new ULB's automatic exemption.
   */
  eligibilityBadge(row: UlbEligibilityRow): EligibilityBadge {
    if (!row.eligible) return 'INELIGIBLE';
    if (row.exemptionStatuses.includes(EXEMPTION_UNDER_REVIEW)) return 'UNDER_REVIEW';
    if (row.exemptionStatuses.includes(EXEMPTION_APPROVED)) return 'EXEMPTED';
    return row.exemptionStatuses.includes(ULB_ELIGIBILITY_AUTO_EXEMPT_STATUS) ? 'AUTO_EXEMPTED' : 'ELIGIBLE';
  }

  /** "Exemption requested", "Exemption approved, returned" (a ULB can have requests for more than one form),
   *  "Newly Formed ULB", or both: "Exemption requested; Newly Formed ULB". */
  exemptionText(row: UlbEligibilityRow): string | null {
    const requests = this.exemptionStatuses
      .filter((s) => s.status !== ULB_ELIGIBILITY_AUTO_EXEMPT_STATUS && row.exemptionStatuses.includes(s.status))
      .map((s) => s.label.toLowerCase());
    const parts = requests.length ? [`Exemption ${requests.join(', ')}`] : [];
    if (row.exemptionStatuses.includes(ULB_ELIGIBILITY_AUTO_EXEMPT_STATUS)) parts.push(BADGE_LABELS.AUTO_EXEMPTED);
    return parts.join('; ') || null;
  }

  goToPage(page: number): void {
    this.applyQuery({ page: page > 1 ? page : null });
  }

  refresh(): void {
    this.request$.next(true);
  }

  retry(): void {
    this.request$.next(false);
  }

  /** A new State starts with no filters, and replaces this history entry so Back still leaves the page. Embedded, the
   *  host owns the State: it selects it and passes it back in. That is compared with the host's pick, not the State
   *  shown: during a switch's wait, picking the shown State again must still reach the host to cancel the switch. */
  changeState(stateId: string): void {
    if (this.embedded()) {
      if (stateId !== this.hostStateId()) this.stateChange.emit(stateId);
      return;
    }
    if (stateId === this.stateId()) return;
    this.clearTextFilters();
    void this.router.navigate(['claims-submission', stateId, 'ulb-eligibility'], {
      relativeTo: this.mohuaRoute,
      replaceUrl: true,
    });
  }

  /** Empties both boxes and replaces any text still waiting on the debounce. */
  private clearTextFilters(): void {
    for (const key of ['name', 'code'] as const) {
      (key === 'name' ? this.nameText : this.codeText).set('');
      this.textInput$.next({ key, value: '' });
    }
  }

  /** Passed to the ULB page: its Back link here, filters included, once a refresh has lost the way back. Embedded, there
   *  is no such URL (the filters aren't in it), so that link leads to the State page. */
  currentUrl(): string | null {
    return this.embedded() ? null : this.router.url;
  }

  amount(value: number | null): string {
    return this.amounts.format(value, AMOUNT_UNIT);
  }

  exactAmount(value: number | null): string {
    return this.amounts.formatExact(value);
  }

  /** An amount column (14th FC unspent) follows the page's units, like Tied and Untied; 0 reads "Nil". */
  conditionText(row: UlbEligibilityRow, index: number): string {
    const value = row.amounts?.[index] ?? null;
    if (value === null) return row.cells[index];
    const figure = value > 0 ? this.amount(value) : 'Nil';
    return row.cells[index] ? `${figure} (${row.cells[index]})` : figure;
  }

  /** The letter's status as MoHUA's claims pages word it. */
  batchStatusLabel(batch: UlbEligibilityBatch): string {
    return claimStatusLabel(batch.status, batch.statusLabel);
  }

  batchStatusIcon(batch: UlbEligibilityBatch): string {
    return batch.status === DRAFT_STATUS
      ? DRAFT_ICON
      : (STATUS_ICON[claimStatusBadgeClass(batch.status)] ?? DRAFT_ICON);
  }

  /** Why a ULB is ineligible, for the badge's tooltip. */
  failedText(row: UlbEligibilityRow): string {
    if (row.eligible) return '';
    const labels = this.conditionLabels();
    return `Not met: ${row.failedConditions.map((key) => labels.get(key) ?? key).join(', ')}`;
  }

  isFailedCell(row: UlbEligibilityRow, columnKey: string): boolean {
    return row.failedConditions.includes(columnKey);
  }

  /** An Elected Body term ending soon (not ended: that cell is already failed). */
  isTermSoonCell(row: UlbEligibilityRow, index: number): boolean {
    return row.flags?.[index] === 'FLAGGED';
  }

  /** The term detail for a flagged cell, else the exact amount for an amount column. */
  cellTooltip(row: UlbEligibilityRow, index: number): string {
    const detail = row.details?.[index];
    if (detail) return detail;
    const amount = row.amounts?.[index] ?? null;
    return amount ? this.exactAmount(amount) : '';
  }

  hasNoAllocation(row: UlbEligibilityRow): boolean {
    return row.failedConditions.includes(ULB_ELIGIBILITY_NO_ALLOCATION);
  }

  /** Routed: into the URL, which reloads through the route. Embedded: kept here, since the host's URL is not ours. */
  private applyQuery(queryParams: Record<string, string | number | string[] | null>): void {
    if (!this.embedded()) {
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams,
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
      return;
    }
    // Merged as the router would: a null drops the key, values are strings as in a URL, and a list stays a list
    // (repeated params).
    const merged: Params = { ...this.localQuery, ...queryParams };
    this.localQuery = Object.fromEntries(
      Object.entries(merged)
        .filter(([, value]) => value !== null)
        .map(([key, value]) => [key, Array.isArray(value) ? value.map(String) : String(value)]),
    );
    this.filters.set(readFilters(convertToParamMap(this.localQuery)));
    this.request$.next(false);
  }

  private showHostState(stateId: string): void {
    this.switchingState.set(false);
    if (stateId === this.stateId()) return;
    const place = this.place?.stateId === stateId ? this.place : null;
    this.place = null;
    this.data.set(null);
    this.localQuery = place?.query ?? {};
    this.filters.set(readFilters(convertToParamMap(this.localQuery)));
    if (place) {
      this.nameText.set(this.filters().name);
      this.codeText.set(this.filters().code);
    } else {
      this.clearTextFilters();
    }
    this.stateId.set(stateId);
    this.request$.next(false);
  }
}
