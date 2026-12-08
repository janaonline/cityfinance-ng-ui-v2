import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { AdminFormBulkResult } from '../admin-form-actions.models';
import { AdminFormActionsService } from '../admin-form-actions.service';
import { AdminBulkActionDialogComponent, AdminBulkActionDialogData } from './admin-bulk-action-dialog.component';

const baseData = (overrides: Partial<AdminBulkActionDialogData> = {}): AdminBulkActionDialogData => ({
  formId: 32,
  formName: 'Service Level Benchmarks',
  yearId: 'year-1',
  scopeLabel: '2 selected ULB(s)',
  action: {
    action: 'RETURN_TO_ULB',
    label: 'Return to ULB',
    toStatus: 4,
    toStatusLabel: 'Returned',
    confirmText: 'The ULBs will be able to edit and resubmit this form.',
    remark: { label: 'Remark for the ULB', minLength: 10, maxLength: 200 },
    requestedBy: { label: 'Requested by', minLength: 3, maxLength: 200 },
    fromStatuses: [8],
  },
  items: [
    { ulbId: 'ulb-1', ulbName: 'Khowai', censusCode: '800001', expectedStatus: 8 },
    { ulbId: 'ulb-2', ulbName: 'Melaghar', censusCode: 'SB2', expectedStatus: 8 },
  ],
  excluded: [],
  ...overrides,
});

const result: AdminFormBulkResult = {
  batchId: 'batch-1',
  total: 2,
  succeeded: 1,
  failed: 1,
  results: [
    { ulbId: 'ulb-1', ulbName: 'Khowai', success: true },
    { ulbId: 'ulb-2', ulbName: 'Melaghar', success: false, error: 'This ULB is in a claim letter.' },
  ],
};

describe('AdminBulkActionDialogComponent', () => {
  let fixture: ComponentFixture<AdminBulkActionDialogComponent>;
  let component: AdminBulkActionDialogComponent;
  let performBulk: jasmine.Spy;
  let dialogRef: { close: jasmine.Spy; disableClose?: boolean };

  const create = async (data: AdminBulkActionDialogData) => {
    performBulk = jasmine.createSpy('performBulk').and.returnValue(of(result));
    dialogRef = { close: jasmine.createSpy('close') };
    await TestBed.configureTestingModule({
      imports: [AdminBulkActionDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: AdminFormActionsService, useValue: { performBulk } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminBulkActionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };
  const text = () => fixture.nativeElement.textContent as string;
  const fill = () => {
    component.remark.setValue('  Please correct the water supply figure.  ');
    component.requestedBy.setValue(' State Nodal Officer ');
  };

  it('lists every ULB it will change with its code, and the State-wide ones left out with their reason', async () => {
    await create(
      baseData({
        scopeLabel: 'all eligible ULBs in Tripura',
        excluded: [
          { ulbId: 'ulb-3', ulbName: 'Agartala', censusCode: '800003', reason: 'This ULB is in a claim letter.' },
          { ulbId: 'ulb-4', ulbName: 'Udaipur', censusCode: '', reason: 'This ULB is in a claim letter.' },
        ],
      }),
    );

    expect(text()).toContain('Return to ULB: all eligible ULBs in Tripura');
    expect(text()).toContain('Khowai (800001)');
    expect(text()).toContain('Melaghar (SB2)');
    expect(text()).toContain('Left out (2)');
    expect(text()).toContain('Agartala (800003) - This ULB is in a claim letter.');
    // No code, no empty brackets.
    expect(text()).toContain('Udaipur - This ULB is in a claim letter.');
  });

  it('does not call the API until the remark and requester meet the configured lengths', async () => {
    await create(baseData());
    component.remark.setValue('short');
    component.submit();
    fixture.detectChanges();

    expect(performBulk).not.toHaveBeenCalled();
    expect(text()).toContain('Remark for the ULB needs at least 10 characters.');
  });

  it('sends each ULB with the status the admin saw and the trimmed remark, then shows each outcome', async () => {
    await create(baseData());
    fill();
    component.submit();
    fixture.detectChanges();

    expect(performBulk).toHaveBeenCalledOnceWith(32, 'year-1', {
      action: 'RETURN_TO_ULB',
      items: [
        { ulbId: 'ulb-1', expectedStatus: 8 },
        { ulbId: 'ulb-2', expectedStatus: 8 },
      ],
      remark: 'Please correct the water supply figure.',
      requestedBy: 'State Nodal Officer',
    });
    expect(text()).toContain('1 of 2 ULB(s) moved to Returned');
    // The result has no code; it comes from the item that was sent.
    expect(text()).toContain('Melaghar (SB2) - This ULB is in a claim letter.');
    // Only Close shuts it now, handing back that a request was sent so the list reloads.
    expect(dialogRef.disableClose).toBeTrue();
    component.close();
    expect(dialogRef.close).toHaveBeenCalledWith({ sent: true, result });
  });

  it("can't be closed while the request runs", async () => {
    await create(baseData());
    const pending = new Subject<AdminFormBulkResult>();
    performBulk.and.returnValue(pending);
    fill();
    component.submit();

    expect(dialogRef.disableClose).toBeTrue();
    expect(component.remark.disabled).toBeTrue();
    pending.next(result);
    expect(component.result()).toEqual(result);
  });

  it('stays open with the message on an error, keeping the typed remark', async () => {
    await create(baseData());
    performBulk.and.returnValue(
      throwError(() => ({ status: 400, error: { message: 'Remark must be 10-200 characters.' } })),
    );
    fill();
    component.submit();
    fixture.detectChanges();

    expect(text()).toContain('Remark must be 10-200 characters.');
    // A 400 writes nothing, so no "may already have been changed" note.
    expect(text()).not.toContain('may already have been changed');
    expect(component.remark.value).toContain('Please correct');
    expect(component.remark.enabled).toBeTrue();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('after a network error or timeout, warns that some ULBs may be changed and hands back sent', async () => {
    await create(baseData());
    performBulk.and.returnValue(throwError(() => ({ status: 504, error: null })));
    fill();
    component.submit();
    fixture.detectChanges();

    expect(text()).toContain('Some ULBs may already have been changed; the list reloads when you close this.');
    // Esc or a backdrop click would skip the reload, so only the buttons close it.
    expect(dialogRef.disableClose).toBeTrue();
    component.close();
    expect(dialogRef.close).toHaveBeenCalledWith({ sent: true, result: null });
  });

  it("warns the same way for the interceptor's network error, which carries no status", async () => {
    await create(baseData());
    // customHttpInterceptor's status-0 branch: a message, no status.
    performBulk.and.returnValue(throwError(() => ({ error: { message: 'Failed to connect with Server' } })));
    fill();
    component.submit();
    fixture.detectChanges();

    expect(text()).toContain(
      'Failed to connect with Server Some ULBs may already have been changed; the list reloads when you close this.',
    );
    component.close();
    expect(dialogRef.close).toHaveBeenCalledWith({ sent: true, result: null });
  });

  it('offers no submit when a State has no eligible ULB, and cancelling hands back nothing', async () => {
    await create(baseData({ items: [] }));
    component.submit();

    expect(performBulk).not.toHaveBeenCalled();
    expect(text()).toContain('No ULB here can be changed right now.');
    component.close();
    expect(dialogRef.close).toHaveBeenCalledWith({ sent: false, result: null });
  });
});
