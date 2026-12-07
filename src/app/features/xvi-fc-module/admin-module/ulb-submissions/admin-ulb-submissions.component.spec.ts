import { signal } from '@angular/core';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { AdminFormOption, AdminFormUlbList } from './admin-form-actions.models';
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
});

describe('AdminUlbSubmissionsComponent', () => {
  let fixture: ComponentFixture<AdminUlbSubmissionsComponent>;
  let component: AdminUlbSubmissionsComponent;
  let listUlbs: jasmine.Spy;
  let listForms: jasmine.Spy;

  beforeEach(async () => {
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

    await TestBed.configureTestingModule({
      imports: [AdminUlbSubmissionsComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        {
          provide: AdminFormActionsService,
          useValue: { listForms, listUlbs },
        },
        { provide: StateService, useValue: { getStates: () => of({ data: [] }) } },
        { provide: XvifcModuleService, useValue: { yearId: signal('year-1') } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(AdminUlbSubmissionsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("loads the first configured form's Approved by State ULBs, newest update first, 10 a page", () => {
    expect(component.filterForm.controls.formId.value).toBe(32);
    expect(component.statusFilter()).toBe(FORM_STATUS.APPROVED_BY_STATE);
    expect(listUlbs).toHaveBeenCalledOnceWith(32, 'year-1', {
      stateId: undefined,
      search: '',
      status: [FORM_STATUS.APPROVED_BY_STATE],
      page: 1,
      pageSize: 10,
      sortField: 'lastUpdatedAt',
      sortDirection: 'desc',
    });
  });

  describe('Reset', () => {
    // Icon-only button: found by its accessible name.
    const resetButton = () =>
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('button[aria-label="Reset filters"]')!;

    it('is disabled while the filters are at their defaults', () => {
      expect(component.canReset()).toBeFalse();
      expect(resetButton().disabled).toBeTrue();

      component.toggleStatus(FORM_STATUS.APPROVED_BY_STATE);
      fixture.detectChanges();
      expect(component.canReset()).toBeTrue();
      expect(resetButton().disabled).toBeFalse();
    });

    it('restores all States, no search and Approved by State with one request', () => {
      component.filterForm.patchValue({ stateId: 'state-1', search: 'khow' });
      component.toggleStatus(FORM_STATUS.NOT_STARTED);
      listUlbs.calls.reset();

      component.resetFilters();
      fixture.detectChanges();

      expect(component.filterForm.getRawValue()).toEqual(jasmine.objectContaining({ stateId: '', search: '' }));
      expect(component.statusFilter()).toBe(FORM_STATUS.APPROVED_BY_STATE);
      expect(component.canReset()).toBeFalse();
      expect(listUlbs).toHaveBeenCalledOnceWith(
        32,
        'year-1',
        jasmine.objectContaining({ stateId: undefined, search: '', status: [FORM_STATUS.APPROVED_BY_STATE], page: 1 }),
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

  it("has a tile for the SO's return (16) and uses the form's configured labels", () => {
    const tiles = component.tiles();
    expect(tiles.find((t) => t.status === FORM_STATUS.RETURNED_BY_SO)).toEqual({
      status: FORM_STATUS.RETURNED_BY_SO,
      label: 'Returned for Correction',
      count: 2,
    });
    expect(tiles.find((t) => t.status === FORM_STATUS.RETURNED_BY_STATE)?.label).toBe('Returned');
    expect(tiles.reduce((sum, t) => sum + t.count, 0)).toBe(6);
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
    earlier.next([{ formId: 32, formName: 'Service Level Benchmarks' }]);

    expect(component.forms()).toEqual([]);
    expect(component.noForms()).toBeTrue();
    expect(listUlbs).not.toHaveBeenCalled();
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
});
