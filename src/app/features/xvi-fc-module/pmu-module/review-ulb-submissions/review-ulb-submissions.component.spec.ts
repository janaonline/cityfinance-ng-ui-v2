import { signal } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { FormStatusHistoryService } from '../../shared/status-history/form-status-history.service';
import { StatusHistoryDialogData } from '../../shared/status-history/status-history-dialog.component';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PmuUlbWorklist, PmuUlbWorklistRow } from '../pmu-ulb-forms.models';
import { PmuUlbFormsService } from '../pmu-ulb-forms.service';
import { ReviewUlbSubmissionsComponent } from './review-ulb-submissions.component';

const row = (id: string, status: number = FORM_STATUS.APPROVED_BY_STATE): PmuUlbWorklistRow => ({
  id,
  formId: 30,
  ulbId: `${id}-ulb`,
  ulbName: `ULB ${id}`,
  ulbCode: 'INTERNAL-1',
  censusCode: null,
  sbCode: 'SB-9',
  stateId: 's1',
  stateName: 'Telangana',
  status,
  exemptionStatus: null,
  statusLabel: 'Pending PMU Review',
  stateApprovedAt: null,
  pmuDecidedAt: null,
  letter: null,
});

const AS_OF = '2026-12-17T05:00:00.000Z';

const worklist = (overrides: Partial<PmuUlbWorklist> = {}): PmuUlbWorklist => ({
  formId: 30,
  formLabel: 'Audited Annual Accounts',
  asOf: AS_OF,
  total: 3,
  page: 1,
  limit: 10,
  summary: { pending: 3, approved: 1, returned: 0, withMohua: 0, soReturned: 2, total: 6 },
  rows: [row('a'), row('b'), row('c', FORM_STATUS.UNDER_REVIEW_BY_SO)],
  canApprove: true,
  ...overrides,
});

