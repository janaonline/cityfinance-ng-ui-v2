import { Component, computed, DestroyRef, inject, input, output, signal, TemplateRef, viewChild } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  ConfirmDialogData,
  themedDialogConfig,
} from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { REVIEW_REMARKS_MAX_LENGTH } from '../../common/constants/review-remarks.constants';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';

/** What the reviewer confirmed in the Return dialog. */
export interface ReviewRejectEvent {
  remarks: string;
  /** TS-1490: PMU ticked "Mark ineligible" - every ULB of the State then sees the remarks on its Conditions page. */
  markIneligible: boolean;
}

const DEFAULT_APPROVE_CONFIRM_DIALOG: ConfirmDialogData = {
  title: 'Approve submission?',
  message: 'Please confirm you want to approve this submission.',
  confirmText: 'Yes, approve',
  cancelText: 'No, go back',
  confirmButtonColor: 'primary',
  icon: 'bi-check-circle-fill',
};

/**
 * Generic approve/reject action bar for any reviewer role (PMU, MoHUA, ...) reviewing any of the
 * 5 state-level forms. Approve is confirmed via the same `ConfirmDialogService` pattern SFC's own
 * finalSubmit uses; Return opens a dialog (remarks + "Mark ineligible") whose "Confirm Return" button IS the
 * confirmation gesture. Neither emits a success/failure toast itself — the parent owns the actual
 * approve/reject HTTP call and shows the real toast once its result is known (a toast fired here,
 * before that result exists, previously claimed success even when the call then failed). This
 * component only gates/confirms the user's intent and emits.
 */
@Component({
  selector: 'app-review-acknowledgment',
  standalone: true,
  imports: [MatButtonModule, MatDialogModule],
  templateUrl: './review-acknowledgment.component.html',
  styleUrl: './review-acknowledgment.component.scss',
})
export class ReviewAcknowledgmentComponent {
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  /** Must be resolved in this field-initializer injection context — see themedDialogConfig's own doc. */
  private readonly dialogConfig = themedDialogConfig();

  readonly canApprove = input(false);
  readonly canReject = input(false);
  readonly busy = input(false);
  readonly approveLabel = input('Approve');
  readonly rejectLabel = input('Return');
  readonly approveConfirmDialog = input<ConfirmDialogData>(DEFAULT_APPROVE_CONFIRM_DIALOG);

  readonly approveClicked = output<void>();
  /** Emits the trimmed remarks (and the "Mark ineligible" choice) once the reviewer confirms the Return dialog. */
  readonly rejectConfirmed = output<ReviewRejectEvent>();

  readonly remarksMaxLength = REVIEW_REMARKS_MAX_LENGTH;
  readonly rejectRemarks = signal('');
  readonly markIneligible = signal(false);

  private readonly rejectDialogTemplate = viewChild.required<TemplateRef<unknown>>('rejectDialog');
  private rejectDialogRef: MatDialogRef<unknown> | null = null;

  readonly canConfirmReject = computed(() => {
    const len = this.rejectRemarks().trim().length;
    return len > 0 && len <= REVIEW_REMARKS_MAX_LENGTH;
  });

  onApprove(): void {
    if (!this.canApprove() || this.busy()) return;
    this.confirmDialogService
      .confirm(this.approveConfirmDialog(), this.dialogConfig)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (!confirmed) return;
        // No optimistic snackbar here — the parent's own HTTP result (not yet known at this point)
        // decides success/failure and shows the real toast; an optimistic one here could claim
        // success on a call that then fails, and visually stomp the real error toast that follows.
        this.approveClicked.emit();
      });
  }

  onRejectStart(): void {
    if (!this.canReject() || this.busy() || this.rejectDialogRef) return;
    this.rejectDialogRef = this.dialog.open(this.rejectDialogTemplate(), {
      ...this.dialogConfig,
      width: '560px',
      maxWidth: '95vw',
      autoFocus: 'textarea',
      ariaLabelledBy: 'review-reject-dialog-title',
      // Closed only by Cancel, Escape while nothing is in flight, or the parent once the return succeeds -
      // never mid-request, so a failed return keeps the typed remarks.
      disableClose: true,
    });
    this.rejectDialogRef
      .keydownEvents()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((event) => {
        if (event.key === 'Escape') this.onRejectCancel();
      });
    // Cancel, Escape or a successful return all end here; a closed dialog drops what was typed.
    this.rejectDialogRef
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.rejectDialogRef = null;
        this.rejectRemarks.set('');
        this.markIneligible.set(false);
      });
  }

  onRejectCancel(): void {
    if (this.busy()) return;
    this.rejectDialogRef?.close();
  }

  onRejectConfirm(): void {
    const remarks = this.rejectRemarks().trim();
    if (!remarks || this.busy()) return;
    // No optimistic snackbar here — see onApprove()'s own comment; the parent's HTTP result decides
    // the real success/failure toast. Nor do we clear the input here — see resetReject()'s own doc:
    // a failed reject must not lose the reviewer's typed remarks.
    this.rejectConfirmed.emit({ remarks, markIneligible: this.markIneligible() });
  }

  /** Parent calls this once its reject HTTP call actually succeeds - only then is it safe to close
   *  the dialog and discard the typed remarks. Leaving it open across a failed attempt means the
   *  reviewer doesn't have to retype. */
  resetReject(): void {
    this.rejectDialogRef?.close();
  }

  onMarkIneligibleChange(event: Event): void {
    this.markIneligible.set((event.target as HTMLInputElement).checked);
  }

  onRemarksInput(event: Event): void {
    this.rejectRemarks.set((event.target as HTMLTextAreaElement).value);
  }
}
