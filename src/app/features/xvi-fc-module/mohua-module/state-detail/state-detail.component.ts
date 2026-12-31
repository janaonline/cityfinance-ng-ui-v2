import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { saveAs } from 'file-saver';
import {
  EMPTY,
  Subject,
  Subscription,
  catchError,
  debounceTime,
  distinctUntilChanged,
  finalize,
  switchMap,
  tap,
} from 'rxjs';
import { AuthPermissionService } from '../../../../core/auth/auth-permission.service';
import {
  CLAIM_LETTER_APPROVED_STATUSES,
  CLAIM_LETTER_RETURNED_STATUSES,
  CLAIM_LETTER_VERIFIED_STATUS,
  StateClaimLetters,
  claimStatusBadgeClass,
  claimStatusLabel,
  formatReceivedOn,
  formatRupeesInCrore,
} from '../claims-submission/claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission/claims-submission.service';
import { UlbEligibilityComponent } from '../claims-submission/ulb-eligibility/ulb-eligibility.component';
import { BackButtonComponent } from '../../shared/back-navigation/back-button.component';
import { rememberPlace } from '../../shared/back-navigation/back-navigation.service';
import { XVIFC_LS_KEYS } from '../../shared/years-selection/years-selection.component';
import { formatCrore, StateStatus } from '../overview/overview.models';
import { MohuaPageLoaderComponent } from '../page-loader/page-loader.component';
import { findRouteParam } from '../route-params.util';
import { MohuaStateDetailService } from './mohua-state-detail.service';
import { MohuaStateUlbsService } from './mohua-state-ulbs.service';
import { StateDetailData, StateUlbRow, UlbSortField } from './state-detail.models';
import { CountUpDirective, RevealDirective } from './state-detail.directives';
import { CONDITION_ICON, CONDITION_VIEW_ROUTE, IconMotion, StatItem, Tone } from './state-detail.types';
import { downloadStateReport, stateReportFileName } from './state-report-pdf';

const PAGE_SIZE = 15;
const ULB_COLUMNS = [
  'name',
  'census',
  'allocation',
  'unspent',
  'electedBody',
  'audited',
  'unaudited',
  'pfms',
  'slb',
  'dur',
];
const SEARCH_DEBOUNCE_MS = 300;
/** Query param holding the ULB section's view; only `progress` is written, the default needs none. */
const ULB_VIEW_PARAM = 'ulbView';
const LOAD_ERROR = 'Could not load this state. Please try again.';
const ULBS_ERROR = 'Could not load the ULBs. Please try again.';
const EXPORT_ERROR = 'Could not download the ULB-wise progress. Please try again.';
const REPORT_ERROR = 'Could not prepare the State report. Please try again.';
const COMING_SOON = 'Coming soon';
const UNDER_SO_REVIEW = 15;
/** How many claim letters the State page shows; the rest are on Claims & Submissions. */
const CLAIM_LETTERS_SHOWN = 4;

const STAGE_LABEL: Record<StateStatus, string> = {
  review: 'Under Review by MoHUA',
  progress: 'In Progress',
  notStarted: 'Not Started',
};

const STAGE_TONE: Record<StateStatus, Tone> = { review: 'orange', progress: 'teal', notStarted: 'grey' };

const ULB_FORM_ICON: Record<string, string> = {
  AUDITED: 'bi-file-earmark-text',
  UNAUDITED: 'bi-clipboard-check',
  PFMS: 'bi-bank',
  SLB: 'bi-speedometer2',
  DUR: 'bi-file-earmark-bar-graph',
};

interface UlbProgressPlace {
  search: string;
  page: number;
  sortActive: UlbSortField;
  sortDirection: 'asc' | 'desc';
}

