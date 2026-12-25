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
import { UploadDocumentsService } from './upload-documents.service';
import { FileService } from '../../../../../shared/dynamic-form/components/file/file.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpContext, HttpErrorResponse } from '@angular/common/http';
import { SUPPRESS_ERROR_TOAST } from '../../../../../core/security/custom-http.interceptor';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EMPTY, Subscription, catchError, firstValueFrom, interval, switchMap } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import { XVIFC_LS_KEYS } from '../../../shared/years-selection/years-selection.component';
import { PageErrorStateComponent } from '../../../shared/page-error-state/page-error-state.component';
import { ExemptionNoticeComponent } from '../../../shared/exemption-notice/exemption-notice.component';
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
} from './ulb-forms-dialog.component';
import { checkPdfHasContent } from '../../../../../shared/dynamic-form/utils/pdf-blank-check.util';

// ─── Public model types (used in template + guard) ───────────────────────────

export interface UploadDocumentDef {
  id: string;
  title: string;
  subtitle: string;
  /** false → optional document; does not block submission and shows no required asterisk. */
  required: boolean;
  /** The ULB's State is exempt from this document (TS-1398): no upload, not required, shown as exempted. */
  exempted?: boolean;
  allowedFileTypes: string[];
  maxFileSize: number; // MB
  minPages?: number;
}

export interface UploadPageConfig {
  type: 'audited' | 'provisional';
  description: string;
  confirmLabel: string;
  documentYearId: string;
  documentYear: string;
  actionGates: ReadonlyArray<ActionGate>;
  documents: ReadonlyArray<UploadDocumentDef>;
}

// ─── Internal types ───────────────────────────────────────────────────────────

// uploading → multipart POST in-flight
// processing → backend received file, OCR running
// passed → OCR PASSED
// failed → OCR FAILED (with validation details)
// error → network/validation error during upload
type DocumentStatus = 'pending' | 'uploading' | 'processing' | 'passed' | 'failed' | 'error';

export interface UploadDocument extends UploadDocumentDef {
  status: DocumentStatus;
  fileName: string | null;
  fileSize: number | null;
  sizeKb: number | null;
  /** Short-lived signed download URL for the uploaded file, from the backend — null until loaded. */
  fileUrl: string | null;
  localPreviewUrl: string | null;
  pageCount: number | null;
  mimeType: string | null;
  versionLabel: string | null;
  /** 1 for the first upload, 2+ once the ULB has re-uploaded — a re-upload that still fails
   *  should offer manual review immediately, same as a failed retry, so this feeds that gate
   *  alongside retryValidationCount instead of being purely cosmetic. */
  version: number | null;
  uploadedAt: Date | null;
  uploaderUserId: string | null;
  uploaderRole: string | null;
  uploadId: string | null;
  ocrProgressStep: string | null;
  validationStatus: string | null;
  validationDetails: string | null;
  failedChecks: string[];
  validationError: string | null;
  // Most recent state decision against this specific document — null if never decided.
  latestDecision: BackendDecision | null;
  // ADMIN's verdict on a manual-review request for this document — null if never requested/decided.
  manualReviewDecision: BackendDecision | null;
  // How many times the ULB has retried OCR on this exact uploaded file — persisted server-side,
  // so it survives a reload. Resets to 0 on every re-upload (a fresh currentUpload). Two failed
  // retries on the same file (not just one) offers "Request Manual Review" — see `version` below
  // for the separate, one-re-upload-is-enough threshold that covers the re-upload case.
  retryValidationCount: number;
  // When the most recent retry was kicked off — null if never retried. Used (falling back to
  // uploadedAt) as the reference point for the stuck-processing poll timeout.
  retryValidationAt: Date | null;
  isManualReviewRequested: boolean;
  manualReviewError: string | null;
  /** True once a PROCESSING document has been stuck long enough to offer Retry/Re-upload. */
  isStale: boolean;
  // Failed re-upload attempts since ADMIN last returned a manual-review request — survives across
  // re-uploads (unlike retryValidationCount), capped at 3. The 3rd failure sets uploadBlockedUntil
  // directly (no need to re-request and get rejected a second time); reset to 0 once this document
  // passes or is rejected again (starting a fresh 3-attempt window).
  postRejectionAttemptsUsed: number;
  // Uploads that failed in a row (retries of the same file not counted); "Request Manual Review" needs
  // MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW. A pass resets it (server-side).
  failedUploadsInARow: number;
  // Total times ADMIN has returned a manual-review request on this document — audit/stats only,
  // no longer gates the cooldown (see postRejectionAttemptsUsed).
  manualReviewRejectionCount: number;
  // Set once postRejectionAttemptsUsed reaches maxManualReviewAttempts — both Re-upload and Request
  // Manual Review are blocked until this passes. Null the rest of the time.
  uploadBlockedUntil: Date | null;
  // Times a PASSED upload of this document was thrown away (removed or uploaded over). At
  // MAX_PASSED_REPLACEMENTS the passed document is locked; a State, PMU or SO return resets it to 0.
  passedReplacementsUsed: number;
}

interface UlbDetails {
  ulbName: string;
  stateName: string;
  selectedYear: string;
}

// Shape of ocrInfo inside currentUpload from backend status API
interface BackendOcrInfo {
  jobId: string | null;
  status: string | null;
  progressStep: string | null;
  validationStatus: string | null;
  validationDetails: string | null;
  failedChecks: string[];
  isManualReviewRequested: boolean;
}

// A state/MoHUA approve-or-return call, as recorded on the backend.
export interface BackendDecision {
  status: 'APPROVED' | 'RETURNED';
  note: string | null;
  decidedAt: string;
  /** MOHUA when PMU or the SO made it. */
  by?: 'STATE' | 'MOHUA';
}

// Shape returned by GET /xvi-fc/annual-account/:id/status (and by-ulb lookup)
interface BackendStatusDoc {
  docId: string;
  uploadStatus: string;
  processingStatus: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';
  /** True once a PROCESSING document has been stuck long enough to offer Retry/Re-upload. */
  isStale: boolean;
  currentUpload: {
    uploadId: string;
    version: number;
    versionLabel: string;
    file: { originalName: string; mimeType: string; pageCount: number; sizeKb: number; fileUrl: string | null };
    ocrInfo: BackendOcrInfo;
    userInfo: { userId: string; role: string } | null;
    uploadedAt: string;
    /** How many times the ULB has retried OCR on this exact uploaded file — persisted server-side. */
    retryValidationCount: number;
    /** When the most recent retry was kicked off — null if never retried. */
    retryValidationAt: string | null;
  } | null;
  // STATE's current decision on this document, or null if undecided/undone.
  stateDecision: BackendDecision | null;
  // ADMIN's verdict on a manual-review request for this document, or null if never requested/decided.
  manualReviewDecision: BackendDecision | null;
  // Failed re-upload attempts since ADMIN last returned a manual-review request for this document.
  postRejectionAttemptsUsed: number;
  // Uploads of this document that failed in a row (retries of the same file not counted); a pass resets it.
  failedUploadsInARow?: number;
  // Total times ADMIN has returned a manual-review request on this document.
  manualReviewRejectionCount: number;
  // Set after a second manual-review rejection — null the rest of the time.
  uploadBlockedUntil: string | null;
  // Times a PASSED upload of this document was removed or replaced (capped server-side).
  passedReplacementsUsed?: number;
}

type AnnualAccountFormStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'UNDER_REVIEW_BY_STATE'
  | 'RETURNED_BY_STATE'
  | 'UNDER_REVIEW_BY_MOHUA'
  | 'RETURNED_BY_MOHUA'
  | 'SUBMISSION_ACKNOWLEDGED_BY_MOHUA'
  | 'APPROVED_BY_STATE'
  | 'AWAITING_CLAIM_LETTER'
  | 'EXEMPTION_PENDING'
  | 'EXEMPTION_REJECTED'
  | 'EXEMPTED_ACKNOWLEDGED'
  | 'RETURNED_BY_PMU'
  | 'UNDER_REVIEW_BY_SO'
  | 'RETURNED_BY_SO';

/** When state requests a form for exemption, below are the possible statuses*/
type DiscretionaryExemptionStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | null;

// Statuses in which the ULB may still upload/edit/submit — mirrors the backend's canUlbEditForm allow-list.
const ULB_EDITABLE_STATUSES: ReadonlySet<AnnualAccountFormStatus> = new Set([
  'NOT_STARTED',
  'IN_PROGRESS',
  'RETURNED_BY_STATE',
  'RETURNED_BY_MOHUA',
  'RETURNED_BY_PMU',
  'RETURNED_BY_SO',
]);

const LOCKED_BANNER_MESSAGE: Readonly<Partial<Record<AnnualAccountFormStatus, string>>> = {
  UNDER_REVIEW_BY_STATE: 'This section has been submitted to State DMA and is now locked for review.',
  APPROVED_BY_STATE: 'This section has been approved by your State DMA and is now locked.',
  AWAITING_CLAIM_LETTER:
    'This section has been approved by your State DMA and is awaiting claim letter generation before moving to MoHUA.',
  UNDER_REVIEW_BY_MOHUA: 'This section has been approved by the state and is now under review by MoHUA.',
  UNDER_REVIEW_BY_SO: 'This section has been approved by the state and is now under review by MoHUA.',
  SUBMISSION_ACKNOWLEDGED_BY_MOHUA: 'This section has been approved by MoHUA. No further changes are needed.',
  EXEMPTED_ACKNOWLEDGED: 'Your ULB has been exempted from this requirement. No submission is needed.',
  EXEMPTION_PENDING:
    'Your state has filed a discretionary exemption request for this section, pending MoHUA review. No submission is needed until it is decided.',
  EXEMPTION_REJECTED: "Your state's discretionary exemption request for this section was rejected by MoHUA.",
};

interface BackendStatusSection {
  form_status: AnnualAccountFormStatus;
  form_status_id: number;
  yearId: string;
  year: string;
  documents: BackendStatusDoc[];
  stateDecision: BackendDecision | null;
  mohuaDecision: BackendDecision | null;
  /** Set only while the section is at RETURNED_BY_PMU. */
  returnInfo?: { note: string | null } | null;
}

interface BackendStatusResponse {
  annualAccountId: string;
  data: BackendStatusSection | null;
  exemptionStatus: DiscretionaryExemptionStatus;
  exemptionMohuaRemarks: string | null;
}

// Shape returned by POST /confirm-upload
interface UploadResponse {
  annualAccountId: string;
  uploadId: string;
  section: string;
  docId: string;
  version: number;
  versionLabel: string;
  processingStatus: string;
  uploadedAt: string;
}

const API = `${environment.api.url2}`;
const POLL_INTERVAL_MS = 5000;
/** Universal upper bound on PDF length for any document on this page (audited or unaudited/provisional). */
const MAX_PDF_PAGES = 1000;
/** Mirrors the backend's MAX_POST_REJECTION_ATTEMPTS (annual-account-status-access.util.ts). */
const MAX_MANUAL_REVIEW_ATTEMPTS = 3;
/** Mirrors the backend's MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW (common/utils/manual-review-cooldown.util.ts). */
const MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW = 3;
/** Mirrors the backend's POST_REJECTION_COOLDOWN_HOURS (annual-account-status-access.util.ts). */
const MANUAL_REVIEW_COOLDOWN_HOURS = 24;
/** Mirrors the backend's MANUAL_REVIEW_SUPPORT_EMAIL (annual-account-status-access.util.ts). */
const MANUAL_REVIEW_SUPPORT_EMAIL = '16fc.grant@cityfinance.in';
/** Mirrors the backend's MAX_PASSED_REPLACEMENTS (common/utils/manual-review-cooldown.util.ts):
 *  0 = a passed document is locked as soon as it passes, until the State/SO returns it. */
const MAX_PASSED_REPLACEMENTS = 0;

/** Pure so it's directly unit-testable without going through pdf.js/checkPdfHasContent. */
export function getMaxPageCountError(pageCount: number | null, maxPages = MAX_PDF_PAGES): string | null {
  return pageCount !== null && pageCount > maxPages ? `This document exceeds the maximum of ${maxPages} pages.` : null;
}
/** Stop polling a document that's been stuck PROCESSING this long — the backend's cron fallback
 *  will eventually settle it, and a full page reload will pick up the final status. */
const PROCESSING_POLL_TIMEOUT_MS = 20 * 60 * 1000;

// The dev backend may return bare objects instead of { success, data } wrappers.
// This helper extracts the payload from either shape.
function unwrap<T>(response: unknown): T {
  const r = response as Record<string, unknown>;
  return (r && 'data' in r ? r['data'] : r) as T;
}

function emptyDoc(def: UploadDocumentDef): UploadDocument {
  return {
    ...def,
    status: 'pending',
    fileName: null,
    fileSize: null,
    sizeKb: null,
    fileUrl: null,
    localPreviewUrl: null,
    pageCount: null,
    mimeType: null,
    versionLabel: null,
    version: null,
    uploadedAt: null,
    uploaderUserId: null,
    uploaderRole: null,
    uploadId: null,
    ocrProgressStep: null,
    validationStatus: null,
    validationDetails: null,
    failedChecks: [],
    validationError: null,
    latestDecision: null,
    manualReviewDecision: null,
    retryValidationCount: 0,
    retryValidationAt: null,
    isManualReviewRequested: false,
    manualReviewError: null,
    isStale: false,
    postRejectionAttemptsUsed: 0,
    failedUploadsInARow: 0,
    manualReviewRejectionCount: 0,
    uploadBlockedUntil: null,
    passedReplacementsUsed: 0,
  };
}

