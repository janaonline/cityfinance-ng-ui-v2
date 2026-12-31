import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, TouchedChangeEvent } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { DateAdapter, MAT_DATE_FORMATS } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, filter, map, merge } from 'rxjs';

import { IState } from '../../../core/models/state/state';
import { StateService } from '../../../core/services/state/state.service';
import { provideMaterialThemeScope } from '../../../core/theming/material-theme.providers';
import { FileIconComponent } from '../../../shared/components/file-icon/file-icon.component';
import {
  UTC_ISO_DATE_FORMATS,
  UtcIsoDateAdapter,
} from '../../../shared/dynamic-form/components/date/utc-iso-date-adapter';
import { DndDirective } from '../../../shared/dynamic-form/components/file/dnd.directive';
import {
  ANNOUNCEMENT_LIMITS,
  ANNOUNCEMENT_ROLE_LABELS,
  ANNOUNCEMENT_THEME,
  AnnouncementAudience,
  AnnouncementErrors,
  AnnouncementPayload,
  AnnouncementRole,
  DEFAULT_EXPIRY_DAYS,
  checkAnnouncement,
  countWords,
  fileError,
  istDay,
} from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';

const CHECKED_FIELDS = ['title', 'message', 'roles', 'states', 'expiryDate'] as const;

