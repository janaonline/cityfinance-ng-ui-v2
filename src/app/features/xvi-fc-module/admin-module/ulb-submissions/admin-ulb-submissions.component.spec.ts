import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { PageEvent } from '@angular/material/paginator';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import {
  AdminFormBulkActionView,
  AdminFormBulkPreview,
  AdminFormOption,
  AdminFormUlbList,
  AdminFormUlbRow,
} from './admin-form-actions.models';
import { AdminFormActionsService } from './admin-form-actions.service';
import { AdminUlbSubmissionsComponent } from './admin-ulb-submissions.component';

const list = (overrides: Partial<AdminFormUlbList> = {}): AdminFormUlbList => ({
  total: 0,
  page: 1,
  pageSize: 20,
  rows: [],
  counts: {},
  statusLabels: {},
  formName: 'Service Level Benchmarks',
  ...overrides,
});

const row = (ulbName: string) => ({
  ulbId: `${ulbName}-id`,
  ulbName,
  ulbCode: 'TR001',
  censusCode: '800001',
  formStatus: 8,
  formStatusLabel: 'Approved by State',
  lastUpdatedAt: null,
  recordId: null,
  blockedReason: null,
  stateId: 'st-1',
});

describe('AdminUlbSubmissionsComponent', () => {
  let fixture: ComponentFixture<AdminUlbSubmissionsComponent>;
  let component: AdminUlbSubmissionsComponent;
  let listUlbs: jasmine.Spy;
  let listForms: jasmine.Spy;
  let bulkPreview: jasmine.Spy;
  let triggerSnackbar: jasmine.Spy;
  let getStates: jasmine.Spy;

  beforeEach(async () => {
    getStates = jasmine.createSpy('getStates').and.returnValue(of({ data: [] }));
    listForms = jasmine
      .createSpy('listForms')
      .and.returnValue(of([{ formId: 32, formName: 'Service Level Benchmarks' }]));
    listUlbs = jasmine.createSpy('listUlbs').and.returnValue(
      of(
        list({
          total: 6,
          counts: {
            [FORM_STATUS.APPROVED_BY_STATE]: 3,
            [FORM_STATUS.RETURNED_BY_STATE]: 1,
            [FORM_STATUS.RETURNED_BY_SO]: 2,
          },
          statusLabels: { [FORM_STATUS.RETURNED_BY_STATE]: 'Returned' },
        }),
      ),
    );

    bulkPreview = jasmine.createSpy('bulkPreview');
    triggerSnackbar = jasmine.createSpy('triggerSnackbar');

    await TestBed.configureTestingModule({
      imports: [AdminUlbSubmissionsComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        {
          provide: AdminFormActionsService,
          useValue: { listForms, listUlbs, bulkPreview },
        },
        { provide: StateService, useValue: { getStates } },
        { provide: UtilityService, useValue: { triggerSnackbar } },
        { provide: XvifcModuleService, useValue: { yearId: signal('year-1') } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUlbSubmissionsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("loads the first configured form's Under Review by MoHUA card (8 and 5), newest update first, 10 a page", () => {
    expect(component.filterForm.controls.formId.value).toBe(32);
    expect(component.statusFilter()).toBe('mohuaReview');
    expect(listUlbs).toHaveBeenCalledOnceWith(32, 'year-1', {
      stateId: undefined,
      search: '',
      status: [FORM_STATUS.APPROVED_BY_STATE, FORM_STATUS.UNDER_REVIEW_BY_MOHUA],
      page: 1,
      pageSize: 10,
      sortField: 'lastUpdatedAt',
      sortDirection: 'desc',
    });
  });

  it('loads the State filter without UTs, which are outside the XVI-FC grants', () => {
    expect(getStates).toHaveBeenCalledOnceWith(true);
  });

  describe('Reset', () => {
    // Icon-only button: found by its accessible name.
    const resetButton = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Reset filters"]')!;

    it('is disabled while the filters are at their defaults', () => {
      expect(component.canReset()).toBeFalse();
      expect(resetButton().disabled).toBeTrue();

      // Clicking the selected card clears it.
      component.toggleStatus('mohuaReview');
      fixture.detectChanges();
      expect(component.statusFilter()).toBeNull();
      expect(component.canReset()).toBeTrue();
      expect(resetButton().disabled).toBeFalse();
    });

    it('restores all States, no search and Under Review by MoHUA with one request', () => {
      component.filterForm.patchValue({ stateId: 'state-1', search: 'khow' });
      component.toggleStatus('notStarted');
      listUlbs.calls.reset();

      component.resetFilters();
      fixture.detectChanges();

      expect(component.filterForm.getRawValue()).toEqual(jasmine.objectContaining({ stateId: '', search: '' }));
      expect(component.statusFilter()).toBe('mohuaReview');
      expect(component.canReset()).toBeFalse();
      expect(listUlbs).toHaveBeenCalledOnceWith(
        32,
        'year-1',
        jasmine.objectContaining({
          stateId: undefined,
          search: '',
          status: [FORM_STATUS.APPROVED_BY_STATE, FORM_STATUS.UNDER_REVIEW_BY_MOHUA],
          page: 1,
        }),
      );
    });

    it('loads again when the same State is picked after a Reset', () => {
      component.filterForm.controls.stateId.setValue('state-1');
      component.resetFilters();
      listUlbs.calls.reset();

      component.filterForm.controls.stateId.setValue('state-1');

      expect(listUlbs).toHaveBeenCalledOnceWith(
        32,
        'year-1',
        jasmine.objectContaining({ stateId: 'state-1', page: 1 }),
      );
    });

    it('still searches when the old text is typed again after a Reset', fakeAsync(() => {
      component.filterForm.controls.search.setValue('khow');
      tick(400);
      component.resetFilters();
      listUlbs.calls.reset();

      component.filterForm.controls.search.setValue('khow');
      tick(400);

      expect(listUlbs).toHaveBeenCalledOnceWith(32, 'year-1', jasmine.objectContaining({ search: 'khow' }));
    }));

    it("caps the search at the API's 100 characters, so long text can't turn into a load error", () => {
      const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>(
        '#admin-ulb-submissions-search',
      );
      expect(input?.maxLength).toBe(100);
    });
  });

  it('shows only the notice, no filters, tiles or table, when no form has admin actions', () => {
    listForms.and.returnValue(of([]));
    listUlbs.calls.reset();
    // Re-run the year's form lookup, as on a year change.
    (component as unknown as { loadForms(yearId: string): void }).loadForms('year-1');
    fixture.detectChanges();

    const element = fixture.nativeElement as HTMLElement;
    expect(component.noForms()).toBeTrue();
    expect(element.querySelector('.alert-info')?.textContent).toContain('No form has admin actions set up');
    expect(element.querySelector('form')).toBeNull();
    expect(element.querySelector('.stat-cell')).toBeNull();
    expect(element.querySelector('table')).toBeNull();
    expect(element.textContent).not.toContain('No ULBs match these filters.');
    expect(listUlbs).not.toHaveBeenCalled();
  });

  it('shows the filters and tiles, and no notice, when a form is configured', () => {
    const element = fixture.nativeElement as HTMLElement;
    expect(component.noForms()).toBeFalse();
    expect(element.querySelector('.alert-info')).toBeNull();
    expect(element.querySelector('form')).not.toBeNull();
    expect(element.querySelectorAll('.stat-cell').length).toBe(component.tiles().length);
  });

  it('shows six cards, grouping 8 + 5 and 4 + 16 under one label each, with the counts summed', () => {
    // Counts from the API: 8 -> 3, 4 -> 1 (configured label "Returned"), 16 -> 2.
    expect(component.tiles()).toEqual([
      { key: 'notStarted', label: 'Not Started', count: 0 },
      { key: 'inProgress', label: 'In Progress', count: 0 },
      { key: 'mohuaReview', label: 'Under Review by MoHUA', count: 3 },
      // A grouped card keeps its own label: the config's "Returned" for 4 doesn't rename it.
      { key: 'returned', label: 'Returned for Correction', count: 3 },
      { key: 'acknowledged', label: 'Acknowledged by MoHUA', count: 0 },
      { key: 'exempted', label: 'Exempted', count: 0 },
    ]);
  });

  it("filters by every status of the clicked card, and a one-status card keeps the form's configured label", () => {
    listUlbs.calls.reset();
    component.toggleStatus('returned');
    expect(listUlbs).toHaveBeenCalledOnceWith(
      32,
      'year-1',
      jasmine.objectContaining({ status: [FORM_STATUS.RETURNED_BY_STATE, FORM_STATUS.RETURNED_BY_SO] }),
    );

    component.statusLabels.set({ [FORM_STATUS.IN_PROGRESS]: 'Draft' });
    expect(component.tiles()[1].label).toBe('Draft');
  });

  it("labels a row's pill like its card (display only), and keeps the real status for the return action", () => {
    const at = (formStatus: number, formStatusLabel: string): AdminFormUlbRow => ({
      ...row('X'),
      formStatus,
      formStatusLabel,
    });

    expect(component.pillLabel(at(FORM_STATUS.APPROVED_BY_STATE, 'Approved by State'))).toBe('Under Review by MoHUA');
    expect(component.pillLabel(at(FORM_STATUS.UNDER_REVIEW_BY_MOHUA, 'Under Review by MoHUA'))).toBe(
      'Under Review by MoHUA',
    );
    expect(component.pillLabel(at(FORM_STATUS.RETURNED_BY_STATE, 'Returned'))).toBe('Returned for Correction');
    expect(component.pillLabel(at(FORM_STATUS.RETURNED_BY_SO, 'Returned for Correction'))).toBe(
      'Returned for Correction',
    );
    expect(component.pillLabel(at(FORM_STATUS.EXEMPTED_ACKNOWLEDGED, 'Exempted'))).toBe('Exempted');
    expect(component.pillLabel(at(FORM_STATUS.IN_PROGRESS, 'In Progress'))).toBe('In Progress');
  });

  it('Retry after a failed forms lookup loads the forms, then their rows', () => {
    listForms.and.returnValue(throwError(() => new Error('offline')));
    listUlbs.calls.reset();
    (component as unknown as { loadForms(yearId: string): void }).loadForms('year-1');
    expect(component.loadError()).toBe('Unable to load the forms. Please try again.');

    listForms.and.returnValue(of([{ formId: 32, formName: 'Service Level Benchmarks' }]));
    component.retry();

    expect(component.loadError()).toBeNull();
    expect(listUlbs).toHaveBeenCalledOnceWith(32, 'year-1', jasmine.objectContaining({ page: 1 }));
  });

  it("ignores an earlier year's forms lookup that answers after the current year's", () => {
    const earlier = new Subject<AdminFormOption[]>();
    const current = new Subject<AdminFormOption[]>();
    listForms.and.returnValues(earlier, current);
    listUlbs.calls.reset();
    const loadForms = (yearId: string) =>
      (component as unknown as { loadForms(yearId: string): void }).loadForms(yearId);

    loadForms('year-a');
    loadForms('year-b');
    current.next([]);
    earlier.next([{ formId: 32, formName: 'Service Level Benchmarks', actions: [] }]);

    expect(component.forms()).toEqual([]);
    expect(component.noForms()).toBeTrue();
    expect(listUlbs).not.toHaveBeenCalled();
  });

  it("names each row's State from the State list the filter loads, and shows - when it isn't known", () => {
    component.states.set([{ _id: 'st-1', name: 'Tripura' }] as never);
    listUlbs.and.returnValue(of(list({ rows: [row('Khowai'), { ...row('Kohima'), stateId: 'st-9' }], total: 2 })));
    component.loadRows();
    fixture.detectChanges();

    expect(component.displayedColumns()).toContain('state');
    const cells = [...fixture.nativeElement.querySelectorAll('td.mat-column-state')].map((td: Element) =>
      td.textContent?.trim(),
    );
    expect(cells).toEqual(['Tripura', '-']);
  });

  it('ignores a late response from an older request', () => {
    const older = new Subject<AdminFormUlbList>();
    const newer = new Subject<AdminFormUlbList>();
    listUlbs.and.returnValues(older, newer);

    component.loadRows();
    component.loadRows();
    newer.next(list({ rows: [row('Newer')], total: 1 }));
    older.next(list({ rows: [row('Older')], total: 1 }));

    expect(component.rows().map((r) => r.ulbName)).toEqual(['Newer']);
  });

  describe('bulk', () => {
    const returnView: AdminFormBulkActionView = {
      action: 'RETURN_TO_ULB',
      label: 'Return to ULB',
      toStatus: 4,
      toStatusLabel: 'Returned',
      confirmText: null,
      remark: { label: 'Remark', minLength: 10, maxLength: 200 },
      requestedBy: null,
      fromStatuses: [8],
    };
    const bulkRow = (ulbName: string, overrides: Partial<AdminFormUlbRow> = {}): AdminFormUlbRow => ({
      ...row(ulbName),
      recordId: `${ulbName}-rec`,
      blockedReason: null,
      ...overrides,
    });
    let dialogOpen: jasmine.Spy;
    let afterClosed: jasmine.Spy;

    const loadWith = (rows: AdminFormUlbRow[]) => {
      listForms.and.returnValue(of([{ formId: 32, formName: 'Service Level Benchmarks', actions: [returnView] }]));
      listUlbs.and.returnValue(of(list({ rows, total: rows.length })));
      (component as unknown as { loadForms(yearId: string): void }).loadForms('year-1');
      fixture.detectChanges();
    };
    const dialogData = () =>
      (dialogOpen.calls.mostRecent().args[1] as { data: { scopeLabel: string; items: unknown[]; excluded: unknown[] } })
        .data;

    beforeEach(() => {
      afterClosed = jasmine.createSpy('afterClosed').and.returnValue(of(undefined));
      // MaterialModule gives the component its own MatDialog, so spy on that one.
      dialogOpen = spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({
        afterClosed,
      } as never);
    });

    it('lets only rows the action starts from, with a form and nothing blocking, be ticked', () => {
      const rows = [
        bulkRow('Khowai'),
        bulkRow('Melaghar', { blockedReason: 'This ULB is in a claim letter.' }),
        bulkRow('Agartala', { formStatus: 4, formStatusLabel: 'Returned' }),
        bulkRow('Udaipur', { recordId: null }),
        // Same card and pill as a row at 8, but already with MoHUA: not returnable.
        bulkRow('Kailashahar', { formStatus: 5, formStatusLabel: 'Under Review by MoHUA' }),
      ];
      loadWith(rows);

      expect(component.displayedColumns()[0]).toBe('select');
      // No S.No column: it took space and added nothing the paginator doesn't show.
      expect(component.displayedColumns()).not.toContain('serialNo');
      expect(component.selectableRows().map((r) => r.ulbName)).toEqual(['Khowai']);
      // The server's reason wins; otherwise the tooltip says in plain words why the status doesn't qualify.
      expect(component.rowBlockReason(rows[0])).toBe('');
      expect(component.rowBlockReason(rows[1])).toBe('This ULB is in a claim letter.');
      expect(component.rowBlockReason(rows[2])).toBe(
        'Already returned to the ULB for correction. Waiting for the ULB to resubmit.',
      );
      expect(component.rowBlockReason(rows[4])).toBe(
        "MoHUA is reviewing this form in a claim letter, so it can't be returned.",
      );
      expect(fixture.nativeElement.querySelectorAll('tbody mat-checkbox').length).toBe(5);
      // The name reaches the native checkbox a screen reader announces, not just the mat-checkbox host.
      const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
        'tbody mat-checkbox input[type=checkbox]',
      );
      expect(Array.from(inputs, (input) => input.getAttribute('aria-label'))).toEqual(
        rows.map((r) => `Select ${r.ulbName}`),
      );
    });

    it('explains every other status in plain words, with a general sentence for one it has no text for', () => {
      const at = (formStatus: number) => bulkRow('X', { formStatus });
      loadWith([bulkRow('Khowai')]);

      expect(component.rowBlockReason(at(FORM_STATUS.RETURNED_BY_SO))).toBe(
        'Already returned to the ULB for correction. Waiting for the ULB to resubmit.',
      );
      expect(component.rowBlockReason(at(FORM_STATUS.EXEMPTED_ACKNOWLEDGED))).toBe(
        'This ULB is exempted from this form, so there is nothing to return.',
      );
      expect(component.rowBlockReason(at(FORM_STATUS.IN_PROGRESS))).toBe(
        "The ULB hasn't submitted this form yet, so there is nothing to return.",
      );
      expect(component.rowBlockReason(at(FORM_STATUS.RETURNED_BY_PMU))).toBe(
        "Only a form the ULB has submitted, and that isn't in a claim letter, can be returned.",
      );
    });

    it('has no checkbox column for a form without actions', () => {
      expect(component.bulkAction()).toBeNull();
      expect(component.displayedColumns()).not.toContain('select');
    });

    it('select all ticks only the selectable rows on this page, and a second click clears them', () => {
      loadWith([bulkRow('Khowai'), bulkRow('Melaghar'), bulkRow('Agartala', { blockedReason: 'Locked.' })]);

      component.toggleAll();
      expect([...component.selectedIds()]).toEqual(['Khowai-id', 'Melaghar-id']);
      expect(component.isAllSelected()).toBeTrue();

      component.toggleAll();
      expect(component.selectedIds().size).toBe(0);
    });

    it('never ticks a blocked row, even when asked directly', () => {
      const blocked = bulkRow('Agartala', { blockedReason: 'Locked.' });
      loadWith([blocked]);
      component.toggleRow(blocked);
      expect(component.selectedIds().size).toBe(0);
    });

    it('drops the ticks whenever the rows reload', () => {
      loadWith([bulkRow('Khowai')]);
      component.toggleAll();

      component.onPageChange({ pageIndex: 1, pageSize: 10, length: 20 } as PageEvent);

      expect(component.selectedIds().size).toBe(0);
    });

    it('names the selection button with the verb and the count, and hints how to tick', () => {
      loadWith([bulkRow('Khowai'), bulkRow('Melaghar')]);
      const text = () => (fixture.nativeElement as HTMLElement).querySelector('.bulk-bar')?.textContent ?? '';
      expect(text()).toContain('Tick ULBs on this page to return them together');
      expect(text()).toContain('Return Selected (0)');

      component.toggleAll();
      fixture.detectChanges();
      expect(text()).toContain('2 selected on this page');
      expect(text()).toContain('Return Selected (2)');
    });

    it('opens the bulk dialog with the ticked ULBs, each with the status it showed', () => {
      loadWith([bulkRow('Khowai'), bulkRow('Melaghar')]);
      component.toggleRow(component.rows()[1]);

      component.openBulkForSelection();

      expect(dialogData().scopeLabel).toBe('1 selected ULB(s)');
      expect(dialogData().items).toEqual([
        { ulbId: 'Melaghar-id', ulbName: 'Melaghar', censusCode: '800001', expectedStatus: 8 },
      ]);
      expect(dialogData().excluded).toEqual([]);
      // The dialog names the target as the cards do, not the configured "Returned" (display only).
      const { action } = (dialogOpen.calls.mostRecent().args[1] as { data: { action: AdminFormBulkActionView } }).data;
      expect(action.toStatusLabel).toBe('Returned for Correction');
      expect(action.toStatus).toBe(4);
    });

    it("previews a picked State's eligible ULBs before opening the dialog, and only offers it with a State", () => {
      loadWith([bulkRow('Khowai')]);
      expect(component.selectedStateName()).toBeNull();
      expect(fixture.nativeElement.textContent).not.toContain('Return all in');

      component.states.set([{ _id: 'st-1', name: 'Tripura' }] as never);
      component.filterForm.controls.stateId.setValue('st-1');
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Return all in Tripura');

      const eligible = [{ ulbId: 'u1', ulbName: 'Khowai', censusCode: '800001', expectedStatus: 8 }];
      const excluded = [
        { ulbId: 'u2', ulbName: 'Melaghar', censusCode: 'SB2', reason: 'This ULB is in a claim letter.' },
      ];
      bulkPreview.and.returnValue(of({ action: returnView, eligible, excluded }));
      component.openStateWide();

      expect(bulkPreview).toHaveBeenCalledOnceWith(32, 'year-1', 'RETURN_TO_ULB', 'st-1');
      expect(dialogData()).toEqual(
        jasmine.objectContaining({ scopeLabel: 'all eligible ULBs in Tripura', items: eligible, excluded }),
      );
    });

    it('shows a preview error as a toast, keeping the table and the ticks', () => {
      loadWith([bulkRow('Khowai')]);
      component.filterForm.controls.stateId.setValue('st-1');
      component.toggleAll();
      bulkPreview.and.returnValue(
        throwError(() => ({ error: { message: 'Only the Portal Admin can use form actions.' } })),
      );

      component.openStateWide();
      fixture.detectChanges();

      expect(dialogOpen).not.toHaveBeenCalled();
      expect(triggerSnackbar).toHaveBeenCalledWith('Only the Portal Admin can use form actions.', 'snackbar-danger');
      expect(component.loadError()).toBeNull();
      expect(component.selectedIds().size).toBe(1);
      expect(fixture.nativeElement.querySelector('table')).not.toBeNull();
      expect(component.isPreviewing()).toBeFalse();
    });

    it("drops a preview whose State was changed while it loaded, so a dialog can't name one State and act on another", () => {
      loadWith([bulkRow('Khowai')]);
      component.states.set([
        { _id: 'st-1', name: 'Tripura' },
        { _id: 'st-2', name: 'Kerala' },
      ] as never);
      component.filterForm.controls.stateId.setValue('st-1');
      const pending = new Subject<AdminFormBulkPreview>();
      bulkPreview.and.returnValue(pending);

      component.openStateWide();
      component.filterForm.controls.stateId.setValue('st-2');
      pending.next({
        action: returnView,
        eligible: [{ ulbId: 'u1', ulbName: 'Khowai', censusCode: '800001', expectedStatus: 8 }],
        excluded: [],
      });

      expect(bulkPreview).toHaveBeenCalledOnceWith(32, 'year-1', 'RETURN_TO_ULB', 'st-1');
      expect(dialogOpen).not.toHaveBeenCalled();
      expect(component.isPreviewing()).toBeFalse();
    });

    it('drops a preview that answers after the admin has left the page, so no dialog opens over another page', () => {
      loadWith([bulkRow('Khowai')]);
      component.filterForm.controls.stateId.setValue('st-1');
      const pending = new Subject<AdminFormBulkPreview>();
      bulkPreview.and.returnValue(pending);

      component.openStateWide();
      fixture.destroy();
      pending.next({
        action: returnView,
        eligible: [{ ulbId: 'u1', ulbName: 'Khowai', censusCode: '800001', expectedStatus: 8 }],
        excluded: [],
      });

      expect(pending.observed).toBeFalse();
      expect(dialogOpen).not.toHaveBeenCalled();
    });

    it('opens the State-wide dialog for the form and year the preview was asked for', () => {
      loadWith([bulkRow('Khowai')]);
      component.filterForm.controls.stateId.setValue('st-1');
      bulkPreview.and.returnValue(of({ action: returnView, eligible: [], excluded: [] }));

      component.openStateWide();

      expect(dialogOpen.calls.mostRecent().args[1].data).toEqual(
        jasmine.objectContaining({ formId: 32, yearId: 'year-1' }),
      );
    });

    it('reloads from page 1 whenever the dialog sent a request, and not after a cancel', () => {
      loadWith([bulkRow('Khowai')]);
      component.onPageChange({ pageIndex: 1, pageSize: 10, length: 20 } as PageEvent);
      component.toggleAll();
      listUlbs.calls.reset();

      component.openBulkForSelection();
      expect(listUlbs).not.toHaveBeenCalled();

      afterClosed.and.returnValue(of({ sent: false, result: null }));
      component.openBulkForSelection();
      expect(listUlbs).not.toHaveBeenCalled();

      // Sent but failed (e.g. a timeout after some chunks committed): still reload.
      afterClosed.and.returnValue(of({ sent: true, result: null }));
      component.openBulkForSelection();
      expect(listUlbs).toHaveBeenCalledOnceWith(32, 'year-1', jasmine.objectContaining({ page: 1 }));
    });
  });
});
