import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ReviewAcknowledgmentComponent, ReviewRejectEvent } from './review-acknowledgment.component';

describe('ReviewAcknowledgmentComponent - Return dialog (TS-1490)', () => {
  let fixture: ComponentFixture<ReviewAcknowledgmentComponent>;
  let component: ReviewAcknowledgmentComponent;
  let emitted: ReviewRejectEvent[];

  const dialogEl = () => document.querySelector<HTMLElement>('mat-dialog-container');
  const textarea = () => dialogEl()!.querySelector<HTMLTextAreaElement>('#review-reject-remarks')!;
  const checkbox = () => dialogEl()!.querySelector<HTMLInputElement>('#review-reject-mark-ineligible')!;
  const confirmButton = () => dialogEl()!.querySelector<HTMLButtonElement>('.reject-confirm-btn')!;

  const openDialog = async () => {
    fixture.nativeElement.querySelector('.reject-btn').click();
    fixture.detectChanges();
    await fixture.whenStable();
  };

  const type = (value: string) => {
    textarea().value = value;
    textarea().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ReviewAcknowledgmentComponent],
      providers: [provideNoopAnimations()],
    }).compileComponents();

    fixture = TestBed.createComponent(ReviewAcknowledgmentComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('canReject', true);
    fixture.componentRef.setInput('canApprove', true);
    emitted = [];
    component.rejectConfirmed.subscribe((event) => emitted.push(event));
    fixture.detectChanges();
  });

  afterEach(() => TestBed.inject(MatDialog).closeAll());

  it('opens a dialog with the remarks box and an unticked "Mark ineligible" checkbox', async () => {
    await openDialog();

    expect(dialogEl()).not.toBeNull();
    expect(textarea()).toBeTruthy();
    expect(checkbox().checked).toBeFalse();
    expect(confirmButton().disabled).toBeTrue();
  });

  it('emits the trimmed remarks with markIneligible false by default', async () => {
    await openDialog();
    type('  Fix the figures.  ');

    confirmButton().click();

    expect(emitted).toEqual([{ remarks: 'Fix the figures.', markIneligible: false }]);
  });

  it('emits markIneligible true when the box is ticked, and says so on the button', async () => {
    await openDialog();
    type('Not eligible this cycle.');
    checkbox().click();
    fixture.detectChanges();

    expect(confirmButton().textContent).toContain('Return and mark ineligible');
    confirmButton().click();

    expect(emitted).toEqual([{ remarks: 'Not eligible this cycle.', markIneligible: true }]);
  });

  it('stays open with the typed text until the parent reports success, then closes and clears', async () => {
    await openDialog();
    type('Fix the figures.');
    checkbox().click();
    confirmButton().click();
    fixture.detectChanges();

    expect(dialogEl()).not.toBeNull();
    expect(component.rejectRemarks()).toBe('Fix the figures.');

    component.resetReject();
    fixture.detectChanges();
    await fixture.whenStable();

    expect(component.rejectRemarks()).toBe('');
    expect(component.markIneligible()).toBeFalse();
  });

  it('does not let Cancel close the dialog while the return is in flight', async () => {
    await openDialog();
    type('Fix the figures.');
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();

    component.onRejectCancel();
    fixture.detectChanges();

    expect(component.rejectRemarks()).toBe('Fix the figures.');
    expect(dialogEl()).not.toBeNull();
  });
});
