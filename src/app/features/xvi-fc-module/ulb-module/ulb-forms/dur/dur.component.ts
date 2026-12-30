import {
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { AuthPermissionService } from '../../../../../core/auth/auth-permission.service';
import { UtilityService } from '../../../../../core/services/utility.service';
import { FileService } from '../../../../../shared/dynamic-form/components/file/file.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { SUPPRESS_ERROR_TOAST } from '../../../../../core/security/custom-http.interceptor';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EMPTY, Subscription, catchError, firstValueFrom, interval, switchMap } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import { XVIFC_LS_KEYS } from '../../../shared/years-selection/years-selection.component';
import { DocumentActionRowComponent } from '../../../../../shared/components/document-action-row/document-action-row.component';
import { isValidationFail } from '../../../../../shared/components/document-action-row/resolve-document-actions';
import type {
  ActionGate,
  DocumentRuntimeState,
  ResolvedDocumentAction,
} from '../../../../../shared/components/document-action-row/document-action-row.types';
import {
  UlbFormsDialogComponent,
  ULB_FORMS_DIALOG_PANEL_CLASS,
  type UlbFormsDialogData,
} from '../upload-documents/ulb-forms-dialog.component';
import { checkPdfHasContent } from '../../../../../shared/dynamic-form/utils/pdf-blank-check.util';
import { getMaxPageCountError } from '../upload-documents/upload-documents.component';
import { ExemptionNoticeComponent } from '../../../shared/exemption-notice/exemption-notice.component';
import {
  DiscretionaryExemptionStatus,
  discretionaryApprovedMessage,
  discretionaryPendingMessage,
  discretionaryRejectedNotice,
  isLockedByDiscretionaryExemption,
} from '../../../shared/exemption-notice/discretionary-exemption.util';

// ─── Model types ───────────────────────────────────────────────────────────

export type DurDocId = 'tiedGrant' | 'untiedGrant';

interface DurDocDef {
  /** Compact label shown in the step-3 upload list ("Tied grant *"). */
  shortLabel: string;
  templateLabel: string;
  templateUrl: string;
  allowedFileTypes: string[];
  maxFileSizeKb: number;
}

/** Field config fetched from GET xvi-fc/dur/form-config (formjson formId 36) — same shape used
 *  by Annual Account's upload-config (key/label/placeholder/required/allowedFileTypes/
 *  maxFileSize), plus `supportingContent` for the template-download link (the same mechanism
 *  FieldConfig already reserves for "template-download... action" — see field-config.type.ts). */
interface DurApiFieldConfig {
  key: DurDocId;
  label: string;
  placeholder?: string;
  required?: boolean;
  allowedFileTypes?: string[];
  maxFileSize?: number;
  supportingContent?: Array<{ type?: string; label?: string; url?: string }>;
}

/** Safety net used until the formjson fetch resolves, and if it ever fails — keeps the page
 *  usable rather than blocking on a fetch for what is fundamentally 2 fixed document slots. */
const FALLBACK_DUR_DOC_DEFS: Record<DurDocId, DurDocDef> = {
  tiedGrant: {
    shortLabel: 'Tied grant',
    templateLabel: 'Tied Grant Template',
    templateUrl: '',
    allowedFileTypes: ['pdf'],
    maxFileSizeKb: 5120,
  },
  untiedGrant: {
    shortLabel: 'Untied grant',
    templateLabel: 'Untied Grant Template',
    templateUrl: '',
    allowedFileTypes: ['pdf'],
    maxFileSizeKb: 5120,
  },
};
const DUR_DOC_IDS: DurDocId[] = ['tiedGrant', 'untiedGrant'];

type DocumentStatus = 'pending' | 'uploading' | 'processing' | 'passed' | 'failed' | 'error';

interface DurDocument {
  id: DurDocId;
  status: DocumentStatus;
  fileName: string | null;
  sizeKb: number | null;
  fileUrl: string | null;
  localPreviewUrl: string | null;
  versionLabel: string | null;
  version: number | null;
  uploadedAt: Date | null;
  uploadId: string | null;
  ocrProgressStep: string | null;
  /** 'PASS' / 'FAIL' from the OCR result; null while processing or after a technical failure. */
  validationStatus: string | null;
  validationDetails: string | null;
  failedChecks: string[];
  validationError: string | null;
  manualReviewDecision: { status: 'APPROVED' | 'RETURNED'; note: string | null } | null;
  isManualReviewRequested: boolean;
  manualReviewError: string | null;
  retryValidationCount: number;
  postRejectionAttemptsUsed: number;
  // Uploads that failed in a row (retries of the same file not counted); a pass resets it (server-side).
  failedUploadsInARow: number;
  manualReviewRejectionCount: number;
  uploadBlockedUntil: Date | null;
  // How many times this PASSED file may still be replaced, worked out by the server: 0 unless the form is returned.
  passedReplacementsLeft: number;
}

function emptyDoc(id: DurDocId): DurDocument {
  return {
    id,
    status: 'pending',
    fileName: null,
    sizeKb: null,
    fileUrl: null,
    localPreviewUrl: null,
    versionLabel: null,
    version: null,
    uploadedAt: null,
    uploadId: null,
    ocrProgressStep: null,
    validationStatus: null,
    validationDetails: null,
    failedChecks: [],
    validationError: null,
    manualReviewDecision: null,
    isManualReviewRequested: false,
    manualReviewError: null,
    retryValidationCount: 0,
    postRejectionAttemptsUsed: 0,
    failedUploadsInARow: 0,
    manualReviewRejectionCount: 0,
    uploadBlockedUntil: null,
    passedReplacementsLeft: 0,
  };
}

// Numeric FORM_STATUS values (src/common/constants/form-status.constants.ts on the backend) in
// which the ULB may still edit — mirrors canUlbEditForm.
// 14 = RETURNED_BY_PMU, 16 = RETURNED_BY_SO: PMU, or the MoHUA Section Officer via a claim letter, returned it.
const ULB_EDITABLE_STATUS_IDS: ReadonlySet<number> = new Set([1, 2, 4, 6, 14, 16]);
export const LOCKED_BANNER_MESSAGE: Readonly<Record<number, string>> = {
  3: 'This form has been submitted to State DMA and is now locked for review.',
  8: 'This form has been approved by your State DMA and is awaiting MoHUA review.',
  5: 'This form has been approved by the state and is now under review by MoHUA.',
  15: 'This form has been approved by the state and is now under review by MoHUA.',
  7: 'This form has been acknowledged by MoHUA. No further changes are needed.',
  12: 'Your ULB has been exempted from this requirement. No submission is needed.',
};

const DUR_FORM_LABEL = 'Detailed Utilisation Report';

const API = `${environment.api.url2}`;
const POLL_INTERVAL_MS = 5000;
const MAX_PDF_PAGES = 1000;
const MAX_MANUAL_REVIEW_ATTEMPTS = 3;
/** Mirrors the backend's DUR_MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW (common/utils/manual-review-cooldown.util.ts):
 *  DUR allows a manual review after 2 failed uploads in a row (Audited / Provisional need 3). */
const MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW = 2;
const MANUAL_REVIEW_COOLDOWN_HOURS = 24;
const MANUAL_REVIEW_SUPPORT_EMAIL = '16fc.grant@cityfinance.in';
/** Returned by the State (4), MoHUA (6), PMU (14) or the SO (16): each passed file may be replaced a limited number of times. */
const DUR_RETURNED_STATUS_IDS = new Set([4, 6, 14, 16]);

type DurDecision = { status: 'APPROVED' | 'RETURNED'; note: string | null };

/** DUR is decided as a whole. Only a State return marks stateDecision RETURNED; a MoHUA, PMU or SO return
 *  leaves it APPROVED, so the form's status decides whether its documents count as returned. */
export function durEffectiveDecision(statusId: number, stateDecision: DurDecision | null): DurDecision | null {
  return DUR_RETURNED_STATUS_IDS.has(statusId) ? { status: 'RETURNED', note: null } : stateDecision;
}
const PROCESSING_POLL_TIMEOUT_MS = 20 * 60 * 1000;

function unwrap<T>(response: unknown): T {
  const r = response as Record<string, unknown>;
  return (r && 'data' in r ? r['data'] : r) as T;
}

interface UlbDetails {
  ulbName: string;
  stateName: string;
  selectedYear: string;
}

@Component({
  selector: 'app-dur',
  standalone: true,
  imports: [
    DatePipe,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    DocumentActionRowComponent,
    ExemptionNoticeComponent,
  ],
  templateUrl: './dur.component.html',
  styleUrls: ['./dur.component.scss', '../upload-documents/upload-documents.component.scss'],
})
export class DurComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissions = inject(AuthPermissionService);
  private readonly utilityService = inject(UtilityService);
  private readonly fileService = inject(FileService);

  readonly canUpload = () =>
    this.permissions.canUploadDocuments() && !isLockedByDiscretionaryExemption(this.exemptionStatus());
  readonly canSubmit = () => this.permissions.canSubmitToStateDma();

  @ViewChild('fileInput') private readonly fileInputRef!: ElementRef<HTMLInputElement>;
  private pendingDocId: DurDocId | null = null;
  private pollingSub: Subscription | null = null;

  readonly isLoadingExisting = signal(true);
  readonly statusError = signal(false);
  readonly documents = signal<DurDocument[]>(DUR_DOC_IDS.map(emptyDoc));
  readonly durId = signal<string | null>(null);
  readonly currentFormStatusId = signal<number>(1);
  readonly currentFormStatusLabel = signal<string>('Not Started');
  readonly stateDecision = signal<{ status: 'APPROVED' | 'RETURNED'; note: string | null } | null>(null);
  readonly mohuaDecision = signal<{ status: 'APPROVED' | 'RETURNED'; note: string | null } | null>(null);
  /** PMU's return remark; the API sends it only while the form is at 14. */
  readonly returnInfo = signal<{ note: string | null } | null>(null);
  /** Replacements of each passed file allowed after a return (server's limit, for the messages). */
  readonly passedReplacementsLimit = signal(0);
  readonly isReturned = computed(() => DUR_RETURNED_STATUS_IDS.has(this.currentFormStatusId()));
  readonly effectiveDecision = computed(() => durEffectiveDecision(this.currentFormStatusId(), this.stateDecision()));
  /** The State's exemption request for this DUR (display only; the form's status is unchanged). */
  readonly exemptionStatus = signal<DiscretionaryExemptionStatus | null>(null);
  readonly exemptionMohuaRemarks = signal<string | null>(null);
  readonly ulbDetails = signal<UlbDetails | null>(this.loadUlbDetails());

  readonly actionGates = signal<readonly ActionGate[]>([]);
  readonly docConfig = signal<Record<DurDocId, DurDocDef>>(FALLBACK_DUR_DOC_DEFS);

  readonly durDocIds = DUR_DOC_IDS;

  docDef(id: DurDocId): DurDocDef {
    return this.docConfig()[id];
  }

  cancel(): void {
    this.router.navigate(['ulb-forms'], { relativeTo: this.route.parent });
  }

  readonly sectionLocked = computed(
    () =>
      !ULB_EDITABLE_STATUS_IDS.has(this.currentFormStatusId()) ||
      isLockedByDiscretionaryExemption(this.exemptionStatus()),
  );
  readonly lockedBannerMessage = computed(() =>
    this.exemptionStatus() === 'PENDING'
      ? discretionaryPendingMessage(DUR_FORM_LABEL)
      : (LOCKED_BANNER_MESSAGE[this.currentFormStatusId()] ?? 'This form is currently locked for review.'),
  );

  /** Exempted automatically as a new ULB (status 12), or by the State's request once MoHUA approved it. */
  readonly isExempted = computed(() => this.currentFormStatusId() === 12 || this.exemptionStatus() === 'APPROVED');
  readonly exemptionNoticeTitle = computed(() =>
    this.exemptionStatus() === 'APPROVED'
      ? 'Exempted from Detailed Utilisation Report - Discretionary Approval'
      : 'Exempted from Detailed Utilisation Report',
  );
  readonly exemptionNoticeMessage = computed(() =>
    this.exemptionStatus() === 'APPROVED'
      ? discretionaryApprovedMessage(DUR_FORM_LABEL)
      : 'your ULB is newly constituted and is automatically exempted from the Detailed Utilisation Report requirement. No submission is required for this form.',
  );
  readonly exemptionRejectedNotice = computed(() =>
    discretionaryRejectedNotice(
      this.exemptionStatus(),
      this.exemptionMohuaRemarks(),
      this.currentFormStatusId() === 1,
      DUR_FORM_LABEL,
    ),
  );

  // Shown when the form was just reopened (returned by the State 4, MoHUA 6, PMU 14 or the SO 16) — explains
  // why, even though the form itself is editable again at that point. PMU and the SO show as MoHUA. Mirrors
  // xvi-fc-bank-account.component.ts's returnNotice.
  readonly returnNotice = computed(() => {
    const status = this.currentFormStatusId();
    if (!DUR_RETURNED_STATUS_IDS.has(status)) return null;
    const actor = status === 4 ? 'the state' : 'MoHUA';
    const decision = status === 4 ? this.stateDecision() : status === 14 ? this.returnInfo() : this.mohuaDecision();
    const note = decision?.note ?? null;
    return note ? `Returned by ${actor}: ${note}` : `This form was returned by ${actor} for correction.`;
  });

  isAwaitingManualReview(doc: DurDocument): boolean {
    return doc.isManualReviewRequested && !doc.manualReviewDecision;
  }

  /** Only a real validation FAIL qualifies (the server refuses anything else); a technical failure
   *  keeps Retry / Re-upload instead. */
  isEligibleForManualReview(doc: DurDocument): boolean {
    return (
      doc.status === 'failed' &&
      isValidationFail(doc.validationStatus) &&
      // MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW uploads in a row; retries of the same file do not count (API rule).
      doc.failedUploadsInARow >= MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW
    );
  }

  isUploadBlocked(doc: DurDocument): boolean {
    return !!doc.uploadBlockedUntil && doc.uploadBlockedUntil.getTime() > Date.now();
  }

  manualReviewAttemptsExhausted(doc: DurDocument): boolean {
    return doc.postRejectionAttemptsUsed >= MAX_MANUAL_REVIEW_ATTEMPTS;
  }

  /** A passed document that can't be replaced: the form isn't returned, or the limit is used up. */
  passedReplacementsExhausted(doc: DurDocument): boolean {
    return doc.status === 'passed' && doc.passedReplacementsLeft === 0;
  }

  /** Tells the ULB how many times it can still replace this passed file. */
  replacementNote(doc: DurDocument): string | null {
    const left = doc.passedReplacementsLeft;
    if (doc.status !== 'passed' || left === 0 || !this.canUpload()) return null;
    return left === this.passedReplacementsLimit()
      ? `You can replace this file up to ${left} times before you submit.`
      : `You can replace this file ${left} more ${left === 1 ? 'time' : 'times'} before you submit.`;
  }

  readonly maxManualReviewAttempts = MAX_MANUAL_REVIEW_ATTEMPTS;
  readonly manualReviewCooldownHours = MANUAL_REVIEW_COOLDOWN_HOURS;
  readonly manualReviewSupportEmail = MANUAL_REVIEW_SUPPORT_EMAIL;

  canRequestManualReview(doc: DurDocument): boolean {
    if (doc.isManualReviewRequested) return false;
    if (this.isUploadBlocked(doc)) return false;
    if (doc.manualReviewDecision?.status === 'RETURNED') {
      // The server only accepts a real FAIL here too; a crash on the last upload means Re-upload.
      return this.manualReviewAttemptsExhausted(doc) && isValidationFail(doc.validationStatus);
    }
    return this.isEligibleForManualReview(doc);
  }

  private isProcessingTimedOut(doc: DurDocument): boolean {
    return !!doc.uploadedAt && Date.now() - doc.uploadedAt.getTime() > PROCESSING_POLL_TIMEOUT_MS;
  }

  private hasActivePolling(docs: readonly DurDocument[]): boolean {
    return docs.some((d) => d.status === 'processing' && !this.isProcessingTimedOut(d));
  }

  /** True for a passed document on a returned form that can still be replaced - the same condition that
   *  makes resolveDocumentActions() offer "Re-upload" instead of "Delete" (see toRuntimeState). */
  needsReupload(doc: DurDocument): boolean {
    return doc.status === 'passed' && doc.passedReplacementsLeft > 0 && this.effectiveDecision()?.status === 'RETURNED';
  }

  toRuntimeState(doc: DurDocument): DocumentRuntimeState {
    const processingStatusMap: Record<DocumentStatus, DocumentRuntimeState['processingStatus']> = {
      pending: 'NOT_STARTED',
      uploading: 'NOT_STARTED',
      error: 'NOT_STARTED',
      processing: 'PROCESSING',
      passed: 'PASSED',
      failed: 'FAILED',
    };
    return {
      docKey: doc.id,
      required: true,
      hasFile: doc.fileName !== null,
      processingStatus: processingStatusMap[doc.status],
      // DUR decides the whole form at once, not per document (see stateDecision) — projecting it
      // onto every document here is what makes the shared resolveDocumentActions() offer
      // "Re-upload" on a RETURNED form instead of "Delete" (its per-document-undecided fallback —
      // onDocAction() treats that "Delete" the same as "Re-upload" since DUR always needs a file).
      latestDecision: this.effectiveDecision(),
      isStale: false,
      manualReviewReturned: doc.manualReviewDecision?.status === 'RETURNED',
      isAwaitingManualReview: this.isAwaitingManualReview(doc),
      isEligibleForManualReview: this.isEligibleForManualReview(doc),
      manualReviewAttemptsExhausted: this.manualReviewAttemptsExhausted(doc),
      isUploadBlocked: this.isUploadBlocked(doc),
      passedReplacementsExhausted: this.passedReplacementsExhausted(doc),
    };
  }

  onDocAction(event: { action: ResolvedDocumentAction['action']; docKey: string }): void {
    const doc = this.documents().find((d) => d.id === event.docKey);
    const blockableActions = ['reupload', 'retry', 'delete'];
    if (doc && this.isAwaitingManualReview(doc) && blockableActions.includes(event.action)) return;
    if (doc && this.isUploadBlocked(doc) && blockableActions.includes(event.action)) return;

    switch (event.action) {
      // DUR has no separate "clear the file" step — the doc slot always needs a document, so
      // "delete" means picking a new file that overwrites it in place via confirm-upload.
      case 'upload':
      case 'reupload':
      case 'delete':
        if (!this.canUpload()) return;
        if (doc?.status === 'passed') void this.confirmReplacePassed(doc);
        else this.triggerUpload(event.docKey as DurDocId);
        return;
      case 'retry':
        if (!this.canUpload()) return;
        void this.retryUpload(event.docKey as DurDocId);
        return;
      default:
        return;
    }
  }

  readonly passedCount = computed(() => this.documents().filter((d) => d.status === 'passed').length);
  readonly totalCount = computed(() => this.documents().length);
  readonly progressPct = computed(() => Math.round((this.passedCount() / this.totalCount()) * 100));
  readonly allPassed = computed(() => this.passedCount() === this.totalCount());
  readonly hasProcessingDocs = computed(() =>
    this.documents().some((d) => d.status === 'processing' || d.status === 'uploading'),
  );
  readonly canConfirmSubmit = computed(() => this.allPassed());

  readonly hasUnsavedUploads = this.hasProcessingDocs;

  async ngOnInit(): Promise<void> {
    await Promise.all([this.loadFormConfig(), this.loadActionGates(), this.loadExistingData()]);
  }

  private async loadActionGates(): Promise<void> {
    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API}xvi-fc/dur/action-gates`));
      this.actionGates.set(unwrap<ActionGate[]>(result) ?? []);
    } catch (err) {
      console.error('[dur] failed to load action gates', err);
    }
  }

  /** Fetches document-slot labels/limits/template links from formjson (formId 36). Falls back to
   *  FALLBACK_DUR_DOC_DEFS on failure — this endpoint is a small, low-risk read (2 fixed fields),
   *  so a stale local copy is a better failure mode than blocking the whole upload page. */
  private async loadFormConfig(): Promise<void> {
    const designYearId = this.resolveDesignYearId();
    if (!designYearId) return;

    try {
      const result = await firstValueFrom(
        this.http.get<unknown>(`${API}xvi-fc/dur/form-config?yearId=${designYearId}`),
      );
      const cfg = unwrap<{ data: DurApiFieldConfig[] }>(result);
      const mapped = { ...FALLBACK_DUR_DOC_DEFS };
      for (const field of cfg?.data ?? []) {
        if (field.key !== 'tiedGrant' && field.key !== 'untiedGrant') continue;
        const template = field.supportingContent?.find((s) => s.type === 'template-download');
        mapped[field.key] = {
          shortLabel: field.label,
          templateLabel: template?.label ?? FALLBACK_DUR_DOC_DEFS[field.key].templateLabel,
          templateUrl: template?.url ?? '',
          allowedFileTypes: field.allowedFileTypes ?? FALLBACK_DUR_DOC_DEFS[field.key].allowedFileTypes,
          maxFileSizeKb: field.maxFileSize ?? FALLBACK_DUR_DOC_DEFS[field.key].maxFileSizeKb,
        };
      }
      this.docConfig.set(mapped);
    } catch (err) {
      console.error('[dur] failed to load form config, using fallback defs', err);
    }
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasProcessingDocs()) event.preventDefault();
  }

  /** ADMIN decides a manual review outside this page, so re-read the form when the ULB comes back
   *  to the tab while a review is pending. Skipped mid-upload so a local file isn't replaced. */
  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (document.visibilityState !== 'visible') return;
    const docs = this.documents();
    if (!docs.some((d) => this.isAwaitingManualReview(d)) || docs.some((d) => d.status === 'uploading')) return;
    void this.loadExistingData();
  }

  ngOnDestroy(): void {
    this.stopPolling();
    this.documents().forEach((d) => {
      if (d.localPreviewUrl) URL.revokeObjectURL(d.localPreviewUrl);
    });
  }

  triggerUpload(docId: DurDocId): void {
    this.pendingDocId = docId;
    this.fileInputRef.nativeElement.value = '';
    this.fileInputRef.nativeElement.click();
  }

  /** Replacing a passed file uses up one of a limited number of replacements, so ask before the file picker opens. */
  private async confirmReplacePassed(doc: DurDocument): Promise<void> {
    const leftAfter = doc.passedReplacementsLeft - 1;
    const data: UlbFormsDialogData = {
      title: 'Replace this file?',
      icon: { name: 'warning_amber', color: '#e53935' },
      description:
        "This file has already passed the checks. The new file will be checked again, and you can't go back to the current one. " +
        (leftAfter > 0
          ? `After this, you can replace it ${leftAfter} more ${leftAfter === 1 ? 'time' : 'times'} before you submit.`
          : 'This is the last time you can replace it. After this, the file is locked.'),
      buttons: [
        { label: 'Cancel', result: 'cancel', variant: 'stroked' },
        { label: 'Replace file', result: 'replace', variant: 'flat', color: 'warn' },
      ],
    };

    const result = await firstValueFrom(
      this.dialog
        .open<UlbFormsDialogComponent, UlbFormsDialogData, string>(UlbFormsDialogComponent, {
          data,
          disableClose: true,
          width: '500px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          panelClass: ULB_FORMS_DIALOG_PANEL_CLASS,
        })
        .afterClosed(),
    );
    if (result === 'replace') this.triggerUpload(doc.id);
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.pendingDocId) return;

    const docId = this.pendingDocId;
    this.pendingDocId = null;
    const existingDoc = this.documents().find((d) => d.id === docId);
    if (!existingDoc || this.isAwaitingManualReview(existingDoc) || this.isUploadBlocked(existingDoc)) return;
    // The server keeps a passed file until the new one is saved, so a failed attempt must not hide it.
    const passedDoc = existingDoc.status === 'passed' ? existingDoc : null;

    // Before the file check: an uploading card has no buttons, so a second file can't be picked meanwhile.
    this.documents.update((docs) =>
      docs.map((d) =>
        d.id === docId
          ? {
              ...emptyDoc(docId),
              status: 'uploading',
              fileName: file.name,
              localPreviewUrl: d.localPreviewUrl,
              manualReviewDecision: d.manualReviewDecision,
              postRejectionAttemptsUsed: d.postRejectionAttemptsUsed,
              failedUploadsInARow: d.failedUploadsInARow,
              manualReviewRejectionCount: d.manualReviewRejectionCount,
              uploadBlockedUntil: d.uploadBlockedUntil,
              passedReplacementsLeft: d.passedReplacementsLeft,
            }
          : d,
      ),
    );

    try {
      const validationMsg = await this.checkFileValidity(file, docId);
      if (validationMsg) {
        this.documents.update((docs) => docs.map((d) => (d.id === docId ? existingDoc : d)));
        if (passedDoc) this.utilityService.triggerSnackbar(validationMsg, 'snackbar-danger', { persistent: true });
        else this.setDocError(docId, validationMsg);
        return;
      }

      const ulbId = this.resolveUlbId();
      const stateId = this.resolveStateId();
      const designYearId = this.resolveDesignYearId();
      const financialYear = this.resolveFinancialYear();
      if (!ulbId || !stateId || !designYearId) throw new Error('Missing ulbId, stateId or designYearId');

      const uploadId = crypto.randomUUID();
      const folder = `xvi-fc/dur/${ulbId}/${designYearId}/${docId}`;
      const [presignData] = await firstValueFrom(
        this.fileService.getSignedUrls([
          { fileName: file.name, folder, mimeType: 'application/pdf', uploadId, expiresIn: 300 },
        ]),
      );
      const presignedUrl = presignData.url;
      const s3Key = presignData.path!;

      const s3Response = await fetch(presignedUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': 'application/pdf' },
      });
      if (!s3Response.ok) throw new Error(`S3 upload failed: ${s3Response.status}`);

      const confirmResult = await firstValueFrom(
        this.http.post<unknown>(`${API}xvi-fc/dur/confirm-upload`, {
          uploadId,
          s3Key,
          ulbId,
          stateId,
          designYearId,
          docId,
          financialYear,
          originalName: file.name,
          fileSize: file.size,
        }),
      );

      const upload = unwrap<{
        durId: string;
        uploadId: string;
        version: number;
        versionLabel: string;
        uploadedAt: string;
      }>(confirmResult);
      this.durId.set(upload.durId);

      const localPreviewUrl = URL.createObjectURL(file);

      this.documents.update((docs) =>
        docs.map((d) => {
          if (d.id !== docId) return d;
          if (d.localPreviewUrl) URL.revokeObjectURL(d.localPreviewUrl);
          return {
            ...d,
            status: 'processing' as DocumentStatus,
            fileName: file.name,
            sizeKb: Math.round((file.size / 1024) * 10) / 10,
            localPreviewUrl,
            versionLabel: upload.versionLabel,
            version: upload.version,
            uploadId: upload.uploadId,
            uploadedAt: new Date(upload.uploadedAt),
            ocrProgressStep: null,
            validationStatus: null,
            validationDetails: null,
            failedChecks: [],
          };
        }),
      );

      this.startPolling();
    } catch (err) {
      console.error('[dur-upload] failed', err);
      if (passedDoc) await this.restorePassedDoc(passedDoc, err);
      else this.setDocError(docId);
    }
  }

  /** Puts the passed file's card back after a failed replacement, then re-reads the form in case it changed. */
  private async restorePassedDoc(passedDoc: DurDocument, err: unknown): Promise<void> {
    this.documents.update((docs) => docs.map((d) => (d.id === passedDoc.id ? passedDoc : d)));
    // The interceptor already shows API errors, but not a lost connection or a failed S3 upload.
    if (!(err instanceof HttpErrorResponse)) {
      const connectionError = (err as { error?: { message?: string } } | null)?.error?.message;
      this.utilityService.triggerSnackbar(
        connectionError ?? 'Upload failed. Your earlier file is unchanged.',
        'snackbar-danger',
        { persistent: true },
      );
    }
    await this.loadExistingData();
  }

  async retryUpload(docId: DurDocId): Promise<void> {
    const doc = this.documents().find((d) => d.id === docId);
    if (!doc?.uploadId || !this.durId()) return;
    if (this.isAwaitingManualReview(doc)) return;
    if (this.isUploadBlocked(doc)) return;

    this.documents.update((docs) =>
      docs.map((d) =>
        d.id === docId
          ? {
              ...d,
              status: 'processing',
              uploadedAt: new Date(),
              ocrProgressStep: null,
              validationStatus: null,
              validationDetails: null,
              failedChecks: [],
              isManualReviewRequested: false,
              manualReviewError: null,
              retryValidationCount: d.retryValidationCount + 1,
            }
          : d,
      ),
    );

    try {
      await firstValueFrom(this.http.post(`${API}xvi-fc/dur/${this.durId()}/documents/${docId}/retry`, {}));
      this.startPolling();
    } catch (err) {
      console.error('[dur-retry] failed', err);
      this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, status: 'failed' } : d)));
    }
  }

  async requestManualReview(docId: DurDocId): Promise<void> {
    const durId = this.durId();
    if (!durId) return;

    const data: UlbFormsDialogData = {
      title: 'Request manual review?',
      icon: { name: 'support_agent', color: '#1976d2' },
      description:
        "Our team will verify this document manually and get back to you. Please expect a reply within 48 hours (weekends excluded). You'll receive an email notification too.",
      buttons: [
        { label: 'Cancel', result: 'cancel', variant: 'stroked' },
        { label: 'Request Manual Review', result: 'request', variant: 'flat' },
      ],
    };

    const result = await firstValueFrom(
      this.dialog
        .open<UlbFormsDialogComponent, UlbFormsDialogData, string>(UlbFormsDialogComponent, {
          data,
          disableClose: true,
          width: '500px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          panelClass: ULB_FORMS_DIALOG_PANEL_CLASS,
        })
        .afterClosed(),
    );
    if (result !== 'request') return;

    this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, manualReviewError: null } : d)));

    try {
      await firstValueFrom(
        this.http.post(
          `${API}xvi-fc/dur/${durId}/documents/${docId}/manual-review`,
          {},
          { context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true) },
        ),
      );
      this.documents.update((docs) =>
        docs.map((d) => (d.id === docId ? { ...d, isManualReviewRequested: true, manualReviewDecision: null } : d)),
      );
    } catch (err) {
      console.error('[dur-manual-review] request failed', err);
      const message =
        err instanceof HttpErrorResponse && typeof err.error?.message === 'string'
          ? err.error.message
          : 'Failed to request manual review. Please try again.';
      this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, manualReviewError: message } : d)));
    }
  }

  previewFile(doc: DurDocument): void {
    const url = doc.localPreviewUrl ?? doc.fileUrl;
    if (!url) return;
    window.open(url, '_blank', 'noopener');
  }

  async submitToState(): Promise<void> {
    const durId = this.durId();
    if (!durId || !this.canConfirmSubmit()) return;

    const confirmData: UlbFormsDialogData = {
      title: 'Submit to State DMA?',
      description:
        "You're about to send this DUR form to the State DMA for review. Once submitted, it cannot be revised until the State DMA sends it back for corrections.",
      buttons: [
        { label: 'Cancel', result: 'cancel', variant: 'stroked' },
        { label: 'Submit to State DMA', result: 'submit', variant: 'flat' },
      ],
    };

    const result = await firstValueFrom(
      this.dialog
        .open<UlbFormsDialogComponent, UlbFormsDialogData, string>(UlbFormsDialogComponent, {
          data: confirmData,
          disableClose: true,
          width: '500px',
          maxWidth: '95vw',
          maxHeight: '90vh',
          panelClass: ULB_FORMS_DIALOG_PANEL_CLASS,
        })
        .afterClosed(),
    );
    if (result !== 'submit') return;

    try {
      await firstValueFrom(this.http.post(`${API}xvi-fc/dur/${durId}/submit`, {}));
      await this.loadExistingData();
    } catch (err) {
      console.error('[dur-submit] failed', err);
      this.utilityService.triggerSnackbar('Unable to submit the DUR form. Please try again.', 'snackbar-danger');
    }
  }

  formatFileSize(sizeKb: number | null): string {
    if (sizeKb === null || sizeKb === undefined) return '';
    if (sizeKb < 1024) return `${sizeKb.toFixed(0)} KB`;
    return `${(sizeKb / 1024).toFixed(1)} MB`;
  }

  // ─── Private helpers ─────────────────────────────────────────────────────────

  private async loadExistingData(): Promise<void> {
    const ulbId = this.resolveUlbId();
    const designYearId = this.resolveDesignYearId();
    if (!ulbId || !designYearId) {
      this.isLoadingExisting.set(false);
      return;
    }

    const docsBefore = this.documents();
    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API}xvi-fc/dur/by-ulb/${ulbId}/${designYearId}`));
      // `id` is null when no DUR exists yet but the State has filed an exemption request for it.
      const status = unwrap<{
        id: string | null;
        currentFormStatus: number;
        currentFormStatusLabel: string;
        stateDecision: { status: 'APPROVED' | 'RETURNED'; note: string | null } | null;
        mohuaDecision: { status: 'APPROVED' | 'RETURNED'; note: string | null } | null;
        returnInfo?: { note: string | null } | null;
        passedReplacementsLimit?: number;
        documents: Array<{
          docId: DurDocId;
          processingStatus: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';
          currentUpload: {
            uploadId: string;
            version: number;
            versionLabel: string;
            file: { originalName: string; sizeKb: number; fileUrl?: string | null };
            ocrInfo: {
              progressStep: string | null;
              validationStatus?: string | null;
              validationDetails: string | null;
              failedChecks: string[];
              isManualReviewRequested: boolean;
            };
            retryValidationCount: number;
            uploadedAt: string;
          } | null;
          manualReviewDecision: { status: 'APPROVED' | 'RETURNED'; note: string | null } | null;
          postRejectionAttemptsUsed: number;
          failedUploadsInARow?: number;
          manualReviewRejectionCount: number;
          uploadBlockedUntil: string | null;
          passedReplacementsLeft?: number;
        }>;
        exemptionStatus?: DiscretionaryExemptionStatus | null;
        exemptionMohuaRemarks?: string | null;
      } | null>(result);

      if (!status) return;

      this.durId.set(status.id);
      this.exemptionStatus.set(status.exemptionStatus ?? null);
      this.exemptionMohuaRemarks.set(status.exemptionMohuaRemarks ?? null);
      this.currentFormStatusId.set(status.currentFormStatus);
      this.currentFormStatusLabel.set(status.currentFormStatusLabel);
      this.stateDecision.set(status.stateDecision);
      this.mohuaDecision.set(status.mohuaDecision);
      this.returnInfo.set(status.returnInfo ?? null);
      this.passedReplacementsLimit.set(status.passedReplacementsLimit ?? 0);

      this.documents.update((docs) =>
        docs.map((doc, i) => {
          // Still uploading, or changed since this request was sent: the card is newer than the response.
          if (doc.status === 'uploading' || doc !== docsBefore[i]) return doc;
          const saved = status.documents.find((d) => d.docId === doc.id);
          if (!saved?.currentUpload) return doc;
          const cu = saved.currentUpload;
          const sameUpload = cu.uploadId === doc.uploadId;
          if (!sameUpload && doc.localPreviewUrl) URL.revokeObjectURL(doc.localPreviewUrl);
          return {
            ...doc,
            status: this.backendStatusToLocal(saved.processingStatus),
            fileName: cu.file.originalName,
            sizeKb: cu.file.sizeKb,
            fileUrl: cu.file.fileUrl ?? null,
            localPreviewUrl: sameUpload ? doc.localPreviewUrl : null,
            versionLabel: cu.versionLabel,
            version: cu.version,
            uploadId: cu.uploadId,
            uploadedAt: new Date(cu.uploadedAt),
            ocrProgressStep: cu.ocrInfo?.progressStep ?? null,
            validationStatus: cu.ocrInfo?.validationStatus ?? null,
            validationDetails: cu.ocrInfo?.validationDetails ?? null,
            failedChecks: cu.ocrInfo?.failedChecks ?? [],
            isManualReviewRequested: cu.ocrInfo?.isManualReviewRequested ?? false,
            retryValidationCount: cu.retryValidationCount ?? 0,
            manualReviewDecision: saved.manualReviewDecision,
            postRejectionAttemptsUsed: saved.postRejectionAttemptsUsed ?? 0,
            failedUploadsInARow: saved.failedUploadsInARow ?? 0,
            manualReviewRejectionCount: saved.manualReviewRejectionCount ?? 0,
            uploadBlockedUntil: saved.uploadBlockedUntil ? new Date(saved.uploadBlockedUntil) : null,
            passedReplacementsLeft: saved.passedReplacementsLeft ?? 0,
          };
        }),
      );

      this.statusError.set(false);
      if (this.hasActivePolling(this.documents())) this.startPolling();
    } catch (err: unknown) {
      if ((err as { status?: number })?.status !== 404) {
        console.error('[dur-load] failed to load existing data', err);
        this.statusError.set(true);
      }
    } finally {
      this.isLoadingExisting.set(false);
    }
  }

  async retryLoadStatus(): Promise<void> {
    this.statusError.set(false);
    this.isLoadingExisting.set(true);
    await this.loadExistingData();
  }

  private startPolling(): void {
    if (this.pollingSub && !this.pollingSub.closed) return;
    const durId = this.durId();
    if (!durId) return;

    this.pollingSub = interval(POLL_INTERVAL_MS)
      .pipe(
        switchMap(() => {
          if (!this.hasActivePolling(this.documents())) {
            this.stopPolling();
            return EMPTY;
          }
          return this.http.get<unknown>(`${API}xvi-fc/dur/${durId}/status`).pipe(
            catchError((err) => {
              console.error('[dur-poll] status check failed', err);
              this.statusError.set(true);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          this.statusError.set(false);
          const status = unwrap<{
            documents: Array<{
              docId: DurDocId;
              processingStatus: string;
              currentUpload: {
                uploadId: string;
                ocrInfo: {
                  progressStep: string | null;
                  validationStatus?: string | null;
                  validationDetails: string | null;
                  failedChecks: string[];
                  isManualReviewRequested: boolean;
                };
                retryValidationCount: number;
              } | null;
              manualReviewDecision: { status: 'APPROVED' | 'RETURNED'; note: string | null } | null;
              postRejectionAttemptsUsed: number;
              failedUploadsInARow?: number;
              manualReviewRejectionCount: number;
              uploadBlockedUntil: string | null;
              passedReplacementsLeft?: number;
            }>;
          }>(result);
          if (!status?.documents) return;

          this.documents.update((docs) =>
            docs.map((doc) => {
              if (doc.status !== 'processing') return doc;
              const remote = status.documents.find((d) => d.docId === doc.id);
              if (!remote?.currentUpload || remote.currentUpload.uploadId !== doc.uploadId) return doc;

              const newStatus = this.backendStatusToLocal(
                remote.processingStatus as 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED',
              );
              const newUploadBlockedUntil = remote.uploadBlockedUntil ? new Date(remote.uploadBlockedUntil) : null;

              const unchanged =
                newStatus === doc.status &&
                (remote.currentUpload.ocrInfo?.progressStep ?? null) === doc.ocrProgressStep &&
                (remote.currentUpload.ocrInfo?.validationStatus ?? null) === doc.validationStatus &&
                (remote.currentUpload.ocrInfo?.validationDetails ?? null) === doc.validationDetails &&
                (remote.currentUpload.ocrInfo?.isManualReviewRequested ?? false) === doc.isManualReviewRequested &&
                (remote.currentUpload.retryValidationCount ?? 0) === doc.retryValidationCount &&
                (remote.postRejectionAttemptsUsed ?? 0) === doc.postRejectionAttemptsUsed &&
                (remote.failedUploadsInARow ?? 0) === doc.failedUploadsInARow &&
                (remote.manualReviewRejectionCount ?? 0) === doc.manualReviewRejectionCount &&
                newUploadBlockedUntil?.getTime() === doc.uploadBlockedUntil?.getTime() &&
                (remote.passedReplacementsLeft ?? 0) === doc.passedReplacementsLeft &&
                remote.manualReviewDecision?.status === doc.manualReviewDecision?.status;
              if (unchanged) return doc;

              return {
                ...doc,
                status: newStatus,
                ocrProgressStep: remote.currentUpload.ocrInfo?.progressStep ?? null,
                validationStatus: remote.currentUpload.ocrInfo?.validationStatus ?? null,
                validationDetails: remote.currentUpload.ocrInfo?.validationDetails ?? null,
                failedChecks: remote.currentUpload.ocrInfo?.failedChecks ?? [],
                isManualReviewRequested: remote.currentUpload.ocrInfo?.isManualReviewRequested ?? false,
                retryValidationCount: remote.currentUpload.retryValidationCount ?? 0,
                manualReviewDecision: remote.manualReviewDecision,
                postRejectionAttemptsUsed: remote.postRejectionAttemptsUsed ?? 0,
                failedUploadsInARow: remote.failedUploadsInARow ?? 0,
                manualReviewRejectionCount: remote.manualReviewRejectionCount ?? 0,
                uploadBlockedUntil: newUploadBlockedUntil,
                passedReplacementsLeft: remote.passedReplacementsLeft ?? 0,
              };
            }),
          );

          if (!this.hasActivePolling(this.documents())) this.stopPolling();
        },
        error: (err) => {
          console.error('[dur-poll] status check failed', err);
          this.statusError.set(true);
        },
      });
  }

  private stopPolling(): void {
    this.pollingSub?.unsubscribe();
    this.pollingSub = null;
  }

  private backendStatusToLocal(ps: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED'): DocumentStatus {
    if (ps === 'PASSED') return 'passed';
    if (ps === 'FAILED') return 'failed';
    if (ps === 'PROCESSING') return 'processing';
    return 'pending';
  }

  private setDocError(docId: DurDocId, message: string | null = null): void {
    this.documents.update((docs) =>
      docs.map((d) => (d.id === docId ? { ...d, status: 'error', fileName: null, validationError: message } : d)),
    );
  }

  private async checkFileValidity(file: File, docId: DurDocId): Promise<string | null> {
    const isPdfMime = file.type === 'application/pdf';
    const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
    if (!isPdfMime && !isPdfExt) return 'Please upload a PDF file only.';

    if (file.size === 0) return 'The selected file is empty. Please upload a valid file.';

    const maxFileSizeKb = this.docDef(docId).maxFileSizeKb;
    const maxFileSizeMb = maxFileSizeKb / 1024;
    const maxBytes = maxFileSizeKb * 1024;
    if (file.size > maxBytes) {
      return `File size exceeds ${maxFileSizeMb} MB. Please compress or split the file and try again.`;
    }

    try {
      const headerBuf = await file.slice(0, 5).arrayBuffer();
      const h = new Uint8Array(headerBuf);
      if (!(h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46 && h[4] === 0x2d)) {
        return 'Please upload a PDF file only.';
      }
    } catch {
      /* ignore — pdf.js will reject a corrupt file */
    }

    const result = await checkPdfHasContent(file);
    if (result.fatalError === 'password')
      return 'This PDF is password-protected. Please remove the password and try again.';
    if (result.fatalError === 'invalid') return 'This PDF is corrupted or unreadable. Please upload a valid PDF file.';
    if (result.pageCount === 0) return 'This PDF has no pages. Please upload a valid document.';
    if (!result.hasContent) return 'This PDF appears to be blank. Please upload a document with content.';

    const maxPagesError = getMaxPageCountError(result.pageCount, MAX_PDF_PAGES);
    if (maxPagesError) return maxPagesError;

    return null;
  }

  private resolveDesignYearId(): string | null {
    let current: ActivatedRoute | null = this.route;
    while (current) {
      const yearId = current.snapshot.paramMap.get('yearId');
      if (yearId) return yearId;
      current = current.parent;
    }
    return localStorage.getItem(XVIFC_LS_KEYS.selectedYearId);
  }

  /** DUR reports on FY 2025-26 — the final year of the 15th FC award — regardless of which
   *  16th-FC design year (e.g. 2026-27) is currently selected in the portal. Deriving this from
   *  the selected-year localStorage key was the bug: it sent the wrong "expected" year to the
   *  validation API, which correctly extracted '2025-26' from the document and reported a
   *  financial_year_mismatch against our (wrong) '2026-27'. */
  private resolveFinancialYear(): string {
    return '2025-26';
  }

  private resolveUlbId(): string | null {
    let current: ActivatedRoute | null = this.route;
    while (current) {
      const entityId = current.snapshot.paramMap.get('entityId');
      if (entityId) return entityId;
      current = current.parent;
    }
    try {
      const raw = localStorage.getItem('userData');
      if (!raw) return null;
      return (JSON.parse(raw) as { ulb?: string }).ulb ?? null;
    } catch {
      return null;
    }
  }

  private resolveStateId(): string | null {
    try {
      const raw = localStorage.getItem('userData');
      if (!raw) return null;
      return (JSON.parse(raw) as { state?: string }).state ?? null;
    } catch {
      return null;
    }
  }

  private loadUlbDetails(): UlbDetails | null {
    try {
      const raw = localStorage.getItem('xvifc_ulb_details');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<UlbDetails>;
      if (!parsed.ulbName || !parsed.stateName || !parsed.selectedYear) return null;
      return { ulbName: parsed.ulbName, stateName: parsed.stateName, selectedYear: parsed.selectedYear };
    } catch {
      return null;
    }
  }
}
