import { SelectionModel } from '@angular/cdk/collections';
import { animate, state, style, transition, trigger } from '@angular/animations';
import { Component, DestroyRef, computed, effect, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder } from '@angular/forms';
import { ActivatedRoute, ActivatedRouteSnapshot, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { PageEvent } from '@angular/material/paginator';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { debounceTime, distinctUntilChanged } from 'rxjs';
import FileSaver from 'file-saver';
import { environment } from '../../../../../environments/environment';
import { MaterialModule } from '../../../../material.module';
import {
  ConfirmDialogData,
  themedDialogConfig,
} from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { AuthPermissionService } from '../../../../core/auth/auth-permission.service';
import { AdcService } from '../../shared/adc/adc.service';
import { XVIFC_LS_KEYS } from '../../shared/years-selection/years-selection.component';
import {
  BulkReviewAction,
  FORM_OPTIONS,
  FORM_TO_TAB,
  ReviewFormId,
  ReviewStatus,
  EXEMPTED_BUCKET_STATUSES_BY_FORM,
  EXEMPTION_UNAVAILABLE_FOR_FORMS,
  SLB_UNAVAILABLE_BUCKET_KEYS,
  STATUS_BUCKETS,
  SYSTEM_CHECKS_CONTENT,
  TAB_TO_FORM,
  UlbSubmissionRow,
  UlbSubmissionSortField,
  UlbSubmissionsQuery,
} from './ulb-submissions.models';
import { UlbSubmissionsService } from './ulb-submissions.service';
import {
  daysPending,
  getRowActionLabel,
  getStatusBadgeClass,
  getStatusLabel,
  isRowReviewable,
} from './ulb-submissions.utils';

const EMPTY_COUNTS: Record<ReviewStatus, number> = {
  NOT_STARTED: 0,
  IN_PROGRESS: 0,
  UNDER_REVIEW_BY_STATE: 0,
  RETURNED_BY_STATE: 0,
  UNDER_REVIEW_BY_MOHUA: 0,
  RETURNED_BY_MOHUA: 0,
  SUBMISSION_ACKNOWLEDGED_BY_MOHUA: 0,
  APPROVED_BY_STATE: 0,
  AWAITING_CLAIM_LETTER: 0,
  RETURNED_BY_PMU: 0,
  UNDER_REVIEW_BY_SO: 0,
  EXEMPTED: 0,
  EXEMPTION_PENDING: 0,
  EXEMPTION_REJECTED: 0,
  EXEMPTION_APPROVED: 0,
  AUTO_EXEMPTED: 0,
};

const BULK_APPROVE_CONFIRM: ConfirmDialogData = {
  title: 'Approve selected ULBs?',
  message: 'The selected ULBs will be marked as approved for this form.',
  confirmText: 'Yes, approve',
  cancelText: 'Cancel',
  confirmButtonColor: 'primary',
  icon: 'bi-check-circle-fill',
};

const PAGE_SIZE = 15;

/** Slides the table left/right when the selected stat-card bucket changes, direction matching card order. */
const BUCKET_SLIDE = trigger('bucketSlide', [
  transition(':increment', [
    style({ transform: 'translateX(40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
  transition(':decrement', [
    style({ transform: 'translateX(-40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
]);

/** Smooth expand/collapse for the "What the system checked" panel — animates the wrapper's
 *  height/opacity, not the padded inner panel, so collapsing clips cleanly to 0 instead of
 *  leaving a residual padding strip. */
const EXPAND_COLLAPSE = trigger('expandCollapse', [
  state('collapsed', style({ height: '0px', opacity: 0 })),
  state('expanded', style({ height: '*', opacity: 1 })),
  transition('collapsed <=> expanded', animate('220ms ease-in-out')),
]);

interface FilterSelectConfig {
  readonly key: 'form';
  readonly id: string;
  readonly label: string;
  readonly ariaLabel: string;
  readonly options: ReadonlyArray<{ readonly value: string; readonly label: string; readonly live?: boolean }>;
}

const FILTER_SELECTS: readonly FilterSelectConfig[] = [
  { key: 'form', id: 'ulb-submissions-form', label: 'Select Form', ariaLabel: 'Select Form', options: FORM_OPTIONS },
];

@Component({
  selector: 'app-ulb-submissions',
  imports: [MaterialModule, MatTableModule, MatSortModule],
  templateUrl: './ulb-submissions.component.html',
  styleUrl: './ulb-submissions.component.scss',
  animations: [BUCKET_SLIDE, EXPAND_COLLAPSE],
})
export class UlbSubmissionsComponent {
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly utilityService = inject(UtilityService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly ulbSubmissionsService = inject(UlbSubmissionsService);
  /** Applies the feature's current theme to all confirm dialogs opened by this component. */
  private readonly dialogConfig = themedDialogConfig();
  private readonly http = inject(HttpClient);
  private readonly adcService = inject(AdcService);
  private readonly authPermission = inject(AuthPermissionService);

  /** An ADC user only ever sees its own ULBs, so the page is headed "<ADC>, <State>" and has no ADC column. */
  readonly isAdcUser = this.authPermission.isAdcUser();
  readonly adcName = this.resolveAdcName();
  /** A State user sees ADC-owned ULBs read-only; the ADC column is shown only when its state has any ADC. */
  readonly showAdcColumn = signal(false);

  readonly filterSelects = FILTER_SELECTS;
  readonly pageSize = signal(PAGE_SIZE);
  readonly pageSizeOptions = [10, 15, 25, 50];

  readonly filterForm = this.fb.nonNullable.group({
    form: this.fb.nonNullable.control<ReviewFormId>(this.resolveInitialFormId()),
    search: this.fb.nonNullable.control(''),
  });

  private readonly selectedFormId = toSignal(this.filterForm.controls.form.valueChanges, {
    initialValue: this.filterForm.controls.form.value,
  });
  readonly selectedFormLabel = computed(
    () => FORM_OPTIONS.find((opt) => opt.value === this.selectedFormId())?.label ?? '',
  );
  readonly isSelectedFormLive = computed(
    () => FORM_OPTIONS.find((opt) => opt.value === this.selectedFormId())?.live ?? false,
  );
  /** SLB is deemed approved on submission — no approve/return workflow, so bulk actions and
   *  row-selection checkboxes don't apply to it, unlike the other three live forms. */
  readonly isBulkReviewable = computed(() => this.selectedFormId() !== 'SERVICE_LEVEL_BENCHMARKS');
  private readonly isSlbSelected = computed(() => this.selectedFormId() === 'SERVICE_LEVEL_BENCHMARKS');

  readonly selection = new SelectionModel<UlbSubmissionRow>(true, []);

  readonly rows = signal<UlbSubmissionRow[]>([]);
  readonly total = signal(0);
  readonly stateName = signal(this.resolveStateName());
  readonly counts = signal<Record<ReviewStatus, number>>(EMPTY_COUNTS);
  /** The configured status labels with the form they came from, so they never show on another form's cards. */
  readonly statusLabelOverrides = signal<{ form: ReviewFormId | null; labels: Partial<Record<ReviewStatus, string>> }>({
    form: null,
    labels: {},
  });

  readonly isLoading = signal(false);
  readonly isBulkActionPending = signal(false);
  readonly isExporting = signal(false);

  readonly yearLabel = signal(this.resolveYearLabel());

  /** "What the system checked" info panel — content is specific to the currently selected form. */
  readonly showSystemChecks = signal(false);
  toggleSystemChecks(): void {
    this.showSystemChecks.update((v) => !v);
  }
  readonly systemChecksContent = computed(() => SYSTEM_CHECKS_CONTENT[this.selectedFormId()]);
  readonly systemChecksCaption = computed(() => this.systemChecksContent().caption(this.yearLabel()));

  readonly page = signal(1);
  readonly sortField = signal<UlbSubmissionSortField>('ulbName');
  readonly sortDirection = signal<'asc' | 'desc'>('asc');

  /** Key of the currently selected stat-card bucket, or null when no bucket filter is applied. */
  readonly selectedBucketKey = signal<string>(this.resolveInitialBucketKey());

  /** Position of the selected bucket among the stat cards — drives the slide direction. */
  readonly selectedBucketIndex = computed(() =>
    STATUS_BUCKETS.findIndex((bucket) => bucket.key === this.selectedBucketKey()),
  );

  readonly grandTotal = computed(() => Object.values(this.counts()).reduce((sum, n) => sum + n, 0));

  readonly statCards = computed(() => {
    const counts = this.counts();
    const grandTotal = this.grandTotal();
    const { form, labels } = this.statusLabelOverrides();
    const overrides = form === this.selectedFormId() ? labels : {};
    return STATUS_BUCKETS.map((bucket) => {
      const count = bucket.statuses.reduce((sum, status) => sum + (counts[status] ?? 0), 0);
      // A single-status card takes the form's configured label (SLB: "Returned").
      const label = (bucket.statuses.length === 1 && overrides[bucket.statuses[0]]) || bucket.label;
      return { ...bucket, label, count, percent: grandTotal > 0 ? Math.round((count / grandTotal) * 100) : 0 };
    });
  });

  /** NOT_STARTED/IN_PROGRESS ULBs, and the Exemption Status bucket (Pending/Approved/Rejected/
   *  Newly Formed ULB/Exempted alike), have nothing for the state to review yet — no pending duration,
   *  no action, no bulk approve. */
  readonly hasNothingToReviewYet = computed(() =>
    ['NOT_STARTED', 'IN_PROGRESS', 'EXEMPTED'].includes(this.selectedBucketKey()),
  );

  /** "Pending Since" is exclusively an Under Review by State concept (see daysPending() in
   *  ulb-submissions.utils.ts) — the column itself is hidden for every other bucket rather than
   *  showing a column full of dashes. */
  private readonly isUnderStateReviewBucket = computed(() => this.selectedBucketKey() === 'UNDER_STATE_REVIEW');

  readonly displayedColumns = computed(() => {
    const base = this.hasNothingToReviewYet()
      ? ['select', 'ulbName', 'censusCode', 'formStatus']
      : [
          'select',
          'ulbName',
          'censusCode',
          ...(this.isUnderStateReviewBucket() ? ['daysPending'] : []),
          'formStatus',
          'action',
        ];
    const withAdc = this.showAdcColumn() ? base.flatMap((c) => (c === 'censusCode' ? [c, 'adc'] : [c])) : base;
    return this.isBulkReviewable() ? withAdc : withAdc.filter((column) => column !== 'select');
  });

  readonly reviewableRows = computed(() => this.rows().filter(isRowReviewable));

  readonly getStatusLabel = getStatusLabel;
  readonly getStatusBadgeClass = getStatusBadgeClass;
  readonly getRowActionLabel = getRowActionLabel;
  readonly isRowReviewable = isRowReviewable;
  readonly daysPending = daysPending;

  constructor() {
    if (this.isSelectedFormLive()) this.loadRows();

    if (!this.isAdcUser) {
      this.adcService
        .list()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (adcs) => this.showAdcColumn.set(adcs.length > 0),
          error: () => undefined,
        });
    }

    // The FY label cached in localStorage can be stale/empty (e.g. this session never went
    // through years-selection) — resolve it authoritatively from the route's yearId instead.
    const designYearId = this.resolveDesignYearId();
    if (designYearId) {
      this.http
        .get<unknown>(`${environment.api.url2}xvi-fc/years`)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (response) => {
            const r = response as { data?: Array<{ _id: string; year: string }> };
            const items = Array.isArray(response) ? response : (r?.data ?? []);
            const match = (items as Array<{ _id: string; year: string }>).find((y) => y._id === designYearId);
            if (match) this.yearLabel.set(`FY ${match.year}`);
          },
          error: () => undefined,
        });
    }

    this.filterForm.valueChanges
      .pipe(
        debounceTime(300),
        distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        this.page.set(1);
        this.selection.clear();
        if (this.isSelectedFormLive()) this.loadRows();
        else this.rows.set([]);
      });

    // Mirrors the selected form into the URL (in place, no new history entry) so the plain
    // browser back button restores it too — not just the explicit "Back to Submissions" link,
    // which already forwards it via goBack()'s own ?form= query param.
    this.filterForm.controls.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((formId) => {
      const tab = FORM_TO_TAB[formId];
      if (!tab) return;
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { form: tab },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    });

    // Switching to SLB can leave the currently-selected bucket (e.g. the default "Under Review
    // by State") pointing at one of the three buckets SLB doesn't have — fall back to a bucket
    // that's always valid, synchronously (not debounced like the reload above) so the stat cards
    // never show a disabled bucket as still "active" even briefly.
    effect(() => {
      if (this.isBucketDisabled(this.selectedBucketKey())) this.selectedBucketKey.set('NOT_STARTED');
    });
  }

  /** Exactly one bucket is always selected — there's no "show all statuses" state. */
  selectBucket(key: string): void {
    if (this.selectedBucketKey() === key || this.isBucketDisabled(key)) return;
    this.selectedBucketKey.set(key);
    this.page.set(1);
    this.selection.clear();
    if (this.isSelectedFormLive()) this.loadRows();
  }

  /** SLB has no STATE approve/return workflow — the review/returned/MoHUA buckets never apply to
   *  it. The Exemption Status card is disabled per-form via EXEMPTION_UNAVAILABLE_FOR_FORMS
   *  (currently just PFMS Bank Account — SLB and Audited/Provisional Statements both have it). */
  isBucketDisabled(key: string): boolean {
    if (this.isSlbSelected()) return SLB_UNAVAILABLE_BUCKET_KEYS.has(key);
    if (key === 'EXEMPTED') return EXEMPTION_UNAVAILABLE_FOR_FORMS.has(this.selectedFormId());
    return false;
  }

  isAllSelected(): boolean {
    return this.selection.hasValue() && this.selection.selected.length === this.reviewableRows().length;
  }

  masterToggle(): void {
    if (this.isAllSelected()) {
      this.selection.clear();
      return;
    }
    this.reviewableRows().forEach((row) => this.selection.select(row));
  }

  onSortChange(sort: Sort): void {
    this.sortField.set((sort.direction ? sort.active : 'ulbName') as UlbSubmissionSortField);
    this.sortDirection.set(sort.direction || 'asc');
    this.page.set(1);
    this.loadRows();
  }

  onPageChange(event: PageEvent): void {
    this.page.set(event.pageIndex + 1);
    this.pageSize.set(event.pageSize);
    this.loadRows();
  }

  approveSelected(): void {
    if (!this.selection.hasValue()) {
      this.utilityService.triggerSnackbar('Select at least one ULB to approve.', 'snackbar-danger');
      return;
    }

    this.confirmDialogService
      .confirm(BULK_APPROVE_CONFIRM, this.dialogConfig)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.submitBulkReview('APPROVE');
      });
  }

  onRowAction(row: UlbSubmissionRow): void {
    if (!row.recordId) return;
    const section = FORM_TO_TAB[this.filterForm.controls.form.value];
    this.router.navigate([row.ulbId, 'review'], {
      relativeTo: this.route,
      queryParams: section ? { section } : {},
    });
  }

  /** Exports every ULB's status across every form (Audited, Provisional, PFMS Bank Account, SLB) —
   *  form-agnostic, always the full unfiltered list regardless of the page's own "Select Form" /
   *  stat-card / search state. */
  exportData(): void {
    if (this.isExporting()) return;
    this.isExporting.set(true);

    this.ulbSubmissionsService
      .exportAllForms(this.resolveDesignYearId())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ blob, fileName }) => {
          FileSaver.saveAs(blob, fileName ?? 'ULB-Submissions.xlsx');
          this.isExporting.set(false);
        },
        error: () => {
          this.isExporting.set(false);
          this.utilityService.triggerSnackbar('Failed to export ULB submissions.', 'snackbar-danger');
        },
      });
  }

  private submitBulkReview(action: BulkReviewAction, reason?: string): void {
    const recordIds = this.selection.selected.map((row) => row.recordId).filter((id): id is string => !!id);
    this.isBulkActionPending.set(true);

    this.ulbSubmissionsService
      .bulkReview({ recordIds, form: this.filterForm.controls.form.value, action, reason })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.isBulkActionPending.set(false);
          this.selection.clear();
          const verb = action === 'APPROVE' ? 'approved' : 'returned';
          this.utilityService.triggerSnackbar(
            res.failed > 0 ? `${res.succeeded} ${verb}, ${res.failed} failed.` : `${res.succeeded} ULB(s) ${verb}.`,
            res.failed > 0 ? 'snackbar-warn' : undefined,
          );
          this.loadRows();
        },
        error: () => {
          this.isBulkActionPending.set(false);
          this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
        },
      });
  }

  private loadRows(): void {
    this.isLoading.set(true);
    const query = this.buildQuery();

    this.ulbSubmissionsService
      .list(query)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.rows.set([...res.rows]);
          this.total.set(res.total);
          this.counts.set(res.counts);
          this.statusLabelOverrides.set({ form: query.form, labels: res.statusLabels ?? {} });
          this.selection.clear();
          this.isLoading.set(false);
        },
        error: () => {
          this.isLoading.set(false);
          this.statusLabelOverrides.set({ form: null, labels: {} });
          this.utilityService.triggerSnackbar('Unable to load ULB submissions.', 'snackbar-danger');
        },
      });
  }

  private buildQuery(): UlbSubmissionsQuery {
    const value = this.filterForm.getRawValue();
    const bucket = STATUS_BUCKETS.find((b) => b.key === this.selectedBucketKey());
    // The EXEMPTED bucket's own `statuses` spans two forms' disjoint vocabularies (see
    // EXEMPTED_BUCKET_STATUSES_BY_FORM's own doc-comment) - sending it whole as a filter 400s
    // against whichever backend doesn't recognize the other form's values. Every other bucket's
    // statuses are already valid for any form that can select it.
    const status =
      bucket?.key === 'EXEMPTED' ? (EXEMPTED_BUCKET_STATUSES_BY_FORM[value.form] ?? null) : (bucket?.statuses ?? null);
    return {
      designYearId: this.resolveDesignYearId(),
      form: value.form,
      search: value.search,
      status,
      page: this.page(),
      pageSize: this.pageSize(),
      sortField: this.sortField(),
      sortDirection: this.sortDirection(),
    };
  }

  // The design year lives on the route as :yearId (see xvi-fc-module.routes.ts), a few levels
  // up from this component's own route — not in this component's own paramMap directly.
  private resolveDesignYearId(): string {
    let snapshot: ActivatedRouteSnapshot | null = this.route.snapshot;
    while (snapshot) {
      const value = snapshot.paramMap.get('yearId')?.trim();
      if (value) return value;
      snapshot = snapshot.parent;
    }
    return (typeof localStorage !== 'undefined' ? localStorage.getItem(XVIFC_LS_KEYS.selectedYearId) : null) ?? '';
  }

  private resolveYearLabel(): string {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(XVIFC_LS_KEYS.selectedYearString) : null;
    return stored ? stored.replace(/^FY-/, 'FY ') : 'FY —';
  }

  private resolveStateName(): string {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('userData') : null;
      if (!raw) return '';
      return (JSON.parse(raw) as { stateName?: string }).stateName ?? '';
    } catch {
      return '';
    }
  }

  private resolveAdcName(): string {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('userData') : null;
      return raw ? ((JSON.parse(raw) as { adcName?: string | null }).adcName ?? '') : '';
    } catch {
      return '';
    }
  }

  /** Restores the selected stat-card bucket from the `?status=` query param (the ADC Overview's count links),
   *  falling back to the default "Under Review by State" bucket for a missing or unknown key. */
  private resolveInitialBucketKey(): string {
    const requested = this.route.snapshot.queryParamMap.get('status');
    return STATUS_BUCKETS.find((bucket) => bucket.key === requested)?.key ?? 'UNDER_STATE_REVIEW';
  }

  /** Restores the "Select Form" dropdown from the `?form=` query param the review page's "Back to
   *  Submissions" link sends back, so returning from a ULB's review doesn't reset the filter to
   *  its default (Audited Statements). */
  private resolveInitialFormId(): ReviewFormId {
    const requested = this.route.snapshot.queryParamMap.get('form');
    return (requested && TAB_TO_FORM[requested]) || FORM_OPTIONS[0].value;
  }
}
