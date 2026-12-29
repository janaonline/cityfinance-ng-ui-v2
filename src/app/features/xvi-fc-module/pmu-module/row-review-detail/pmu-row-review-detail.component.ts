import { formatDate } from '@angular/common';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { MatDialog } from '@angular/material/dialog';
import { FormControl, FormGroup } from '@angular/forms';
import { Subject, Subscription, filter } from 'rxjs';
import { DynamicFormComponent } from '../../../../shared/dynamic-form/dynamic-form.component';
import { DynamicFormService } from '../../../../shared/dynamic-form/dynamic-form.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { ReviewAcknowledgmentComponent, ReviewRejectEvent } from '../../shared/review-acknowledgment/review-acknowledgment.component';
import { XvifcBreadcrumbComponent, XvifcBreadcrumbLink } from '../../shared/breadcrumb/breadcrumb.component';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { MatSortModule, Sort } from '@angular/material/sort';
import { themedDialogConfig } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { LoaderComponent } from '../../../../shared/components/loader/loader.component';
import { PreLoaderComponent } from '../../../../shared/components/pre-loader/pre-loader.component';
import { AmountDisplayToggleComponent } from '../../../../shared/components/amount-display-toggle/amount-display-toggle.component';
import { TruncatedTextComponent } from '../../../../shared/components/truncated-text/truncated-text.component';
import { EulbStatusSummaryComponent } from '../../state-module/elected-body-status/components/status-summary/eulb-status-summary.component';
import { AmountDisplayModeService } from '../../../../core/services/amount-display-mode.service';
import {
  ConditionalFieldConfig,
  DependencyIndex,
  DynamicFormVisibilityService,
} from '../../dynamic-form-visibility.service';
import {
  PmuReviewFormId,
  hasEligibilityColumn,
  hasElectedBodyColumns,
  pmuFormOption,
  pmuStatusBadgeClass,
  pmuStatusLabel,
} from '../pmu-review.config';
import { PmuFormReviewData, PmuRow, PmuRowSortField, PmuRowsExpiry } from '../pmu-review.models';
import { TermExpiryCutoffComponent } from '../../shared/term-expiry/term-expiry-cutoff.component';
import { TermExpiryHintComponent } from '../../shared/term-expiry/term-expiry-hint.component';
import {
  TermExpiryReturnDialogComponent,
  TermExpiryReturnDialogData,
} from '../../shared/term-expiry/term-expiry-return-dialog.component';
import { defaultTermReturnRemark, formatTermDay } from '../../shared/term-expiry/term-expiry.models';
import {
  EMPTY_PMU_ROWS_FILTER,
  PmuRowsFilter,
  PmuRowsFilterBarComponent,
  PmuRowsFilterValue,
} from '../rows-toolbar/pmu-rows-filter-bar.component';
import { PmuRowsPagerComponent } from '../rows-toolbar/pmu-rows-pager.component';
import { PmuRowReviewService } from '../pmu-row-review.service';
import {
  buildPmuUndoConfirm,
  extractApiErrorResponse,
  extractFormLevelErrorMessage,
  isLongSnackbarMessage,
} from '../pmu-review.utils';
import { FORM_STATUS } from '../../common/constants/form-status.constants';

/** One UI page == one backend page — matches the backend's own max page size, same "fixed limit
 *  const" style as `request-exemption-list.component.ts`, not a page-size selector. */
const ROWS_PAGE_SIZE = 25;

/** A row's own `rowStatus` is a different domain than a form's `currentFormStatus` (never
 *  NOT_STARTED/IN_PROGRESS, but can be `null` for a never-touched/pre-PMU row, or `ACTION_REQUIRED`
 *  — neither of which a form-level status grouping handles; reusing one here silently
 *  collapsed both into "Approved", which was the bug. This is deliberately its own exhaustive
 *  mapping, not a form-level reuse — mirrors the bucket names the backend's own
 *  `getRowSummary`/`EulbPmuRowSummary` already established (`active`/`updatePending`/`rejected`/
 *  `needsUpdate`, plus the implicit "uncounted" null case). */
