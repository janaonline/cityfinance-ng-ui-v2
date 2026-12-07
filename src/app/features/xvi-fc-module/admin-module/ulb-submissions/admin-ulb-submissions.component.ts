import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { PageEvent } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, filter, merge } from 'rxjs';
import { MaterialModule } from '../../../../material.module';
import { IState } from '../../../../core/models/state/state';
import { StateService } from '../../../../core/services/state/state.service';
import { PreLoaderComponent } from '../../../../shared/components/pre-loader/pre-loader.component';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { AdminFormOption, AdminFormUlbRow } from './admin-form-actions.models';
import { AdminFormActionsService } from './admin-form-actions.service';
import { adminStatusPillClass } from './admin-status.util';

const ROWS_PAGE_SIZE = 10;
/** The tile selected on load and after Reset: the submitted (deemed approved) forms the admin acts on. */
const DEFAULT_STATUS = FORM_STATUS.APPROVED_BY_STATE;

/** Tiles shown on the page; labels are the defaults, the form's configured overrides win. */
const STATUS_TILES: ReadonlyArray<{ status: number; label: string }> = [
  { status: FORM_STATUS.NOT_STARTED, label: 'Not Started' },
  { status: FORM_STATUS.IN_PROGRESS, label: 'In Progress' },
  { status: FORM_STATUS.APPROVED_BY_STATE, label: 'Approved by State' },
  { status: FORM_STATUS.RETURNED_BY_STATE, label: 'Returned by State' },
  // Where the SO's claim-letter return puts a form.
  { status: FORM_STATUS.RETURNED_BY_SO, label: 'Returned for Correction' },
  { status: FORM_STATUS.UNDER_REVIEW_BY_MOHUA, label: 'Under Review by MoHUA' },
  { status: FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA, label: 'Acknowledged by MoHUA' },
  { status: FORM_STATUS.EXEMPTED_ACKNOWLEDGED, label: 'Exempted' },
];

/**
 * Portal Admin "Review > ULB Submissions": one form's ULBs (State filter, search, status tiles), opening a ULB's
 * form to run the actions configured for it. Only forms with admin actions configured are listed (SLB today).
 */
