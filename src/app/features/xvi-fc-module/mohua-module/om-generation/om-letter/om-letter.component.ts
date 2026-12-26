import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormControl, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute } from '@angular/router';
import FileSaver from 'file-saver';
import type { JSONContent } from '@tiptap/core';
import { Observable, filter, finalize, map, of, switchMap, take } from 'rxjs';
import { UtilityService } from '../../../../../core/services/utility.service';
import { toUtcIsoDateString } from '../../../../../shared/dynamic-form/components/date/utc-iso-date-adapter';
import {
  ConfirmDialogComponent,
  ConfirmDialogData,
  LEAVE_PAGE_CONFIRM_DIALOG_DEFAULTS,
  themedDialogConfig,
} from '../../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import type { ConditionalFieldConfig } from '../../../dynamic-form-visibility.service';
import {
  ClaimLetterLetterFieldComponent,
  isBlankValue,
  letterFieldId,
} from '../../../state-module/claim-letter/components/letter-field/claim-letter-letter-field.component';
import { formatRupeesInCrore } from '../../claims-submission/claims-submission.models';
import { BackButtonComponent } from '../../../shared/back-navigation/back-button.component';
import { BackNavigationService } from '../../../shared/back-navigation/back-navigation.service';
import { MohuaPageLoaderComponent } from '../../page-loader/page-loader.component';
import { CountUpDirective, RevealDirective } from '../../state-detail/state-detail.directives';
import { OmDocumentComponent, OmEditor } from '../om-document/om-document.component';
import {
  OmGenerateDialogComponent,
  OmGenerateDialogData,
  OmGenerateDialogResult,
} from '../om-generate-dialog/om-generate-dialog.component';
import { OM_STATUS_LABEL, OmEditorValues, OmEditorView, OmHistoryRow, isIssued } from '../om-generation.models';
import { OmGenerationService } from '../om-generation.service';
import {
  OmSignedUploadDialogComponent,
  OmSignedUploadDialogData,
} from '../om-signed-upload-dialog/om-signed-upload-dialog.component';
import { OmRichEditorComponent } from '../om-rich-editor/om-rich-editor.component';
import { OmStepsComponent } from '../om-steps/om-steps.component';

/** The OM text's save state. */
type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'failed' | 'conflict';
/** The No./Dated boxes' save state (a separate request, so it never masks the text's state). */
type BoxState = 'idle' | 'saving' | 'saved' | 'failed';

const SAVE_TEXT: Record<SaveState, string> = {
  idle: 'Changes save automatically',
  dirty: 'Unsaved changes…',
  saving: 'Saving…',
  saved: 'All changes saved',
  failed: 'Could not save. Try again.',
  conflict: 'Changed in another window or by another user. Reload to continue.',
};
/** Autosave waits this long after the last keystroke (and saves at once when the editor loses focus). */
const AUTOSAVE_DELAY_MS = 2000;
const LOAD_ERROR = 'Could not load this Office Memorandum. Please try again.';
const GENERATE_ERROR = 'Could not generate the Office Memorandum. Please try again.';

