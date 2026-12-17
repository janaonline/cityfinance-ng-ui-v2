import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { lengthError } from '../admin-form-action-dialog/admin-form-action-dialog.component';
import {
  AdminFormBulkActionView,
  AdminFormBulkExcluded,
  AdminFormBulkItem,
  AdminFormBulkResult,
} from '../admin-form-actions.models';
import { AdminFormActionsService } from '../admin-form-actions.service';

export interface AdminBulkActionDialogData {
  formId: number;
  formName: string;
  yearId: string;
  action: AdminFormBulkActionView;
  /** Where the ULBs came from, for the heading, e.g. "3 selected ULBs" or "Tripura". */
  scopeLabel: string;
  items: AdminFormBulkItem[];
  /** A State-wide preview's left-out ULBs with their reason; empty for a selection. */
  excluded: AdminFormBulkExcluded[];
}

/** What the dialog hands back: whether a request was sent (the list then reloads), and its result if it came back. */
export interface AdminBulkActionDialogOutcome {
  sent: boolean;
  result: AdminFormBulkResult | null;
}

const MAY_HAVE_WRITTEN_NOTE = 'Some ULBs may already have been changed; the list reloads when you close this.';

/**
 * One configured admin action on many ULBs with one remark. Shows who it will reach (and, State-wide, who is left out
 * and why), calls the API itself, then shows each ULB's outcome. Once a request has been sent, only the dialog's own
 * buttons shut it, and they hand back `sent` so the list reloads.
 */
@Component({
  selector: 'app-admin-bulk-action-dialog',
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule],
  templateUrl: './admin-bulk-action-dialog.component.html',
  styleUrl: './admin-bulk-action-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminBulkActionDialogComponent {
  private readonly service = inject(AdminFormActionsService);
  private readonly dialogRef = inject(MatDialogRef<AdminBulkActionDialogComponent, AdminBulkActionDialogOutcome>);
  readonly data = inject<AdminBulkActionDialogData>(MAT_DIALOG_DATA);

  readonly remark = new FormControl('', { nonNullable: true });
  readonly requestedBy = new FormControl('', { nonNullable: true });
  readonly isSubmitting = signal(false);
  readonly submitted = signal(false);
  readonly formError = signal<string | null>(null);
  readonly result = signal<AdminFormBulkResult | null>(null);
  /** A request went out, even if it failed: some chunks may have committed before a timeout. */
  private readonly sent = signal(false);

  private readonly remarkValue = toSignal(this.remark.valueChanges, { initialValue: '' });
  private readonly requestedByValue = toSignal(this.requestedBy.valueChanges, { initialValue: '' });

  readonly remarkError = computed(() => lengthError(this.remarkValue(), this.data.action.remark));
  readonly requestedByError = computed(() => {
    const rule = this.data.action.requestedBy;
    return rule ? lengthError(this.requestedByValue(), rule) : null;
  });
  readonly remarkCount = computed(() => this.remarkValue().trim().length);
  readonly skipped = computed(() => this.result()?.results.filter((r) => !r.success) ?? []);
  /** The result rows carry no code, so they take it from the items that were sent. */
  private readonly codeById = new Map(this.data.items.map((item) => [item.ulbId, item.censusCode]));

  codeOf(ulbId: string): string {
    return this.codeById.get(ulbId) ?? '';
  }

  submit(): void {
    if (this.isSubmitting() || !this.data.items.length) return;
    this.submitted.set(true);
    if (this.remarkError() || this.requestedByError()) return;

    this.setSubmitting(true);
    this.sent.set(true);
    this.formError.set(null);
    const { formId, yearId, action, items } = this.data;

    this.service
      .performBulk(formId, yearId, {
        action: action.action,
        // Each ULB carries the status the admin saw, so one that moved since is skipped, never overwritten.
        items: items.map((item) => ({ ulbId: item.ulbId, expectedStatus: item.expectedStatus })),
        remark: this.remark.value.trim(),
        ...(action.requestedBy ? { requestedBy: this.requestedBy.value.trim() } : {}),
      })
      .subscribe({
        next: (result) => {
          this.isSubmitting.set(false);
          this.result.set(result);
        },
        error: (err: unknown) => {
          this.setSubmitting(false);
          const { status, error: body } = err as { status?: number; error?: { message?: string | string[] } };
          const message = Array.isArray(body?.message) ? body.message.join(' ') : body?.message;
          // A network error, timeout or 5xx may land after some chunks committed; a 400 or 409 writes nothing.
          // The shared interceptor drops `status` from a network error (status 0), so no status counts as unknown too.
          const mayHaveWritten = status === undefined || status === 0 || status >= 500;
          const base = message ?? `Unable to complete "${action.label}". Please try again.`;
          this.formError.set(mayHaveWritten ? `${base} ${MAY_HAVE_WRITTEN_NOTE}` : base);
        },
      });
  }

  close(): void {
    this.dialogRef.close({ sent: this.sent(), result: this.result() });
  }

  private setSubmitting(value: boolean): void {
    this.isSubmitting.set(value);
    // Esc or a backdrop click would close without `sent`, so the list wouldn't reload: off once a request went out.
    this.dialogRef.disableClose = value || this.sent();
    for (const control of [this.remark, this.requestedBy]) {
      if (value) control.disable({ emitEvent: false });
      else control.enable({ emitEvent: false });
    }
  }
}
