import { DatePipe, LowerCasePipe } from '@angular/common';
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
import { MatDialog } from '@angular/material/dialog';
import { PageEvent } from '@angular/material/paginator';
import { MatTableModule } from '@angular/material/table';
import { ActivatedRoute, Router } from '@angular/router';
import { debounceTime, filter, merge } from 'rxjs';
import { MaterialModule } from '../../../../material.module';
import { IState } from '../../../../core/models/state/state';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { PreLoaderComponent } from '../../../../shared/components/pre-loader/pre-loader.component';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import {
  AdminBulkActionDialogComponent,
  AdminBulkActionDialogData,
  AdminBulkActionDialogOutcome,
} from './admin-bulk-action-dialog/admin-bulk-action-dialog.component';
import {
  ADMIN_ACTION_NOT_ALLOWED,
  ADMIN_ACTION_VERB,
  AdminFormBulkActionView,
  AdminFormBulkItem,
  AdminFormOption,
  AdminFormUlbRow,
} from './admin-form-actions.models';
import { AdminFormActionsService } from './admin-form-actions.service';
import { adminStatusPillClass } from './admin-status.util';

const ROWS_PAGE_SIZE = 10;

/** The form, year and State a bulk action is for, fixed when the admin starts it. */
interface BulkTarget {
  formId: number;
  yearId: string;
  stateId: string;
}
interface StatusCard {
  key: string;
  label: string;
  statuses: readonly number[];
}

/**
 * The status cards, kept to what the program team needs. A card can group statuses; this is display only, no status
 * changes. A one-status card takes the form's configured label; a grouped card keeps its own.
 */
const STATUS_CARDS: readonly StatusCard[] = [
  { key: 'notStarted', label: 'Not Started', statuses: [FORM_STATUS.NOT_STARTED] },
  { key: 'inProgress', label: 'In Progress', statuses: [FORM_STATUS.IN_PROGRESS] },
  // A submitted SLB is deemed approved (8) and then goes to MoHUA in a claim letter (5): one stage for the team.
  {
    key: 'mohuaReview',
    label: 'Under Review by MoHUA',
    statuses: [FORM_STATUS.APPROVED_BY_STATE, FORM_STATUS.UNDER_REVIEW_BY_MOHUA],
  },
  // The admin's return (4) and the SO's claim-letter return (16): both wait on the ULB.
  {
    key: 'returned',
    label: 'Returned for Correction',
    statuses: [FORM_STATUS.RETURNED_BY_STATE, FORM_STATUS.RETURNED_BY_SO],
  },
  { key: 'acknowledged', label: 'Acknowledged by MoHUA', statuses: [FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA] },
  // SLB exemption is automatic only (a new ULB); a State can't request one for SLB.
  { key: 'exempted', label: 'Exempted', statuses: [FORM_STATUS.EXEMPTED_ACKNOWLEDGED] },
];

/** The card selected on load and after Reset: it holds the submitted (deemed approved) forms the admin acts on. */
const DEFAULT_CARD = 'mohuaReview';

/** A grouped card's label for each of its statuses, so the row pills match the cards. */
const GROUPED_LABEL_BY_STATUS: ReadonlyMap<number, string> = new Map(
  STATUS_CARDS.filter((card) => card.statuses.length > 1).flatMap((card) =>
    card.statuses.map((status) => [status, card.label] as const),
  ),
);

/**
 * Portal Admin "Review > ULB Submissions": one form's ULBs (State filter, search, status tiles), opening a ULB's
 * form to run the actions configured for it. Only forms with admin actions configured are listed (SLB today).
 */