@Component({
  selector: 'app-admin-ulb-submissions',
  imports: [ReactiveFormsModule, MaterialModule, MatTableModule, PreLoaderComponent, DatePipe],
  templateUrl: './admin-ulb-submissions.component.html',
  styleUrl: './admin-ulb-submissions.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUlbSubmissionsComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(AdminFormActionsService);
  private readonly stateService = inject(StateService);
  private readonly moduleService = inject(XvifcModuleService);

  readonly displayedColumns = ['serialNo', 'ulb', 'status', 'lastUpdatedAt', 'actions'];
  readonly pageSizeOptions = [10, 20, 50, 100];
  readonly pillClass = adminStatusPillClass;

  readonly forms = signal<AdminFormOption[]>([]);
  readonly formsLoaded = signal(false);
  readonly states = signal<IState[]>([]);
  readonly rows = signal<AdminFormUlbRow[]>([]);
  readonly counts = signal<Record<number, number>>({});
  readonly statusLabels = signal<Record<number, string>>({});
  readonly total = signal(0);
  readonly page = signal(1);
  readonly pageSize = signal(ROWS_PAGE_SIZE);
  readonly statusFilter = signal<number | null>(DEFAULT_STATUS);
  readonly isLoading = signal(false);
  readonly loadError = signal<string | null>(null);

  readonly filterForm = this.fb.nonNullable.group({ formId: [0], stateId: [''], search: [''] });
  /** Mirrors the State and search controls for `canReset`; synced by hand after a Reset, which emits no event. */
  private readonly filterValues = signal({ stateId: '', search: '' });

  /** Reset only does something when a filter differs from the page's defaults. */
  readonly canReset = computed(() => {
    const { stateId, search } = this.filterValues();
    return !!stateId || !!search.trim() || this.statusFilter() !== DEFAULT_STATUS;
  });

  readonly tiles = computed(() =>
    STATUS_TILES.map((t) => ({
      status: t.status,
      label: this.statusLabels()[t.status] ?? t.label,
      count: this.counts()[t.status] ?? 0,
    })),
  );

  /** No form has admin actions for the year: the page shows only the notice. */
  readonly noForms = computed(() => this.formsLoaded() && this.forms().length === 0 && !this.loadError());

  /** Ignores a late response from an older request. */
  private requestId = 0;
  /** Same for the forms lookup: a slower lookup for an earlier year must not replace the current year's forms. */
  private formsRequestId = 0;
  /** The search text the current rows were loaded with, so a Reset (which sets it without an event) stays in sync. */
  private appliedSearch = '';

  constructor() {
    effect(() => {
      const yearId = this.moduleService.yearId();
      // Untracked: only a year change should reload; the filters the load reads must not re-run this effect.
      if (yearId) untracked(() => this.loadForms(yearId));
    });
  }

  ngOnInit(): void {
    this.stateService.getStates().subscribe((response) => this.states.set(response.data ?? []));

    this.filterForm.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.syncFilterValues());

    this.filterForm.controls.search.valueChanges
      .pipe(
        debounceTime(400),
        filter((search) => search.trim() !== this.appliedSearch),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => this.reload());
    const { formId, stateId } = this.filterForm.controls;
    // No distinctUntilChanged: a select only emits on a real change, and Reset / a year change set these without an
    // event, so a remembered value would go stale and swallow the next pick of it.
    merge(formId.valueChanges, stateId.valueChanges)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reload());
  }

  toggleStatus(status: number): void {
    this.statusFilter.set(this.statusFilter() === status ? null : status);
    this.reload();
  }

  /** Back to the defaults (all States, no search, Approved by State) with a single request. */
  resetFilters(): void {
    this.filterForm.patchValue({ stateId: '', search: '' }, { emitEvent: false });
    this.syncFilterValues();
    this.statusFilter.set(DEFAULT_STATUS);
    this.reload();
  }

  onPageChange(event: PageEvent): void {
    this.page.set(event.pageIndex + 1);
    this.pageSize.set(event.pageSize);
    this.loadRows();
  }

  /** After a failed forms lookup there is no form to load rows for, so retry the lookup itself. */
  retry(): void {
    const yearId = this.moduleService.yearId();
    if (!this.forms().length && yearId) this.loadForms(yearId);
    else this.loadRows();
  }

  open(row: AdminFormUlbRow): void {
    const formId = this.filterForm.controls.formId.value;
    void this.router.navigate([formId, row.ulbId], { relativeTo: this.route });
  }

  loadRows(): void {
    const yearId = this.moduleService.yearId();
    const formId = this.filterForm.controls.formId.value;
    if (!yearId || !formId) return;

    const requestId = ++this.requestId;
    const { stateId, search } = this.filterForm.getRawValue();
    const status = this.statusFilter();
    this.appliedSearch = search.trim();
    this.isLoading.set(true);
    this.loadError.set(null);

    this.service
      .listUlbs(formId, yearId, {
        stateId: stateId || undefined,
        search,
        status: status === null ? undefined : [status],
        page: this.page(),
        pageSize: this.pageSize(),
        sortField: 'lastUpdatedAt',
        sortDirection: 'desc',
      })
      .subscribe({
        next: (list) => {
          if (requestId !== this.requestId) return;
          this.rows.set(list.rows);
          this.total.set(list.total);
          this.counts.set(list.counts);
          this.statusLabels.set(list.statusLabels ?? {});
          this.isLoading.set(false);
        },
        error: (err: unknown) => {
          if (requestId !== this.requestId) return;
          this.isLoading.set(false);
          this.loadError.set((err as { error?: { message?: string } })?.error?.message ?? 'Unable to load ULBs.');
        },
      });
  }

  private reload(): void {
    this.page.set(1);
    this.loadRows();
  }

  private syncFilterValues(): void {
    const { stateId, search } = this.filterForm.getRawValue();
    this.filterValues.set({ stateId, search });
  }

  private loadForms(yearId: string): void {
    // Cleared first, so a retry that finds no configured form shows the notice, not the old error.
    this.loadError.set(null);
    // Drops any rows request for the previous year (a late answer would show its ULBs under this year) and
    // ends its spinner, so a failed lookup below shows its error and Retry.
    this.requestId++;
    this.isLoading.set(false);
    this.rows.set([]);
    this.total.set(0);
    this.counts.set({});
    const requestId = ++this.formsRequestId;
    this.service.listForms(yearId).subscribe({
      next: (forms) => {
        if (requestId !== this.formsRequestId) return;
        this.forms.set(forms);
        this.formsLoaded.set(true);
        const current = this.filterForm.controls.formId.value;
        const formId = forms.some((f) => f.formId === current) ? current : (forms[0]?.formId ?? 0);
        this.filterForm.controls.formId.setValue(formId, { emitEvent: false });
        this.reload();
      },
      error: () => {
        if (requestId !== this.formsRequestId) return;
        // No stale forms from another year: Retry then repeats this lookup (see `retry`).
        this.forms.set([]);
        this.formsLoaded.set(true);
        this.loadError.set('Unable to load the forms. Please try again.');
      },
    });
  }
}
