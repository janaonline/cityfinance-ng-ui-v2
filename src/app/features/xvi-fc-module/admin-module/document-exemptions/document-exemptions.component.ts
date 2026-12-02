import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { finalize, forkJoin } from 'rxjs';
import type { IState } from '../../../../core/models/state/state';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { themedDialogConfig } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { NoteDialogService } from '../../../../shared/components/note-dialog/note-dialog.service';
import { findRouteParam } from '../../mohua-module/route-params.util';
import {
  type DocumentExemptionRow,
  DocumentExemptionsService,
  type ExemptableFormId,
  type YearOption,
} from './document-exemptions.service';

/** The admin security PIN's length; the server checks the PIN itself (AdminActionPinService). */
const ADMIN_PIN_LENGTH = 6;

/** The server's message for a refused save (wrong PIN, lockout, not configured), or a generic one. */
function serverMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object' && 'message' in err.error) {
    const message = (err.error as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
    if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  }
  return 'Could not save the exemption. Please try again.';
}

const FORMS: ReadonlyArray<{ id: ExemptableFormId; label: string }> = [
  { id: 30, label: 'Audited' },
  { id: 31, label: 'Provisional' },
];

/** One exemption as the table lists it: one State, one document of one form, in the chosen year. */
export interface ExemptionEntry {
  stateId: string;
  stateName: string;
  formId: ExemptableFormId;
  formLabel: string;
  docKey: string;
  docLabel: string;
}

/** One State's exemptions in the chosen year, grouped by form for its card. */
export interface StateExemptionGroup {
  stateId: string;
  stateName: string;
  count: number;
  forms: Array<{ formId: ExemptableFormId; formLabel: string; entries: ExemptionEntry[] }>;
}

/**
 * ADMIN: which States' ULBs need not upload a given Audited / Provisional document in a year (TS-1398), for example
 * Karnataka × Cash Flow Statement under MoHUA's written exemption. Pick State, Year, Form and Document to add one;
 * the table lists the chosen year's exemptions, each removable. An exempt document is shown to those ULBs as
 * "Exempted by request", cannot be uploaded and never blocks submission; ULBs of other States are unaffected.
 */
@Component({
  selector: 'app-document-exemptions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  templateUrl: './document-exemptions.component.html',
  styleUrl: './document-exemptions.component.scss',
})
export class DocumentExemptionsComponent implements OnInit {
  private readonly service = inject(DocumentExemptionsService);
  private readonly stateService = inject(StateService);
  private readonly noteDialog = inject(NoteDialogService);
  /** Read while the component is created: themedDialogConfig uses inject(), which fails inside a click handler. */
  private readonly dialogConfig = themedDialogConfig();
  private readonly utility = inject(UtilityService);
  private readonly destroyRef = inject(DestroyRef);

  readonly forms = FORMS;
  readonly states = signal<IState[]>([]);
  readonly years = signal<YearOption[]>([]);

  // The add bar. The year also decides which exemptions the table lists.
  readonly yearId = signal(findRouteParam(inject(ActivatedRoute).snapshot, 'yearId'));
  readonly stateId = signal('');
  readonly formId = signal<ExemptableFormId>(30);
  readonly docKey = signal('');

  /** The chosen year's required documents per form, with their exempt States. */
  readonly docsByForm = signal<Record<ExemptableFormId, DocumentExemptionRow[]>>({ 30: [], 31: [] });
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  private readonly stateNames = computed(() => new Map(this.states().map((s) => [s._id, s.name])));

  /** The chosen year as the table shows it, e.g. "2026-27". */
  readonly yearLabel = computed(() => this.years().find((y) => y._id === this.yearId())?.year ?? '');

  /** The Document dropdown: the chosen form's documents. */
  readonly docOptions = computed(() => this.docsByForm()[this.formId()]);

  /** Every exemption of the chosen year, sorted by State, then form, then document. */
  readonly entries = computed<ExemptionEntry[]>(() => {
    const docs = this.docsByForm();
    return FORMS.flatMap((form) =>
      docs[form.id].flatMap((doc) =>
        doc.exemptStateIds.map((stateId) => ({
          stateId,
          stateName: this.stateName(stateId),
          formId: form.id,
          formLabel: form.label,
          docKey: doc.key,
          docLabel: doc.label,
        })),
      ),
    ).sort(
      (a, b) => a.stateName.localeCompare(b.stateName) || a.formId - b.formId || a.docLabel.localeCompare(b.docLabel),
    );
  });

  /** The cards: one per State with an exemption, each listing its documents per form (forms with none left out). */
  readonly groups = computed<StateExemptionGroup[]>(() => {
    const byState = new Map<string, ExemptionEntry[]>();
    for (const entry of this.entries()) byState.set(entry.stateId, [...(byState.get(entry.stateId) ?? []), entry]);
    return [...byState.values()].map((entries) => ({
      stateId: entries[0].stateId,
      stateName: entries[0].stateName,
      count: entries.length,
      forms: FORMS.map((form) => ({
        formId: form.id,
        formLabel: form.label,
        entries: entries.filter((e) => e.formId === form.id),
      })).filter((f) => f.entries.length),
    }));
  });

