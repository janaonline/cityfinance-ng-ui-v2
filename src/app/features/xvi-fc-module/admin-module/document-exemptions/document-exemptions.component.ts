import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MatCardModule } from '@angular/material/card';
import { MatChipsModule } from '@angular/material/chips';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { ActivatedRoute } from '@angular/router';
import { catchError, finalize, forkJoin, map, of } from 'rxjs';
import type { IState } from '../../../../core/models/state/state';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { themedDialogConfig } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { NoteDialogService } from '../../../../shared/components/note-dialog/note-dialog.service';
import { FileComponent } from '../../../../shared/dynamic-form/components/file/file.component';
import {
  isUploadedFileMetadata,
  type UploadedFileMetadata,
} from '../../../../shared/dynamic-form/components/file/file-metadata.types';
import type { FieldConfig } from '../../../../shared/dynamic-form/field.interface';
import { findRouteParam } from '../../mohua-module/route-params.util';
import { CountUpDirective, RevealDirective } from '../../mohua-module/state-detail/state-detail.directives';
import { XVIFC_LS_KEYS } from '../../shared/years-selection/years-selection.component';
import { UploadDocumentsService } from '../../ulb-module/ulb-forms/upload-documents/upload-documents.service';
import {
  type DocumentExemptionRow,
  DocumentExemptionsService,
  type ExemptableFormId,
  type ExemptionLetterLink,
} from './document-exemptions.service';

/** The admin security PIN's length; the server checks the PIN itself (AdminActionPinService). */
const ADMIN_PIN_LENGTH = 6;

/** The approval letter's size limit; the server checks it too. */
const LETTER_MAX_MB = 5;

/** The server's message for a refused save (wrong PIN, lockout, not configured), or a generic one. */
function serverMessage(err: unknown): string {
  if (err instanceof HttpErrorResponse && err.error && typeof err.error === 'object' && 'message' in err.error) {
    const message = (err.error as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
    if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
  }
  return 'Could not save the exemption. Please try again.';
}

/** A value the year picker stored, or '' when storage is empty or blocked. */
function readStoredText(key: string): string {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
}

const FORMS: ReadonlyArray<{ id: ExemptableFormId; label: string; type: 'audited' | 'provisional' }> = [
  { id: 30, label: 'Audited', type: 'audited' },
  { id: 31, label: 'Provisional', type: 'provisional' },
];

/** One exemption: one State, one document of one form, in the current cycle. */
export interface ExemptionEntry {
  stateId: string;
  stateName: string;
  formId: ExemptableFormId;
  formLabel: string;
  docKey: string;
  docLabel: string;
  /** MoHUA's approval letter; missing for exemptions added before letters were required. */
  letter: ExemptionLetterLink | null;
}

/** One State's exemptions, grouped by form for its card. */
export interface StateExemptionGroup {
  stateId: string;
  stateName: string;
  count: number;
  forms: Array<{ formId: ExemptableFormId; formLabel: string; entries: ExemptionEntry[] }>;
}

/**
 * ADMIN: which States' ULBs need not upload a given Audited / Provisional document (TS-1398), for example Karnataka ×
 * Cash Flow Statement under MoHUA's written exemption. Works on the cycle in the URL (e.g. 2026-27); its accounts years
 * come from each form's config (Audited FY 2024-25, Provisional FY 2025-26). Pick the Form first: the matching year is
 * selected for it, then State and Document. An exempt document is shown to those ULBs as "Exempted by request".
 */
@Component({
  selector: 'app-document-exemptions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CountUpDirective,
    FileComponent,
    FormsModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatCardModule,
    MatChipsModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    RevealDirective,
  ],
  templateUrl: './document-exemptions.component.html',
  styleUrl: './document-exemptions.component.scss',
})
export class DocumentExemptionsComponent implements OnInit {
  private readonly service = inject(DocumentExemptionsService);
  private readonly uploadDocuments = inject(UploadDocumentsService);
  private readonly stateService = inject(StateService);
  private readonly noteDialog = inject(NoteDialogService);
  /** Read while the component is created: themedDialogConfig uses inject(), which fails inside a click handler. */
  private readonly dialogConfig = themedDialogConfig();
  private readonly utility = inject(UtilityService);
  private readonly destroyRef = inject(DestroyRef);

