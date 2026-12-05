import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatSelectModule } from '@angular/material/select';
import { DigitizationV3OcrEngine } from './afs-digitization-v3.service';

export interface DigitizationV3RedigitizeDialogData {
  ulbName: string;
}

export const DIGITIZATION_V3_OCR_ENGINES: { value: DigitizationV3OcrEngine; label: string }[] = [
  { value: 'textract', label: 'Amazon Textract' },
  { value: 'sarvam', label: 'Sarvam AI (max 10 pages, no confidence score)' },
  { value: 'gemini', label: 'Gemini (reads PDF directly, cheapest, no confidence score)' },
];

/** Asks which OCR engine to re-digitize with. Closes with the engine, or undefined on cancel. */
@Component({
  standalone: true,
  selector: 'app-afs-digitization-v3-redigitize-dialog',
  imports: [FormsModule, MatButtonModule, MatDialogModule, MatFormFieldModule, MatSelectModule],
  template: `
    <h2 mat-dialog-title>Re-digitize {{ data.ulbName }}?</h2>
    <mat-dialog-content>
      <p>The PDF is processed again (OCR and Gemini are charged again) and the previous result is replaced.</p>
      <mat-form-field appearance="outline" class="w-100">
        <mat-label>OCR engine</mat-label>
        <mat-select [(ngModel)]="engine">
          @for (e of engines; track e.value) {
            <mat-option [value]="e.value">{{ e.label }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button mat-button type="button" mat-dialog-close>Cancel</button>
      <button mat-flat-button color="primary" type="button" (click)="submit()">Redigitize</button>
    </mat-dialog-actions>
  `,
})
export class AfsDigitizationV3RedigitizeDialogComponent {
  private readonly dialogRef =
    inject<MatDialogRef<AfsDigitizationV3RedigitizeDialogComponent, DigitizationV3OcrEngine>>(MatDialogRef);
  readonly data = inject<DigitizationV3RedigitizeDialogData>(MAT_DIALOG_DATA);
  readonly engines = DIGITIZATION_V3_OCR_ENGINES;

  engine: DigitizationV3OcrEngine = 'textract';

  submit(): void {
    this.dialogRef.close(this.engine);
  }
}