type RowStatusBucket = 'Pending Review' | 'Approved' | 'Returned' | 'Needs Update' | 'Not Submitted';

function rowStatusBucket(rowStatus: number | null): RowStatusBucket {
  switch (rowStatus) {
    case FORM_STATUS.UNDER_REVIEW_BY_PMU:
      return 'Pending Review';
    case FORM_STATUS.UNDER_REVIEW_BY_SO:
    case FORM_STATUS.UNDER_REVIEW_BY_MOHUA:
    case FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA:
      return 'Approved';
    case FORM_STATUS.RETURNED_BY_PMU:
    case FORM_STATUS.RETURNED_BY_SO:
    case FORM_STATUS.RETURNED_BY_MOHUA:
      return 'Returned';
    case FORM_STATUS.ACTION_REQUIRED:
      return 'Needs Update';
    default:
      // null (never submitted for PMU row review, or stale pre-PMU data) or any unexpected value —
      // never silently shown as "Approved".
      return 'Not Submitted';
  }
}

/** The Review status filter: codes per bucket, as the API's `rowStatus` list. */
const ROW_STATUS_FILTER = {
  key: 'rowStatus',
  label: 'Review Status',
  options: [
    { value: String(FORM_STATUS.UNDER_REVIEW_BY_PMU), label: 'Pending Review' },
    {
      value: [FORM_STATUS.UNDER_REVIEW_BY_SO, FORM_STATUS.UNDER_REVIEW_BY_MOHUA, FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA].join(','),
      label: 'Approved',
    },
    {
      value: [FORM_STATUS.RETURNED_BY_PMU, FORM_STATUS.RETURNED_BY_SO, FORM_STATUS.RETURNED_BY_MOHUA].join(','),
      label: 'Returned',
    },
  ],
};

const ROW_STATUS_BADGE_CLASS: Record<RowStatusBucket, string> = {
  'Pending Review': 'bg-warning-subtle text-warning-emphasis',
  Approved: 'bg-success-subtle text-success-emphasis',
  Returned: 'bg-danger-subtle text-danger-emphasis',
  'Needs Update': 'bg-warning-subtle text-warning-emphasis',
  'Not Submitted': 'bg-secondary-subtle text-secondary-emphasis',
};

/**
 * One generic row-level PMU review detail, serving Elected Body Status / FC Unspent Declaration —
 * read-only form-level fields (same mechanism as the form-level detail) plus a per-ULB row table
 * (read-only; the decision is made on the whole form). Only `route.data.form` differs per form, never this component's
 * own code (Component-reuse architecture, Option C).
 */