  /** The cycle (design year) the admin is on; every exemption here belongs to it. */
  private readonly yearId = findRouteParam(inject(ActivatedRoute).snapshot, 'yearId');

  readonly forms = FORMS;
  /** For the summary band's count-up, which takes text. */
  readonly String = String;
  /** The cycle's label for the header pill (e.g. "FY-2026-27"), as the year picker stored it. */
  readonly yearLabel = readStoredText(XVIFC_LS_KEYS.selectedYearString);
  readonly states = signal<IState[]>([]);
  /** Each form's accounts year for this cycle, from its config (e.g. 30 → "2024-25", 31 → "2025-26"). */
  readonly accountsYears = signal<Record<ExemptableFormId, string>>({ 30: '', 31: '' });

  // The add bar. Form comes first; the Year follows it.
  readonly formId = signal<ExemptableFormId | null>(null);
  readonly stateId = signal('');
  readonly docKey = signal('');

  /** The approval letter (PDF), uploaded to storage by the shared file box before Add. */
  readonly letterField = {
    key: 'letter',
    label: '5 · Approval letter',
    formFieldType: 'file',
    allowedFileTypes: ['pdf'],
    maxFileSize: LETTER_MAX_MB,
    folderPath: 'xvi-fc/document-exemptions',
    appearance: { color: 'primary', variant: 'soft', icon: 'bi-file-earmark-pdf' },
  } as FieldConfig;
  readonly letterForm = new FormGroup({ letter: new FormControl<unknown>(null) });
  private readonly letterValue = toSignal(this.letterForm.controls.letter.valueChanges, { initialValue: null });
  readonly letter = computed<UploadedFileMetadata | null>(() => {
    const value = this.letterValue();
    return isUploadedFileMetadata(value) ? value : null;
  });

  /** This cycle's required documents per form, with their exempt States. */
  readonly docsByForm = signal<Record<ExemptableFormId, DocumentExemptionRow[]>>({ 30: [], 31: [] });
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly saving = signal(false);

  private readonly stateNames = computed(() => new Map(this.states().map((s) => [s._id, s.name])));

  /** The Year options: both forms' accounts years; only the chosen form's one is enabled (and selected). */
  readonly yearOptions = computed(() =>
    FORMS.map((form) => ({
      formId: form.id,
      label: this.accountsYears()[form.id],
      enabled: this.formId() === form.id,
    })).filter((option) => option.label),
  );

  readonly docOptions = computed(() => {
    const formId = this.formId();
    return formId ? this.docsByForm()[formId] : [];
  });

  /** Every exemption, sorted by State, then form, then document. */
  readonly entries = computed<ExemptionEntry[]>(() => {
    const docs = this.docsByForm();
    return FORMS.flatMap((form) =>
      docs[form.id].flatMap((doc) =>
        doc.exemptStateIds.map((stateId) => ({
          stateId,
          stateName: this.stateName(stateId),
          formId: form.id,
          formLabel: this.formLabel(form.id),
          docKey: doc.key,
          docLabel: doc.label,
          letter: doc.letters?.[stateId] ?? null,
        })),
      ),
    ).sort(
      (a, b) => a.stateName.localeCompare(b.stateName) || a.formId - b.formId || a.docLabel.localeCompare(b.docLabel),
    );
  });

  /** One card per State with an exemption, its documents listed per form (forms with none left out). */
  readonly groups = computed<StateExemptionGroup[]>(() => {
    const byState = new Map<string, ExemptionEntry[]>();
    for (const entry of this.entries()) byState.set(entry.stateId, [...(byState.get(entry.stateId) ?? []), entry]);
    return [...byState.values()].map((entries) => ({
      stateId: entries[0].stateId,
      stateName: entries[0].stateName,
      count: entries.length,
      forms: FORMS.map((form) => ({
        formId: form.id,
        formLabel: this.formLabel(form.id),
        entries: entries.filter((e) => e.formId === form.id),
      })).filter((f) => f.entries.length),
    }));
  });

  readonly search = signal('');

  /** The State cards whose State name matches the search. */
  readonly filteredGroups = computed(() => {
    const term = this.search().trim().toLowerCase();
    return term ? this.groups().filter((g) => g.stateName.toLowerCase().includes(term)) : this.groups();
  });