@Component({
  selector: 'app-upload-documents',
  standalone: true,
  imports: [
    DatePipe,
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    MatProgressBarModule,
    MatTooltipModule,
    PageErrorStateComponent,
    DocumentActionRowComponent,
    ExemptionNoticeComponent,
  ],
  templateUrl: './upload-documents.component.html',
  styleUrl: './upload-documents.component.scss',
})
export class UploadDocumentsComponent implements OnInit, OnDestroy {
  private readonly http = inject(HttpClient);
  private readonly dialog = inject(MatDialog);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly permissions = inject(AuthPermissionService);
  private readonly uploadDocumentsService = inject(UploadDocumentsService);
  private readonly utilityService = inject(UtilityService);
  private readonly fileService = inject(FileService);

  readonly canUpload = () => this.permissions.canUploadDocuments();
  readonly canDelete = () => this.permissions.canDeleteDocuments();
  readonly canConfirm = () => this.permissions.canSubmitToStateDma();

  @ViewChild('fileInput') private readonly fileInputRef!: ElementRef<HTMLInputElement>;
  private pendingDocId: string | null = null;
  private pollingSub: Subscription | null = null;

  private readonly uploadType = this.route.snapshot.data['uploadType'] as 'audited' | 'provisional';

  readonly config = signal<UploadPageConfig | null>(null);
  readonly isLoadingConfig = signal(true);
  readonly configError = signal(false);
  readonly ulbDetails = signal<UlbDetails | null>(this.loadUlbDetails());
  readonly isLoadingExisting = signal(true);
  readonly documents = signal<UploadDocument[]>([]);

  // annualAccountId is known after first successful upload or on initial load
  readonly annualAccountId = signal<string | null>(null);

  // Current section status as last reported by the backend — null until first load.
  readonly sectionStatus = signal<AnnualAccountFormStatus | null>(null);
  // Numeric form_status_id — what the document-action-row gate is actually keyed on.
  readonly sectionStatusId = signal<number | null>(null);

  // A discretionary Request Exemption entry against this section, if any — see
  // DiscretionaryExemptionStatus's own doc-comment.
  readonly exemptionStatus = signal<DiscretionaryExemptionStatus>(null);
  readonly exemptionMohuaRemarks = signal<string | null>(null);

  /** Action-row gates fetched alongside the upload config — a UI-visibility hint only. */
  readonly actionGates = computed<readonly ActionGate[]>(() => this.config()?.actionGates ?? []);

  // True whenever the section is in any non-editable status (under review or fully acknowledged),
  // When state requests for exemption (PENDING/ APPROVED)
  readonly sectionLocked = computed(() => {
    const exemption = this.exemptionStatus();
    if (exemption === 'PENDING' || exemption === 'APPROVED') return true;
    const status = this.sectionStatus();
    return status !== null && !ULB_EDITABLE_STATUSES.has(status);
  });

  readonly lockedBannerMessage = computed(() => {
    if (this.exemptionStatus() === 'PENDING') {
      return LOCKED_BANNER_MESSAGE['EXEMPTION_PENDING'];
    }
    const status = this.sectionStatus();
    return (status && LOCKED_BANNER_MESSAGE[status]) ?? 'This section is currently locked for review.';
  });

  /** Non-blocking — shown only when a exemption request is REJECTED.
   *  Rejection never locks the section;
   * The exemption document stays REJECTED until a new state-filed request replaces it.
   * Show "Exemption Rejected" only when the section is untouched (null) or NOT_STARTED.
   * IN_PROGRESS and later mean the ULB has resumed work, so show the live status instead.
   */
  readonly exemptionRejectedNotice = computed(() => {
    if (this.exemptionStatus() !== 'REJECTED') return null;
    const status = this.sectionStatus();
    if (status !== null && status !== 'NOT_STARTED') return null;
    const remarks = this.exemptionMohuaRemarks();
    return remarks
      ? LOCKED_BANNER_MESSAGE['EXEMPTION_REJECTED'] + ` ${remarks}`
      : LOCKED_BANNER_MESSAGE['EXEMPTION_REJECTED'];
  });

  // Note attached to the state/MoHUA decision that most recently returned this section, if any.
  private readonly sectionReturnNote = signal<string | null>(null);

  // Shown when the section was just reopened (returned by the State, MoHUA, PMU or the SO) — explains why,
  // even though the section itself is editable again at that point. PMU and the SO show as MoHUA.
  readonly returnNotice = computed(() => {
    const status = this.sectionStatus();
    if (
      status !== 'RETURNED_BY_STATE' &&
      status !== 'RETURNED_BY_MOHUA' &&
      status !== 'RETURNED_BY_PMU' &&
      status !== 'RETURNED_BY_SO'
    ) {
      return null;
    }
    const actor = status === 'RETURNED_BY_STATE' ? 'the state' : 'MoHUA';
    const note = this.sectionReturnNote();
    return note ? `Returned by ${actor}: ${note}` : `This section was returned by ${actor} for correction.`;
  });

  /** True once exempted — either auto (real status EXEMPTED_ACKNOWLEDGED) or via
   *  MoHUA-approved discretionary request (display overlay only; doesn't write to
   *  this section's status, so `data`/real status may still be null/NOT_STARTED).
   *  exemptionStatus() distinguishes the two for the message below. */
  readonly isExempted = computed(
    () => this.sectionStatus() === 'EXEMPTED_ACKNOWLEDGED' || this.exemptionStatus() === 'APPROVED',
  );

  readonly exemptionNoticeTitle = computed(() =>
    this.exemptionStatus() === 'APPROVED' ? 'Exempted — Discretionary Approval' : 'Exempted',
  );
  readonly exemptionNoticeMessage = computed(() =>
    this.exemptionStatus() === 'APPROVED'
      ? "your state's discretionary exemption request for this section was approved by MoHUA. No submission is required for this section."
      : 'your ULB is newly constituted and is automatically exempted from this requirement. No submission is required for this section.',
  );

  /** An individually state-approved document stays locked from re-upload even while the rest of the section is open. */
  isDocLocked(doc: UploadDocument): boolean {
    return doc.latestDecision?.status === 'APPROVED';
  }

  /** True while a manual-review request is outstanding and ADMIN hasn't decided yet — mirrors the
   *  backend's isAwaitingManualReviewDecision guard, which blocks re-upload/retry until then. */
  isAwaitingManualReview(doc: UploadDocument): boolean {
    return doc.isManualReviewRequested && !doc.manualReviewDecision;
  }

  /** True once this document has failed MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW uploads in a row (the first upload and
   *  2 re-uploads) to offer "Request Manual Review". Retries of the same file don't count, and a pass starts again
   *  from 0. Only a real validation FAIL qualifies (the server refuses anything else): a technical failure (the OCR
   *  job crashed, so no validationStatus) keeps Retry / Re-upload instead. Mirrors the API's hasEnoughFailedUploads. */
  isEligibleForManualReview(doc: UploadDocument): boolean {
    return isValidationFail(doc.validationStatus) && doc.failedUploadsInARow >= MIN_FAILED_UPLOADS_FOR_MANUAL_REVIEW;
  }