@Component({
  selector: 'app-pmu-row-review-detail',
  standalone: true,
  imports: [
    DynamicFormComponent,
    ReviewAcknowledgmentComponent,
    XvifcBreadcrumbComponent,
    MatSortModule,
    LoaderComponent,
    PreLoaderComponent,
    AmountDisplayToggleComponent,
    TruncatedTextComponent,
    EulbStatusSummaryComponent,
    PmuRowsFilterBarComponent,
    PmuRowsPagerComponent,
    TermExpiryCutoffComponent,
    TermExpiryHintComponent,
  ],
  templateUrl: './pmu-row-review-detail.component.html',
  styleUrl: './pmu-row-review-detail.component.scss',
})
export class PmuRowReviewDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly dynamicFormService = inject(DynamicFormService);
  private readonly moduleService = inject(XvifcModuleService);
  private readonly reviewService = inject(PmuRowReviewService);
  private readonly utilityService = inject(UtilityService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly visibilityService = inject(DynamicFormVisibilityService);
  private readonly amountDisplay = inject(AmountDisplayModeService);
  private readonly dialog = inject(MatDialog);
  /** Must be resolved in this field-initializer injection context — see themedDialogConfig's own doc. */
  private readonly dialogConfig = themedDialogConfig();
  /** Emitted right before each `bindVisibility()` rebuild — see the form-level detail component's
   *  own doc comment for why this is needed across reloads. */
  private readonly formSubscriptionsTeardown$ = new Subject<void>();
  private dependencyIndex: DependencyIndex<ConditionalFieldConfig> = new Map();

  private readonly form = this.route.snapshot.data['form'] as PmuReviewFormId;
  /** Set by the MoHUA routes: the same screen, read-only (MoHUA views these forms, it never approves or returns them). */
  readonly viewOnly = this.route.snapshot.data['viewOnly'] === true;
  private readonly stateId = this.route.snapshot.paramMap.get('stateId') ?? '';
  readonly installment = this.route.snapshot.paramMap.get('installment');

  readonly formOption = pmuFormOption(this.form);
  readonly showEligibility = hasEligibilityColumn(this.form);
  /** Gates the 3 money columns (Allocation/Unspent/Previous Balance) — same FC-Unspent-only
   *  condition as `showEligibility` today, kept as its own named flag since the two are
   *  conceptually distinct (eligibility vs. money), not because the underlying check differs. */
  readonly showMoneyColumns = this.showEligibility;
  /** The 16th FC Allocation column only has data for Devolution-linked design years; for independent
   *  (14th FC) years the backend stores no allocation, so the column is left out. */
  readonly showAllocationColumn = computed(
    () => this.showMoneyColumns && this.rows().some((r) => r.allocationAmount != null),
  );
  /** Gates the 4 Elected-Body-only columns (Status, the 2 dates, Remarks). */
  readonly showElectedBodyColumns = hasElectedBodyColumns(this.form);
  /** Loading/empty-state row's `colspan` — ULB Name + Census Code + Status, plus the
   *  3 money columns and/or the Eligibility column and/or the 5 Elected Body columns when shown. */
  readonly colSpan = computed(
    () =>
      3 +
      (this.showMoneyColumns ? 2 : 0) +
      (this.showAllocationColumn() ? 1 : 0) +
      (this.showEligibility ? 1 : 0) +
      (this.showElectedBodyColumns ? 5 : 0),
  );

  readonly formatAmount = (value: number | null | undefined) => this.amountDisplay.format(value, 'inr');
  readonly formatAmountExact = (value: number | null | undefined) => this.amountDisplay.formatExact(value);
  readonly unitSuffix = () => this.amountDisplay.unitSuffix('inr');

  /** Mirrors the State-side `eulb-editable-field-cell.component.ts`'s own `formatDateValue` for
   *  display consistency with the form these rows originate from. */
  formatRowDate(value: string | null | undefined): string {
    if (!value) return '-';
    try {
      return formatDate(value, 'dd MMM yyyy', 'en-IN', '+0530');
    } catch {
      return '-';
    }
  }

  readonly breadcrumbLinks = computed<XvifcBreadcrumbLink[]>(() => {
    const yearId = this.moduleService.yearId();
    if (this.viewOnly) {
      return [
        { label: 'All States', routerLink: ['/xvifc', yearId, 'overview'] },
        { label: this.stateName(), routerLink: ['/xvifc', yearId, 'review-state-submissions', this.stateId] },
        { label: this.formOption.label },
      ];
    }
    return [
      {
        label: 'Review State Submissions',
        routerLink: ['/xvifc', yearId, 'review-state-submissions'],
        queryParams: { ...this.route.snapshot.queryParams, form: this.form },
      },
      { label: this.formOption.label },
    ];
  });

  readonly review = signal<PmuFormReviewData | null>(null);
  readonly stateName = computed(() => this.review()?.stateName ?? 'Selected State');
  readonly isLoading = signal(true);
  readonly loadError = signal<string | null>(null);
  readonly isApproving = signal(false);
  readonly isRejecting = signal(false);
  readonly isUndoing = signal(false);
  /** Set when a mutating action (approve/reject, row-level or form-level) fails — distinct from
   *  `loadError`, which blocks the whole page on the initial GET and would hide the very rows/
   *  buttons the user needs to retry or fix. Cleared at the start of the next attempt. */
  readonly mutationError = signal<string | null>(null);

  /** Writable (not `computed`) — see the form-level detail component's own doc comment for why
   *  `bindVisibility()` requires this. */
  readonly fields = signal<ConditionalFieldConfig[]>([]);
  /** Rebuilt whenever `review` loads/reloads — see the form-level detail component's own doc
   *  comment for why this can't just be built once from the initial (empty) `fields()`. */
  readonly formGroup = signal<FormGroup>(this.dynamicFormService.toFormGroup([]));
  /** The only array templates should ever iterate — see the form-level detail component's own
   *  doc comment. */
  readonly visibleFields = computed(() => this.visibilityService.getVisibleFields(this.fields()));

  readonly statusLabel = computed(() => pmuStatusLabel(this.review()?.currentFormStatus ?? 0));
  readonly statusBadgeClass = computed(() => pmuStatusBadgeClass(this.review()?.currentFormStatus ?? 0));
  /** Only shown while the form is currently Returned — see the form-level detail component's own
   *  doc comment for why a plain truthy check on `rejectionRemarks` isn't enough. */
  readonly rejectionRemarks = computed(() =>
    this.review()?.currentFormStatus === FORM_STATUS.RETURNED_BY_PMU ? (this.review()?.rejectionRemarks ?? null) : null,
  );

  readonly canApprove = computed(() => this.review()?.permissions.canApproveForm ?? false);
  readonly canReject = computed(() => this.review()?.permissions.canRejectForm ?? false);
  readonly canUndo = computed(() => !this.viewOnly && (this.review()?.permissions.canUndo ?? false));
  readonly undoLabel = computed(() =>
    this.review()?.currentFormStatus === FORM_STATUS.RETURNED_BY_PMU ? 'Undo return' : 'Undo approval',
  );
  readonly isBusy = computed(
    () => this.isApproving() || this.isRejecting() || this.isUndoing() || this.isReturningFlagged(),
  );

  // ─── Rows ────────────────────────────────────────────────────────────────

  /** Only ever holds the current server page (≤`limit`) — not the whole dataset. A state's ULB
   *  count can run into the hundreds, so "fetch everything, paginate client-side" (this
   *  component's old behavior) doesn't scale; see `common/services/CLAUDE.md`'s pagination note
   *  on the backend for the matching server-side change. */
  readonly rows = signal<PmuRow[]>([]);
  readonly isLoadingRows = signal(false);
  /** The last rows load failed: the table says so instead of showing the previous rows. */
  readonly rowsError = signal(false);
  /** The page the last load asked for; `page()` only moves on success, so "Try again" uses this. */
  private requestedPage = 1;
  readonly page = signal(1);
  readonly total = signal(0);
  readonly limit = ROWS_PAGE_SIZE;
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit)));

  /** What the filter bar last sent; kept here, not in the URL, whose query params are the worklist's own. */
  private filterValue: PmuRowsFilterValue = EMPTY_PMU_ROWS_FILTER;

  /** FC Unspent filters on eligibility, Elected Body on the formjson's statuses (sent with the review). */
  readonly rowFilters = computed<PmuRowsFilter[]>(() => {
    if (this.showEligibility) {
      return [
        {
          key: 'eligibility',
          label: 'Eligibility',
          options: [
            { value: 'true', label: 'Eligible' },
            { value: 'false', label: 'Not Eligible' },
          ],
        },
        ROW_STATUS_FILTER,
      ];
    }
    if (this.showElectedBodyColumns) {
      const statuses = this.review()?.electedBodyStatusOptions ?? [];
      return [
        {
          key: 'electedBodyStatus',
          label: 'Elected Body Status',
          options: statuses.map((status) => ({ value: status, label: status })),
        },
        ROW_STATUS_FILTER,
      ];
    }
    return [ROW_STATUS_FILTER];
  });

  /** Tracks the in-flight rows request so a filter/sort/page change or mutation reload that
   *  arrives before the previous one resolves can cancel it — otherwise an older response can
   *  overwrite newer rows/total. Mirrors `dur.component.ts`'s/
   *  `upload-documents.component.ts`'s own `pollingSub` pattern. */
  private rowsSub: Subscription | null = null;

  readonly sort = signal<Sort | null>(null);

  // ─── Elected Body term expiry ────────────────────────────────────────────

  /** The cutoff and its counts, from the last rows response (Elected Body only). */
  readonly expiry = signal<PmuRowsExpiry | null>(null);
  /** The picked cutoff; null means the formjson's default. */
  private readonly cutoff = signal<string | null>(null);
  readonly flaggedOnly = signal(false);
  readonly isReturningFlagged = signal(false);
  /** PMU reviewer on a form still under PMU review (not MoHUA's read-only view). */
  readonly canReviewRows = computed(() => !this.viewOnly && (this.review()?.permissions.canReviewRows ?? false));
  readonly canReturnFlagged = computed(() => this.canReviewRows() && (this.expiry()?.flaggedPendingCount ?? 0) > 0);
  /** The shown cutoff and count belong to the rows on screen: not while a new cutoff loads, nor after a failed load. */
  readonly termViewCurrent = computed(() => !this.isLoadingRows() && !this.rowsError());
  readonly returnFlaggedLabel = computed(() => {
    const n = this.expiry()?.flaggedPendingCount ?? 0;
    return `Return ${n} ${n === 1 ? 'row' : 'rows'}`;
  });

  /** Some rows returned, some still pending: whole-form approve is refused, so approve the rest instead. */
  readonly pendingCount = computed(() => this.review()?.rowSummary?.updatePending ?? 0);
  readonly approveOthers = computed(
    () => (this.review()?.rowSummary?.rejected ?? 0) > 0 && this.pendingCount() > 0,
  );
  readonly approveLabel = computed(() =>
    this.approveOthers()
      ? `Approve the other ${this.pendingCount()} row${this.pendingCount() === 1 ? '' : 's'}`
      : 'Approve Form',
  );

  /** Whole-dataset row count, independent of the current search (a separate backend
   *  query from `total()`, which reflects the *filtered* set) — `0` means this
   *  submission genuinely has no rows to review at all (e.g. FC Unspent's No-branch), as opposed to
   *  the current filter simply matching nothing (handled separately, in-table). */
  readonly datasetSize = computed(() => this.review()?.rowSummary?.total ?? 0);

  constructor() {
    this.loadReview();
  }

  private loadReview(): void {
    const yearId = this.moduleService.yearId();
    if (!yearId) {
      this.loadError.set('Missing year context. Please navigate here from the PMU menu.');
      this.isLoading.set(false);
      return;
    }

    this.isLoading.set(true);
    this.loadError.set(null);

    this.reviewService
      .getReview(this.formOption, this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.review.set(data);
          this.applyQuestions(data.questions ?? []);
          this.isLoading.set(false);
          this.loadRows(1);
        },
        error: (err: unknown) => {
          this.isLoading.set(false);
          const response = extractApiErrorResponse(err);
          this.loadError.set(response?.message ?? 'Unable to load the review data. Please try again.');
          this.utilityService.triggerSnackbar('Unable to load the review data.', 'snackbar-danger');
        },
      });
  }

  /** The single fetch path — called on init, on a filter or sort change, on `goToPage()`, and after a
   *  mutation (reloading the same page). Never fetches more than one page at a time. */
  private loadRows(page: number): void {
    const yearId = this.moduleService.yearId();
    if (!yearId) return;

    const sort = this.sort();
    const { search, filters } = this.filterValue;
    const eligibility = filters['eligibility'];

    this.isLoadingRows.set(true);
    this.rowsError.set(false);
    this.requestedPage = page;
    this.rowsSub?.unsubscribe();
    this.rowsSub = this.reviewService
      .getRows(this.formOption, this.stateId, yearId, {
        page,
        limit: this.limit,
        search: search || undefined,
        eligibility: eligibility ? eligibility === 'true' : undefined,
        electedBodyStatus: filters['electedBodyStatus'] || undefined,
        rowStatus: filters['rowStatus'] || undefined,
        // Term expiry is Elected Body's alone; FC Unspent's endpoint refuses these.
        expiryBefore: this.showElectedBodyColumns ? (this.cutoff() ?? undefined) : undefined,
        flaggedOnly: this.showElectedBodyColumns && this.flaggedOnly() ? true : undefined,
        sortBy: sort?.direction ? (sort.active as PmuRowSortField) : undefined,
        sortDir: sort?.direction ? sort.direction : undefined,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isLoadingRows.set(false);
          if (res.rows.length === 0 && page > 1) {
            // A mutation emptied what used to be the last page (e.g. every row on it just got
            // approved) — fall back a page instead of showing a confusing blank table.
            this.loadRows(page - 1);
            return;
          }
          this.rows.set(res.rows);
          this.page.set(res.page);
          this.total.set(res.total);
          this.expiry.set(res.expiry);
        },
        error: () => {
          this.isLoadingRows.set(false);
          this.rowsError.set(true);
          this.utilityService.triggerSnackbar('Unable to load rows.', 'snackbar-danger');
        },
      });
  }

  /** Reloads metadata + rows after a mutation — never locally patches status/rows; the reloaded
   *  response is the only source of truth (mirrors mohua-module/fc-unspent-review's own discipline). */
  private reloadAfterMutation(onDone?: () => void): void {
    const page = this.page();
    const yearId = this.moduleService.yearId();
    if (!yearId) {
      onDone?.();
      return;
    }

    this.reviewService
      .getReview(this.formOption, this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.review.set(data);
          this.applyQuestions(data.questions ?? []);
          this.loadRows(page);
          onDone?.();
        },
        error: () => {
          this.utilityService.triggerSnackbar('Review data may be stale — please reload the page.', 'snackbar-danger');
          onDone?.();
        },
      });
  }

  /** Rebuilds the form group + re-applies `visibleWhen` visibility for a freshly (re)loaded
   *  question set — see the form-level detail component's own doc comment. */
  private applyQuestions(questions: ConditionalFieldConfig[]): void {
    this.formSubscriptionsTeardown$.next();

    this.formGroup.set(this.dynamicFormService.toFormGroup(questions));
    this.fields.set(questions);

    // Synthetic control, not part of the backend's FieldConfig[] — same pattern as
    // ElectedBodyStatusComponent's own (state-side) `createFormControls()`. Bridges
    // `review().validationStatus` (a plain field, sibling to `questions`, only ever present for
    // Elected Body) into the reactive form so signedElectedbodyFile's `visibleWhen` can gate on
    // Excel *validity*, not just presence. Harmless no-op for FC Unspent, whose response never
    // includes `validationStatus`.
    const validationStatus = this.review()?.validationStatus;
    if (validationStatus !== undefined) {
      this.formGroup().addControl('electedBodyExcelValidationStatus', new FormControl(validationStatus));
    }

    // Synthetic control, same pattern as electedBodyExcelValidationStatus above. Bridges
    // `review().rowSummary.total` into the reactive form so fcUnspentDeclaration's second
    // visibleWhen condition (`savedUnspentUlbData` isNotEmpty) can evaluate — on the State side this
    // is a real array of per-ULB row data; here only its *presence* matters, so an array sized to
    // the already-known row count is enough. Harmless no-op for Elected Body, whose `rowSummary`
    // (when present) isn't checked by any visibleWhen condition.
    const rowTotal = this.review()?.rowSummary?.total;
    if (rowTotal !== undefined) {
      this.formGroup().addControl('savedUnspentUlbData', new FormControl(Array.from({ length: rowTotal })));
    }

    this.dependencyIndex = this.visibilityService.createDependencyIndex(questions);
    this.visibilityService.bindVisibility({
      form: this.formGroup(),
      fieldsSignal: this.fields,
      dependencyIndex: this.dependencyIndex,
      destroyRef: this.destroyRef,
      preserveHiddenValue: true,
      formTeardown$: this.formSubscriptionsTeardown$,
    });
  }

  rowBadgeClass(row: PmuRow): string {
    return ROW_STATUS_BADGE_CLASS[rowStatusBucket(row.rowStatus)];
  }

  rowStatusLabel(row: PmuRow): string {
    return rowStatusBucket(row.rowStatus);
  }

  eligibilityLabel(row: PmuRow): string {
    return row.eligibility ? 'Eligible' : 'Not Eligible';
  }

  onFiltersChanged(value: PmuRowsFilterValue): void {
    this.filterValue = value;
    this.loadRows(1);
  }

  /** Reset clears the sort too, back to the original row order. */
  onFiltersReset(): void {
    this.filterValue = EMPTY_PMU_ROWS_FILTER;
    this.sort.set(null);
    this.cutoff.set(null);
    this.flaggedOnly.set(false);
    this.loadRows(1);
  }

  retryRows(): void {
    this.loadRows(this.requestedPage);
  }

  onCutoffChange(day: string): void {
    this.cutoff.set(day);
    this.loadRows(1);
  }

  onFlaggedOnlyChange(only: boolean): void {
    this.flaggedOnly.set(only);
    this.loadRows(1);
  }

  /** Returns every flagged row still awaiting PMU (whole form, whatever the search), with one remark. The rest stay
   *  pending; PMU then approves them, and the form goes back to the State for the returned ones. */
  onReturnFlagged(): void {
    const view = this.expiry();
    const yearId = this.moduleService.yearId();
    if (!view || !yearId || !this.canReturnFlagged() || this.isBusy() || !this.termViewCurrent()) return;
    const count = view.flaggedPendingCount;
    const noun = count === 1 ? 'row' : 'rows';

    this.dialog
      .open<TermExpiryReturnDialogComponent, TermExpiryReturnDialogData, string>(TermExpiryReturnDialogComponent, {
        ...this.dialogConfig,
        width: '560px',
        maxWidth: '95vw',
        data: {
          title: `Return ${count} ${noun}`,
          message: `Rows awaiting review whose term ends before ${formatTermDay(view.cutoff)} go back to the State with this remark. The other rows stay pending for you to approve.`,
          remark: defaultTermReturnRemark(view),
          confirmLabel: `Return ${count} ${noun}`,
          minLength: 1,
        },
      })
      .afterClosed()
      .pipe(
        filter((remark): remark is string => !!remark),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((remark) => this.runReturnFlagged(yearId, view.cutoff, remark));
  }

  private runReturnFlagged(yearId: string, cutoff: string, remark: string): void {
    this.mutationError.set(null);
    this.isReturningFlagged.set(true);
    this.reviewService
      .returnRows(this.formOption, this.stateId, yearId, { expiryBefore: cutoff }, remark)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          const n = res.updatedRowCount;
          this.utilityService.triggerSnackbar(`${n} row${n === 1 ? '' : 's'} returned.`);
          this.reloadAfterMutation(() => this.isReturningFlagged.set(false));
        },
        error: (err: unknown) => {
          this.isReturningFlagged.set(false);
          this.applyMutationError(err, 'Unable to return the rows. Please try again.');
        },
      });
  }

  /** `sort.direction === ''` is Material's native 3rd-click state (back to unsorted) — clears back
   *  to the backend's default row order. */
  onSortChange(sort: Sort): void {
    this.sort.set(sort.direction ? sort : null);
    this.loadRows(1);
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages() || this.isLoadingRows()) return;
    this.loadRows(page);
  }

  onApprove(): void {
    if (!this.canApprove() || this.isBusy()) return;
    const yearId = this.moduleService.yearId();
    if (!yearId) return;

    if (this.approveOthers()) {
      this.approveRemainingRows(yearId);
      return;
    }

    this.mutationError.set(null);
    this.isApproving.set(true);
    this.reviewService
      .approveForm(this.formOption, this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.utilityService.triggerSnackbar('Form approved. Ready to generate claim letter.');
          // Keep the page loader up until the refreshed review is in, so the old status never flashes back.
          this.reloadAfterMutation(() => this.isApproving.set(false));
        },
        error: (err: unknown) => {
          this.isApproving.set(false);
          this.applyMutationError(err, 'Unable to approve the form. Please try again.');
        },
      });
  }

  /** Approves every row still pending; with returned rows, the form then goes back to the State (and the State is
   *  emailed) for those. */
  private approveRemainingRows(yearId: string): void {
    this.mutationError.set(null);
    this.isApproving.set(true);
    this.reviewService
      .approveRows(this.formOption, this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.utilityService.triggerSnackbar(
            res.currentFormStatus === FORM_STATUS.RETURNED_BY_PMU
              ? 'Rows approved. The form is back with the State for the returned rows.'
              : 'Rows approved.',
          );
          this.reloadAfterMutation(() => this.isApproving.set(false));
        },
        error: (err: unknown) => {
          this.isApproving.set(false);
          this.applyMutationError(err, 'Unable to approve the rows. Please try again.');
        },
      });
  }

  onReject({ remarks, markIneligible }: ReviewRejectEvent, ack: ReviewAcknowledgmentComponent): void {
    if (!this.canReject() || this.isBusy()) return;
    const yearId = this.moduleService.yearId();
    if (!yearId) return;

    this.mutationError.set(null);
    this.isRejecting.set(true);
    this.reviewService
      .rejectForm(this.formOption, this.stateId, yearId, remarks, markIneligible)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          ack.resetReject();
          this.utilityService.triggerSnackbar(
            markIneligible ? 'Form returned and marked ineligible.' : 'Form rejected.',
            'snackbar-danger',
          );
          // Keep the page loader up until the refreshed review is in, so the old status never flashes back.
          this.reloadAfterMutation(() => this.isRejecting.set(false));
        },
        error: (err: unknown) => {
          this.isRejecting.set(false);
          this.applyMutationError(err, 'Unable to reject the form. Please try again.');
        },
      });
  }

  /** Reverses PMU's own approve/return — the form and every ULB row go back to Under Review by PMU —
   *  after an explicit confirmation that states the outcome. The button only shows when the backend says
   *  `canUndo` (status 5/14, no claim letter started, and for FC Unspent no row decided by MoHUA). */
  onUndo(): void {
    if (!this.canUndo() || this.isBusy()) return;
    const yearId = this.moduleService.yearId();
    const status = this.review()?.currentFormStatus;
    if (!yearId || status === undefined) return;

    this.confirmDialog
      .confirm(
        buildPmuUndoConfirm({ formLabel: this.formOption.label, stateName: this.stateName(), status, hasRows: true }),
        this.dialogConfig,
      )
      .pipe(
        filter((confirmed) => confirmed),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.runUndo(yearId));
  }

  private runUndo(yearId: string): void {
    this.mutationError.set(null);
    this.isUndoing.set(true);
    this.reviewService
      .undoForm(this.formOption, this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.utilityService.triggerSnackbar('Decision undone. The form and all its rows are back under review.');
          // Keep the loader up until the refreshed review is in, so the old status never flashes back.
          this.reloadAfterMutation(() => this.isUndoing.set(false));
        },
        error: (err: unknown) => {
          this.isUndoing.set(false);
          this.applyMutationError(err, 'Unable to undo the decision. Please try again.');
        },
      });
  }

  /** Reads the `_form`-keyed error message off the response (falling back to the generic
   *  `message`) and surfaces it both as a persistent banner (`mutationError`, rendered above the
   *  rows/actions so it survives past a toast's auto-dismiss) and a toast — see
   *  `extractFormLevelErrorMessage`'s own doc comment for why `_form` specifically was being lost
   *  before this fix. */
  private applyMutationError(err: unknown, fallbackMessage: string): void {
    const message = extractFormLevelErrorMessage(err, fallbackMessage);
    this.mutationError.set(message);

    // Long validation messages (e.g. "rowsAlreadyApproved", "rowsNotApprovable", "notPending")
    // need more than 3s to read, so keep them open until manually closed.
    // See isLongSnackbarMessage for the threshold.
    const persistent = isLongSnackbarMessage(message);
    this.utilityService.triggerSnackbar(message, 'snackbar-danger', { persistent });
  }
}