describe('ReviewUlbSubmissionsComponent', () => {
  let fixture: ComponentFixture<ReviewUlbSubmissionsComponent>;
  let component: ReviewUlbSubmissionsComponent;
  let getWorklist: jasmine.Spy;
  let bulkApprove: jasmine.Spy;
  let confirm: jasmine.Spy;
  let getUlbFormHistory: jasmine.Spy;

  const setup = async (list: PmuUlbWorklist, url?: string) => {
    getWorklist = jasmine.createSpy('getWorklist').and.returnValue(of(list));
    bulkApprove = jasmine
      .createSpy('bulkApprove')
      .and.returnValue(of({ approved: 2, skipped: 0, failed: 0, remaining: 0, batchId: 'b1' }));
    confirm = jasmine.createSpy('confirm').and.returnValue(of(true));
    getUlbFormHistory = jasmine
      .createSpy('getUlbFormHistory')
      .and.returnValue(of({ entries: [], hasMore: false, nextCursor: null }));

    await TestBed.configureTestingModule({
      imports: [ReviewUlbSubmissionsComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        {
          provide: PmuUlbFormsService,
          useValue: {
            getForms: () => of([{ formId: 30, label: 'Audited Annual Accounts' }]),
            getWorklist,
            bulkApprove,
          },
        },
        { provide: StateService, useValue: { getStates: () => of({ data: [] }) } },
        { provide: XvifcModuleService, useValue: { yearId: signal('year-1') } },
        { provide: ConfirmDialogService, useValue: { confirm } },
        { provide: FormStatusHistoryService, useValue: { getUlbFormHistory } },
      ],
    }).compileComponents();

    if (url) await TestBed.inject(Router).navigateByUrl(url);
    fixture = TestBed.createComponent(ReviewUlbSubmissionsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  it('loads the first form in review, pending PMU review by default', async () => {
    await setup(worklist());

    expect(getWorklist).toHaveBeenCalledWith(
      'year-1',
      jasmine.objectContaining({ formId: 30, status: [FORM_STATUS.APPROVED_BY_STATE], page: 1, limit: 10 }),
    );
  });

  it('shows five status cards in flow order, each with its label and meaning on one line', async () => {
    await setup(worklist());

    const cards = component.summaryCards();
    expect(cards.map((c) => c.label)).toEqual([
      'Pending PMU Review',
      'Approved by PMU',
      'Returned by PMU',
      'Claim Approved by SO',
      'Returned for Correction',
    ]);
    expect(cards.map((c) => c.value)).toEqual([3, 1, 0, 0, 2]);
    expect(cards[1].subText).toBe('17% of 6');
    expect(cards.every((c) => c.info)).toBeTrue();
    const shown: HTMLElement = fixture.nativeElement;
    const rows = Array.from(shown.querySelectorAll('.label-row'));
    expect(rows.length).toBe(5);
    expect(rows.every((r) => r.querySelector('.label-text') && r.querySelector('.card-info'))).toBeTrue();
    expect(rows[0].querySelector('.label-text')?.getAttribute('title')).toBe('Pending PMU Review');
    expect(shown.querySelector('.card-next')).toBeNull();
    expect(shown.textContent).not.toContain('Next:');
  });

  it('offers every stage in the Form Status filter in flow order, then the exemptions', async () => {
    await setup(worklist());

    expect(component.statusOptions.map((o) => o.label)).toEqual([
      'In Progress',
      'Under Review by State',
      'Returned by State',
      'Pending PMU Review',
      'Approved by PMU',
      'Returned by PMU',
      'Claim Approved by SO',
      'Returned for Correction',
      'Exempted (Auto)',
      'Exemption Under Review',
      'Exemption Rejected',
      'Exemption Approved',
    ]);
    expect(component.summaryCards().length).toBe(5);
  });

  it('sends a form stage as status and an exemption request as exemptionStatus', async () => {
    await setup(worklist());
    const lastQuery = () => getWorklist.calls.mostRecent().args[1];

    component.filterForm.controls.status.setValue('state-returned');
    fixture.detectChanges();
    expect(lastQuery()).toEqual(
      jasmine.objectContaining({ status: [FORM_STATUS.RETURNED_BY_STATE], exemptionStatus: [] }),
    );

    component.filterForm.controls.status.setValue('exemption-rejected');
    fixture.detectChanges();
    expect(lastQuery()).toEqual(
      jasmine.objectContaining({ status: [], exemptionStatus: [FORM_STATUS.RETURNED_BY_MOHUA] }),
    );

    component.filterForm.controls.status.setValue(component.allStatuses);
    fixture.detectChanges();
    expect(lastQuery()).toEqual(
      jasmine.objectContaining({
        status: [2, 3, 4, 8, 15, 14, 5, 7, 16, 12],
        exemptionStatus: [5, 6, 7],
      }),
    );
  });

  it('opens on a new status from a Back link', async () => {
    await setup(worklist(), '/?status=exemption-review');

    expect(component.filterForm.controls.status.value).toBe('exemption-review');
    expect(getWorklist).toHaveBeenCalledWith(
      'year-1',
      jasmine.objectContaining({ status: [], exemptionStatus: [FORM_STATUS.UNDER_REVIEW_BY_MOHUA] }),
    );
  });

  it('colours an exemption request by its own status, and a State return as a return', async () => {
    await setup(
      worklist({
        rows: [
          {
            ...row('a'),
            status: null,
            exemptionStatus: FORM_STATUS.RETURNED_BY_MOHUA,
            statusLabel: 'Exemption Rejected',
          },
          { ...row('b', FORM_STATUS.RETURNED_BY_STATE), statusLabel: 'Returned by State' },
          { ...row('c', FORM_STATUS.EXEMPTED_ACKNOWLEDGED), statusLabel: 'Exempted (Auto)' },
        ],
      }),
    );

    const pills = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('td .badge'), (b) => b.className);
    expect(pills[0]).toContain('bg-danger-subtle');
    expect(pills[1]).toContain('bg-danger-subtle');
    expect(pills[2]).toContain('bg-info-subtle');
    expect(component.isSelectable(component.rows()[0])).toBeFalse();
  });

  it('opens the Form and Form Status dropdowns with compact options', async () => {
    await setup(worklist());
    const host: HTMLElement = fixture.nativeElement;

    for (const name of ['form', 'status']) {
      (host.querySelector(`mat-select[formcontrolname="${name}"] .mat-mdc-select-trigger`) as HTMLElement).click();
      fixture.detectChanges();
      const option = document.querySelector('.cdk-overlay-container .pmu-compact-panel .mat-mdc-option');
      expect(option).withContext(name).not.toBeNull();
      const style = getComputedStyle(option!);
      expect(style.minHeight).withContext(name).toBe('34px');
      expect(style.paddingLeft).withContext(name).toBe('14px');
      expect(getComputedStyle(option!.querySelector('.mdc-list-item__primary-text')!).fontSize)
        .withContext(name)
        .toBe('12.8px');
      (document.querySelector('.cdk-overlay-backdrop') as HTMLElement | null)?.click();
      fixture.detectChanges();
      await fixture.whenStable();
    }
  });

  it('keeps the Claim Letter column on one line', async () => {
    await setup(
      worklist({
        rows: [
          {
            ...row('a'),
            letter: { id: 'l1', stateId: 's1', installment: 1, batchNumber: 2, status: 15, submitted: true },
          },
        ],
      }),
    );

    const host: HTMLElement = fixture.nativeElement;
    const cell = host.querySelector('td.mat-column-letter') as HTMLElement;
    expect(getComputedStyle(cell).whiteSpace).toBe('nowrap');
    expect(getComputedStyle(host.querySelector('th.mat-column-letter')!).whiteSpace).toBe('nowrap');
  });

  it("shows the census or SB code, never the ULB's internal code", async () => {
    await setup(worklist());

    const cell: HTMLElement = fixture.nativeElement.querySelector('td.mat-column-ulbName');
    expect(cell.textContent).toContain('SB-9');
    expect(cell.textContent).not.toContain('INTERNAL-1');
  });

  it("links a submitted letter to PMU's letter page and shows where it is; a draft is text only", async () => {
    const letter = { id: 'l1', stateId: 's1', installment: 1, batchNumber: 2, submitted: true };
    await setup(
      worklist({
        rows: [
          {
            ...row('a', FORM_STATUS.UNDER_REVIEW_BY_MOHUA),
            letter: { ...letter, status: FORM_STATUS.UNDER_REVIEW_BY_MOHUA },
          },
          { ...row('b', FORM_STATUS.UNDER_REVIEW_BY_SO), letter: { ...letter, id: 'l2', status: 1, submitted: false } },
        ],
      }),
    );

    const cells: HTMLElement[] = Array.from(fixture.nativeElement.querySelectorAll('td.mat-column-letter'));
    const link = cells[0].querySelector('a');
    expect(link?.getAttribute('href')).toContain('/claims-submission/s1/letter/l1');
    expect(cells[0].textContent).toContain('Approved by SO');
    expect(cells[1].querySelector('a')).toBeNull();
    expect(cells[1].textContent).toContain('Draft');
  });

  it('lets only pending rows be ticked, and ticks the whole page at once', async () => {
    await setup(worklist());
    const [a, b, c] = component.rows();

    expect(component.isSelectable(a)).toBeTrue();
    expect(component.isSelectable(c)).toBeFalse();

    component.togglePage();
    expect(component.isSelected(a) && component.isSelected(b)).toBeTrue();
    expect(component.selectedCount()).toBe(2);

    component.togglePage();
    expect(component.selectedCount()).toBe(0);
  });

  it('offers no selection to a PMU viewer', async () => {
    await setup(worklist({ canApprove: false }));

    expect(component.isSelectable(component.rows()[0])).toBeFalse();
    expect(component.displayedColumns()).not.toContain('select');
  });

  it('approves the ticked forms by id', async () => {
    await setup(worklist());
    component.toggleRow(component.rows()[0]);

    await component.approveSelected();

    expect(bulkApprove).toHaveBeenCalledOnceWith({ formId: 30, yearId: 'year-1', listedAt: AS_OF, ids: ['a'] });
    expect(component.selectedCount()).toBe(0);
  });

  it('sends the selection the confirmation showed', async () => {
    await setup(worklist());
    component.toggleRow(component.rows()[0]);
    confirm.and.callFake(() => {
      component.toggleRow(component.rows()[1]);
      return of(true);
    });

    await component.approveSelected();

    expect(bulkApprove.calls.mostRecent().args[0].ids).toEqual(['a']);
  });

  it('sends nothing when the selection is cleared while the confirmation is open (a search landing)', async () => {
    await setup(worklist());
    const snackbar = spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
    component.toggleRow(component.rows()[0]);
    confirm.and.callFake(() => {
      component.clearSelection();
      return of(true);
    });

    await component.approveSelected();

    expect(bulkApprove).not.toHaveBeenCalled();
    expect(snackbar).toHaveBeenCalledWith(
      'The list changed while you were confirming. Nothing was approved; check your selection and try again.',
      'snackbar-danger',
    );
  });

  it('starts a new read time once every tick was removed', async () => {
    const later = '2026-12-17T06:00:00.000Z';
    await setup(worklist());
    component.toggleRow(component.rows()[0]);
    component.toggleRow(component.rows()[0]);
    getWorklist.and.returnValue(of(worklist({ asOf: later })));
    component.loadWorklist(1);
    component.toggleRow(component.rows()[1]);

    await component.approveSelected();

    expect(bulkApprove.calls.mostRecent().args[0].listedAt).toBe(later);
  });

  it('starts a new read time after unticking the whole page too', async () => {
    const later = '2026-12-17T06:00:00.000Z';
    await setup(worklist());
    component.togglePage();
    component.togglePage();
    getWorklist.and.returnValue(of(worklist({ asOf: later })));
    component.loadWorklist(1);
    component.toggleRow(component.rows()[0]);

    await component.approveSelected();

    expect(bulkApprove.calls.mostRecent().args[0].listedAt).toBe(later);
  });

  it('sends the read time of the list the selection began on, not of a later reload', async () => {
    await setup(worklist());
    component.toggleRow(component.rows()[0]);
    getWorklist.and.returnValue(of(worklist({ asOf: '2026-12-17T06:00:00.000Z' })));
    component.loadWorklist(1);
    component.toggleRow(component.rows()[1]);

    await component.approveSelected();

    expect(bulkApprove.calls.mostRecent().args[0].listedAt).toBe(AS_OF);
  });

  it('reloads the list when a bulk approval fails part way', async () => {
    await setup(worklist());
    bulkApprove.and.returnValue(throwError(() => new Error('timeout')));
    component.toggleRow(component.rows()[0]);
    getWorklist.calls.reset();

    await component.approveSelected();

    expect(getWorklist).toHaveBeenCalledTimes(1);
    expect(component.selectedCount()).toBe(0);
  });

  it('moves back to the last page when approving emptied the one shown', async () => {
    await setup(worklist());
    getWorklist.calls.reset();
    getWorklist.and.returnValues(
      of(worklist({ rows: [], total: 12, page: 3 })),
      of(worklist({ rows: [row('k')], total: 12, page: 2 })),
    );

    component.loadWorklist(3);

    expect(getWorklist).toHaveBeenCalledTimes(2);
    expect(getWorklist.calls.argsFor(1)[1]).toEqual(jasmine.objectContaining({ page: 2 }));
    expect(component.page()).toBe(2);
    expect(component.rows().map((r) => r.id)).toEqual(['k']);
    expect(component.isTableLoading()).toBeFalse();
  });

  it('moves back once only, even if the last page comes back empty too', async () => {
    await setup(worklist());
    getWorklist.calls.reset();
    getWorklist.and.returnValue(of(worklist({ rows: [], total: 12, page: 3 })));

    component.loadWorklist(3);

    expect(getWorklist).toHaveBeenCalledTimes(2);
    expect(component.isTableLoading()).toBeFalse();
  });

  it('drops the previous rows and selection when a load fails, and offers a retry', async () => {
    await setup(worklist());
    component.toggleRow(component.rows()[0]);
    getWorklist.and.returnValue(throwError(() => new Error('down')));

    component.loadWorklist(1);
    fixture.detectChanges();

    expect(component.rows()).toEqual([]);
    expect(component.summaryCards()).toEqual([]);
    expect(component.selectedCount()).toBe(0);
    expect(component.displayedColumns()).not.toContain('select');
    const page: HTMLElement = fixture.nativeElement;
    expect(page.textContent).not.toContain('No submissions found');
    const retry = page.querySelector<HTMLButtonElement>('[data-cy="pmu-ulb-worklist-load-failed"] button');

    getWorklist.and.returnValue(of(worklist()));
    retry!.click();
    fixture.detectChanges();

    expect(component.loadFailed()).toBeFalse();
    expect(component.rows().length).toBe(3);
  });

  it('"select all matching" sends the filters and the rows unticked since, never the ids', async () => {
    await setup(worklist({ total: 250 }));
    component.togglePage();
    expect(component.showSelectAllBanner()).toBeTrue();

    component.selectAllMatching();
    component.toggleRow(component.rows()[1]);
    expect(component.selectedCount()).toBe(249);

    await component.approveSelected();

    expect(bulkApprove).toHaveBeenCalledOnceWith({
      formId: 30,
      yearId: 'year-1',
      listedAt: AS_OF,
      selectAllMatching: { stateId: undefined, search: undefined },
      excludeIds: ['b'],
    });
    expect(confirm.calls.mostRecent().args[0].message).toContain('All States.');
  });

  it('stops "select all" with more unticked rows than the API takes', async () => {
    await setup(worklist({ total: 3000 }));
    const snackbar = spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
    component.togglePage();
    component.selectAllMatching();
    component.excludedIds.set(new Set(Array.from({ length: 1001 }, (_, i) => `x${i}`)));

    await component.approveSelected();

    expect(snackbar).toHaveBeenCalledWith(jasmine.stringContaining('Untick at most 1000 forms'), 'snackbar-danger');
    expect(confirm).not.toHaveBeenCalled();
    expect(bulkApprove).not.toHaveBeenCalled();
  });

  it('never treats half-typed State text as All States for "select all"', async () => {
    await setup(worklist({ total: 250 }));
    component.togglePage();
    component.selectAllMatching();

    component.filterForm.controls.state.setValue('Karna');
    fixture.detectChanges();

    expect(component.stateUnmatched()).toBeTrue();
    expect(component.canSelectAllMatching()).toBeFalse();
    // No hint under the box (it shifted the filter row), as on the State review page.
    expect(fixture.nativeElement.textContent).not.toContain('No State matches');
    await component.approveSelected();
    expect(confirm).not.toHaveBeenCalled();
    expect(bulkApprove).not.toHaveBeenCalled();
  });

  it('sends nothing when the confirmation is declined', async () => {
    await setup(worklist());
    confirm.and.returnValue(of(false));
    component.toggleRow(component.rows()[0]);

    await component.approveSelected();

    expect(bulkApprove).not.toHaveBeenCalled();
  });

  it("opens a form row's status history, but not an exemption request's or an auto-exempted stub's", async () => {
    const exemption: PmuUlbWorklistRow = {
      ...row('x'),
      status: null,
      exemptionStatus: FORM_STATUS.UNDER_REVIEW_BY_MOHUA,
      statusLabel: 'Exemption Under Review',
    };
    const stub: PmuUlbWorklistRow = { ...row('y', FORM_STATUS.EXEMPTED_ACKNOWLEDGED), statusLabel: 'Exempted (Auto)' };
    await setup(worklist({ rows: [row('a'), exemption, stub] }));

    const el: HTMLElement = fixture.nativeElement;
    const pills = el.querySelectorAll('app-status-history-pill');
    expect(pills.length).toBe(1);
    expect(pills[0].textContent).toContain('Pending PMU Review');
    expect(el.textContent).toContain('Exemption Under Review');
    expect(el.textContent).toContain('Exempted (Auto)');

    const open = spyOn(TestBed.inject(MatDialog), 'open').and.stub();
    pills[0].querySelector('button')!.click();
    const data = open.calls.mostRecent().args[1]!.data as StatusHistoryDialogData;
    expect(data.heading).toBe('ULB a · Telangana · Audited Annual Accounts');
    expect(data.currentLabel).toBe('Pending PMU Review');

    data.loader('c1').subscribe();
    expect(getUlbFormHistory).toHaveBeenCalledWith(30, 'a', 'c1');
  });
});