  /** True while this document is in its post-rejection cooldown — mirrors the backend's
   *  isUploadBlocked guard, which blocks re-upload/retry/delete until this timestamp passes. */
  isUploadBlocked(doc: UploadDocument): boolean {
    return !!doc.uploadBlockedUntil && doc.uploadBlockedUntil.getTime() > Date.now();
  }

  /** True once all 3 self-service re-upload attempts since the last rejection are used up. The
   *  backend sets uploadBlockedUntil in the same write that reaches this count, so in practice
   *  isUploadBlocked(doc) is already true whenever this is — this only stays relevant as a fallback
   *  for a document whose cooldown has since expired but hasn't been re-decided yet. */
  manualReviewAttemptsExhausted(doc: UploadDocument): boolean {
    return doc.postRejectionAttemptsUsed >= MAX_MANUAL_REVIEW_ATTEMPTS;
  }

  /** Removals/replacements of this PASSED document still allowed; a returned document is never capped. */
  passedReplacementsLeft(doc: UploadDocument): number {
    return Math.max(MAX_PASSED_REPLACEMENTS - doc.passedReplacementsUsed, 0);
  }

  /** A passed, not-returned document that used up its replacements — mirrors the backend's cap. */
  passedReplacementsExhausted(doc: UploadDocument): boolean {
    return (
      doc.status === 'passed' && doc.latestDecision?.status !== 'RETURNED' && this.passedReplacementsLeft(doc) === 0
    );
  }

  readonly maxManualReviewAttempts = MAX_MANUAL_REVIEW_ATTEMPTS;
  readonly manualReviewCooldownHours = MANUAL_REVIEW_COOLDOWN_HOURS;
  readonly manualReviewSupportEmail = MANUAL_REVIEW_SUPPORT_EMAIL;

  /** Whether the "Request Manual Review" button itself should show — covers both the original
   *  first-time-eligible case and the post-rejection case once self-service attempts are used up.
   *  Never true while a request is already pending or the document is in its cooldown. */
  canRequestManualReview(doc: UploadDocument): boolean {
    if (doc.isManualReviewRequested) return false;
    if (this.isUploadBlocked(doc)) return false;
    if (doc.manualReviewDecision?.status === 'RETURNED') {
      // The server only accepts a real FAIL here too; a crash on the last upload means Re-upload.
      return this.manualReviewAttemptsExhausted(doc) && isValidationFail(doc.validationStatus);
    }
    return this.isEligibleForManualReview(doc);
  }

  /** True once a PROCESSING document has been stuck long enough that polling it further is
   *  pointless — the backend's cron fallback will settle it eventually. Measured from the most
   *  recent retry if there's been one, since a retry restarts the OCR attempt from scratch —
   *  otherwise a retry on an old upload would look timed-out the instant it's kicked off. */
  private isProcessingTimedOut(doc: UploadDocument): boolean {
    const referenceTime = doc.retryValidationAt ?? doc.uploadedAt;
    return !!referenceTime && Date.now() - referenceTime.getTime() > PROCESSING_POLL_TIMEOUT_MS;
  }

  /** Docs that should keep the polling loop alive — PROCESSING and not yet timed out. */
  private hasActivePolling(docs: readonly UploadDocument[]): boolean {
    return docs.some((d) => d.status === 'processing' && !this.isProcessingTimedOut(d));
  }

  /** Runtime facts the shared action-row component needs to resolve which button(s) to show. */
  toRuntimeState(doc: UploadDocument): DocumentRuntimeState {
    const processingStatusMap: Record<UploadDocument['status'], DocumentRuntimeState['processingStatus']> = {
      pending: 'NOT_STARTED',
      uploading: 'NOT_STARTED',
      error: 'NOT_STARTED',
      processing: 'PROCESSING',
      passed: 'PASSED',
      failed: 'FAILED',
    };
    return {
      docKey: doc.id,
      required: doc.required !== false,
      hasFile: doc.fileName !== null,
      processingStatus: processingStatusMap[doc.status],
      latestDecision: doc.latestDecision ? { status: doc.latestDecision.status } : null,
      isStale: doc.isStale,
      manualReviewReturned: doc.manualReviewDecision?.status === 'RETURNED',
      isAwaitingManualReview: this.isAwaitingManualReview(doc),
      isEligibleForManualReview: this.isEligibleForManualReview(doc),
      manualReviewAttemptsExhausted: this.manualReviewAttemptsExhausted(doc),
      isUploadBlocked: this.isUploadBlocked(doc),
      passedReplacementsExhausted: this.passedReplacementsExhausted(doc),
    };
  }

  /** Routes the shared action-row component's click event to the existing handlers — the
   *  gate/resolver only decide what to show; permission is re-checked here at the point of action. */
  onDocAction(event: { action: ResolvedDocumentAction['action']; docKey: string }): void {
    // Safety net: action row already hides all actions while locked (sectionLocked())
    // this guards against a stale render dispatching one anyway.
    if (this.sectionLocked()) return;
    const doc = this.documents().find((d) => d.id === event.docKey);
    if (doc && this.isAwaitingManualReview(doc) && (event.action === 'reupload' || event.action === 'retry')) return;
    if (
      doc &&
      this.isUploadBlocked(doc) &&
      (event.action === 'reupload' || event.action === 'retry' || event.action === 'delete')
    )
      return;

    switch (event.action) {
      case 'upload':
      case 'reupload':
        if (!this.canUpload()) return;
        this.triggerUpload(event.docKey);
        return;
      case 'retry':
        if (!this.canUpload()) return;
        void this.retryUpload(event.docKey);
        return;
      case 'delete':
        if (!this.canDelete()) return;
        void this.removeDocument(event.docKey);
        return;
      default:
        return; // approve/return/undo/*Section are STATE-only — never emitted on this page
    }
  }

  /** Optional documents never gate progress/submission — mirrors the backend's submitSection check. */
  readonly requiredDocuments = computed(() => this.documents().filter((d) => d.required !== false));
  readonly passedCount = computed(() => this.requiredDocuments().filter((d) => d.status === 'passed').length);
  readonly totalCount = computed(() => this.requiredDocuments().length);
  readonly progressPct = computed(() => {
    const total = this.totalCount();
    return total === 0 ? 0 : Math.round((this.passedCount() / total) * 100);
  });
  /** A returned document stays blocking even after OCR passes again — it must be resolved (re-decided or re-uploaded) first. */
  readonly hasReturnedDocs = computed(() =>
    this.requiredDocuments().some((d) => d.latestDecision?.status === 'RETURNED'),
  );

  readonly allPassed = computed(() => {
    const total = this.totalCount();
    return total > 0 && this.passedCount() === total && !this.hasReturnedDocs();
  });
  readonly hasProcessingDocs = computed(() =>
    this.documents().some((d) => d.status === 'processing' || d.status === 'uploading'),
  );

  private static readonly SUPPORT_EMAIL = '16fc.grant@cityfinance.in';