/** "New announcement" form. Closes with `true` once published. */
@Component({
  selector: 'app-announcement-form-dialog',
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatRadioModule,
    MatSelectModule,
    DndDirective,
    FileIconComponent,
  ],
  providers: [
    ...provideMaterialThemeScope(ANNOUNCEMENT_THEME),
    { provide: DateAdapter, useClass: UtcIsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: UTC_ISO_DATE_FORMATS },
  ],
  templateUrl: './announcement-form-dialog.component.html',
  styleUrl: './announcement-form-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnnouncementFormDialogComponent implements OnInit {
  private readonly service = inject(AnnouncementsService);
  private readonly stateService = inject(StateService);
  private readonly dialogRef = inject<MatDialogRef<AnnouncementFormDialogComponent, boolean>>(MatDialogRef);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly limits = ANNOUNCEMENT_LIMITS;
  protected readonly roleOptions = Object.entries(ANNOUNCEMENT_ROLE_LABELS) as [AnnouncementRole, string][];
  protected readonly audienceOptions: [AnnouncementAudience, string][] = [
    ['EVERYONE', 'Everyone'],
    ['ROLES', 'Selected roles'],
    ['STATES', 'Selected States'],
  ];
  protected readonly theme = ANNOUNCEMENT_THEME;
  protected readonly tomorrow = toDate(istDay(1));

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: '',
    message: '',
    audience: 'EVERYONE' as AnnouncementAudience,
    roles: [[] as AnnouncementRole[]],
    states: [[] as string[]],
    hasExpiry: true,
    expiryDate: toDate(istDay(DEFAULT_EXPIRY_DAYS)) as Date | null,
  });
  protected readonly value = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });
  protected readonly words = computed(() => countWords(this.value().message));

  protected readonly stateOptions = signal<IState[]>([]);
  protected readonly statesFailed = signal(false);
  protected readonly file = signal<File | null>(null);

  protected readonly errors = signal<AnnouncementErrors>({});
  /** Apart from `errors`, which follow what is typed: this one stays until the file changes. */
  protected readonly attachmentError = signal('');
  protected readonly formError = signal('');
  protected readonly publishing = signal(false);
  private submitted = false;

  static open(dialog: MatDialog): Observable<boolean> {
    return dialog
      .open<AnnouncementFormDialogComponent, void, boolean>(AnnouncementFormDialogComponent, {
        width: '640px',
        maxWidth: '95vw',
        panelClass: ANNOUNCEMENT_THEME,
        // A click outside must not throw away a typed message; Cancel closes it.
        disableClose: true,
        autoFocus: '#ann-title',
      })
      .afterClosed()
      .pipe(map((published) => published === true));
  }

  ngOnInit(): void {
    this.loadStates();
    const left = Object.values(this.form.controls).map((control) =>
      control.events.pipe(filter((event) => event instanceof TouchedChangeEvent)),
    );
    merge(this.form.valueChanges, ...left)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.recheck());
  }

  protected loadStates(): void {
    this.statesFailed.set(false);
    this.stateService
      .getStates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.stateOptions.set([...(res.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))),
        error: () => this.statesFailed.set(true),
      });
  }

  /** A wrong file is refused at once; a good one shows its name with a Remove button. */
  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.takeFile(input.files?.[0]);
    // So the same file can be picked again after a refusal or Remove.
    input.value = '';
  }

  protected takeFile(file: File | undefined): void {
    if (!file) return;
    const error = fileError(file);
    this.attachmentError.set(error);
    if (!error) this.file.set(file);
  }

  /** Also clears a refused file, so the announcement can go out without one. */
  protected removeFile(): void {
    this.file.set(null);
    this.attachmentError.set('');
    setTimeout(() => this.focus('.ann-drop'));
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }

  protected publish(): void {
    if (this.publishing()) return;
    this.submitted = true;
    this.formError.set('');
    const payload = this.payload();
    const errors = checkAnnouncement(payload);
    this.form.markAllAsTouched();
    this.showErrors(errors);
    // A refused file must not be dropped silently: a published announcement cannot be edited.
    if (Object.keys(errors).length || this.attachmentError()) {
      this.focusFirstError();
      return;
    }

    this.publishing.set(true);
    this.service.publish(payload, this.file()).subscribe({
      next: () => {
        this.snackBar.open(`Announcement published to ${this.audienceText(payload)}.`, '', { duration: 6000 });
        this.dialogRef.close(true);
      },
      error: (err: HttpErrorResponse) => {
        this.publishing.set(false);
        this.showServerError(err);
      },
    });
  }

  private payload(): AnnouncementPayload {
    const { title, message, audience, roles, states, hasExpiry, expiryDate } = this.form.getRawValue();
    return {
      title: title.trim(),
      message: message.trim(),
      audience,
      roles: audience === 'ROLES' ? roles : [],
      states: audience === 'STATES' ? states : [],
      expiryDate: hasExpiry ? toDay(expiryDate) : null,
    };
  }

  private audienceText(payload: AnnouncementPayload): string {
    if (payload.audience === 'EVERYONE') return 'everyone';
    if (payload.audience === 'ROLES') return payload.roles.map((r) => ANNOUNCEMENT_ROLE_LABELS[r]).join(', ');
    return payload.states.length === 1
      ? (this.stateOptions().find((s) => s._id === payload.states[0])?.name ?? '1 State')
      : `${payload.states.length} States`;
  }

  /** Errors follow what is typed: in the fields the user has left, and in all of them after the first Publish click. */
  private recheck(): void {
    const errors = checkAnnouncement(this.payload());
    if (!this.submitted) {
      for (const field of CHECKED_FIELDS) if (!this.form.controls[field].touched) delete errors[field];
    }
    this.showErrors(errors);
  }

  /** Marks the fields too, so Material shows them in red with the message below. */
  private showErrors(errors: AnnouncementErrors): void {
    this.errors.set(errors);
    for (const field of CHECKED_FIELDS) {
      this.form.controls[field].setErrors(errors[field] ? { announcement: true } : null);
    }
  }

  private showServerError(err: HttpErrorResponse): void {
    const fields = (err.error?.data?.errors ?? {}) as AnnouncementErrors;
    if (err.status === 413) this.attachmentError.set('This file is larger than 5 MB. Choose a smaller PDF.');
    else if (Object.keys(fields).length) {
      this.showErrors(fields);
      if (fields.file) this.attachmentError.set(fields.file);
    } else {
      this.formError.set(
        err.status === 403
          ? 'Your account cannot publish announcements.'
          : 'The announcement was not published. Check your connection and try again.',
      );
      return;
    }
    this.focusFirstError();
  }

  private focusFirstError(): void {
    setTimeout(() =>
      this.focus(
        '.mat-form-field-invalid :is(input, textarea, mat-select), .ann-drop--invalid, .ann-file--invalid button',
      ),
    );
  }

  private focus(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
}

/** The picker works with local dates, the API with YYYY-MM-DD days. */
function toDate(day: string): Date {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

function toDay(date: Date | null): string {
  if (!date) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}