  /** Summary band: how many exemptions have their approval letter, and how many (older ones) do not. */
  readonly lettersOnFile = computed(() => this.entries().filter((e) => e.letter).length);
  readonly lettersMissing = computed(() => this.entries().length - this.lettersOnFile());

  readonly alreadyExempt = computed(() => {
    const doc = this.docOptions().find((d) => d.key === this.docKey());
    return !!doc && doc.exemptStateIds.includes(this.stateId());
  });

  readonly canAdd = computed(
    () =>
      !!this.formId() &&
      !!this.stateId() &&
      !!this.docKey() &&
      !!this.letter() &&
      !this.alreadyExempt() &&
      !this.saving(),
  );

  ngOnInit(): void {
    this.stateService
      .getStates()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.states.set([...(res?.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))),
        error: () => this.utility.triggerSnackbar('Could not load the list of States.', 'snackbar-danger'),
      });
    this.loadAccountsYears();
    this.load();
  }

  /** Picking a form selects its accounts year and clears the document (each form has its own list). */
  selectForm(formId: ExemptableFormId): void {
    this.formId.set(formId);
    this.docKey.set('');
  }

  /** "Audited · FY 2024-25", or just the form name until its year is known. */
  formLabel(formId: ExemptableFormId): string {
    const form = FORMS.find((f) => f.id === formId)?.label ?? '';
    const year = this.accountsYears()[formId];
    return year ? `${form} · FY ${year}` : form;
  }

  load(): void {
    this.docsByForm.set({ 30: [], 31: [] });
    if (!this.yearId) {
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    this.error.set(null);
    forkJoin({ 30: this.service.list(this.yearId, 30), 31: this.service.list(this.yearId, 31) })
      .pipe(
        finalize(() => this.loading.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (docs) => this.docsByForm.set(docs),
        error: () => this.error.set('Could not load the documents. Please try again.'),
      });
  }

  stateName(id: string): string {
    return this.stateNames().get(id) ?? 'Unknown State';
  }

  add(): void {
    const formId = this.formId();
    const doc = this.docOptions().find((d) => d.key === this.docKey());
    const letter = this.letter();
    if (!formId || !doc || !letter || !this.canAdd()) return;
    const stateId = this.stateId();
    this.change(
      formId,
      doc,
      stateId,
      true,
      {
        title: 'Add document exemption?',
        message:
          `ULBs of ${this.stateName(stateId)} will no longer be asked for ${doc.label} (${this.formLabel(formId)}). ` +
          `They can submit without it. Approval letter: ${letter.originalName}.`,
        confirmText: 'Add exemption',
      },
      'Exemption added.',
      () => {
        this.docKey.set('');
        this.letterForm.reset();
      },
      letter,
    );
  }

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
          `ULBs of ${entry.stateName} must upload ${entry.docLabel} (${entry.formLabel}) again before they submit. ` +
          'Forms they have already submitted are not reopened.',
        confirmText: 'Remove exemption',
      },
      'Exemption removed.',
    );
  }

  /** Each form's accounts year for this cycle, from its upload config (meta.documentYear). */
  private loadAccountsYears(): void {
    if (!this.yearId) return;
    const yearOf = (type: 'audited' | 'provisional') =>
      this.uploadDocuments.getUploadConfig(type, this.yearId).pipe(
        map((config) => config.documentYear ?? ''),
        catchError(() => of('')),
      );
    forkJoin({ 30: yearOf('audited'), 31: yearOf('provisional') })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((years) => this.accountsYears.set(years));
  }

  private change(
    formId: ExemptableFormId,
    doc: DocumentExemptionRow,
    stateId: string,
    exempt: boolean,
    dialog: { title: string; message: string; confirmText: string },
    done: string,
    onSaved?: () => void,
    letter?: UploadedFileMetadata,
  ): void {
    // The shared note dialog in PIN mode states the outcome and takes the security PIN. Only a PIN the server refuses
    // (422: wrong PIN or locked out) reopens it with the server's message; any other failure is shown and ends it.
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
            .save(this.yearId, formId, doc.key, stateId, exempt, pin, letter)
            .pipe(
              finalize(() => this.saving.set(false)),
              takeUntilDestroyed(this.destroyRef),
            )
            .subscribe({
              next: (rows) => {
                this.docsByForm.update((docs) => ({ ...docs, [formId]: rows }));
                onSaved?.();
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