@Component({
  selector: 'app-admin-ulb-submissions',
  imports: [ReactiveFormsModule, MaterialModule, MatTableModule, PreLoaderComponent, DatePipe, LowerCasePipe],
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
  private readonly dialog = inject(MatDialog);
  private readonly utilityService = inject(UtilityService);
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
  /** The selected card's key; null shows every status. */
  readonly statusFilter = signal<string | null>(DEFAULT_CARD);
  readonly isLoading = signal(false);
  readonly loadError = signal<string | null>(null);
  /** ULB ids ticked on this page; cleared whenever the rows reload (page, filter, tile or year change). */
  readonly selectedIds = signal<ReadonlySet<string>>(new Set());
  readonly isPreviewing = signal(false);

  readonly filterForm = this.fb.nonNullable.group({ formId: [0], stateId: [''], search: [''] });
  /** Mirrors the filter controls for the computeds below; synced by hand after a Reset or a forms load (no event). */
  private readonly filterValues = signal({ formId: 0, stateId: '', search: '' });

  /** The selected form's bulk action. One action per form today (Return to ULB). */
  readonly bulkAction = computed<AdminFormBulkActionView | null>(
    () => this.forms().find((f) => f.formId === this.filterValues().formId)?.actions?.[0] ?? null,
  );

  /** "Return" for "Return Selected (3)"; an action the UI doesn't know yet falls back to its configured label. */
  readonly bulkVerb = computed(() => {
    const action = this.bulkAction();
    return action ? (ADMIN_ACTION_VERB[action.action] ?? action.label) : '';
  });

  readonly displayedColumns = computed(() => [
    ...(this.bulkAction() ? ['select'] : []),
    'ulb',
    'state',
    'status',
    'lastUpdatedAt',
    'actions',
  ]);

  /** Rows the action can start from and nothing blocks (e.g. a claim letter): only these can be ticked. */
  readonly selectableRows = computed(() => this.rows().filter((row) => this.isRowSelectable(row)));
  readonly selectedRows = computed(() => this.rows().filter((row) => this.selectedIds().has(row.ulbId)));
  readonly isAllSelected = computed(() => {
    const selectable = this.selectableRows();
    return selectable.length > 0 && selectable.every((row) => this.selectedIds().has(row.ulbId));
  });

  /** State names for the State column, from the list the filter already loads: no extra request. */
  private readonly stateNameById = computed(() => new Map(this.states().map((s) => [s._id, s.name])));

  /** The picked State's name for the State-wide button; null while "All" is picked. */
  readonly selectedStateName = computed(() => {
    const stateId = this.filterValues().stateId;
    return stateId ? (this.states().find((s) => s._id === stateId)?.name ?? 'this State') : null;
  });

  /** Reset only does something when a filter differs from the page's defaults. */
  readonly canReset = computed(() => {
    const { stateId, search } = this.filterValues();
    return !!stateId || !!search.trim() || this.statusFilter() !== DEFAULT_CARD;
  });

  readonly tiles = computed(() =>
    STATUS_CARDS.map((card) => ({
      key: card.key,
      label: (card.statuses.length === 1 && this.statusLabels()[card.statuses[0]]) || card.label,
      count: card.statuses.reduce((sum, status) => sum + (this.counts()[status] ?? 0), 0),
    })),
  );

  /** No form has admin actions for the year: the page shows only the notice. */
  readonly noForms = computed(() => this.formsLoaded() && this.forms().length === 0 && !this.loadError());

  /** Ignores a late response from an older request. */
  private requestId = 0;
  /** Same for the forms lookup: a slower lookup for an earlier year must not replace the current year's forms. */
  private formsRequestId = 0;
  /** Same for the State-wide preview. */
  private previewRequestId = 0;
  /** The form and year the shown rows (and so the ticks) were loaded for. */
  private rowsTarget: BulkTarget | null = null;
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
    // UTs are outside the XVI-FC grants (the API leaves their ULBs out of the list too).
    this.stateService.getStates(true).subscribe((response) => this.states.set(response.data ?? []));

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

  /** Selects a card, or clears it (every status) when it is already selected. */
  toggleStatus(key: string): void {
    this.statusFilter.set(this.statusFilter() === key ? null : key);
    this.reload();
  }

  /** Back to the defaults (all States, no search, Under Review by MoHUA) with a single request. */
  resetFilters(): void {
    this.filterForm.patchValue({ stateId: '', search: '' }, { emitEvent: false });
    this.syncFilterValues();
    this.statusFilter.set(DEFAULT_CARD);
    this.reload();
  }

  /** The pill matches the card: a grouped status shows its card's label, any other its own. */
  pillLabel(row: AdminFormUlbRow): string {
    return GROUPED_LABEL_BY_STATUS.get(row.formStatus) ?? row.formStatusLabel;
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

  stateName(row: AdminFormUlbRow): string {
    return (row.stateId && this.stateNameById().get(row.stateId)) || '-';
  }

  isRowSelectable(row: AdminFormUlbRow): boolean {
    const action = this.bulkAction();
    return !!action && !!row.recordId && !row.blockedReason && action.fromStatuses.includes(row.formStatus);
  }

  /** Why a row's checkbox is off, for its tooltip: the server's reason first, else why its status doesn't qualify. */
  rowBlockReason(row: AdminFormUlbRow): string {
    if (row.blockedReason) return row.blockedReason;
    const action = this.bulkAction();
    if (!action || this.isRowSelectable(row)) return '';
    // The pill can match a tickable row's (8 and 5 both read "Under Review by MoHUA"), so say what differs.
    const copy = ADMIN_ACTION_NOT_ALLOWED[action.action];
    return copy?.byStatus[row.formStatus] ?? copy?.fallback ?? '';
  }

  toggleRow(row: AdminFormUlbRow): void {
    if (!this.isRowSelectable(row)) return;
    const next = new Set(this.selectedIds());
    if (next.has(row.ulbId)) next.delete(row.ulbId);
    else next.add(row.ulbId);
    this.selectedIds.set(next);
  }

  /** Ticks every selectable row on this page, or clears them all. */
  toggleAll(): void {
    this.selectedIds.set(this.isAllSelected() ? new Set() : new Set(this.selectableRows().map((row) => row.ulbId)));
  }

  /** The ticked rows, each with the status the admin sees, so the server skips one that has moved since. */
  openBulkForSelection(): void {
    const action = this.bulkAction();
    const rows = this.selectedRows();
    const target = this.rowsTarget;
    if (!action || !rows.length || !target) return;
    const items: AdminFormBulkItem[] = rows.map((row) => ({
      ulbId: row.ulbId,
      ulbName: row.ulbName,
      censusCode: row.censusCode,
      expectedStatus: row.formStatus,
    }));
    this.openBulkDialog(target, action, `${rows.length} selected ULB(s)`, items, []);
  }

  /** Every eligible ULB of the picked State: preview first (who is in, who is left out and why), then confirm. */
  openStateWide(): void {
    const action = this.bulkAction();
    const clicked = this.pageTarget();
    const stateName = this.selectedStateName();
    if (!action || !clicked?.stateId || this.isPreviewing()) return;

    const requestId = ++this.previewRequestId;
    this.isPreviewing.set(true);
    this.service
      .bulkPreview(clicked.formId, clicked.yearId, action.action, clicked.stateId)
      // Leaving the page drops the preview, so its dialog never opens over another page.
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (preview) => {
          if (requestId !== this.previewRequestId) return;
          this.isPreviewing.set(false);
          // The form, year or State changed while it loaded: the preview no longer matches the page, so no dialog.
          if (!this.isPageTarget(clicked)) return;
          this.openBulkDialog(
            clicked,
            preview.action,
            `all eligible ULBs in ${stateName ?? 'this State'}`,
            preview.eligible,
            preview.excluded,
          );
        },
        error: (err: unknown) => {
          if (requestId !== this.previewRequestId) return;
          this.isPreviewing.set(false);
          // A toast, not the table's error state: the rows and ticks stay as they are.
          this.utilityService.triggerSnackbar(
            (err as { error?: { message?: string } })?.error?.message ?? 'Unable to load the ULBs for this State.',
            'snackbar-danger',
          );
        },
      });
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
    const card = STATUS_CARDS.find((c) => c.key === this.statusFilter());
    this.appliedSearch = search.trim();
    this.isLoading.set(true);
    this.loadError.set(null);
    // A tick never outlives the rows it was made on.
    this.selectedIds.set(new Set());

    this.service
      .listUlbs(formId, yearId, {
        stateId: stateId || undefined,
        search,
        status: card ? [...card.statuses] : undefined,
        page: this.page(),
        pageSize: this.pageSize(),
        sortField: 'lastUpdatedAt',
        sortDirection: 'desc',
      })
      .subscribe({
        next: (list) => {
          if (requestId !== this.requestId) return;
          this.rowsTarget = { formId, yearId, stateId };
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
    const { formId, stateId, search } = this.filterForm.getRawValue();
    this.filterValues.set({ formId, stateId, search });
  }

  /** The form, year and State the page shows now; null until a form and year are known. */
  private pageTarget(): BulkTarget | null {
    const yearId = this.moduleService.yearId();
    const formId = this.filterForm.controls.formId.value;
    if (!yearId || !formId) return null;
    return { formId, yearId, stateId: this.filterForm.controls.stateId.value };
  }

  private isPageTarget(target: BulkTarget): boolean {
    const now = this.pageTarget();
    return !!now && now.formId === target.formId && now.yearId === target.yearId && now.stateId === target.stateId;
  }

  /** Opens the dialog for the form and year the ULBs came from, never whatever the filters show by then. */
  private openBulkDialog(
    target: BulkTarget,
    action: AdminFormBulkActionView,
    scopeLabel: string,
    items: AdminFormBulkItem[],
    excluded: AdminBulkActionDialogData['excluded'],
  ): void {
    const { formId, yearId } = target;
    const data: AdminBulkActionDialogData = {
      formId,
      formName: this.forms().find((f) => f.formId === formId)?.formName ?? '',
      yearId,
      // Names the target status as the cards do ("Returned for Correction", not the configured "Returned"): display only.
      action: { ...action, toStatusLabel: GROUPED_LABEL_BY_STATUS.get(action.toStatus) ?? action.toStatusLabel },
      scopeLabel,
      items,
      excluded,
    };
    this.dialog
      .open<AdminBulkActionDialogComponent, AdminBulkActionDialogData, AdminBulkActionDialogOutcome | undefined>(
        AdminBulkActionDialogComponent,
        { data, width: '640px', maxWidth: '95vw' },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((outcome) => {
        // A sent request may have changed statuses, even one that failed after some chunks committed: reload from
        // page 1 so the counts and tiles match.
        if (outcome?.sent) this.reload();
      });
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
        this.syncFilterValues();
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
