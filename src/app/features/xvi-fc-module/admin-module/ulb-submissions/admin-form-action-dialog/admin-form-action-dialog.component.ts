import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { AdminActionTextRule, AdminFormActionView } from '../admin-form-actions.models';
import { AdminFormActionsService } from '../admin-form-actions.service';

export interface AdminFormActionDialogData {
  formId: number;
  formName: string;
  yearId: string;
  ulbId: string;
  ulbName: string;
  currentStatus: number;
  currentStatusLabel: string;
  action: AdminFormActionView;
}

/** The remark / requested-by length message for an action's configured rule, or null; shared with the bulk dialog. */
export function lengthError(value: string, rule: AdminActionTextRule): string | null {
  const length = value.trim().length;
  if (length < rule.minLength) return `${rule.label} needs at least ${rule.minLength} characters.`;
  if (length > rule.maxLength) return `${rule.label} can be at most ${rule.maxLength} characters.`;
  return null;
}

/**
 * One configured admin action (e.g. Return to ULB). Fields, labels and limits come from the action's config.
 * Calls the API itself and stays open on an error, so the typed remark is never lost; closes `true` on success.
 */
@Component({
  selector: 'app-admin-form-action-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule],
  templateUrl: './admin-form-action-dialog.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminFormActionDialogComponent {
  private readonly service = inject(AdminFormActionsService);
  private readonly dialogRef = inject(MatDialogRef<AdminFormActionDialogComponent, boolean>);
  readonly data = inject<AdminFormActionDialogData>(MAT_DIALOG_DATA);

  readonly remark = new FormControl('', { nonNullable: true });
  readonly requestedBy = new FormControl('', { nonNullable: true });
  readonly isSubmitting = signal(false);
  readonly submitted = signal(false);
  readonly formError = signal<string | null>(null);

  private readonly remarkValue = toSignal(this.remark.valueChanges, { initialValue: '' });
  private readonly requestedByValue = toSignal(this.requestedBy.valueChanges, { initialValue: '' });

  readonly remarkError = computed(() => lengthError(this.remarkValue(), this.data.action.remark));
  readonly requestedByError = computed(() => {
    const rule = this.data.action.requestedBy;
    return rule ? lengthError(this.requestedByValue(), rule) : null;
  });
  readonly remarkCount = computed(() => this.remarkValue().trim().length);

  submit(): void {
    if (this.isSubmitting()) return;
    this.submitted.set(true);
    if (this.remarkError() || this.requestedByError()) return;

    this.setSubmitting(true);
    this.formError.set(null);
    const { formId, yearId, ulbId, action, currentStatus } = this.data;

    this.service
      .perform(formId, yearId, ulbId, {
        action: action.action,
        expectedStatus: currentStatus,
        remark: this.remark.value.trim(),
        ...(action.requestedBy ? { requestedBy: this.requestedBy.value.trim() } : {}),
      })
      .subscribe({
        next: () => {
          this.setSubmitting(false);
          this.dialogRef.close(true);
        },
        error: (err: unknown) => {
          this.setSubmitting(false);
          const body = (err as { error?: { message?: string | string[] } })?.error;
          const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
          this.formError.set(message ?? `Unable to complete "${action.label}". Please try again.`);
        },
      });
  }

  cancel(): void {
    this.dialogRef.close(false);
  }

  private setSubmitting(value: boolean): void {
    this.isSubmitting.set(value);
    // Esc or a backdrop click mid-request would close as "not done": no success message, no reload.
    this.dialogRef.disableClose = value;
    for (const control of [this.remark, this.requestedBy]) {
      if (value) control.disable({ emitEvent: false });
      else control.enable({ emitEvent: false });
    }
  }
}
