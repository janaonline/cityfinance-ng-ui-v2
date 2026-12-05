import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { DigitizationV3OcrEngine, DigitizationV3RunOptions } from './afs-digitization-v3.service';

export interface DigitizationV3RedigitizeDialogData {
  title: string;
  message: string;
  confirmLabel: string;
}

export const DIGITIZATION_V3_OCR_ENGINES: { value: DigitizationV3OcrEngine; label: string }[] = [
  { value: 'textract', label: 'Amazon Textract' },
  { value: 'sarvam', label: 'Sarvam AI (max 10 pages, no confidence score)' },
  { value: 'gemini', label: 'Gemini (reads PDF directly, cheapest, no confidence score)' },
];

/** Asks which OCR engine and validations to run. Closes with the options, or undefined on cancel. */
@Component({
  standalone: true,
  selector: 'app-afs-digitization-v3-redigitize-dialog',
  imports: [FormsModule, MatButtonModule, MatCheckboxModule, MatDialogModule, MatFormFieldModule, MatSelectModule],
  template: `
    <h2 mat-dialog-title>{{ data.title }}</h2>
    <mat-dialog-content>
      <p>{{ data.message }}</p>
      <mat-form-field appearance="outline" class="w-100">
        <mat-label>OCR engine</mat-label>
        <mat-select [(ngModel)]="options.ocrEngine">
          @for (e of engines; track e.value) {
            <mat-option [value]="e.value">{{ e.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
      <div class="d-flex flex-column">
        <mat-checkbox [(ngModel)]="options.enableValidation">
          Validation (Gemini cross-check against the PDF)
        </mat-checkbox>
        <mat-checkbox [(ngModel)]="options.enableArithmeticValidation">Arithmetic validation</mat-checkbox>
        <mat-checkbox [(ngModel)]="options.enableDocumentClassification">Document classification</mat-checkbox>
      </div>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button color="primary" type="button" (click)="submit()">{{ data.confirmLabel }}</button>
    </mat-dialog-actions>
  `,
})
export class AfsDigitizationV3RedigitizeDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<AfsDigitizationV3RedigitizeDialogComponent, DigitizationV3RunOptions>>(MatDialogRef);
  readonly data = inject<DigitizationV3RedigitizeDialogData>(MAT_DIALOG_DATA);
  readonly engines = DIGITIZATION_V3_OCR_ENGINES;

  options: DigitizationV3RunOptions = {
    ocrEngine: 'textract',
    enableValidation: true,
    enableArithmeticValidation: true,
    enableDocumentClassification: true,
  };

  submit(): void {
    this.dialogRef.close({ ...this.options });
  }
}