  /** True when the picked State is already exempt from the picked document. */
  readonly alreadyExempt = computed(() => {
    const doc = this.docOptions().find((d) => d.key === this.docKey());
    return !!doc && doc.exemptStateIds.includes(this.stateId());
  });

  readonly canAdd = computed(
    () => !!this.stateId() && !!this.yearId() && !!this.docKey() && !this.alreadyExempt() && !this.saving(),
  );

  ngOnInit(): void {
    this.stateService
      .getStates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.states.set([...(res?.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))),
        error: () => this.utility.triggerSnackbar('Could not load the list of States.', 'snackbar-danger'),
      });
    this.service
      .years()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (years) => this.years.set(years ?? []),
        error: () => this.utility.triggerSnackbar('Could not load the list of years.', 'snackbar-danger'),
      });
    this.load();
  }

  selectYear(yearId: string): void {
    this.yearId.set(yearId);
    this.docKey.set('');
    this.load();
  }

  selectForm(formId: number): void {
    this.formId.set(formId === 31 ? 31 : 30);
    this.docKey.set('');
  }

  /** Bumped on every load: a slower, older load (e.g. the year before the admin switched) never touches the page. */
  private loadSeq = 0;

  /** Loads both forms' documents for the chosen year. */
  load(): void {
    const seq = ++this.loadSeq;
    const isLatest = () => seq === this.loadSeq;
    const yearId = this.yearId();
    this.docsByForm.set({ 30: [], 31: [] });
    if (!yearId) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    forkJoin({ 30: this.service.list(yearId, 30), 31: this.service.list(yearId, 31) })
      .pipe(
        finalize(() => {
          if (isLatest()) this.loading.set(false);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (docs) => {
          if (isLatest()) this.docsByForm.set(docs);
        },
        error: () => {
          if (isLatest()) this.error.set('Could not load the documents for this year. Please try again.');
        },
      });
  }

  stateName(id: string): string {
    return this.stateNames().get(id) ?? 'Unknown State';
  }

  /** Adds the picked State to the picked document's exemption, after confirming what the ULBs will see. */
  add(): void {
    const doc = this.docOptions().find((d) => d.key === this.docKey());
    if (!doc || !this.canAdd()) return;
    const stateId = this.stateId();
    const what = this.describe(doc.label, this.formId());
    this.change(
      this.formId(),
      doc,
      stateId,
      true,
      {
        title: 'Add document exemption?',
        message: `ULBs of ${this.stateName(stateId)} will no longer be asked for ${what}. They can submit without it.`,
        confirmText: 'Add exemption',
      },
      'Exemption added.',
      () => this.docKey.set(''),
    );
  }

  /** Removes one State from one document's exemption, after confirming what the ULBs will see. */
  remove(entry: ExemptionEntry): void {
    const doc = this.docsByForm()[entry.formId].find((d) => d.key === entry.docKey);
    if (!doc || this.saving()) return;
    this.change(
      entry.formId,
      doc,
      entry.stateId,
      false,
      {
        title: 'Remove document exemption?',
        message:
          `ULBs of ${entry.stateName} must upload ${this.describe(entry.docLabel, entry.formId)} again before they ` +
          'submit. Forms they have already submitted are not reopened.',
        confirmText: 'Remove exemption',
      },
      'Exemption removed.',
    );
  }

  private describe(docLabel: string, formId: ExemptableFormId): string {
    const form = FORMS.find((f) => f.id === formId)?.label ?? '';
    const year = this.yearLabel();
    return `${docLabel} (${form}${year ? `, ${year}` : ''})`;
  }

  private change(
    formId: ExemptableFormId,
    doc: DocumentExemptionRow,
    stateId: string,
    exempt: boolean,
    dialog: { title: string; message: string; confirmText: string },
    done: string,
    onSaved?: () => void,
  ): void {
    const yearId = this.yearId();
    // The shared note dialog in PIN mode states the outcome and takes the security PIN. Only a PIN the server refuses
    // (422: wrong PIN or locked out) reopens it with the server's message so the admin can try again; any other
    // failure (PIN not configured, a State that no longer exists, no connection) is shown and ends the attempt.
    const askForPin = (errorText = ''): void => {
      this.noteDialog
        .prompt(
          { ...dialog, cancelText: 'Cancel', pinLength: ADMIN_PIN_LENGTH, errorText },
          { ...this.dialogConfig, width: '460px', maxWidth: '95vw' },
        )
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((pin) => {
          if (!pin) return;
          this.saving.set(true);
          this.service
            .save(yearId, formId, doc.key, stateId, exempt, pin)
            .pipe(
              finalize(() => this.saving.set(false)),
              takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
              next: (rows) => {
                // The change was saved for `yearId`; if the admin has since picked another year, leave that table
                // alone (it reloaded on the switch) and only confirm the save.
                if (this.yearId() === yearId) {
                  this.docsByForm.update((docs) => ({ ...docs, [formId]: rows }));
                  onSaved?.();
                }
                this.utility.triggerSnackbar(done);
              },
              error: (err: unknown) => {
                if (err instanceof HttpErrorResponse && err.status === 422) {
                  askForPin(serverMessage(err));
                  return;
                }
                this.utility.triggerSnackbar(serverMessage(err), 'snackbar-danger');
              },
            });
        });
    };
    askForPin();
  }
}