  readonly supportMailto = computed(() => {
    const details = this.ulbDetails();
    const cfg = this.config();

    const ulbName = details?.ulbName ?? 'N/A';
    const documentSet = cfg
      ? `${cfg.type === 'audited' ? 'Audited' : 'Provisional'} Financial Statements (FY ${cfg.documentYear})`
      : 'N/A';

    const subject = `Document upload issue – ${ulbName}`;
    const body = [
      `ULB: ${ulbName}`,
      `State: ${details?.stateName ?? 'N/A'}`,
      `Grant year: ${details?.selectedYear ?? 'N/A'}`,
      `Document set: ${documentSet}`,
      '',
      "Please describe the issue you're facing:",
      '',
    ].join('\r\n');

    // encodeURIComponent (not URLSearchParams) — mailto: expects %20 for spaces, not '+'
    return `mailto:${UploadDocumentsComponent.SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  });

  // Used by deactivate guard — warn user if OCR is still running
  readonly hasUnsavedUploads = this.hasProcessingDocs;

  async ngOnInit(): Promise<void> {
    await this.loadConfig();
  }

  @HostListener('window:beforeunload', ['$event'])
  onBeforeUnload(event: BeforeUnloadEvent): void {
    if (this.hasProcessingDocs()) {
      event.preventDefault();
    }
  }

  /** ADMIN decides a manual review outside this page, so re-read the section when the ULB comes
   *  back to the tab while a review is pending. Skipped mid-upload so a local file isn't replaced. */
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

  async retryLoadConfig(): Promise<void> {
    this.configError.set(false);
    this.isLoadingConfig.set(true);
    await this.loadConfig();
  }

  private async loadConfig(): Promise<void> {
    const designYearId = this.resolveDesignYearId();
    if (!designYearId) {
      this.configError.set(true);
      this.isLoadingConfig.set(false);
      return;
    }

    await new Promise<void>((resolve) => {
      this.uploadDocumentsService
        .getUploadConfig(this.uploadType, designYearId, this.resolveUlbId())
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (cfg) => {
            this.config.set(cfg);
            this.documents.set(cfg.documents.map(emptyDoc));
            this.isLoadingConfig.set(false);
            resolve();
          },
          error: () => {
            this.configError.set(true);
            this.isLoadingConfig.set(false);
            resolve();
          },
        });
    });

    if (this.configError()) return;
    await this.loadExistingData();
  }

  triggerUpload(docId: string): void {
    this.pendingDocId = docId;
    this.fileInputRef.nativeElement.value = '';
    this.fileInputRef.nativeElement.click();
  }

  async onFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.pendingDocId || !this.config()) return;

    const docId = this.pendingDocId;
    this.pendingDocId = null;
    const existingDoc = this.documents().find((d) => d.id === docId);
    if (existingDoc && this.isAwaitingManualReview(existingDoc)) return;
    if (existingDoc && this.isUploadBlocked(existingDoc)) return;
    const docDef = this.config()!.documents.find((d) => d.id === docId)!;

    const validationMsg = await this.checkFileValidity(file, docDef);
    if (validationMsg) {
      this.setDocError(docId, validationMsg);
      return;
    }

    this.documents.update((docs) =>
      docs.map((d) =>
        d.id === docId
          ? {
              ...emptyDoc(docDef),
              status: 'uploading',
              fileName: file.name,
              // These four must survive a re-upload — they're what tracks the post-rejection
              // cycle across attempts. emptyDoc() zeroes them out, which is right for a doc
              // that's never been rejected, but wrong here: wiping them the instant a new file
              // is picked (before the new OCR run even starts) made the document look like it
              // had never been rejected, re-offering "Request Manual Review" a turn early.
              manualReviewDecision: d.manualReviewDecision,
              postRejectionAttemptsUsed: d.postRejectionAttemptsUsed,
              failedUploadsInARow: d.failedUploadsInARow,
              manualReviewRejectionCount: d.manualReviewRejectionCount,
              uploadBlockedUntil: d.uploadBlockedUntil,
              passedReplacementsUsed: d.passedReplacementsUsed,
            }
          : d,
      ),
    );

    try {
      const ulbId = this.resolveUlbId();
      const stateId = this.resolveStateId();
      const designYearId = this.resolveDesignYearId();
      if (!ulbId || !stateId || !designYearId) throw new Error('Missing ulbId, stateId or designYearId');

      const cfg = this.config()!;
      const yearId = cfg.documentYearId;
      const year = cfg.documentYear;
      const section = cfg.type === 'audited' ? 'auditedData' : 'unauditedData';
      const auditType = cfg.type === 'audited' ? 'AUDITED' : 'UNAUDITED';

      // Step 1 — Get presigned PUT URL from generic S3 endpoint
      const uploadId = crypto.randomUUID();
      const folder = `xvi-fc/annual-accounts/${ulbId}/${designYearId}/${section}/${docId}`;
      const [presignData] = await firstValueFrom(
        this.fileService.getSignedUrls([
          { fileName: file.name, folder, mimeType: 'application/pdf', uploadId, expiresIn: 300 },
        ]),
      );
      const presignedUrl = presignData.url;
      const s3Key = presignData.path!;

      // Step 2 — Upload directly to S3 using fetch (bypasses Angular interceptors — auth headers must not reach S3)
      const s3Response = await fetch(presignedUrl, {
        method: 'PUT',
        body: file,
        headers: { 'Content-Type': 'application/pdf' },
      });
      if (!s3Response.ok) throw new Error(`S3 upload failed: ${s3Response.status}`);

      // Step 3 — Confirm upload to NestJS (saves metadata + triggers OCR)
      const confirmResult = await firstValueFrom(
        this.http.post<unknown>(`${API}xvi-fc/annual-account/confirm-upload`, {
          uploadId,
          s3Key,
          ulbId,
          stateId,
          designYearId,
          section,
          auditType,
          docId,
          yearId,
          year,
          originalName: file.name,
          fileSize: file.size,
        }),
      );

      const upload = unwrap<UploadResponse>(confirmResult);
      this.annualAccountId.set(upload.annualAccountId);

      const localPreviewUrl = URL.createObjectURL(file);

      this.documents.update((docs) =>
        docs.map((d) => {
          if (d.id !== docId) return d;
          if (d.localPreviewUrl) URL.revokeObjectURL(d.localPreviewUrl);
          return {
            ...d,
            status: 'processing' as DocumentStatus,
            fileName: file.name,
            fileSize: file.size,
            sizeKb: Math.round((file.size / 1024) * 10) / 10,
            localPreviewUrl,
            mimeType: file.type,
            versionLabel: upload.versionLabel,
            version: upload.version,
            uploadId: upload.uploadId,
            uploadedAt: new Date(upload.uploadedAt),
            uploaderUserId: this.getLoggedInUserId(),
            uploaderRole: null,
            ocrProgressStep: null,
            validationStatus: null,
            validationDetails: null,
            failedChecks: [],
          };
        }),
      );

      this.startPolling();
    } catch (err) {
      console.error('[upload] failed', err);
      this.setDocError(docId);
    }
  }

  async retryUpload(docId: string): Promise<void> {
    const doc = this.documents().find((d) => d.id === docId);
    if (!doc?.uploadId || !this.annualAccountId()) return;
    if (this.isAwaitingManualReview(doc)) return;
    if (this.isUploadBlocked(doc)) return;

    this.documents.update((docs) =>
      docs.map((d) =>
        d.id === docId
          ? {
              ...d,
              status: 'processing',
              ocrProgressStep: null,
              validationStatus: null,
              validationDetails: null,
              failedChecks: [],
              retryValidationCount: d.retryValidationCount + 1,
              retryValidationAt: new Date(),
              isManualReviewRequested: false,
              manualReviewError: null,
              isStale: false,
            }
          : d,
      ),
    );

    try {
      await firstValueFrom(
        this.http.post(`${API}xvi-fc/annual-account/${this.annualAccountId()}/documents/${doc.uploadId}/retry`, {}),
      );
      this.startPolling();
    } catch (err) {
      console.error('[retry] failed', err);
      this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, status: 'failed' } : d)));
    }
  }

  async requestManualReview(docId: string): Promise<void> {
    const doc = this.documents().find((d) => d.id === docId);
    const accountId = this.annualAccountId();
    if (!doc || !accountId) return;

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

    const section = this.config()!.type === 'audited' ? 'auditedData' : 'unauditedData';
    this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, manualReviewError: null } : d)));

    try {
      await firstValueFrom(
        this.http.post(
          `${API}xvi-fc/annual-account/${accountId}/documents/${docId}/manual-review?section=${section}`,
          {},
          // Rendered inline (manual-review-error, below the button) instead — showing it a
          // second time as the global snackbar would be redundant, and the inline copy can show
          // the backend's actual reason (e.g. "you have 2 attempt(s) left"), not a generic one.
          { context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true) },
        ),
      );
      this.documents.update((docs) =>
        docs.map((d) => (d.id === docId ? { ...d, isManualReviewRequested: true, manualReviewDecision: null } : d)),
      );
    } catch (err) {
      console.error('[manual-review] request failed', err);
      const message =
        err instanceof HttpErrorResponse && typeof err.error?.message === 'string'
          ? err.error.message
          : 'Failed to request manual review. Please try again.';
      this.documents.update((docs) => docs.map((d) => (d.id === docId ? { ...d, manualReviewError: message } : d)));
    }
  }

  previewFile(doc: UploadDocument): void {
    const url = doc.localPreviewUrl ?? doc.fileUrl;
    if (!url) return;
    window.open(url, '_blank', 'noopener');
  }

  async removeDocument(docId: string): Promise<void> {
    const data: UlbFormsDialogData = {
      title: 'Remove this document?',
      icon: { name: 'warning_amber', color: '#e53935' },
      description:
        'This document has already passed validation. Removing it will clear the current verification result — the system will run the checks again on your replacement file.',
      buttons: [
        { label: 'Cancel', result: 'cancel', variant: 'stroked' },
        { label: 'Remove and re-upload', result: 'remove', variant: 'flat', color: 'warn' },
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

    if (result !== 'remove') return;

    const accountId = this.annualAccountId();
    if (accountId) {
      const section = this.config()!.type === 'audited' ? 'auditedData' : 'unauditedData';
      try {
        await firstValueFrom(
          this.http.delete(`${API}xvi-fc/annual-account/${accountId}/documents/${docId}?section=${section}`),
        );
      } catch (err) {
        console.error('[remove] failed to delete document from server', err);
        // The server's own reason (e.g. the replacement cap) beats a generic retry hint.
        const message =
          err instanceof HttpErrorResponse && typeof err.error?.message === 'string'
            ? err.error.message
            : 'Unable to remove the document. Please try again.';
        this.utilityService.triggerSnackbar(message, 'snackbar-danger');
        return;
      }
    }

    this.documents.update((docs) =>
      docs.map((d) => {
        if (d.id !== docId) return d;
        if (d.localPreviewUrl) URL.revokeObjectURL(d.localPreviewUrl);
        return {
          ...emptyDoc(this.config()!.documents.find((def) => def.id === docId)!),
          // The server counted this removal; keep the count so the next dialog shows what's left.
          passedReplacementsUsed: d.status === 'passed' ? d.passedReplacementsUsed + 1 : d.passedReplacementsUsed,
        };
      }),
    );
  }

  async confirmDocuments(): Promise<void> {
    const confirmData: UlbFormsDialogData = {
      title: 'Submit to State DMA?',
      description:
        "You're about to send this document set to the State DMA for review. Once submitted, the documents cannot be revised until the State DMA sends back for corrections.",
      declaration: {
        heading: 'Self-declaration by the Executive Officer / Municipal Commissioner of the ULB.',
        body: 'I certify that the uploaded financial statements are true, accurate, and verified by me, and I authorize this information to be made available for public disclosure on the CityFinance website.',
      },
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

    const accountId = this.annualAccountId();
    if (!accountId) return;

    const section = this.config()!.type === 'audited' ? 'auditedData' : 'unauditedData';

    try {
      await firstValueFrom(
        this.http.post(`${API}xvi-fc/annual-account/${accountId}/submit`, { section, selfDeclared: true }),
      );
      // Stay on this page — refresh the section's status/lock state in place instead of
      // navigating back to the conditions overview.
      await this.loadExistingData();
    } catch (err) {
      console.error('[submit] failed to submit section', err);
    }
  }

  uploaderLabel(doc: UploadDocument): string {
    if (!doc.uploaderUserId) return '';
    if (doc.uploaderUserId === this.getLoggedInUserId()) return 'You';
    return doc.uploaderRole ? this.roleLabel(doc.uploaderRole) : 'Another user';
  }

  timeAgo(date: Date | null): string {
    if (!date) return '';
    const diffMs = Date.now() - new Date(date).getTime();
    const diffMin = Math.floor(diffMs / 60000);
    if (diffMin < 1) return 'just now';
    if (diffMin < 60) return `${diffMin} min ago`;
    const diffHr = Math.floor(diffMin / 60);
    if (diffHr < 24) return `${diffHr} hour${diffHr > 1 ? 's' : ''} ago`;
    const diffDay = Math.floor(diffHr / 24);
    if (diffDay < 30) return `${diffDay} day${diffDay > 1 ? 's' : ''} ago`;
    return new Date(date).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: 'Asia/Kolkata',
    });
  }

  formatFileSize(sizeKb: number | null): string {
    if (sizeKb === null || sizeKb === undefined) return '';
    if (sizeKb < 1024) return `${sizeKb.toFixed(0)} KB`;
    return `${(sizeKb / 1024).toFixed(1)} MB`;
  }

  formatCheckLabel(raw: string): string {
    return raw;
  }

  // ─── Private helpers ─────────────────────────────────────────────────────────

  private async loadExistingData(): Promise<void> {
    const ulbId = this.resolveUlbId();
    const designYearId = this.resolveDesignYearId();

    if (!ulbId || !designYearId) {
      this.isLoadingExisting.set(false);
      return;
    }

    try {
      const section = this.config()!.type === 'audited' ? 'auditedData' : 'unauditedData';
      const result = await firstValueFrom(
        this.http.get<unknown>(`${API}xvi-fc/annual-account/by-ulb/${ulbId}/${designYearId}?section=${section}`),
      );

      const statusData = unwrap<BackendStatusResponse | null>(result);
      if (!statusData) {
        // No annual-account doc yet and no discretionary exemption to report —
        // same as backend's default for a section with no data (NOT_STARTED).
        this.sectionStatusId.set(1);
        return;
      }

      this.exemptionStatus.set(statusData.exemptionStatus);
      this.exemptionMohuaRemarks.set(statusData.exemptionMohuaRemarks);

      // No section document yet, but there's a discretionary exemption to report — PENDING,
      // REJECTED, or APPROVED (MoHUA-approve is a display overlay only; see isExempted()).
      // Same NOT_STARTED default as above — safe because isExempted()/sectionLocked() key
      // off exemptionStatus() directly, not this default, for the APPROVED case.
      if (!statusData.data) {
        this.annualAccountId.set(statusData.annualAccountId?.toString() ?? null);
        this.sectionStatusId.set(1);
        return;
      }

      this.annualAccountId.set(statusData.annualAccountId?.toString() ?? null);

      const sectionData = statusData.data;
      this.sectionStatus.set(sectionData?.form_status ?? null);
      this.sectionStatusId.set(sectionData?.form_status_id ?? null);
      this.sectionReturnNote.set(
        (sectionData?.form_status === 'RETURNED_BY_STATE'
          ? sectionData.stateDecision?.note
          : sectionData?.form_status === 'RETURNED_BY_MOHUA' || sectionData?.form_status === 'RETURNED_BY_SO'
            ? sectionData.mohuaDecision?.note
            : sectionData?.form_status === 'RETURNED_BY_PMU'
              ? sectionData.returnInfo?.note
              : null) ?? null,
      );
      if (!sectionData?.documents?.length) return;

      // Per-document decisions are provisional and undoable until STATE finalizes the whole
      // section (Approve Section/Return Section) — mask them from the ULB until then, so an
      // in-progress "Returned"/"Approved" verdict that might still get undone never leaks.
      const decisionsVisible = sectionData.form_status !== 'UNDER_REVIEW_BY_STATE';

      this.documents.update((docs) =>
        docs.map((doc) => {
          const saved = sectionData.documents.find((d) => d.docId === doc.id);
          if (!saved) return doc;

          const rawLatestDecision = decisionsVisible ? saved.stateDecision : null;

          if (!saved.currentUpload) return { ...doc, latestDecision: rawLatestDecision };

          const cu = saved.currentUpload;
          const status = this.backendStatusToLocal(saved.processingStatus);

          // A decision only counts against the file it was made on. If this file was
          // (re-)uploaded after that decision, the old APPROVED/RETURNED verdict is stale —
          // treat the document as freshly pending review again until STATE re-decides it.
          const latestDecision =
            rawLatestDecision && new Date(cu.uploadedAt).getTime() > new Date(rawLatestDecision.decidedAt).getTime()
              ? null
              : rawLatestDecision;

          // Unlike stateDecision, ADMIN's manual-review verdict is NOT treated as stale by a later
          // re-upload — a RETURNED decision deliberately stays live through the whole post-rejection
          // attempt window (see the schema's own doc comment on DocumentItem.manualReviewDecision in
          // the backend). The backend clears it back to null itself, either on a genuinely new
          // manual-review request or once the document passes — trust it as-is here.
          const manualReviewDecision = saved.manualReviewDecision;

          return {
            ...doc,
            status,
            fileName: cu.file.originalName,
            fileSize: null,
            sizeKb: cu.file.sizeKb,
            fileUrl: cu.file.fileUrl ?? null,
            localPreviewUrl: null,
            pageCount: cu.file.pageCount,
            mimeType: cu.file.mimeType,
            versionLabel: cu.versionLabel,
            version: cu.version,
            uploadedAt: new Date(cu.uploadedAt),
            uploaderUserId: cu.userInfo?.userId ?? null,
            uploaderRole: cu.userInfo?.role ?? null,
            uploadId: cu.uploadId,
            ocrProgressStep: cu.ocrInfo?.progressStep ?? null,
            validationStatus: cu.ocrInfo.validationStatus ?? null,
            validationDetails: cu.ocrInfo.validationDetails ?? null,
            failedChecks: cu.ocrInfo.failedChecks ?? [],
            isManualReviewRequested: cu.ocrInfo.isManualReviewRequested ?? false,
            retryValidationCount: cu.retryValidationCount ?? 0,
            retryValidationAt: cu.retryValidationAt ? new Date(cu.retryValidationAt) : null,
            isStale: saved.isStale,
            latestDecision,
            manualReviewDecision,
            postRejectionAttemptsUsed: saved.postRejectionAttemptsUsed ?? 0,
            failedUploadsInARow: saved.failedUploadsInARow ?? 0,
            manualReviewRejectionCount: saved.manualReviewRejectionCount ?? 0,
            uploadBlockedUntil: saved.uploadBlockedUntil ? new Date(saved.uploadBlockedUntil) : null,
            passedReplacementsUsed: saved.passedReplacementsUsed ?? 0,
          };
        }),
      );

      // Start polling if any doc is still processing (and hasn't already timed out)
      if (this.hasActivePolling(this.documents())) {
        this.startPolling();
      }
    } catch (err: unknown) {
      if ((err as { status?: number })?.status !== 404) {
        console.error('[load] failed to load existing data', err);
      }
    } finally {
      this.isLoadingExisting.set(false);
    }
  }

  private startPolling(): void {
    if (this.pollingSub && !this.pollingSub.closed) return;

    const accountId = this.annualAccountId();
    if (!accountId) return;

    const section = this.config()!.type === 'audited' ? 'auditedData' : 'unauditedData';

    this.pollingSub = interval(POLL_INTERVAL_MS)
      .pipe(
        switchMap(() => {
          if (!this.hasActivePolling(this.documents())) {
            // Nothing left worth polling for (either resolved, or timed out) — tear the
            // interval down instead of ticking forever with nothing to do.
            this.stopPolling();
            return EMPTY;
          }
          return this.http.get<unknown>(`${API}xvi-fc/annual-account/${accountId}/status?section=${section}`).pipe(
            // A transient failure here must not kill the outer interval subscription — swallow
            // it and let the next tick retry, rather than leaving documents stuck "processing"
            // until something else happens to call startPolling() again.
            catchError((err) => {
              console.error('[poll] status check failed', err);
              return EMPTY;
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (result) => {
          const payload = unwrap<BackendStatusResponse>(result);
          const sectionData = payload.data;
          if (!sectionData?.documents) return;

          this.documents.update((docs) =>
            docs.map((doc) => {
              if (doc.status !== 'processing') return doc;

              const remote = sectionData.documents.find((d) => d.docId === doc.id);
              // Guard: must match the specific uploadId being tracked
              if (!remote?.currentUpload || remote.currentUpload.uploadId !== doc.uploadId) return doc;

              const newStatus = this.backendStatusToLocal(remote.processingStatus);
              // Re-check even when the status itself hasn't changed — isStale flips to true purely
              // from time passing while still PROCESSING, so a status-only comparison would miss it.
              if (newStatus === doc.status && remote.isStale === doc.isStale) return doc;

              return {
                ...doc,
                status: newStatus,
                ocrProgressStep: remote.currentUpload.ocrInfo?.progressStep ?? null,
                validationStatus: remote.currentUpload.ocrInfo.validationStatus ?? null,
                validationDetails: remote.currentUpload.ocrInfo.validationDetails ?? null,
                failedChecks: remote.currentUpload.ocrInfo.failedChecks ?? [],
                isManualReviewRequested: remote.currentUpload.ocrInfo.isManualReviewRequested ?? false,
                retryValidationCount: remote.currentUpload.retryValidationCount ?? 0,
                retryValidationAt: remote.currentUpload.retryValidationAt
                  ? new Date(remote.currentUpload.retryValidationAt)
                  : null,
                isStale: remote.isStale,
                // Without these, a FAILED re-upload after a rejection would keep showing whatever
                // attempt count/decision was true at the last full page load until the ULB
                // manually refreshes — these four need to update live as OCR settles, same as
                // everything else in this block.
                manualReviewDecision: remote.manualReviewDecision,
                postRejectionAttemptsUsed: remote.postRejectionAttemptsUsed ?? 0,
                failedUploadsInARow: remote.failedUploadsInARow ?? 0,
                manualReviewRejectionCount: remote.manualReviewRejectionCount ?? 0,
                uploadBlockedUntil: remote.uploadBlockedUntil ? new Date(remote.uploadBlockedUntil) : null,
                passedReplacementsUsed: remote.passedReplacementsUsed ?? 0,
              };
            }),
          );

          if (!this.hasActivePolling(this.documents())) {
            this.stopPolling();
          }
        },
        error: (err) => console.error('[poll] status check failed', err),
      });
  }

  private stopPolling(): void {
    this.pollingSub?.unsubscribe();
    this.pollingSub = null;
  }

  private backendStatusToLocal(ps: string): DocumentStatus {
    if (ps === 'PASSED') return 'passed';
    if (ps === 'FAILED') return 'failed';
    if (ps === 'PROCESSING') return 'processing';
    return 'pending';
  }

  private setDocError(docId: string, message: string | null = null): void {
    this.documents.update((docs) =>
      docs.map((d) => (d.id === docId ? { ...d, status: 'error', fileName: null, validationError: message } : d)),
    );
  }

  private async checkFileValidity(file: File, doc: UploadDocumentDef): Promise<string | null> {
    const isPdf = doc.allowedFileTypes.includes('pdf');

    if (isPdf) {
      const isPdfMime = file.type === 'application/pdf';
      const isPdfExt = file.name.toLowerCase().endsWith('.pdf');
      if (!isPdfMime && !isPdfExt) return 'Please upload a PDF file only.';
    } else {
      // No PDF-specific (magic-byte/content) validation exists for other configured types — at
      // minimum, reject anything whose extension isn't in the allow-list, rather than accepting
      // any file at all. An empty allow-list means nothing is configured as acceptable here.
      const ext = file.name.toLowerCase().split('.').pop() ?? '';
      const allowed = doc.allowedFileTypes.map((t) => t.toLowerCase());
      if (allowed.length === 0 || !allowed.includes(ext)) {
        return doc.allowedFileTypes.length
          ? `Please upload a file of type: ${doc.allowedFileTypes.join(', ')}.`
          : 'No file type is configured as acceptable for this document.';
      }
    }

    if (file.size === 0) return 'The selected file is empty. Please upload a valid file.';

    const maxBytes = doc.maxFileSize * 1024 * 1024;
    if (file.size > maxBytes) {
      return `File size exceeds ${doc.maxFileSize} MB. Please compress or split the file and try again.`;
    }

    if (!isPdf) return null;

    // Fast %PDF- header check
    try {
      const headerBuf = await file.slice(0, 5).arrayBuffer();
      const h = new Uint8Array(headerBuf);
      if (!(h[0] === 0x25 && h[1] === 0x50 && h[2] === 0x44 && h[3] === 0x46 && h[4] === 0x2d)) {
        return 'Please upload a PDF file only.';
      }
    } catch {
      /* ignore — pdf.js will reject a corrupt file */
    }

    // Render-based blank detection via pdf.js — see checkPdfHasContent for why failures fail open.
    const result = await checkPdfHasContent(file);
    if (result.fatalError === 'password') {
      return 'This PDF is password-protected. Please remove the password and try again.';
    }
    if (result.fatalError === 'invalid') {
      return 'This PDF is corrupted or unreadable. Please upload a valid PDF file.';
    }
    if (result.pageCount === 0) {
      return 'This PDF has no pages. Please upload a valid document.';
    }
    if (!result.hasContent) {
      return 'This PDF appears to be blank. Please upload a document with content.';
    }

    // Min page count — driven by API config (e.g. Auditor's Report requires >= 2 pages)
    if (doc.minPages && result.pageCount !== null && result.pageCount < doc.minPages) {
      return `This document must contain at least ${doc.minPages} page${doc.minPages > 1 ? 's' : ''}.`;
    }

    // Max page count — fixed universal cap, not per-document config like minPages.
    const maxPagesError = getMaxPageCountError(result.pageCount);
    if (maxPagesError) return maxPagesError;

    return null;
  }

  /** Resolved from the route first (matches annual-account-review.component.ts's own
   *  resolveDesignYearId) — localStorage is a single global value shared across tabs, so it must
   *  never win over what the URL actually says, or a stale/cross-tab value could silently drive
   *  this page's document loads/uploads/submissions onto the wrong year's data. */
  private resolveDesignYearId(): string | null {
    let current: ActivatedRoute | null = this.route;
    while (current) {
      const yearId = current.snapshot.paramMap.get('yearId');
      if (yearId) return yearId;
      current = current.parent;
    }
    return localStorage.getItem(XVIFC_LS_KEYS.selectedYearId);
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

  private getLoggedInUserId(): string | null {
    try {
      const raw = localStorage.getItem('userData');
      if (!raw) return null;
      return (JSON.parse(raw) as { _id?: string })._id ?? null;
    } catch {
      return null;
    }
  }

  private roleLabel(role: string): string {
    const map: Record<string, string> = {
      ULB: 'ULB User',
      STATE: 'State User',
    };
    return map[role] ?? role;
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
