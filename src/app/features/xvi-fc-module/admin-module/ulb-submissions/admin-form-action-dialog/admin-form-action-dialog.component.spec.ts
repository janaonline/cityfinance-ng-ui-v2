import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { of, Subject, throwError } from 'rxjs';
import { AdminFormActionsService } from '../admin-form-actions.service';
import { AdminFormActionDialogComponent, AdminFormActionDialogData } from './admin-form-action-dialog.component';

const data: AdminFormActionDialogData = {
  formId: 32,
  formName: 'Service Level Benchmarks',
  yearId: 'year-1',
  ulbId: 'ulb-1',
  ulbName: 'Khowai',
  currentStatus: 8,
  currentStatusLabel: 'Approved by State',
  action: {
    action: 'RETURN_TO_ULB',
    label: 'Return to ULB',
    toStatus: 4,
    toStatusLabel: 'Returned',
    confirmText: 'The ULB will be able to edit and resubmit this form.',
    remark: { label: 'Remark for the ULB', minLength: 10, maxLength: 200 },
    requestedBy: { label: 'Requested by', minLength: 3, maxLength: 200 },
  },
};

describe('AdminFormActionDialogComponent', () => {
  let fixture: ComponentFixture<AdminFormActionDialogComponent>;
  let component: AdminFormActionDialogComponent;
  let perform: jasmine.Spy;
  let close: jasmine.Spy;
  let dialogRef: { close: jasmine.Spy; disableClose?: boolean };

  beforeEach(async () => {
    perform = jasmine.createSpy('perform').and.returnValue(of({ status: 4, statusLabel: 'Returned' }));
    close = jasmine.createSpy('close');
    dialogRef = { close };
    await TestBed.configureTestingModule({
      imports: [AdminFormActionDialogComponent],
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: AdminFormActionsService, useValue: { perform } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(AdminFormActionDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('shows the transition and the configured labels', () => {
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Approved by State');
    expect(text).toContain('Returned');
    expect(text).toContain('Remark for the ULB');
    expect(text).toContain('Requested by');
  });

  it('does not call the API until both fields meet the configured lengths', () => {
    component.remark.setValue('short');
    component.requestedBy.setValue('');
    component.submit();
    fixture.detectChanges();

    expect(perform).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('Remark for the ULB needs at least 10 characters.');
    expect(fixture.nativeElement.textContent).toContain('Requested by needs at least 3 characters.');
  });

  it('sends trimmed values with the status the page showed, then closes true', () => {
    component.remark.setValue('  Please correct the water supply figure.  ');
    component.requestedBy.setValue(' S. Das, Nodal Officer ');
    component.submit();

    expect(perform).toHaveBeenCalledWith(32, 'year-1', 'ulb-1', {
      action: 'RETURN_TO_ULB',
      expectedStatus: 8,
      remark: 'Please correct the water supply figure.',
      requestedBy: 'S. Das, Nodal Officer',
    });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('stays open with the server message and keeps the typed remark on an error', () => {
    perform.and.returnValue(throwError(() => ({ error: { message: 'This ULB is in a submitted claim letter.' } })));
    component.remark.setValue('Please correct the water supply figure.');
    component.requestedBy.setValue('S. Das');
    component.submit();
    fixture.detectChanges();

    expect(close).not.toHaveBeenCalled();
    expect(fixture.nativeElement.textContent).toContain('This ULB is in a submitted claim letter.');
    expect(component.remark.value).toBe('Please correct the water supply figure.');
    expect(component.remark.enabled).toBeTrue();
  });

  it("can't be closed with Esc or a backdrop click while the request runs", () => {
    const response = new Subject<never>();
    perform.and.returnValue(response);
    component.remark.setValue('Please correct the water supply figure.');
    component.requestedBy.setValue('S. Das');

    component.submit();
    expect(dialogRef.disableClose).toBeTrue();

    response.error({ error: { message: 'Something went wrong.' } });
    expect(dialogRef.disableClose).toBeFalse();
  });
});
