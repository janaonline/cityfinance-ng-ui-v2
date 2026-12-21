import { DatePipe } from '@angular/common';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatAutocompleteModule } from '@angular/material/autocomplete';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Subscription, debounceTime, distinctUntilChanged, firstValueFrom } from 'rxjs';
import { IState } from '../../../../core/models/state/state';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { themedDialogConfig } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { PreLoaderComponent } from '../../../../shared/components/pre-loader/pre-loader.component';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { FormStatusHistoryService } from '../../shared/status-history/form-status-history.service';
import { StatusHistoryPillComponent } from '../../shared/status-history/status-history-pill.component';
import { StatusHistoryLoader } from '../../shared/status-history/status-history.models';
import { summaryPercent } from '../../shared/status-summary-cards/status-summary-cards.models';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { extractFormLevelErrorMessage, isLongSnackbarMessage } from '../pmu-review.utils';
import {
  PMU_ULB_ALL_EXEMPTION_STATUSES,
  PMU_ULB_ALL_STATUSES,
  PMU_ULB_DEFAULT_STATUS,
  PMU_ULB_FILTER_OPTIONS,
  PMU_ULB_STATUS_OPTIONS,
  PmuUlbBulkApproveRequest,
  PmuUlbForm,
  PmuUlbWorklistRow,
  PmuUlbWorklistSort,
  PmuUlbWorklistSummary,
  pmuUlbCode,
  pmuUlbLetterLabel,
  pmuUlbLetterStage,
  pmuUlbRowBadgeClass,
} from '../pmu-ulb-forms.models';
import { PmuUlbFormsService } from '../pmu-ulb-forms.service';
import { UlbStatusCard, UlbStatusCardsComponent } from './ulb-status-cards/ulb-status-cards.component';

const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];
const DEFAULT_PAGE_SIZE = 10;
/** API caps: ticked (or, after "select all", unticked) ids per request, and forms one "select all" request approves. */
const MAX_TICKED = 1000;
const SELECT_ALL_CAP = 5000;
const ALL_STATUSES = 'all';
const DEFAULT_SORT: Sort = { active: 'stateApprovedAt', direction: 'asc' };
const SORTABLE: ReadonlySet<string> = new Set<PmuUlbWorklistSort>([
  'ulbName',
  'stateName',
  'stateApprovedAt',
  'pmuDecidedAt',
]);

/** PMU's worklist of ULB forms approved by the State. Styled like Review State Submissions; the table is local
 *  because it adds selection for bulk approve. */
