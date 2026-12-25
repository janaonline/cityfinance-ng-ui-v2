import { Component, Input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { UtilityService } from '../../../../../core/services/utility.service';
import { SlbReviewComponent } from '../../../state-module/ulb-submissions/slb-review/slb-review.component';
import { SlbService } from '../../../ulb-module/ulb-forms/slb/slb.service';
import { XvifcModuleService } from '../../../xvi-fc-module.service';
import { AdminFormDetail, AdminFormHistoryEntry } from '../admin-form-actions.models';
import { AdminFormActionsService } from '../admin-form-actions.service';
import { AdminUlbFormDetailComponent, historyTitle } from './admin-ulb-form-detail.component';

@Component({ selector: 'app-slb-review', standalone: true, template: '' })
class StubSlbReviewComponent {
  @Input() data: unknown;
  @Input() showBanner = true;
}

const entry = (overrides: Partial<AdminFormHistoryEntry>): AdminFormHistoryEntry => ({
  id: 'h1',
  action: 'SUBMITTED',
  actorStage: 'ULB',
  actorName: 'R. Debbarma',
  actorRole: 'ULB',
  fromStatus: 2,
  fromStatusLabel: 'In Progress',
  toStatus: 8,
  toStatusLabel: 'Approved by State',
  note: null,
  requestedBy: null,
  createdAt: '2026-11-20T10:00:00.000Z',
  ...overrides,
});

const returnAction = {
  action: 'RETURN_TO_ULB' as const,
  label: 'Return to ULB',
  toStatus: 4,
  toStatusLabel: 'Returned',
  confirmText: null,
  remark: { label: 'Remark', minLength: 10, maxLength: 200 },
  requestedBy: null,
};

const detail = (overrides: Partial<AdminFormDetail> = {}): AdminFormDetail =>
  ({
    formId: 32,
    formName: 'Service Level Benchmarks',
    recordId: 'rec-1',
    currentStatus: 8,
    currentStatusLabel: 'Approved by State',
    availableActions: [returnAction],
    blockedActions: [],
    history: [],
    ...overrides,
  }) as AdminFormDetail;

describe('historyTitle', () => {
  it('names who submitted, and reads a submit out of a returned form as a resubmit', () => {
    expect(historyTitle(entry({}))).toBe('Submitted by ULB');
    expect(historyTitle(entry({ fromStatus: 4 }))).toBe('Resubmitted by ULB');
    expect(historyTitle(entry({ fromStatus: 16 }))).toBe('Resubmitted by ULB');
    expect(historyTitle(entry({ fromStatus: 6 }))).toBe('Resubmitted by ULB');
    expect(historyTitle(entry({ fromStatus: 14 }))).toBe('Resubmitted by ULB');
    expect(historyTitle(entry({ fromStatus: null }))).toBe('Submitted by ULB');
    expect(historyTitle(entry({ actorStage: 'ADMIN' }))).toBe('Submitted by Portal Admin');
    expect(historyTitle(entry({ actorStage: 'ADMIN', fromStatus: 4 }))).toBe('Resubmitted by Portal Admin');
  });

  it('titles admin returns and claim-letter moves', () => {
    expect(historyTitle(entry({ action: 'RETURNED', actorStage: 'ADMIN' }))).toBe('Returned by Portal Admin');
    expect(historyTitle(entry({ action: 'RETURNED', actorStage: 'ADMIN', batchId: 'b-1' }))).toBe(
      'Returned by Portal Admin (bulk)',
    );
    expect(historyTitle(entry({ action: 'APPROVED', actorStage: 'MOHUA' }))).toBe('Approved on claim letter');
    expect(historyTitle(entry({ action: 'RETURNED', actorStage: 'MOHUA' }))).toBe('Returned on claim letter');
  });

  it("titles PMU's decisions (admins see PMU by name)", () => {
    expect(historyTitle(entry({ action: 'APPROVED', actorStage: 'PMU' }))).toBe('Approved by PMU');
    expect(historyTitle(entry({ action: 'RETURNED', actorStage: 'PMU' }))).toBe('Returned by PMU');
    expect(historyTitle(entry({ action: 'UNDO', actorStage: 'PMU' }))).toBe('PMU undid its decision');
  });
});

describe('AdminUlbFormDetailComponent', () => {
  let fixture: ComponentFixture<AdminUlbFormDetailComponent>;
  let component: AdminUlbFormDetailComponent;
  let getDetail: jasmine.Spy;
  let triggerSnackbar: jasmine.Spy;
  let afterClosed: jasmine.Spy;

  beforeEach(async () => {
    getDetail = jasmine
      .createSpy('getDetail')
      .and.returnValue(
        of(detail({ history: [entry({ id: 'h2', action: 'RETURNED', actorStage: 'ADMIN' }), entry({})] })),
      );
    triggerSnackbar = jasmine.createSpy('triggerSnackbar');
    afterClosed = jasmine.createSpy('afterClosed').and.returnValue(of(true));

    await TestBed.configureTestingModule({
      imports: [AdminUlbFormDetailComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ formId: '32', ulbId: 'ulb-1' })) },
        },
        { provide: AdminFormActionsService, useValue: { getDetail } },
        { provide: SlbService, useValue: { getSlbForm: () => of({ ulbName: 'Khowai' }) } },
        { provide: XvifcModuleService, useValue: { yearId: signal('year-1') } },
        { provide: UtilityService, useValue: { triggerSnackbar } },
      ],
    })
      .overrideComponent(AdminUlbFormDetailComponent, {
        remove: { imports: [SlbReviewComponent] },
        add: { imports: [StubSlbReviewComponent] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(AdminUlbFormDetailComponent);
    component = fixture.componentInstance;
    // MaterialModule gives the component its own MatDialog, so spy on that one.
    spyOn(fixture.debugElement.injector.get(MatDialog), 'open').and.returnValue({ afterClosed } as never);
    fixture.detectChanges();
  });

  it('loads the detail for the route and titles each history row', () => {
    expect(getDetail).toHaveBeenCalledWith(32, 'year-1', 'ulb-1');
    expect(component.ulbName()).toBe('Khowai');
    expect(component.history().map((h) => h.title)).toEqual(['Returned by Portal Admin', 'Submitted by ULB']);
  });

  it('confirms an action without claiming the ULB was emailed, then reloads', () => {
    component.openAction(returnAction);

    expect(triggerSnackbar).toHaveBeenCalledWith('Return to ULB: done.', 'snackbar-success');
    expect(getDetail).toHaveBeenCalledTimes(2);
  });

  it('drops a load that a newer one replaced, so its late answer never lands', () => {
    const older = new Subject<AdminFormDetail>();
    const newer = new Subject<AdminFormDetail>();
    getDetail.and.returnValues(older, newer);

    component.reload();
    component.reload();
    newer.next(detail({ currentStatus: 4, currentStatusLabel: 'Returned' }));
    newer.complete();
    older.next(detail({ currentStatus: 8 }));
    older.complete();

    expect(older.observed).toBeFalse();
    expect(component.detail()?.currentStatus).toBe(4);
    expect(component.isLoading()).toBeFalse();
  });

  it('does nothing when the dialog is cancelled', () => {
    afterClosed.and.returnValue(of(false));

    component.openAction(returnAction);

    expect(triggerSnackbar).not.toHaveBeenCalled();
    expect(getDetail).toHaveBeenCalledTimes(1);
  });
});
