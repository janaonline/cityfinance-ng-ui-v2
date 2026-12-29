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
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Observable, map } from 'rxjs';

import { IState } from '../../../core/models/state/state';
import { StateService } from '../../../core/services/state/state.service';
import {
  ANNOUNCEMENT_LIMITS,
  ANNOUNCEMENT_ROLE_LABELS,
  AnnouncementAudience,
  AnnouncementErrors,
  AnnouncementField,
  AnnouncementPayload,
  AnnouncementRole,
  DEFAULT_EXPIRY_DAYS,
  checkAnnouncement,
  countWords,
  fileError,
  istDay,
} from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';

/** "New announcement" form. Closes with `true` once published. */
@Component({
  selector: 'app-announcement-form-dialog',
  imports: [ReactiveFormsModule, MatDialogModule],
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
  protected readonly tomorrow = istDay(1);

  protected readonly form = inject(FormBuilder).nonNullable.group({
    title: '',
    message: '',
    audience: 'EVERYONE' as AnnouncementAudience,
    hasExpiry: true,
    expiryDate: istDay(DEFAULT_EXPIRY_DAYS),
  });
  protected readonly value = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });
  protected readonly words = computed(() => countWords(this.value().message));

  protected readonly roles = signal<ReadonlySet<AnnouncementRole>>(new Set());
  protected readonly states = signal<ReadonlySet<string>>(new Set());
  protected readonly stateOptions = signal<IState[]>([]);
  protected readonly statesFailed = signal(false);
  protected readonly file = signal<File | null>(null);

  protected readonly errors = signal<AnnouncementErrors>({});
  protected readonly formError = signal('');
  protected readonly publishing = signal(false);
  private submitted = false;

  static open(dialog: MatDialog): Observable<boolean> {
    return dialog
      .open<AnnouncementFormDialogComponent, void, boolean>(AnnouncementFormDialogComponent, {
        width: '680px',
        maxWidth: '96vw',
        // A click outside must not throw away a typed message; Cancel closes it.
        disableClose: true,
        autoFocus: '#ann-title',
      })
      .afterClosed()
      .pipe(map((published) => published === true));
  }

  ngOnInit(): void {
    this.loadStates();
    this.form.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.recheck());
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

  protected toggleRole(role: AnnouncementRole): void {
    this.roles.update((set) => toggled(set, role));
    this.recheck();
  }

  protected toggleState(id: string): void {
    this.states.update((set) => toggled(set, id));
    this.recheck();
  }

  /** A wrong file is refused at once; a good one shows its name with a Remove button. */
  protected onFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const error = fileError(file);
    this.setError('file', error);
    if (error) input.value = '';
    else this.file.set(file);
  }

  protected removeFile(): void {
    this.file.set(null);
    this.setError('file', '');
    setTimeout(() => this.focus('#ann-file'));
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
    this.errors.set(errors);
    if (Object.keys(errors).length) {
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
    const { title, message, audience, hasExpiry, expiryDate } = this.form.getRawValue();
    return {
      title: title.trim(),
      message: message.trim(),
      audience,
      roles: audience === 'ROLES' ? [...this.roles()] : [],
      states: audience === 'STATES' ? [...this.states()] : [],
      expiryDate: hasExpiry ? expiryDate : null,
    };
  }

  private audienceText(payload: AnnouncementPayload): string {
    if (payload.audience === 'EVERYONE') return 'everyone';
    if (payload.audience === 'ROLES') return payload.roles.map((r) => ANNOUNCEMENT_ROLE_LABELS[r]).join(', ');
    return payload.states.length === 1
      ? (this.stateOptions().find((s) => s._id === payload.states[0])?.name ?? '1 State')
      : `${payload.states.length} States`;
  }

  /** After the first Publish click, errors follow what is typed. */
  private recheck(): void {
    if (this.submitted) this.errors.set(checkAnnouncement(this.payload()));
  }

  private setError(field: AnnouncementField, message: string): void {
    this.errors.update((errors) => {
      const next = { ...errors };
      if (message) next[field] = message;
      else delete next[field];
      return next;
    });
  }

  private showServerError(err: HttpErrorResponse): void {
    const fields = (err.error?.data?.errors ?? {}) as AnnouncementErrors;
    if (err.status === 413) this.errors.set({ file: 'This file is larger than 5 MB. Choose a smaller PDF.' });
    else if (Object.keys(fields).length) this.errors.set(fields);
    else {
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
    setTimeout(() => this.focus('[aria-invalid="true"], [data-invalid="true"] input'));
  }

  private focus(selector: string): void {
    this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus();
  }
}

function toggled<T>(set: ReadonlySet<T>, item: T): ReadonlySet<T> {
  const next = new Set(set);
  if (!next.delete(item)) next.add(item);
  return next;
}