@Component({
  selector: 'app-review-ulb-submissions',
  standalone: true,
  imports: [
    DatePipe,
    ReactiveFormsModule,
    MatAutocompleteModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatPaginatorModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    MatTooltipModule,
    PreLoaderComponent,
    RouterLink,
    StatusHistoryPillComponent,
    UlbStatusCardsComponent,
  ],
  templateUrl: './review-ulb-submissions.component.html',
  styleUrl: './review-ulb-submissions.component.scss',
})
export class ReviewUlbSubmissionsComponent {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly stateService = inject(StateService);
  private readonly utilityService = inject(UtilityService);
  private readonly moduleService = inject(XvifcModuleService);
  private readonly ulbForms = inject(PmuUlbFormsService);
  private readonly historyService = inject(FormStatusHistoryService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly dialogConfig = themedDialogConfig();

  readonly statusOptions = PMU_ULB_FILTER_OPTIONS;
  readonly allStatuses = ALL_STATUSES;
  readonly pageSizeOptions = PAGE_SIZE_OPTIONS;
  readonly defaultSort = DEFAULT_SORT;
  readonly rowBadgeClass = pmuUlbRowBadgeClass;
  readonly letterLabel = pmuUlbLetterLabel;
  readonly letterStage = pmuUlbLetterStage;
  readonly ulbCode = pmuUlbCode;

  readonly forms = signal<PmuUlbForm[]>([]);
  readonly states = signal<IState[]>([]);
  readonly isPageLoading = signal(true);
  readonly isTableLoading = signal(false);
  readonly isApproving = signal(false);
  readonly formsLoadFailed = signal(false);

  private readonly initial = this.readQueryParams();

  readonly filterForm = this.fb.group({
    form: this.fb.control<number | null>(this.initial.form),
    state: this.fb.nonNullable.control(this.initial.state),
    status: this.fb.nonNullable.control(this.initial.status),
    search: this.fb.nonNullable.control(this.initial.search),
  });

  private readonly selectedFormId = toSignal(this.filterForm.controls.form.valueChanges, {
    initialValue: this.filterForm.controls.form.value,
  });
  private readonly stateQuery = toSignal(this.filterForm.controls.state.valueChanges, {
    initialValue: this.filterForm.controls.state.value,
  });
  private readonly selectedStatus = toSignal(this.filterForm.controls.status.valueChanges, {
    initialValue: this.filterForm.controls.status.value,
  });
  private readonly search = toSignal(
    this.filterForm.controls.search.valueChanges.pipe(debounceTime(350), distinctUntilChanged()),
    { initialValue: this.filterForm.controls.search.value },
  );

  readonly rows = signal<PmuUlbWorklistRow[]>([]);
  readonly total = signal(0);
  readonly page = signal(1);
  readonly limit = signal(DEFAULT_PAGE_SIZE);
  readonly sort = signal<Sort>(DEFAULT_SORT);
  readonly summary = signal<PmuUlbWorklistSummary | null>(null);
  readonly isSummaryLoading = signal(true);
  readonly canApprove = signal(false);
  private worklistSub: Subscription | null = null;

  /** Ticked rows, or "select all matching" minus the rows unticked since. */
  readonly tickedIds = signal<ReadonlySet<string>>(new Set());
  readonly selectAll = signal(false);
  readonly excludedIds = signal<ReadonlySet<string>>(new Set());
  /** The list's `asOf` when the selection began; bulk approve skips forms the State approved after it. */
  private readonly listAsOf = signal<string | null>(null);
  private readonly selectionListedAt = signal<string | null>(null);
  /** Bumped whenever the selection is cleared, so an approval confirmed after that sends nothing. */
  private selectionVersion = 0;
  /** The last list load failed: the table shows a retry, never the previous scope's rows. */
  readonly loadFailed = signal(false);

  readonly displayedColumns = computed(() => [
    ...(this.canApprove() ? ['select'] : []),
    'ulbName',
    'stateName',
    'status',
    'stateApprovedAt',
    'pmuDecidedAt',
    'letter',
    'action',
  ]);

  readonly selectedForm = computed(() => this.forms().find((f) => f.formId === this.selectedFormId()) ?? null);

  private readonly selectedStateId = computed(() => {
    const query = this.stateQuery().trim().toLowerCase();
    return this.states().find((s) => s.name.toLowerCase() === query)?._id ?? null;
  });

  /** State text that names no State (half typed, or the States failed to load) would silently mean All States. */
  readonly stateUnmatched = computed(() => this.stateQuery().trim() !== '' && this.selectedStateId() === null);

  readonly filteredStates = computed(() => {
    const query = this.stateQuery().trim().toLowerCase();
    return query ? this.states().filter((s) => s.name.toLowerCase().includes(query)) : this.states();
  });

  private readonly statusFilter = computed(() => {
    const key = this.selectedStatus();
    if (key === ALL_STATUSES)
      return { statuses: PMU_ULB_ALL_STATUSES, exemptionStatuses: PMU_ULB_ALL_EXEMPTION_STATUSES };
    const option = this.statusOptions.find((o) => o.value === key);
    return { statuses: option?.statuses ?? [], exemptionStatuses: option?.exemptionStatuses ?? [] };
  });

  /** "Select all matching" only makes sense while the list shows pending forms alone: its count is the total. */
  readonly canSelectAllMatching = computed(
    () =>
      this.canApprove() &&
      this.selectedStatus() === PMU_ULB_DEFAULT_STATUS &&
      this.total() > 0 &&
      !this.stateUnmatched(),
  );

  private readonly selectableOnPage = computed(() => this.rows().filter((r) => this.isSelectable(r)));
  readonly pageSelectableCount = computed(() => this.selectableOnPage().length);

  readonly selectedCount = computed(() =>
    this.selectAll() ? Math.min(this.total(), SELECT_ALL_CAP) - this.excludedIds().size : this.tickedIds().size,
  );

  readonly allOnPageSelected = computed(() => {
    const selectable = this.selectableOnPage();
    return selectable.length > 0 && selectable.every((r) => this.isSelected(r));
  });

  readonly someOnPageSelected = computed(
    () => !this.allOnPageSelected() && this.selectableOnPage().some((r) => this.isSelected(r)),
  );

  /** Offer "select all N matching" once the whole page is ticked and more pending forms exist. */
  readonly showSelectAllBanner = computed(
    () =>
      !this.selectAll() &&
      this.canSelectAllMatching() &&
      this.allOnPageSelected() &&
      this.total() > this.selectableOnPage().length,
  );

  readonly selectAllCount = computed(() => Math.min(this.total(), SELECT_ALL_CAP));
  readonly selectAllCapped = computed(() => this.total() > SELECT_ALL_CAP);

  readonly summaryCards = computed<UlbStatusCard[]>(() => {
    const s = this.summary();
    if (!s) return [];
    return PMU_ULB_STATUS_OPTIONS.map((o) => ({
      key: o.value,
      label: o.label,
      value: s[o.summaryKey],
      subText: `${summaryPercent(s[o.summaryKey], s.total)}% of ${s.total}`,
      accent: o.accent,
      info: o.info,
    }));
  });

  readonly worklistTitle = computed(() => {
    const stateId = this.selectedStateId();
    const stateName = stateId ? this.states().find((s) => s._id === stateId)?.name : null;
    return `${this.selectedForm()?.label ?? 'ULB forms'} - ${stateName || 'All States'}`;
  });

  constructor() {
    this.loadStates();

    // A year change reloads the forms in review, which then load the list.
    effect(() => {
      const yearId = this.moduleService.yearId();
      if (yearId) untracked(() => this.loadForms(yearId));
    });

    effect(() => {
      const formId = this.selectedFormId();
      this.selectedStateId();
      this.statusFilter();
      this.search();
      if (!formId) return;
      untracked(() => {
        this.clearSelection();
        this.loadWorklist(1);
      });
    });
  }

  private loadForms(yearId: string): void {
    this.ulbForms
      .getForms(yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (forms) => {
          this.forms.set(forms);
          this.formsLoadFailed.set(false);
          const current = this.filterForm.controls.form.value;
          if (!forms.some((f) => f.formId === current)) {
            this.filterForm.controls.form.setValue(forms[0]?.formId ?? null);
          }
          if (!forms.length) this.isPageLoading.set(false);
        },
        error: () => {
          this.formsLoadFailed.set(true);
          this.isPageLoading.set(false);
          this.utilityService.triggerSnackbar('Unable to load the forms in PMU review.', 'snackbar-danger');
        },
      });
  }