@Component({
  selector: 'app-mohua-state-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BackButtonComponent,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    MohuaPageLoaderComponent,
    RouterLink,
    RevealDirective,
    CountUpDirective,
    UlbEligibilityComponent,
  ],
  templateUrl: './state-detail.component.html',
  styleUrl: './state-detail.component.scss',
})
export class StateDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly service = inject(MohuaStateDetailService);
  private readonly ulbsService = inject(MohuaStateUlbsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly snackBar = inject(MatSnackBar);
  private readonly claimsService = inject(ClaimsSubmissionService);

  /** MoHUA and PMU have the Claims & Submissions pages (PMU read-only); DoE sees the claim figures without links. */
  private readonly permissions = inject(AuthPermissionService);
  readonly canOpenClaims = this.permissions.isMohuaUser() || this.permissions.isPmuUser();
  readonly claimLettersShown = CLAIM_LETTERS_SHOWN;
  readonly formatRupees = formatRupeesInCrore;
  readonly formatDate = formatReceivedOn;
  readonly badgeClass = claimStatusBadgeClass;
  readonly statusLabel = claimStatusLabel;
  /** The State's claim letters, newest first; null until loaded, or if they fail, when the claim spots say "Coming soon". */
  readonly claims = signal<StateClaimLetters | null>(null);
  private claimsRequest?: Subscription;

  /** Parent (MoHUA module) route — links are built from it, so they never depend on how many URL segments this route has. */
  readonly mohuaRoute = this.route.parent;

  readonly data = signal<StateDetailData | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly stateName = computed(() => this.data()?.state.name ?? '');
  readonly stageLabel = computed(() => STAGE_LABEL[this.data()?.state.status ?? 'notStarted']);
  readonly stageTone = computed(() => STAGE_TONE[this.data()?.state.status ?? 'notStarted']);

  /** Claim cards add up the State's claim letters by stage; Recommended to DoE is the State's signed OMs. */
  readonly stats = computed<StatItem[]>(() => {
    const data = this.data();
    if (!data) return [];
    const soon = (label: string, icon: string, tone: Tone, motion: IconMotion): StatItem => ({
      value: COMING_SOON,
      label,
      note: '',
      icon,
      tone,
      motion,
    });
    const letters = this.claims()?.claimLetters;
    const claimStat = (
      label: string,
      statuses: readonly number[],
      icon: string,
      tone: Tone,
      motion: IconMotion,
    ): StatItem => {
      if (!letters) return soon(label, icon, tone, motion);
      const matching = letters.filter((l) => statuses.includes(l.status));
      const ulbs = matching.reduce((sum, l) => sum + l.ulbCount, 0);
      return {
        value: formatRupeesInCrore(matching.reduce((sum, l) => sum + l.amount, 0)),
        label,
        note: matching.length
          ? `${matching.length} ${matching.length === 1 ? 'letter' : 'letters'} · ${ulbs} ${ulbs === 1 ? 'ULB' : 'ULBs'}`
          : 'No letters',
        icon,
        tone,
        motion,
      };
    };
    return [
      {
        value: formatCrore(data.allocation),
        label: 'Annual Allocation',
        note: '',
        icon: 'bi-bank',
        tone: 'teal',
        motion: 'grow',
      },
      {
        value: formatCrore(null),
        label: 'Eligible Amount',
        note: '',
        icon: 'bi-check-circle',
        tone: 'teal',
        motion: 'pop',
      },
      claimStat('Under Review by MoHUA', [UNDER_SO_REVIEW], 'bi-hourglass-split', 'orange', 'flip'),
      claimStat('Returned by MoHUA', CLAIM_LETTER_RETURNED_STATUSES, 'bi-arrow-return-left', 'bad', 'back'),
      claimStat(
        'Approved by MoHUA',
        [CLAIM_LETTER_VERIFIED_STATUS, ...CLAIM_LETTER_APPROVED_STATUSES],
        'bi-shield-check',
        'good',
        'pop',
      ),
      this.recommendedStat(),
    ];
  });

  /** The State's signed OMs; a generated OM doesn't count. Never "Coming soon": "--" (as Eligible Amount) until loaded. */
  private recommendedStat(): StatItem {
    const r = this.claims()?.recommendedToDoe;
    return {
      value: r ? formatRupeesInCrore(r.amount) : formatCrore(null),
      label: 'Recommended to DoE',
      note: !r
        ? ''
        : r.oms
          ? `${r.oms} ${r.oms === 1 ? 'OM' : 'OMs'} · ${r.ulbs} ${r.ulbs === 1 ? 'ULB' : 'ULBs'}`
          : 'No signed OM yet',
      icon: 'bi-send',
      tone: 'good',
      motion: 'fly',
    };
  }

  /** Each condition form with its icon and, when MoHUA may open it, the link to its read-only screen. */
  readonly conditions = computed(() => {
    const data = this.data();
    if (!data) return [];
    return data.forms.map((form) => ({
      ...form,
      icon: CONDITION_ICON[form.key] ?? 'bi-file-earmark',
      viewLink:
        form.canView && CONDITION_VIEW_ROUTE[form.key]
          ? ['review-state-submissions', data.state.id, ...CONDITION_VIEW_ROUTE[form.key]]
          : null,
    }));
  });

  readonly ulbForms = computed(() => {
    const forms = this.data()?.ulbForms;
    if (!forms) return [];
    return forms.items.map((form) => ({
      ...form,
      icon: ULB_FORM_ICON[form.key] ?? 'bi-file-earmark',
      percent: forms.totalUlbs ? Math.round((form.completed / forms.totalUlbs) * 100) : 0,
    }));
  });

  // ── ULB section: Claim Eligibility (MoHUA and PMU, the default) or ULB-wise Progress ─────────────────────────────
  /** DoE has no claims pages, so it gets ULB-wise Progress only, with no toggle. `?ulbView=progress` (set by the
   *  toggle) reopens Progress, so Back from a ULB lands where the user left. */
  readonly ulbView = signal<'eligibility' | 'progress'>(
    !this.canOpenClaims || this.route.snapshot.queryParamMap.get(ULB_VIEW_PARAM) === 'progress'
      ? 'progress'
      : 'eligibility',
  );
  /** ULB-wise Progress loads the first time it is shown, not on arrival, since Claim Eligibility is the default. */
  private ulbsRequested = false;

  // ── ULB-wise progress (server-side search, sort and pages) ───────────────────
  readonly ulbs = signal<StateUlbRow[]>([]);
  readonly ulbTotal = signal(0);
  readonly ulbsLoading = signal(true);
  readonly ulbsError = signal<string | null>(null);
  readonly exporting = signal(false);
  readonly preparingReport = signal(false);

  /** ULB-wise Progress as the user left it, when they come back. */
  private readonly place: UlbProgressPlace | null = rememberPlace<UlbProgressPlace>('state-detail', {
    name: () => this.stateName(),
    save: () => ({
      search: this.searchTerm(),
      page: this.page(),
      sortActive: this.sortActive(),
      sortDirection: this.sortDirection(),
    }),
  });
  readonly searchTerm = signal(this.place?.search ?? '');
  readonly page = signal(this.place?.page ?? 1);
  readonly sortActive = signal<UlbSortField>(this.place?.sortActive ?? 'ulbName');
  readonly sortDirection = signal<'asc' | 'desc'>(this.place?.sortDirection ?? 'asc');

  readonly pageSize = PAGE_SIZE;
  readonly ulbColumns = ULB_COLUMNS;
  /** The five form columns of the ULB table; `def` is also the key of the row's `forms`. */
  readonly formColumns: { def: 'audited' | 'unaudited' | 'pfms' | 'slb' | 'dur'; label: string }[] = [
    { def: 'audited', label: 'Audited' },
    { def: 'unaudited', label: 'Provisional' },
    { def: 'pfms', label: 'PFMS' },
    { def: 'slb', label: 'SLB' },
    { def: 'dur', label: 'DUR' },
  ];

  /** Every change to search, sort or page asks the API again; switchMap drops a request a newer one overtakes. */
  private readonly ulbRequest$ = new Subject<void>();
  private readonly searchInput$ = new Subject<string>();
  private ulbIds: { stateId: string; yearId: string } | null = null;

  readonly formatCrore = formatCrore;

  constructor() {
    this.ulbIds = this.resolveIds();

    this.ulbRequest$
      .pipe(
        tap(() => {
          this.ulbsLoading.set(true);
          this.ulbsError.set(null);
        }),
        switchMap(() =>
          this.ulbsService
            .getUlbs(this.ulbIds!.stateId, this.ulbIds!.yearId, {
              page: this.page(),
              limit: PAGE_SIZE,
              search: this.searchTerm(),
              sortBy: this.sortActive(),
              sortDir: this.sortDirection(),
            })
            .pipe(
              catchError((err: unknown) => {
                this.ulbsError.set(err instanceof HttpErrorResponse ? (err.error?.message ?? ULBS_ERROR) : ULBS_ERROR);
                this.ulbsLoading.set(false);
                return EMPTY;
              }),
            ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        this.ulbs.set(result.items);
        this.ulbTotal.set(result.pagination.total);
        this.page.set(result.pagination.page);
        this.ulbsLoading.set(false);
      });

    this.searchInput$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => {
        this.searchTerm.set(term);
        this.page.set(1);
        this.ulbRequest$.next();
      });

    this.load();
    this.loadUlbsOnShow();
  }

  /** The toggle. The view goes in the URL, replacing the entry, so Back returns to it. */
  selectUlbView(view: 'eligibility' | 'progress'): void {
    this.ulbView.set(view);
    this.loadUlbsOnShow();
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { [ULB_VIEW_PARAM]: view === 'progress' ? view : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** ULB-wise Progress loads its first page the first time it shows. */
  private loadUlbsOnShow(): void {
    if (this.ulbView() !== 'progress' || this.ulbsRequested) return;
    this.ulbsRequested = true;
    this.loadUlbs();
  }

  load(): void {
    const ids = this.ulbIds;
    if (!ids) {
      this.loading.set(false);
      this.error.set('Select a financial year to view this state.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    // A retry cancels the earlier claims request and clears its figures, so neither shows while the new one loads.
    this.claimsRequest?.unsubscribe();
    this.claims.set(null);
    this.claimsRequest = this.claimsService
      .getStateClaimLetters(ids.stateId, ids.yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (claims) => this.claims.set(claims), error: () => this.claims.set(null) });
    this.service
      .getDetail(ids.stateId, ids.yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.data.set(data);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(err instanceof HttpErrorResponse ? (err.error?.message ?? LOAD_ERROR) : LOAD_ERROR);
          this.loading.set(false);
        },
      });
  }

  loadUlbs(): void {
    if (this.ulbIds) this.ulbRequest$.next();
    else {
      this.ulbsLoading.set(false);
      this.ulbsError.set('Select a financial year to view this state.');
    }
  }

  onSearch(event: Event): void {
    this.searchInput$.next((event.target as HTMLInputElement).value);
  }

  /** Downloads the table (the current search and sort, every page) as an Excel file. */
  exportUlbs(): void {
    const ids = this.ulbIds;
    if (!ids || this.exporting()) return;

    this.exporting.set(true);
    this.ulbsService
      .exportUlbs(ids.stateId, ids.yearId, {
        search: this.searchTerm(),
        sortBy: this.sortActive(),
        sortDir: this.sortDirection(),
      })
      .pipe(
        finalize(() => this.exporting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: ({ blob, fileName }) =>
          saveAs(blob, fileName ?? `${this.data()?.state.name ?? 'state'}-ulb-progress.xlsx`),
        error: () => this.snackBar.open(EXPORT_ERROR, 'Dismiss', { duration: 4000 }),
      });
  }

  /**
   * Downloads the State report card as a PDF: everything on this page, with every ULB (not one page of them, and not
   * the table's search). Built in the browser from the page's own figures.
   */
  downloadReport(): void {
    const ids = this.ulbIds;
    const data = this.data();
    if (!ids || !data || this.preparingReport()) return;

    this.preparingReport.set(true);
    this.ulbsService
      .getAllUlbs(ids.stateId, ids.yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (ulbs) => {
          const generatedAt = new Date();
          downloadStateReport(
            {
              stateName: data.state.name,
              yearLabel: data.year.label,
              stageLabel: this.stageLabel(),
              stageTone: this.stageTone(),
              allocation: data.allocation,
              stats: this.stats(),
              conditions: this.conditions(),
              claimLetters: this.claims()?.claimLetters ?? null,
              ulbForms: this.ulbForms(),
              totalUlbs: data.ulbForms.totalUlbs,
              ulbs,
              generatedAt,
            },
            stateReportFileName(data.state.name, data.year.label, generatedAt),
          )
            .catch(() => this.snackBar.open(REPORT_ERROR, 'Dismiss', { duration: 4000 }))
            .finally(() => this.preparingReport.set(false));
        },
        error: () => {
          this.preparingReport.set(false);
          this.snackBar.open(REPORT_ERROR, 'Dismiss', { duration: 4000 });
        },
      });
  }

  /** Clearing a sort (third click) falls back to the default: ULB name ascending. */
  onSort(sort: Sort): void {
    const active: UlbSortField = sort.active === 'allocation' && sort.direction ? 'allocation' : 'ulbName';
    this.sortActive.set(active);
    this.sortDirection.set(sort.direction === 'desc' ? 'desc' : 'asc');
    this.page.set(1);
    this.ulbRequest$.next();
  }

  onPage(event: PageEvent): void {
    this.page.set(event.pageIndex + 1);
    this.ulbRequest$.next();
  }

  private resolveIds(): { stateId: string; yearId: string } | null {
    const stateId = findRouteParam(this.route.snapshot, 'stateId');
    const yearId = findRouteParam(this.route.snapshot, 'yearId') || this.readStoredYearId();
    return stateId && yearId ? { stateId, yearId } : null;
  }

  private readStoredYearId(): string {
    try {
      return localStorage.getItem(XVIFC_LS_KEYS.selectedYearId) ?? '';
    } catch {
      return '';
    }
  }
}
