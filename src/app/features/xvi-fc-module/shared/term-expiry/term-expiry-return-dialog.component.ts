import { Component, inject } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatButtonModule } from '@angular/material/button';

export interface TermExpiryReturnDialogData {
  /** e.g. "Return 12 rows", "Mark 4 ULBs for return". */
  title: string;
  /** One line on what happens next. */
  message: string;
  remark: string;
  confirmLabel: string;
  /** The API's own minimum (10 for the SO, 1 for PMU). */
  minLength: number;
}

/** Confirms a one-click return of flagged Elected Body terms, with one editable remark. Closes with the remark. */
@Component({
  selector: 'app-term-expiry-return-dialog',
  standalone: true,
  imports: [ReactiveFormsModule, MatDialogModule, MatButtonModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p class="small text-secondary mb-2">{{ data.message }}</p>
      <label class="form-label small fw-semibold" for="term-return-remark">Remark (shown to the State)</label>
      <textarea
        id="term-return-remark"
        class="form-control form-control-sm"
        rows="3"
        maxlength="1000"
        [formControl]="remark"
        [class.is-invalid]="remark.invalid && remark.touched"
        data-cy="term-return-remark"
      ></textarea>
      @if (remark.invalid && remark.touched) {
        <div class="invalid-feedback d-block">Enter at least {{ data.minLength }} characters.</div>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button matButton type="button" (click)="ref.close()">Cancel</button>
      <button matButton="filled" type="button" (click)="confirm()" data-cy="term-return-confirm">
        {{ data.confirmLabel }}
      </button>
    </mat-dialog-actions>
  `,
})
export class TermExpiryReturnDialogComponent {
  readonly data = inject<TermExpiryReturnDialogData>(MAT_DIALOG_DATA);
  readonly ref = inject<MatDialogRef<TermExpiryReturnDialogComponent, string>>(MatDialogRef);
  readonly remark = new FormControl(this.data.remark, {
    nonNullable: true,
    validators: [
      Validators.required,
      (control) => (control.value.trim().length < this.data.minLength ? { tooShort: true } : null),
    ],
  });

  confirm(): void {
    this.remark.markAsTouched();
    if (this.remark.invalid) return;
    this.ref.close(this.remark.value.trim());
  }
}
