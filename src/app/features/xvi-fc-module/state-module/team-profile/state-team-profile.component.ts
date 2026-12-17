import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, WritableSignal, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDividerModule } from '@angular/material/divider';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { noHtmlOrScript, noMongoOperators } from '../../../../auth/validators/auth-security.validators';
import { StateProfile, StateTeamProfileService } from './state-team-profile.service';

type CardKey = 'department' | 'pfms';

const EMPTY_PROFILE: StateProfile = {
  departmentName: '',
  departmentEmail: '',
  departmentAddress: '',
  slsCode: '',
  canEdit: false,
};

/** Mirrors the API's rules (xvi-fc/state-profile DTOs). */
export const DEPARTMENT_NAME_MAX = 200;
export const DEPARTMENT_EMAIL_MAX = 254;
export const DEPARTMENT_ADDRESS_MAX = 500;
export const SLS_CODE_MAX = 50;

/**
 * "Department details" and "PFMS linkage" cards on the State Team & Roles page. Values live on the State document;
 * only the State Admin saves or edits them (the API decides, via `canEdit`), everyone else on the team reads them.
 */
@Component({
  selector: 'app-state-team-profile',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatDividerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSnackBarModule,
  ],
  templateUrl: './state-team-profile.component.html',
  styleUrl: './state-team-profile.component.scss',
})
export class StateTeamProfileComponent implements OnInit {
  private readonly service = inject(StateTeamProfileService);
  private readonly fb = inject(FormBuilder);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  readonly status = signal<'loading' | 'ready' | 'error'>('loading');
  readonly profile = signal<StateProfile>(EMPTY_PROFILE);
  readonly editing = signal<Record<CardKey, boolean>>({ department: false, pfms: false });
  readonly saving = signal<Record<CardKey, boolean>>({ department: false, pfms: false });
  readonly saveError = signal<Record<CardKey, string | null>>({ department: null, pfms: null });

  readonly departmentForm = this.fb.nonNullable.group({
    departmentName: [
      '',
      [
        Validators.required,
        Validators.minLength(3),
        Validators.maxLength(DEPARTMENT_NAME_MAX),
        noHtmlOrScript,
        noMongoOperators,
      ],
    ],
    departmentEmail: ['', [Validators.required, Validators.email, Validators.maxLength(DEPARTMENT_EMAIL_MAX)]],
    departmentAddress: [
      '',
      [
        Validators.required,
        Validators.minLength(5),
        Validators.maxLength(DEPARTMENT_ADDRESS_MAX),
        noHtmlOrScript,
        noMongoOperators,
      ],
    ],
  });

  readonly pfmsForm = this.fb.nonNullable.group({
    slsCode: ['', [Validators.required, Validators.maxLength(SLS_CODE_MAX), Validators.pattern(/^[A-Z0-9]+$/)]],
  });

  readonly maxLengths = {
    departmentName: DEPARTMENT_NAME_MAX,
    departmentEmail: DEPARTMENT_EMAIL_MAX,
    departmentAddress: DEPARTMENT_ADDRESS_MAX,
    slsCode: SLS_CODE_MAX,
  };

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.status.set('loading');
    this.service
      .get()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (profile) => {
          this.applyProfile(profile);
          // An Admin with nothing saved yet starts in the form, not on an empty read-only view.
          this.editing.set({
            department: profile.canEdit && !this.hasDepartment(),
            pfms: profile.canEdit && !profile.slsCode,
          });
          this.status.set('ready');
        },
        error: () => this.status.set('error'),
      });
  }

  hasDepartment(): boolean {
    const p = this.profile();
    return !!(p.departmentName || p.departmentEmail || p.departmentAddress);
  }

  startEdit(card: CardKey): void {
    this.resetForm(card);
    this.patch(this.editing, card, true);
  }

  /** Cancel only exists once something is saved; it puts the saved values back. */
  cancelEdit(card: CardKey): void {
    this.resetForm(card);
    this.patch(this.saveError, card, null);
    this.patch(this.editing, card, false);
  }

  /** SLS Code: upper case with spaces removed while typing (same rule as the ULB's PFMS fields). */
  onSlsInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const cleaned = input.value.replace(/\s+/g, '').toUpperCase();
    input.value = cleaned;
    this.pfmsForm.controls.slsCode.setValue(cleaned);
  }

  save(card: CardKey): void {
    const form = card === 'department' ? this.departmentForm : this.pfmsForm;
    if (form.invalid) {
      form.markAllAsTouched();
      return;
    }
    this.patch(this.saving, card, true);
    this.patch(this.saveError, card, null);

    const request =
      card === 'department'
        ? this.service.saveDepartment(this.departmentForm.getRawValue())
        : this.service.savePfms(this.pfmsForm.getRawValue().slsCode);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (profile) => {
        this.patch(this.saving, card, false);
        // Reset only the saved card: the other card may hold unsaved input.
        this.applyProfile(profile, card);
        this.patch(this.editing, card, false);
        this.snackBar.open(card === 'department' ? 'Department details saved.' : 'SLS Code saved.', 'Dismiss', {
          duration: 4000,
          horizontalPosition: 'end',
          verticalPosition: 'top',
          panelClass: ['snack-success'],
        });
      },
      error: (err: HttpErrorResponse) => {
        this.patch(this.saving, card, false);
        this.patch(this.saveError, card, this.errorMessage(err));
      },
    });
  }

  fieldError(card: CardKey, control: string, label: string): string | null {
    const form: AbstractControl = card === 'department' ? this.departmentForm : this.pfmsForm;
    const ctrl = form.get(control);
    if (!ctrl?.touched || !ctrl.errors) return null;
    const e = ctrl.errors;
    if (e['required']) return `${label} is required.`;
    if (e['email']) return 'Enter a valid Email ID.';
    if (e['minlength']) return `${label} must be at least ${e['minlength'].requiredLength} characters.`;
    if (e['maxlength']) return `${label} can be at most ${e['maxlength'].requiredLength} characters.`;
    if (e['pattern']) return `${label} can have only letters and digits.`;
    return `${label} contains characters that are not allowed.`;
  }

  /** Puts the profile in place and resets the given card's form, or both when loading. */
  private applyProfile(profile: StateProfile, only?: CardKey): void {
    this.profile.set({ ...EMPTY_PROFILE, ...profile });
    if (only !== 'pfms') this.resetForm('department');
    if (only !== 'department') this.resetForm('pfms');
  }

  private resetForm(card: CardKey): void {
    const p = this.profile();
    if (card === 'department') {
      this.departmentForm.reset({
        departmentName: p.departmentName,
        departmentEmail: p.departmentEmail,
        departmentAddress: p.departmentAddress,
      });
    } else {
      this.pfmsForm.reset({ slsCode: p.slsCode });
    }
  }

  private patch<T>(sig: WritableSignal<Record<CardKey, T>>, card: CardKey, value: T): void {
    sig.update((current) => ({ ...current, [card]: value }));
  }

  private errorMessage(err: HttpErrorResponse): string {
    const message = (err.error as { message?: unknown } | null)?.message;
    if (Array.isArray(message) && message.length) return message.join(' ');
    if (typeof message === 'string' && message) return message;
    return 'Unable to save. Please try again.';
  }
}