  private loadStates(): void {
    this.stateService
      .getStates(true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.states.set(res.data ?? []),
        error: () => this.utilityService.triggerSnackbar('Unable to load the list of states.', 'snackbar-danger'),
      });
  }

  loadWorklist(page: number, limit = this.limit(), sort = this.sort()): void {
    const yearId = this.moduleService.yearId();
    const formId = this.selectedFormId();
    if (!yearId || !formId) return;

    if (!this.isPageLoading()) this.isTableLoading.set(true);
    const sortBy = sort.direction && SORTABLE.has(sort.active) ? (sort.active as PmuUlbWorklistSort) : undefined;

    this.worklistSub?.unsubscribe();
    this.worklistSub = this.ulbForms
      .getWorklist(yearId, {
        formId,
        stateId: this.selectedStateId() ?? undefined,
        status: this.statusFilter().statuses,
        exemptionStatus: this.statusFilter().exemptionStatuses,
        search: this.search().trim() || undefined,
        sortBy,
        sortDir: sortBy ? (sort.direction as 'asc' | 'desc') : undefined,
        page,
        limit,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          // Approving the whole last page leaves it empty: show the new last page instead. Compared with the page
          // asked for, so the retry can't retry again.
          const lastPage = Math.max(1, Math.ceil(res.total / res.limit));
          if (!res.rows.length && page > lastPage) {
            this.loadWorklist(lastPage, limit, sort);
            return;
          }
          this.listAsOf.set(res.asOf);
          this.rows.set(res.rows);
          this.total.set(res.total);
          this.page.set(res.page);
          this.limit.set(res.limit);
          this.summary.set(res.summary);
          this.canApprove.set(res.canApprove);
          this.loadFailed.set(false);
          this.isSummaryLoading.set(false);
          this.isPageLoading.set(false);
          this.isTableLoading.set(false);
        },
        error: () => {
          // The title already names the new form or filters: drop the old rows so none can be approved under it.
          this.rows.set([]);
          this.total.set(0);
          this.summary.set(null);
          this.canApprove.set(false);
          this.listAsOf.set(null);
          this.clearSelection();
          this.loadFailed.set(true);
          this.isPageLoading.set(false);
          this.isTableLoading.set(false);
          this.isSummaryLoading.set(false);
          this.utilityService.triggerSnackbar('Unable to load the worklist.', 'snackbar-danger');
        },
      });
  }

  onPageChange(event: PageEvent): void {
    this.loadWorklist(event.pageIndex + 1, event.pageSize);
  }

  onSortChange(sort: Sort): void {
    this.sort.set(sort);
    this.loadWorklist(1, this.limit(), sort);
  }

  displayState = (stateId: string | null): string =>
    stateId ? (this.states().find((s) => s._id === stateId)?.name ?? '') : '';

  onStateSelected(stateId: string): void {
    this.filterForm.controls.state.setValue(this.displayState(stateId));
  }

  resetFilters(): void {
    this.filterForm.reset({
      form: this.forms()[0]?.formId ?? null,
      state: '',
      status: PMU_ULB_DEFAULT_STATUS,
      search: '',
    });
    this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });
  }

  // Status history

  /** None for exemption requests (no form record) or auto-exempted stubs (never logged). */
  historyLoader(row: PmuUlbWorklistRow): StatusHistoryLoader | null {
    if (row.status === null || row.status === FORM_STATUS.EXEMPTED_ACKNOWLEDGED) return null;
    return (cursor?: string) => this.historyService.getUlbFormHistory(row.formId, row.id, cursor);
  }

  historyHeading(row: PmuUlbWorklistRow): string {
    return [row.ulbName, row.stateName, this.selectedForm()?.label].filter(Boolean).join(' · ');
  }

  // Selection

  isSelectable(row: PmuUlbWorklistRow): boolean {
    return this.canApprove() && row.status === FORM_STATUS.APPROVED_BY_STATE;
  }

  isSelected(row: PmuUlbWorklistRow): boolean {
    return this.selectAll() ? !this.excludedIds().has(row.id) : this.tickedIds().has(row.id);
  }

  toggleRow(row: PmuUlbWorklistRow): void {
    if (!this.isSelectable(row)) return;
    this.markSelectionStart();
    const flip = (set: ReadonlySet<string>) => {
      const next = new Set(set);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    };
    if (this.selectAll()) this.excludedIds.update(flip);
    else this.tickedIds.update(flip);
  }

  togglePage(): void {
    this.markSelectionStart();
    const select = !this.allOnPageSelected();
    const ids = this.selectableOnPage().map((r) => r.id);
    const apply = (set: ReadonlySet<string>, add: boolean) => {
      const next = new Set(set);
      for (const id of ids) {
        if (add) next.add(id);
        else next.delete(id);
      }
      return next;
    };
    if (this.selectAll()) this.excludedIds.update((set) => apply(set, !select));
    else this.tickedIds.update((set) => apply(set, select));
  }

  selectAllMatching(): void {
    this.markSelectionStart();
    this.selectAll.set(true);
    this.excludedIds.set(new Set());
    this.tickedIds.set(new Set());
  }

  clearSelection(): void {
    this.selectionVersion++;
    this.selectionListedAt.set(null);
    this.selectAll.set(false);
    this.tickedIds.set(new Set());
    this.excludedIds.set(new Set());
  }

  async approveSelected(): Promise<void> {
    const form = this.selectedForm();
    const yearId = this.moduleService.yearId();
    const count = this.selectedCount();
    const listedAt = this.selectionListedAt() ?? this.listAsOf();
    if (!form || !yearId || !listedAt || count <= 0) return;
    if (this.selectAll() && this.stateUnmatched()) {
      this.utilityService.triggerSnackbar('Pick a State from the list, or clear the State box.', 'snackbar-danger');
      return;
    }
    if (!this.selectAll() && count > MAX_TICKED) {
      this.utilityService.triggerSnackbar(
        `Tick at most ${MAX_TICKED} forms, or use "Select all" instead.`,
        'snackbar-danger',
      );
      return;
    }
    if (this.selectAll() && this.excludedIds().size > MAX_TICKED) {
      this.utilityService.triggerSnackbar(
        `Untick at most ${MAX_TICKED} forms, or narrow the list with the filters instead.`,
        'snackbar-danger',
      );
      return;
    }

    // Built before the confirmation: the debounced search can still land while it is open.
    const body: PmuUlbBulkApproveRequest = this.selectAll()
      ? {
          formId: form.formId,
          yearId,
          listedAt,
          selectAllMatching: {
            stateId: this.selectedStateId() ?? undefined,
            search: this.search().trim() || undefined,
          },
          excludeIds: [...this.excludedIds()],
        }
      : { formId: form.formId, yearId, listedAt, ids: [...this.tickedIds()] };
    const version = this.selectionVersion;

    const confirmed = await firstValueFrom(
      this.confirmDialog.confirm(
        {
          title: `Approve ${count} ${form.label} form${count === 1 ? '' : 's'}?`,
          message:
            (this.selectAll() ? `${this.selectionScope()}. ` : '') +
            'Each one moves to Approved by PMU and can go into a claim letter. The ULB and State see it as ' +
            '"Under Review by MoHUA". Forms that changed since this list loaded are skipped.',
          confirmText: 'Yes, approve',
          cancelText: 'No, go back',
          confirmButtonColor: 'primary',
          icon: 'bi-check-circle-fill',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;
    if (version !== this.selectionVersion) {
      this.utilityService.triggerSnackbar(
        'The list changed while you were confirming. Nothing was approved; check your selection and try again.',
        'snackbar-danger',
      );
      return;
    }

    this.isApproving.set(true);
    try {
      const result = await firstValueFrom(this.ulbForms.bulkApprove(body));
      const parts = [`${result.approved} approved`];
      if (result.skipped) parts.push(`${result.skipped} skipped (already decided or changed)`);
      if (result.failed) parts.push(`${result.failed} failed, please try again`);
      if (result.remaining) parts.push(`${result.remaining} more still pending: run it again`);
      const message = `${parts.join('. ')}.`;
      this.utilityService.triggerSnackbar(message, result.failed ? 'snackbar-danger' : 'snackbar-success', {
        persistent: isLongSnackbarMessage(message),
      });
      this.clearSelection();
      this.loadWorklist(this.page());
    } catch (err) {
      const message = extractFormLevelErrorMessage(err, 'Unable to approve the selected forms. Please try again.');
      this.utilityService.triggerSnackbar(message, 'snackbar-danger', { persistent: isLongSnackbarMessage(message) });
      // Some chunks may have gone through before the error: show what the list is now.
      this.clearSelection();
      this.loadWorklist(this.page());
    } finally {
      this.isApproving.set(false);
    }
  }

  /** "State: X" or "All States", plus the search, so a select-all approval says what it covers. */
  private selectionScope(): string {
    const stateId = this.selectedStateId();
    const state = stateId ? `State: ${this.displayState(stateId)}` : 'All States';
    const search = this.search().trim();
    return search ? `${state}, search "${search}"` : state;
  }

  /** A selection starts when nothing is ticked, also after every tick was removed; it then keeps its time across pages. */
  private markSelectionStart(): void {
    const empty = !this.selectAll() && this.tickedIds().size === 0;
    if (this.selectionListedAt() === null || empty) this.selectionListedAt.set(this.listAsOf());
  }

  onReview(row: PmuUlbWorklistRow): void {
    const { form, state, status, search } = this.filterForm.getRawValue();
    this.router.navigate([row.ulbId], {
      relativeTo: this.route,
      queryParams: { form, state: state || null, status, search: search || null },
    });
  }

  /** Restores the filters a Review's Back link carries. */
  private readQueryParams(): { form: number | null; state: string; status: string; search: string } {
    const params = this.route.snapshot.queryParamMap;
    const form = Number(params.get('form'));
    const status = params.get('status') ?? PMU_ULB_DEFAULT_STATUS;
    const knownStatus = status === ALL_STATUSES || PMU_ULB_FILTER_OPTIONS.some((o) => o.value === status);
    return {
      form: Number.isInteger(form) && form > 0 ? form : null,
      state: params.get('state') ?? '',
      status: knownStatus ? status : PMU_ULB_DEFAULT_STATUS,
      search: params.get('search') ?? '',
    };
  }
}