/** One verified claim letter's OM: its ULBs (collapsible), the OM to fill in, Generate, the signed upload. */
@Component({
  selector: 'app-om-letter',
  imports: [
    BackButtonComponent,
    MatButtonModule,
    MatCardModule,
    MatTooltipModule,
    MohuaPageLoaderComponent,
    OmStepsComponent,
    OmDocumentComponent,
    OmRichEditorComponent,
    ClaimLetterLetterFieldComponent,
    RevealDirective,
    CountUpDirective,
  ],
  templateUrl: './om-letter.component.html',
  styleUrl: './om-letter.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OmLetterComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(OmGenerationService);
  private readonly dialog = inject(MatDialog);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly utilityService = inject(UtilityService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly backNavigation = inject(BackNavigationService);
  /** Must be resolved in this field-initializer injection context — see themedDialogConfig's own doc. */
  private readonly dialogConfig = themedDialogConfig();

  readonly mohuaRoute = this.route.parent;
  readonly formatCrore = formatRupeesInCrore;
  readonly statusLabel = OM_STATUS_LABEL;
  readonly claimLetterId = this.route.snapshot.paramMap.get('claimLetterId') ?? '';

  readonly view = signal<OmEditorView | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly editor = signal<OmEditor | null>(null);
  readonly saveState = signal<SaveState>('idle');
  readonly boxState = signal<BoxState>('idle');
  readonly generating = signal(false);
  readonly ulbsOpen = signal(false);
  /** The OM text handed to the editor: set on load, Generate and reset only (never from the editor's own changes). */
  readonly document = signal<JSONContent | null>(null);
  readonly resetting = signal(false);
  /** A PDF download is running: the text stays locked so the revision recorded for it is the one printed. */
  readonly downloading = signal(false);
  private revision = 0;
  private pending: JSONContent | null = null;
  private saving = false;
  private autosaveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Bumped on every box change so the required counter follows the controls. */
  private readonly tick = signal(0);
  private readonly saveState$ = toObservable(this.saveState);

  /** The text's state wins while it has something to say; then the boxes'. */
  readonly saveText = computed(() => {
    const text = this.saveState();
    const boxes = this.boxState();
    if (text === 'dirty' || text === 'saving' || text === 'failed' || text === 'conflict') return SAVE_TEXT[text];
    if (boxes !== 'idle') return SAVE_TEXT[boxes];
    return SAVE_TEXT[text];
  });
  readonly requiredKeys = computed(() =>
    (this.view()?.fields ?? []).filter((f) => f.required === true).map((f) => f.key),
  );
  readonly filledCount = computed(() => {
    this.tick();
    const controls = this.editor()?.controls ?? {};
    return this.requiredKeys().filter((key) => !isBlankValue(controls[key]?.value)).length;
  });
  /** What the No. / Dated chips in the text show: the boxes as typed, before they are saved. */
  readonly chipValues = computed<OmEditorValues>(() => {
    this.tick();
    const saved = this.view()?.values ?? { omNumber: null, omDate: null };
    const controls = this.editor()?.controls;
    if (!controls) return saved;
    const live = (key: keyof OmEditorValues) => (controls[key] ? serialize(controls[key].value) : saved[key]);
    return { omNumber: live('omNumber'), omDate: live('omDate') };
  });
  readonly issued = computed(() => isIssued(this.view()?.status ?? null));
  /** Set when the SO clicks Generate OM on this page: only then is the OM editable. */
  private readonly justGenerated = signal(false);
  /**
   * The OM is edited on the Generate OM page: as a draft, and straight after Generate (until the signed copy is
   * uploaded). A generated OM opened with View OM is read-only.
   */
  readonly editable = computed(() => {
    const status = this.view()?.status;
    return status === 'DRAFT' || (status === 'GENERATED' && this.justGenerated());
  });
  /**
   * Generate, download, upload and reset wait for the latest edit to be saved, so what they act on is what is on
   * screen. A conflict counts too: the text on screen is not what the server has. So does a reset or a PDF download
   * still running.
   */
  readonly editsPending = computed(
    () =>
      ['dirty', 'saving', 'failed', 'conflict'].includes(this.saveState()) ||
      this.boxState() === 'saving' ||
      this.resetting() ||
      this.downloading(),
  );
  readonly canGenerate = computed(
    () => !this.issued() && this.filledCount() === this.requiredKeys().length && !this.editsPending(),
  );
  /** Why Generate is disabled, for its tooltip (empty when it is enabled). */
  readonly generateHint = computed(() => {
    if (this.canGenerate()) return '';
    if (this.saveState() === 'conflict') return 'Reload to see the latest version first';
    if (this.editsPending()) return 'Waiting for your latest changes to save';
    return 'Fill in the OM No. first';
  });
  readonly totalClaimed = computed(() => (this.view()?.ulbs ?? []).reduce((sum, u) => sum + u.claimedAmount, 0));
  /** This letter's ULBs as a share of the State's ULBs: "20%", "<1%" for a sliver, null without a total. */
  readonly ulbShare = computed(() => {
    const content = this.view()?.content;
    if (!content?.stateUlbTotal) return null;
    const pct = (content.ulbCount / content.stateUlbTotal) * 100;
    return pct > 0 && pct < 1 ? '<1%' : `${Math.round(pct)}%`;
  });

  constructor() {
    // Leaving the page saves the last edit at once (the save is not cancelled with the page).
    this.destroyRef.onDestroy(() => this.flushDocument());
  }

  /** A browser refresh or tab close with an edit not yet saved asks the SO to stay. */
  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.pending || this.saving) event.preventDefault();
  }

  /** For the Back button, which asks before it goes back in history. */
  readonly canGoBack = (): Observable<boolean> => this.canLeave();

  /**
   * Route guard: leaving the page saves the last edit first and waits for it; if it fails (or the text is in
   * conflict) the SO is asked before the edit is lost.
   */
  canLeave(): Observable<boolean> {
    if (this.backNavigation.isGoingBack) return of(true); // the Back button has asked already
    this.flushDocument();
    return this.saveState$.pipe(
      // toObservable replays the last value its effect saw, which can predate the save just started: read the signal.
      map(() => this.saveState()),
      filter((state) => state !== 'dirty' && state !== 'saving'),
      take(1),
      switchMap((state) =>
        state === 'failed' || state === 'conflict'
          ? this.confirmDialog.confirm(LEAVE_PAGE_CONFIRM_DIALOG_DEFAULTS, this.dialogConfig)
          : of(true),
      ),
    );
  }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.clearAutosave();
    this.pending = null;
    this.loading.set(true);
    this.error.set(null);
    this.service
      .getEditor(this.claimLetterId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (view) => {
          this.applyView(view);
          this.loading.set(false);
        },
        error: () => {
          this.error.set(LOAD_ERROR);
          this.loading.set(false);
        },
      });
  }

  toggleUlbs(): void {
    this.ulbsOpen.update((open) => !open);
  }

  /** A box was left (or the date picked): saves just that box. */
  onFieldCommitted(key: string): void {
    const control = this.editor()?.controls[key];
    // A blank required box is still saved (as blank); only a value that breaks a rule is held back.
    if (!control || (control.invalid && !control.hasError('required'))) return;
    this.boxState.set('saving');
    this.service
      .saveDraft(this.claimLetterId, { [key]: serialize(control.value) })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (view) => {
          this.view.set(view);
          this.boxState.set('saved');
        },
        error: (err: HttpErrorResponse) => {
          this.boxState.set('failed');
          this.snack(err, 'Could not save the OM.');
        },
      });
  }

  /** Scrolls to and focuses the first required box still empty. */
  nextEmpty(): void {
    const controls = this.editor()?.controls ?? {};
    const key = this.requiredKeys().find((k) => isBlankValue(controls[k]?.value));
    if (!key) return;
    const el = document.getElementById(letterFieldId(key));
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el?.focus();
  }

  /** Confirm with the counts, then generate; the OM stays open here to edit, download and upload. */
  confirmGenerate(): void {
    const view = this.view();
    if (!view || !this.canGenerate()) return;
    this.dialog
      .open<OmGenerateDialogComponent, OmGenerateDialogData, OmGenerateDialogResult | undefined>(
        OmGenerateDialogComponent,
        {
          ...this.dialogConfig,
          data: { counts: view.counts },
          width: '520px',
          maxWidth: '95vw',
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result === 'generate') this.generate();
        if (result === 'preview') document.getElementById('om-text')?.scrollIntoView({ behavior: 'smooth' });
      });
  }

  /** The editor changed the OM: saved after a pause in typing. */
  onDocumentChange(document: JSONContent): void {
    // During a reset the editor is locked; a change arriving anyway must not be saved over the reset.
    if (this.saveState() === 'conflict' || this.resetting()) return;
    this.pending = document;
    this.saveState.set('dirty');
    this.clearAutosave();
    this.autosaveTimer = setTimeout(() => this.flushDocument(), AUTOSAVE_DELAY_MS);
  }

  /**
   * Saves the latest edit now (one save at a time; edits made meanwhile follow it). Not tied to the page's life, so
   * an edit made just before leaving still reaches the server.
   */
  flushDocument(): void {
    this.clearAutosave();
    if (!this.pending || this.saving || this.saveState() === 'conflict') return;
    const document = this.pending;
    this.pending = null;
    this.saving = true;
    this.saveState.set('saving');
    this.service.saveDocument(this.claimLetterId, document, this.revision).subscribe({
      next: (saved) => {
        this.saving = false;
        this.revision = saved.documentRevision;
        if (this.pending) this.flushDocument();
        else this.saveState.set('saved');
      },
      error: (err: HttpErrorResponse) => {
        this.saving = false;
        if (err.status === 409) {
          this.pending = null;
          this.saveState.set('conflict');
          this.snack(err, SAVE_TEXT.conflict);
          return;
        }
        this.pending ??= document;
        this.saveState.set('failed');
        this.snack(err, 'Could not save the OM.');
      },
    });
  }

  /** Confirm, then put the system OM text back (the edits are dropped, the reset is logged). */
  confirmReset(): void {
    if (this.resetting() || this.editsPending()) return;
    this.dialog
      .open<ConfirmDialogComponent, ConfirmDialogData, boolean>(ConfirmDialogComponent, {
        ...this.dialogConfig,
        width: '440px',
        maxWidth: '95vw',
        data: {
          title: 'Reset to the system draft?',
          message:
            'Every change made to this OM will be replaced by the text the portal generated. The OM number and date stay the same.',
          confirmText: 'Yes, reset',
          cancelText: 'No, keep my changes',
          confirmButtonColor: 'warn',
          icon: 'bi-arrow-counterclockwise',
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((ok) => {
        if (ok) this.reset();
      });
  }

  /** The OM's PDF (as edited, with the claim letter's ULB lists and annexures). */
  download(): void {
    const omId = this.view()?.omId;
    if (!omId || this.editsPending()) return;
    // Every edit is saved (editsPending) and the text stays locked until the PDF arrives, so it prints this revision.
    this.downloading.set(true);
    this.saveFile(
      this.service.downloadPdf(omId, this.revision).pipe(finalize(() => this.downloading.set(false))),
      'Office-Memorandum.pdf',
    );
  }

  /** Opens the signed upload for an OM already issued. */
  uploadSigned(): void {
    const view = this.view();
    if (!view?.omId || this.editsPending()) return;
    this.openUpload({
      omId: view.omId,
      refNo: view.refNo ?? '',
      ulbCount: view.content.ulbCount,
      // The revision of the PDF that was signed: an edit made after that download is a 409.
      documentRevision: this.service.downloadedRevision(view.omId, this.revision),
    });
  }

  /** Issues the OM and opens it in the editor; the PDF is downloaded from there once the SO is done. */
  private generate(): void {
    this.generating.set(true);
    this.service
      .generate(this.claimLetterId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (view) => {
          this.generating.set(false);
          this.justGenerated.set(true);
          this.applyView(view);
          this.utilityService.triggerSnackbar(
            'OM generated. Edit it below if needed, then download the PDF for signature.',
            'snackbar-success',
          );
        },
        error: (err: HttpErrorResponse) => {
          this.generating.set(false);
          this.snack(err, GENERATE_ERROR);
        },
      });
  }

  private reset(): void {
    // A save that started meanwhile would move the revision under the reset: wait for it (the button is disabled).
    if (this.saving || this.pending) return;
    this.clearAutosave();
    this.pending = null;
    this.resetting.set(true);
    this.service
      .resetDocument(this.claimLetterId, this.revision)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (saved) => {
          this.resetting.set(false);
          this.revision = saved.documentRevision;
          this.document.set(saved.document);
          this.saveState.set('saved');
        },
        error: (err: HttpErrorResponse) => {
          this.resetting.set(false);
          if (err.status === 409) this.saveState.set('conflict');
          this.snack(err, 'Could not reset the OM.');
        },
      });
  }

  private clearAutosave(): void {
    if (this.autosaveTimer) clearTimeout(this.autosaveTimer);
    this.autosaveTimer = null;
  }

  private openUpload(data: OmSignedUploadDialogData): void {
    this.dialog
      .open<OmSignedUploadDialogComponent, OmSignedUploadDialogData, OmHistoryRow | undefined>(
        OmSignedUploadDialogComponent,
        {
          ...this.dialogConfig,
          data,
          width: '560px',
          maxWidth: '95vw',
        },
      )
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => {
        if (!row) return;
        this.utilityService.triggerSnackbar('Signed OM uploaded.', 'snackbar-success');
        this.load();
      });
  }

  private applyView(view: OmEditorView): void {
    // The view replaces the text on screen, so no edit made against the old one may be saved over it.
    this.clearAutosave();
    this.pending = null;
    this.view.set(view);
    this.saveState.set('idle');
    this.boxState.set('idle');
    this.document.set(view.document);
    this.revision = view.documentRevision ?? 0;
    if (isIssued(view.status)) {
      this.editor.set(null);
      return;
    }
    const fields: Record<string, ConditionalFieldConfig> = {};
    const controls: Record<string, FormControl> = {};
    for (const field of view.fields) {
      const maxLength = field.validations?.find((v) => v.name === 'maxlength')?.validator;
      const control = new FormControl<unknown>(view.values[field.key as keyof typeof view.values] ?? null, [
        ...(field.required ? [Validators.required] : []),
        ...(typeof maxLength === 'number' ? [Validators.maxLength(maxLength)] : []),
      ]);
      control.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.tick.update((n) => n + 1));
      fields[field.key] = field;
      controls[field.key] = control;
    }
    this.editor.set({ fields, controls });
    this.tick.update((n) => n + 1);
  }

  private saveFile(request: Observable<{ blob: Blob; fileName: string | null }>, fallback: string): void {
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (file) => FileSaver.saveAs(file.blob, file.fileName ?? fallback),
      error: (err: HttpErrorResponse) => this.snack(err, 'Could not download the OM.'),
    });
  }

  private snack(err: HttpErrorResponse, fallback: string): void {
    const message = err.error?.message;
    this.utilityService.triggerSnackbar(typeof message === 'string' ? message : fallback, 'snackbar-danger');
  }
}

/** Blank → null; a picked date (Date) → that calendar day at UTC midnight, as the PDF prints it; text as typed. */
function serialize(value: unknown): string | null {
  if (isBlankValue(value)) return null;
  if (value instanceof Date) return toUtcIsoDateString(value) ?? null;
  return typeof value === 'string' ? value : String(value);
}
