import { Component, computed, inject, signal } from '@angular/core';
import { animate, style, transition, trigger } from '@angular/animations';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ActivatedRoute, Router } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../../../environments/environment';
import { UtilityService } from '../../../../../core/services/utility.service';
import { themedDialogConfig } from '../../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { NoteDialogService } from '../../../../../shared/components/note-dialog/note-dialog.service';
import { XVIFC_LS_KEYS } from '../../../shared/years-selection/years-selection.component';
import type { UploadPageConfig } from '../../../ulb-module/ulb-forms/upload-documents/upload-documents.component';
import { UploadDocumentsService } from '../../../ulb-module/ulb-forms/upload-documents/upload-documents.service';
import { SlbService } from '../../../ulb-module/ulb-forms/slb/slb.service';
import type { SlbFormData } from '../../../ulb-module/ulb-forms/slb/slb.models';
import { SlbReviewComponent } from '../slb-review/slb-review.component';
import { DocumentActionRowComponent } from '../../../../../shared/components/document-action-row/document-action-row.component';
import { PageErrorStateComponent } from '../../../shared/page-error-state/page-error-state.component';
import type {
  ActionGate,
  DocumentRuntimeState,
  ResolvedDocumentAction,
} from '../../../../../shared/components/document-action-row/document-action-row.types';
import type { FieldConfig } from '../../../../../shared/dynamic-form/field.interface';
import { pfmsAgencyRows } from '../../../ulb-module/ulb-forms/xvi-fc-bank-account/pfms-agency-rows.util';
import { XviFcBankAccountService } from '../../../ulb-module/ulb-forms/xvi-fc-bank-account/xvi-fc-bank-account.service';

type SectionKey = 'auditedData' | 'unauditedData';
type TabKey = SectionKey | 'PFMS' | 'SLB' | 'DUR';
type Decision = 'APPROVED' | 'RETURNED';

interface ReturnInfo {
  note: string | null;
}

type UndoPermissions = {
  canReview: boolean;
  canApprove: boolean;
  canUndoApproval: boolean;
  undoBlockedReason?: string | null;
};

interface DecisionEntry {
  status: Decision;
  note: string | null;
  decidedAt: string;
  /** Absent on records decided before this field existed — fall back to a generic "State" label. */
  decidedBy?: { name: string | null } | null;
}

interface SectionPermissions {
  canView: boolean;
  canUpload: boolean;
  canReview: boolean;
  canApprove: boolean;
  /** True only while the section is Approved by State — the door STATE can still undo through. */
  canUndoApproval: boolean;
  /** Why undo is off at Approved by State, e.g. the ULB is in a claim letter. */
  undoBlockedReason?: string | null;
  canMohuaReview: boolean;
  canMohuaApprove: boolean;
}

interface StatusDoc {
  docId: string;
  uploadStatus: string;
  processingStatus: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';
  currentUpload: {
    uploadId: string;
    versionLabel: string;
    file: { originalName: string; sizeKb: number; fileUrl: string | null };
    userInfo: { userId: string; role: string } | null;
    uploadedAt: string;
  } | null;
  stateDecision: DecisionEntry | null;
}

interface StatusSection {
  form_status: string;
  form_status_id: number;
  yearId: string;
  year: string;
  permissions: SectionPermissions;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  /** MoHUA's (PMU's) return, sent only while the form is at 14. */
  returnInfo?: ReturnInfo | null;
  documents: StatusDoc[];
}

/** Raw shape of GET annual-account/by-ulb/:ulbId/:designYearId?section=... — one section per call. */
interface SectionStatusResponse {
  annualAccountId: string | null;
  ulbName: string | null;
  ulbCode: string | null;
  data: StatusSection | null;
}

/** Component-local combined shape — populated from two SectionStatusResponse calls (one per
 *  section), since the tab UI keeps both sections cached client-side. */
interface StatusResponse {
  annualAccountId: string | null;
  ulbName: string | null;
  ulbCode: string | null;
  auditedData: StatusSection | null;
  unauditedData: StatusSection | null;
}

interface ReviewDocRow {
  docId: string;
  title: string;
  subtitle: string;
  /** false → optional document; no approve/return controls, and it never blocks section approval. */
  required: boolean;
  /** The ULB's State is exempt from this document (TS-1398): shown as exempted, no controls, never blocks. */
  exempted: boolean;
  processingStatus: StatusDoc['processingStatus'];
  fileName: string | null;
  sizeKb: number | null;
  fileUrl: string | null;
  versionLabel: string | null;
  uploadedAt: Date | null;
  uploaderRole: string | null;
  uploadId: string | null;
  latestDecision: DecisionEntry | null;
  /** True when the ULB re-uploaded a corrected file after STATE's last decision on this document. */
  wasReuploaded: boolean;
}

interface BankAccountData {
  id: string;
  /** PFMS agency details (TS-1442); '' on forms submitted before they were added. */
  agencyUniqueId?: string;
  agencyName?: string;
  slsCode?: string;
  ifscCode: string;
  /** False when the IFSC was not in the bank list and the ULB typed the bank details itself. */
  ifscVerified?: boolean;
  bankDetails: { name: string; branch: string; address: string; city: string; state?: string; micr: string | null };
  accountNumberMasked: string;
  accountNumberLast4: string;
  proofFile: { originalName: string; mimeType: string; sizeKb: number; s3Key: string; fileUrl: string | null };
  currentFormStatus: number;
  currentFormStatusLabel: string;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: ReturnInfo | null;
  submittedAt: string | null;
  permissions: UndoPermissions;
}

/** Raw shape returned by GET /xvi-fc/bank-account — the record id comes back as `_id`, not `id`. */
type BankAccountApiResponse = Omit<BankAccountData, 'id'> & { _id: string };

interface PfmsLogEntry {
  action: 'SUBMITTED' | 'APPROVED' | 'RETURNED';
  toStatus: number;
  toStatusLabel: string;
  actorStage: 'ULB' | 'STATE' | 'MOHUA';
  actorRole: string;
  note: string | null;
  createdAt: string;
}

interface PfmsLogDisplayEntry extends PfmsLogEntry {
  title: string;
}

interface DurDocumentInfo {
  docId: string;
  label: string;
  processingStatus: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';
  fileName: string | null;
  fileUrl: string | null;
  sizeKb: number | null;
  uploadedAt: Date | null;
}

interface DurData {
  id: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  declaredAt: string | null;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: ReturnInfo | null;
  permissions: UndoPermissions;
  documents: DurDocumentInfo[];
}

/** Raw shape returned by GET xvi-fc/dur/by-ulb/:ulbId/:designYearId — same endpoint the ULB's own
 *  page uses; STATE gets the same response shape (validateViewAccess already allows STATE scope). */
interface DurApiResponse {
  id: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  declaredAt: string | null;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: ReturnInfo | null;
  permissions: UndoPermissions;
  documents: Array<{
    docId: string;
    label: string;
    processingStatus: 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';
    currentUpload: {
      file: { originalName: string; sizeKb: number; fileUrl?: string | null };
      uploadedAt: string;
    } | null;
  }>;
}

interface DurLogEntry {
  action: 'SUBMITTED' | 'APPROVED' | 'RETURNED' | 'UNDO';
  toStatus: number;
  toStatusLabel: string;
  actorStage: 'ULB' | 'STATE' | 'MOHUA';
  actorRole: string;
  note: string | null;
  createdAt: string;
}

interface DurLogDisplayEntry extends DurLogEntry {
  title: string;
}

interface AnnualLogEntry {
  section: SectionKey;
  action: 'SUBMITTED' | 'APPROVED' | 'RETURNED';
  actorStage: 'ULB' | 'STATE' | 'MOHUA';
  actorRole: string;
  note: string | null;
  createdAt: string;
}

interface AnnualLogDisplayEntry extends AnnualLogEntry {
  title: string;
}

interface SectionLogsState {
  logs: AnnualLogEntry[];
  loaded: boolean;
  loading: boolean;
  expanded: boolean;
}

const EMPTY_SECTION_LOGS_STATE: SectionLogsState = { logs: [], loaded: false, loading: false, expanded: false };

const NOT_STARTED_PERMISSIONS: SectionPermissions = {
  canView: true,
  canUpload: false,
  canReview: false,
  canApprove: false,
  canUndoApproval: false,
  canMohuaReview: false,
  canMohuaApprove: false,
};

const NOT_STARTED_SECTION: StatusSection = {
  form_status: 'NOT_STARTED',
  form_status_id: 1,
  yearId: '',
  year: '',
  permissions: NOT_STARTED_PERMISSIONS,
  stateDecision: null,
  mohuaDecision: null,
  documents: [],
};

const API_ANNUAL = `${environment.api.url2}xvi-fc/annual-account/`;
const API_BANK = `${environment.api.url2}xvi-fc/bank-account/`;
const API_DUR = `${environment.api.url2}xvi-fc/dur/`;

function unwrap<T>(response: unknown): T {
  const r = response as Record<string, unknown>;
  return (r && 'data' in r ? r['data'] : r) as T;
}

/** Placeholder rows shown in the history panel while its API call is in flight. */
const HISTORY_SKELETON_ROWS = [0, 1, 2];

// Numeric-state trigger: :increment plays when the bound index goes up (tab moved right),
// :decrement when it goes down (tab moved left) — Angular resolves the direction automatically.
const TAB_SLIDE = trigger('tabSlide', [
  transition(':increment', [
    style({ transform: 'translateX(40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
  transition(':decrement', [
    style({ transform: 'translateX(-40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
]);

/** The API's own message (e.g. why an undo is refused), else a generic one. */
function apiErrorMessage(err: unknown): string {
  const message = err instanceof HttpErrorResponse ? (err.error as { message?: unknown } | null)?.message : null;
  return typeof message === 'string' && message ? message : 'Something went wrong. Please try again.';
}

const RETURN_NOTE_MIN_LENGTH = 10;
const RETURN_NOTE_MAX_LENGTH = 200;

@Component({
  selector: 'app-annual-account-review',
  standalone: true,
  imports: [
    DatePipe,
    MatButtonModule,
    MatTooltipModule,
    DocumentActionRowComponent,
    PageErrorStateComponent,
    SlbReviewComponent,
  ],
  templateUrl: './annual-account-review.component.html',
  styleUrl: './annual-account-review.component.scss',
  animations: [TAB_SLIDE],
})
export class AnnualAccountReviewComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly utilityService = inject(UtilityService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly noteDialogService = inject(NoteDialogService);
  private readonly uploadDocumentsService = inject(UploadDocumentsService);
  private readonly slbService = inject(SlbService);
  private readonly bankAccountService = inject(XviFcBankAccountService);
  /** Applies the feature's current theme to all confirm dialogs opened by this component. */
  private readonly dialogConfig = themedDialogConfig();

  private readonly ulbId = this.route.snapshot.paramMap.get('ulbId')!;
  private readonly ulbNameFallback = this.route.snapshot.queryParamMap.get('ulbName');

  readonly sectionTabs: ReadonlyArray<{ key: TabKey | null; label: string; icon: string; disabled?: boolean }> = [
    { key: 'auditedData', label: 'Audited', icon: 'file-earmark-text' },
    { key: 'unauditedData', label: 'Provisional', icon: 'file-earmark-spreadsheet' },
    { key: 'PFMS', label: 'PFMS', icon: 'bank' },
    { key: 'SLB', label: 'Service Level Benchmarks', icon: 'speedometer2' },
    { key: 'DUR', label: 'Detailed Utilisation Report', icon: 'file-earmark-check' },
  ];

  readonly activeSection = signal<TabKey>(this.resolveInitialSection());
  readonly statusData = signal<StatusResponse | null>(null);
  readonly configBySection = signal<Partial<Record<SectionKey, UploadPageConfig>>>({});

  readonly bankAccountData = signal<BankAccountData | null>(null);
  /** Formjson 33's fields; the PFMS agency rows (TS-1442) take their labels from it. */
  private readonly bankFormFields = signal<FieldConfig[]>([]);
  readonly pfmsAgencyDetails = computed(() => pfmsAgencyRows(this.bankFormFields(), this.bankAccountData()));
  readonly bankAccountLoaded = signal(false);

  readonly slbData = signal<SlbFormData | null>(null);
  readonly slbDataLoaded = signal(false);

  readonly pfmsLogs = signal<PfmsLogEntry[]>([]);
  readonly pfmsLogsLoaded = signal(false);
  readonly pfmsLogsLoading = signal(false);
  readonly pfmsLogsExpanded = signal(false);

  // pfmsLogs is newest-first, so the earliest SUBMITTED entry (the original submission) is the
  // last one at that action in the array — every other SUBMITTED entry is a resubmission.
  readonly pfmsLogsDisplay = computed<PfmsLogDisplayEntry[]>(() => {
    const logs = this.pfmsLogs();
    const firstSubmissionIndex = logs.map((log) => log.action).lastIndexOf('SUBMITTED');
    return logs.map((log, index) => ({
      ...log,
      title:
        log.action === 'SUBMITTED'
          ? index === firstSubmissionIndex
            ? 'ULB SUBMITTED'
            : 'ULB RESUBMITTED'
          : `${log.actorStage} ${log.action}`,
    }));
  });

  readonly durData = signal<DurData | null>(null);
  readonly durLoaded = signal(false);

  readonly durLogs = signal<DurLogEntry[]>([]);
  readonly durLogsLoaded = signal(false);
  readonly durLogsLoading = signal(false);
  readonly durLogsExpanded = signal(false);

  // Same "earliest SUBMITTED = original, rest = resubmission" rule as the PFMS history.
  readonly durLogsDisplay = computed<DurLogDisplayEntry[]>(() => {
    const logs = this.durLogs();
    const firstSubmissionIndex = logs.map((log) => log.action).lastIndexOf('SUBMITTED');
    return logs.map((log, index) => ({
      ...log,
      title:
        log.action === 'SUBMITTED'
          ? index === firstSubmissionIndex
            ? 'ULB SUBMITTED'
            : 'ULB RESUBMITTED'
          : `${log.actorStage} ${log.action}`,
    }));
  });

  readonly annualLogsBySection = signal<Partial<Record<SectionKey, SectionLogsState>>>({});

  readonly currentAnnualLogsState = computed<SectionLogsState>(() => {
    const key = this.activeSection();
    if (key === 'PFMS' || key === 'SLB' || key === 'DUR') return EMPTY_SECTION_LOGS_STATE;
    return this.annualLogsBySection()[key] ?? EMPTY_SECTION_LOGS_STATE;
  });

  // Same "earliest SUBMITTED = original, rest = resubmission" rule as the PFMS history.
  readonly annualLogsDisplay = computed<AnnualLogDisplayEntry[]>(() => {
    const logs = this.currentAnnualLogsState().logs;
    const firstSubmissionIndex = logs.map((log) => log.action).lastIndexOf('SUBMITTED');
    return logs.map((log, index) => ({
      ...log,
      title:
        log.action === 'SUBMITTED'
          ? index === firstSubmissionIndex
            ? 'ULB SUBMITTED'
            : 'ULB RESUBMITTED'
          : `${log.actorStage} ${log.action}`,
    }));
  });

  readonly isLoading = signal(true);
  readonly isDeciding = signal(false);
  /** docId currently being approved/returned — drives the per-row loading spinner. */
  readonly decidingDocId = signal<string | null>(null);
  /** Which section-level decision (if any) is currently in flight — drives that button's spinner. */
  readonly sectionDecisionInFlight = signal<Decision | null>(null);
  readonly loadError = signal(false);

  readonly currentSection = computed(() => {
    const key = this.activeSection();
    if (key === 'PFMS' || key === 'SLB' || key === 'DUR') return null;
    return this.statusData()?.[key] ?? null;
  });
  readonly ulbName = computed(() => this.statusData()?.ulbName ?? this.ulbNameFallback ?? '');
  readonly activeSectionIndex = computed(() => this.sectionTabs.findIndex((tab) => tab.key === this.activeSection()));

  readonly rows = computed<ReviewDocRow[]>(() => {
    const key = this.activeSection();
    if (key === 'PFMS' || key === 'SLB' || key === 'DUR') return [];

    const section = this.currentSection();
    const config = this.configBySection()[key];
    if (!section || !config) return [];

    return config.documents.map((def): ReviewDocRow => {
      const doc = section.documents.find((d) => d.docId === def.id);
      const rawLatestDecision = doc?.stateDecision ?? null;
      const uploadedAt = doc?.currentUpload?.uploadedAt ? new Date(doc.currentUpload.uploadedAt) : null;

      // A decision only counts against the file it was made on. If the ULB re-uploaded a
      // corrected file after that decision, the old APPROVED/RETURNED verdict is stale —
      // treat the document as freshly pending review again until STATE re-decides it.
      const isStale =
        rawLatestDecision && uploadedAt ? uploadedAt.getTime() > new Date(rawLatestDecision.decidedAt).getTime() : false;
      const latestDecision = isStale ? null : rawLatestDecision;

      return {
        docId: def.id,
        title: def.title,
        subtitle: def.subtitle,
        required: def.required !== false,
        exempted: def.exempted === true,
        processingStatus: doc?.processingStatus ?? 'NOT_STARTED',
        fileName: doc?.currentUpload?.file.originalName ?? null,
        sizeKb: doc?.currentUpload?.file.sizeKb ?? null,
        fileUrl: doc?.currentUpload?.file.fileUrl ?? null,
        versionLabel: doc?.currentUpload?.versionLabel ?? null,
        uploadedAt,
        uploaderRole: doc?.currentUpload?.userInfo?.role ?? null,
        uploadId: doc?.currentUpload?.uploadId ?? null,
        latestDecision,
        wasReuploaded: isStale,
      };
    });
  });

  /** Optional documents never gate this cosmetic indicator — mirrors the ULB upload page's gating. */
  readonly allPassed = computed(() => {
    const requiredRows = this.rows().filter((r) => r.required !== false);
    return requiredRows.length > 0 && requiredRows.every((r) => r.processingStatus === 'PASSED');
  });

  /** Exempt documents (TS-1398) may hold a decision from before the exemption: they never count or block. */
  private readonly reviewableRows = computed(() => this.rows().filter((r) => !r.exempted));

  readonly approvedRowCount = computed(
    () => this.reviewableRows().filter((r) => r.latestDecision?.status === 'APPROVED').length,
  );
  readonly returnedRowCount = computed(
    () => this.reviewableRows().filter((r) => r.latestDecision?.status === 'RETURNED').length,
  );

  /** Required docs with no individual decision yet — Return Section/Approve Section sweeps these in automatically. */
  readonly undecidedRequiredRowCount = computed(
    () => this.rows().filter((r) => r.required !== false && r.latestDecision === null).length,
  );

  /** Approve Section is blocked only by a currently-returned document — undecided documents get auto-approved. */
  readonly canApproveSection = computed(
    () => this.rows().length > 0 && this.reviewableRows().every((r) => r.latestDecision?.status !== 'RETURNED'),
  );

  /** True once every document has its own individual decision — nothing left for Return Section to auto-sweep. */
  readonly allRowsDecided = computed(
    () => this.rows().length > 0 && this.rows().every((r) => r.latestDecision !== null),
  );

  readonly canReview = computed(() => this.currentSection()?.permissions.canReview ?? false);
  readonly canApprove = computed(() => this.currentSection()?.permissions.canApprove ?? false);
  readonly canUndoApproval = computed(() => this.currentSection()?.permissions.canUndoApproval ?? false);
  readonly undoBlockedReason = computed(() => this.currentSection()?.permissions.undoBlockedReason ?? null);

  // Inputs for the shared document-action-row component — the gate is a UI-visibility hint
  // only; canReview() (real backend permission) is what actually gates the click.
  readonly sectionStatusId = computed(() => this.currentSection()?.form_status_id ?? 0);
  readonly actionGates = computed<readonly ActionGate[]>(() => {
    const key = this.activeSection();
    if (key === 'PFMS' || key === 'SLB' || key === 'DUR') return [];
    return this.configBySection()[key]?.actionGates ?? [];
  });

  readonly canReviewPfms = computed(() => this.bankAccountData()?.permissions.canReview ?? false);
  readonly canApprovePfms = computed(() => this.bankAccountData()?.permissions.canApprove ?? false);
  readonly canUndoApprovalPfms = computed(() => this.bankAccountData()?.permissions.canUndoApproval ?? false);
  readonly undoBlockedReasonPfms = computed(() => this.bankAccountData()?.permissions.undoBlockedReason ?? null);
  /** MoHUA's (PMU's) remark while the form is back with the ULB at 14. */
  readonly pfmsMohuaReturnNote = computed(() => this.mohuaReturnNote(this.bankAccountData()));

  /** Status-to-badge-color for the PFMS header — reuses the same visual language as the per-document badges. */
  readonly pfmsStatusBadgeClass = computed(() => {
    switch (this.bankAccountData()?.currentFormStatus) {
      case 4: // RETURNED_BY_STATE
      case 6: // RETURNED_BY_MOHUA
      case 14: // RETURNED_BY_PMU, shown as Returned by MoHUA
      case 16: // RETURNED_BY_SO
        return 'failed-badge';
      case 8: // APPROVED_BY_STATE
      case 7: // SUBMISSION_ACKNOWLEDGED_BY_MOHUA
        return 'passed-badge';
      case 9: // AWAITING_CLAIM_LETTER
        return 'reuploaded-badge';
      default: // NOT_STARTED, IN_PROGRESS, UNDER_REVIEW_BY_STATE, UNDER_REVIEW_BY_MOHUA
        return 'pending-badge';
    }
  });

  // A stateDecision only counts against the file it was made on — same staleness rule as the
  // per-document decisions above. The bank account record's stateDecision isn't cleared when
  // the ULB re-submits, so without this the old "Returned" note would show forever.
  readonly pfmsEffectiveStateDecision = computed(() => {
    const data = this.bankAccountData();
    const decision = data?.stateDecision;
    if (!decision) return null;
    if (!data?.submittedAt) return decision;
    const isStale = new Date(data.submittedAt).getTime() > new Date(decision.decidedAt).getTime();
    return isStale ? null : decision;
  });

  readonly pfmsWasReuploaded = computed(
    () => !!this.bankAccountData()?.stateDecision && this.pfmsEffectiveStateDecision() === null,
  );

  readonly canReviewDur = computed(() => this.durData()?.permissions.canReview ?? false);
  readonly canApproveDur = computed(() => this.durData()?.permissions.canApprove ?? false);
  readonly canUndoApprovalDur = computed(() => this.durData()?.permissions.canUndoApproval ?? false);
  readonly undoBlockedReasonDur = computed(() => this.durData()?.permissions.undoBlockedReason ?? null);
  readonly durMohuaReturnNote = computed(() => this.mohuaReturnNote(this.durData()));

  /** Status-to-badge-color for the DUR header — same numeric FORM_STATUS scheme as PFMS. */
  readonly durStatusBadgeClass = computed(() => {
    switch (this.durData()?.currentFormStatus) {
      case 4: // RETURNED_BY_STATE
      case 6: // RETURNED_BY_MOHUA
      case 14: // RETURNED_BY_PMU, shown as Returned by MoHUA
      case 16: // RETURNED_BY_SO
        return 'failed-badge';
      case 8: // APPROVED_BY_STATE
      case 7: // SUBMISSION_ACKNOWLEDGED_BY_MOHUA
        return 'passed-badge';
      case 9: // AWAITING_CLAIM_LETTER
        return 'reuploaded-badge';
      case 12: // EXEMPTED_ACKNOWLEDGED
        return 'exempted-badge';
      default: // NOT_STARTED, IN_PROGRESS, UNDER_REVIEW_BY_STATE, UNDER_REVIEW_BY_MOHUA
        return 'pending-badge';
    }
  });

  // Same staleness rule as pfmsEffectiveStateDecision — a stateDecision only counts against the
  // documents that existed when it was made; declaredAt moves forward on every resubmission.
  readonly durEffectiveStateDecision = computed(() => {
    const data = this.durData();
    const decision = data?.stateDecision;
    if (!decision) return null;
    if (!data?.declaredAt) return decision;
    const isStale = new Date(data.declaredAt).getTime() > new Date(decision.decidedAt).getTime();
    return isStale ? null : decision;
  });

  readonly durWasReuploaded = computed(
    () => !!this.durData()?.stateDecision && this.durEffectiveStateDecision() === null,
  );

  readonly returnNoteMinLength = RETURN_NOTE_MIN_LENGTH;
  readonly returnNoteMaxLength = RETURN_NOTE_MAX_LENGTH;
  readonly historySkeletonRows = HISTORY_SKELETON_ROWS;

  constructor() {
    this.loadStatus();
  }

  onTabClick(tab: { key: TabKey | null }): void {
    if (tab.key) void this.switchTab(tab.key);
  }

  async switchTab(tab: TabKey): Promise<void> {
    this.activeSection.set(tab);
    if (tab === 'PFMS') {
      // Also retried when the record loaded but its form config (the agency row labels) did not.
      if (!this.bankAccountLoaded() || (this.bankAccountData() && !this.bankFormFields().length)) {
        await this.loadBankAccount();
      }
      return;
    }
    if (tab === 'SLB') {
      if (!this.slbDataLoaded()) await this.loadSlbData();
      return;
    }
    if (tab === 'DUR') {
      if (!this.durLoaded()) await this.loadDur();
      return;
    }
    if (!this.configBySection()[tab]) {
      await this.loadConfigForSection(tab);
    }
  }

  /** Runtime facts the shared action-row component needs to resolve which button(s) to show. */
  toRuntimeState(row: ReviewDocRow): DocumentRuntimeState {
    return {
      docKey: row.docId,
      required: row.required,
      hasFile: row.fileName !== null,
      processingStatus: row.processingStatus,
      latestDecision: row.latestDecision ? { status: row.latestDecision.status } : null,
      // STATE's action-row branch never reads isStale — Retry/Re-upload are ULB-only actions.
      isStale: false,
    };
  }

  /** Routes the shared action-row component's click event to the existing handlers — Return
   *  only opens the inline reason panel here (submitDocumentDecision fires from confirmReturn). */
  onDocAction(event: { action: ResolvedDocumentAction['action']; docKey: string }): void {
    switch (event.action) {
      case 'approve':
        void this.approveDocument(event.docKey);
        return;
      case 'return':
        this.startReturn(event.docKey);
        return;
      case 'undo':
        void this.undoDocument(event.docKey);
        return;
      default:
        return; // upload/reupload/retry/delete/*Section aren't emitted on this page's document rows
    }
  }

  previewFile(row: ReviewDocRow): void {
    if (!row.fileUrl) {
      this.utilityService.triggerSnackbar('Failed to open document preview.', 'snackbar-danger');
      return;
    }
    window.open(row.fileUrl, '_blank', 'noopener');
  }

  formatFileSize(sizeKb: number): string {
    return `${sizeKb.toFixed(2)} KB`;
  }

  viewPfmsProof(): void {
    const fileUrl = this.bankAccountData()?.proofFile.fileUrl;
    if (!fileUrl) {
      this.utilityService.triggerSnackbar('Unable to open proof document. Please try again.', 'snackbar-danger');
      return;
    }
    window.open(fileUrl, '_blank', 'noopener');
  }

  /**
   * No confirmation dialog — Undo (available while the section is still under STATE review)
   * is the safety net for a mis-click here, not a confirm-before-you-click gate.
   */
  async approveDocument(docId: string): Promise<void> {
    await this.submitDocumentDecision(docId, 'APPROVED', undefined);
  }

  /** docId of the row whose inline return-reason panel is currently open, if any. */
  readonly returningDocId = signal<string | null>(null);
  readonly returnNoteDraft = signal('');

  startReturn(docId: string): void {
    this.returningDocId.set(docId);
    this.returnNoteDraft.set('');
  }

  cancelReturn(): void {
    this.returningDocId.set(null);
    this.returnNoteDraft.set('');
  }

  isReturnNoteValid(note: string): boolean {
    const length = note.trim().length;
    return length >= RETURN_NOTE_MIN_LENGTH && length <= RETURN_NOTE_MAX_LENGTH;
  }

  async confirmReturn(docId: string): Promise<void> {
    const note = this.returnNoteDraft().trim();
    if (!this.isReturnNoteValid(note)) return;
    await this.submitDocumentDecision(docId, 'RETURNED', note);
    this.returningDocId.set(null);
    this.returnNoteDraft.set('');
  }

  async decideSection(decision: Decision): Promise<void> {
    const id = this.statusData()?.annualAccountId;
    if (!id) return;
    let note: string | undefined;

    // Optional documents (e.g. Notes to Accounts) are never individually decided and never
    // swept into a section decision — excluded from every count shown to the reviewer here.
    const total = this.rows().filter((r) => r.required !== false).length;
    const approvedCount = this.approvedRowCount();
    const remainingCount = total - approvedCount;

    if (decision === 'RETURNED') {
      if (this.allRowsDecided()) {
        // Every document already carries its own individual decision (and its own reason, for
        // any returned ones) — there's nothing left to auto-sweep, so a second general note
        // would just be redundant. Just confirm the section-level transition.
        const confirmed = await firstValueFrom(
          this.confirmDialogService.confirm(
            {
              title: 'Return this section to the ULB?',
              message:
                'Every document in this section has already been reviewed individually. This will return the section to the ULB for re-upload.',
              confirmText: 'Yes, return',
              confirmButtonColor: 'warn',
              icon: 'bi-arrow-counterclockwise',
            },
            this.dialogConfig,
          ),
        );
        if (!confirmed) return;
        note = 'Every document in this section was already reviewed individually before the section was returned.';
      } else {
        const returnedCount = this.returnedRowCount();
        const undecidedCount = this.undecidedRequiredRowCount();

        const message = 'Explain what needs to be corrected — the ULB will see this note.';

        // Always state the concrete outcome, even when nothing's been individually decided
        // yet — a consequential, semi-irreversible action should never rely on "obvious
        // default behavior" to go unstated; the reviewer should never have to infer impact.
        const approvedClause = approvedCount > 0 ? `${approvedCount} document(s) is marked for approval. ` : '';
        const selectedClause = returnedCount > 0 ? ` and the ${returnedCount} selected document(s)` : '';
        const warning = `${approvedClause}Continuing will return the remaining ${undecidedCount} pending document(s)${selectedClause} to the ULB.`;

        note = await firstValueFrom(
          this.noteDialogService.prompt(
            {
              title: 'Return this section to the ULB?',
              message,
              warning,
              placeholder: 'e.g. Balance Sheet figures do not match the Income and Expenditure Statement.',
              confirmText: 'Return section',
              required: true,
              // Same bounds as the per-document return-reason box (isReturnNoteValid) — this note
              // drives the same backend field, so it must be validated the same way.
              minLength: RETURN_NOTE_MIN_LENGTH,
              maxLength: RETURN_NOTE_MAX_LENGTH,
            },
            this.dialogConfig,
          ),
        );
        if (note === undefined) return;
      }
    } else {
      const message =
        approvedCount === 0
          ? `This will approve all ${total} documents in this section. You can still undo this from here until MoHUA reviews it.`
          : remainingCount > 0
            ? `You've already approved ${approvedCount} of ${total} documents individually. Approving the section will automatically approve the remaining ${remainingCount} as well. You can still undo this from here until MoHUA reviews it.`
            : 'You can still undo this from here until MoHUA reviews it.';

      const confirmed = await firstValueFrom(
        this.confirmDialogService.confirm(
          {
            title: 'Approve this section?',
            message,
            confirmText: 'Yes, approve',
            confirmButtonColor: 'primary',
            icon: 'bi-check-circle-fill',
          },
          this.dialogConfig,
        ),
      );
      if (!confirmed) return;
    }

    this.isDeciding.set(true);
    this.sectionDecisionInFlight.set(decision);
    try {
      await firstValueFrom(
        this.http.post<unknown>(`${API_ANNUAL}${id}/decision`, {
          section: this.activeSection(),
          decision,
          note,
        }),
      );
      this.utilityService.triggerSnackbar(decision === 'APPROVED' ? 'Section approved.' : 'Section returned.');
      await this.loadStatus();
    } catch {
      this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
      this.sectionDecisionInFlight.set(null);
    }
  }

  async undoSectionApproval(): Promise<void> {
    const id = this.statusData()?.annualAccountId;
    const section = this.activeSection();
    if (!id || section === 'PFMS' || section === 'DUR') return;

    const confirmed = await firstValueFrom(
      this.confirmDialogService.confirm(
        {
          title: 'Undo this approval?',
          message: 'This will move the section back to Under Review by State, so you can re-decide it.',
          confirmText: 'Yes, undo',
          confirmButtonColor: 'warn',
          icon: 'bi-arrow-counterclockwise',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;

    this.isDeciding.set(true);
    try {
      await firstValueFrom(this.http.post<unknown>(`${API_ANNUAL}${id}/undo-approval?section=${section}`, {}));
      this.utilityService.triggerSnackbar('Approval undone.');
      await this.loadStatus();
    } catch (err) {
      this.utilityService.triggerSnackbar(apiErrorMessage(err), 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
    }
  }

  async approvePfms(): Promise<void> {
    const confirmed = await firstValueFrom(
      this.confirmDialogService.confirm(
        {
          title: 'Approve this bank account form?',
          message: 'You can still undo this from here until MoHUA reviews it.',
          confirmText: 'Yes, approve',
          confirmButtonColor: 'primary',
          icon: 'bi-check-circle-fill',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;
    await this.submitPfmsDecision('APPROVED', undefined);
  }

  async undoPfmsApproval(): Promise<void> {
    const id = this.bankAccountData()?.id;
    if (!id) return;

    const confirmed = await firstValueFrom(
      this.confirmDialogService.confirm(
        {
          title: 'Undo this approval?',
          message: 'This will move the form back to Under Review by State, so you can re-decide it.',
          confirmText: 'Yes, undo',
          confirmButtonColor: 'warn',
          icon: 'bi-arrow-counterclockwise',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;

    this.isDeciding.set(true);
    try {
      await firstValueFrom(this.http.post<unknown>(`${API_BANK}${id}/undo-approval`, {}));
      this.utilityService.triggerSnackbar('Approval undone.');
      await this.loadBankAccount();
    } catch (err) {
      this.utilityService.triggerSnackbar(apiErrorMessage(err), 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
    }
  }

  /** Inline return-reason panel state for the PFMS tab — same slide-open pattern as per-document returns. */
  readonly pfmsReturning = signal(false);
  readonly pfmsReturnNoteDraft = signal('');

  startPfmsReturn(): void {
    this.pfmsReturning.set(true);
    this.pfmsReturnNoteDraft.set('');
  }

  cancelPfmsReturn(): void {
    this.pfmsReturning.set(false);
    this.pfmsReturnNoteDraft.set('');
  }

  async confirmPfmsReturn(): Promise<void> {
    const note = this.pfmsReturnNoteDraft().trim();
    if (!this.isReturnNoteValid(note)) return;
    await this.submitPfmsDecision('RETURNED', note);
    this.pfmsReturning.set(false);
    this.pfmsReturnNoteDraft.set('');
  }

  private async submitPfmsDecision(decision: Decision, note: string | undefined): Promise<void> {
    const id = this.bankAccountData()?.id;
    if (!id) return;

    this.isDeciding.set(true);
    try {
      await firstValueFrom(this.http.post<unknown>(`${API_BANK}${id}/decision`, { decision, note }));
      this.utilityService.triggerSnackbar(decision === 'APPROVED' ? 'Bank account form approved.' : 'Bank account form returned.');
      await this.loadBankAccount();
    } catch {
      this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
    }
  }

  async togglePfmsHistory(): Promise<void> {
    this.pfmsLogsExpanded.update((v) => !v);
    if (this.pfmsLogsExpanded() && !this.pfmsLogsLoaded()) {
      await this.loadPfmsLogs();
    }
  }

  private async loadPfmsLogs(): Promise<void> {
    const id = this.bankAccountData()?.id;
    if (!id) return;

    this.pfmsLogsLoading.set(true);
    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API_BANK}${id}/logs`));
      this.pfmsLogs.set(unwrap<PfmsLogEntry[]>(result));
      this.pfmsLogsLoaded.set(true);
    } catch {
      this.utilityService.triggerSnackbar('Failed to load PFMS decision history.', 'snackbar-danger');
    } finally {
      this.pfmsLogsLoading.set(false);
    }
  }

  async approveDur(): Promise<void> {
    const confirmed = await firstValueFrom(
      this.confirmDialogService.confirm(
        {
          title: 'Approve this DUR form?',
          message: 'You can still undo this from here until MoHUA reviews it.',
          confirmText: 'Yes, approve',
          confirmButtonColor: 'primary',
          icon: 'bi-check-circle-fill',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;
    await this.submitDurDecision('APPROVED', undefined);
  }

  async undoDurApproval(): Promise<void> {
    const id = this.durData()?.id;
    if (!id) return;

    const confirmed = await firstValueFrom(
      this.confirmDialogService.confirm(
        {
          title: 'Undo this approval?',
          message: 'This will move the form back to Under Review by State, so you can re-decide it.',
          confirmText: 'Yes, undo',
          confirmButtonColor: 'warn',
          icon: 'bi-arrow-counterclockwise',
        },
        this.dialogConfig,
      ),
    );
    if (!confirmed) return;

    this.isDeciding.set(true);
    try {
      await firstValueFrom(this.http.post<unknown>(`${API_DUR}${id}/undo-approval`, {}));
      this.utilityService.triggerSnackbar('Approval undone.');
      await this.loadDur();
    } catch (err) {
      this.utilityService.triggerSnackbar(apiErrorMessage(err), 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
    }
  }

  /** Inline return-reason panel state for the DUR tab — same slide-open pattern as PFMS/per-document returns. */
  readonly durReturning = signal(false);
  readonly durReturnNoteDraft = signal('');

  startDurReturn(): void {
    this.durReturning.set(true);
    this.durReturnNoteDraft.set('');
  }

  cancelDurReturn(): void {
    this.durReturning.set(false);
    this.durReturnNoteDraft.set('');
  }

  async confirmDurReturn(): Promise<void> {
    const note = this.durReturnNoteDraft().trim();
    if (!this.isReturnNoteValid(note)) return;
    await this.submitDurDecision('RETURNED', note);
    this.durReturning.set(false);
    this.durReturnNoteDraft.set('');
  }

  private async submitDurDecision(decision: Decision, note: string | undefined): Promise<void> {
    const id = this.durData()?.id;
    if (!id) return;

    this.isDeciding.set(true);
    try {
      await firstValueFrom(this.http.post<unknown>(`${API_DUR}${id}/decision`, { decision, note }));
      this.utilityService.triggerSnackbar(decision === 'APPROVED' ? 'DUR form approved.' : 'DUR form returned.');
      await this.loadDur();
    } catch {
      this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
    }
  }

  previewDurDocument(doc: DurDocumentInfo): void {
    if (!doc.fileUrl) {
      this.utilityService.triggerSnackbar('Unable to open document preview.', 'snackbar-danger');
      return;
    }
    window.open(doc.fileUrl, '_blank', 'noopener');
  }

  async toggleDurHistory(): Promise<void> {
    this.durLogsExpanded.update((v) => !v);
    if (this.durLogsExpanded() && !this.durLogsLoaded()) {
      await this.loadDurLogs();
    }
  }

  private async loadDurLogs(): Promise<void> {
    const id = this.durData()?.id;
    if (!id) return;

    this.durLogsLoading.set(true);
    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API_DUR}${id}/logs`));
      this.durLogs.set(unwrap<DurLogEntry[]>(result));
      this.durLogsLoaded.set(true);
    } catch {
      this.utilityService.triggerSnackbar('Failed to load DUR decision history.', 'snackbar-danger');
    } finally {
      this.durLogsLoading.set(false);
    }
  }

  async toggleAnnualHistory(): Promise<void> {
    const key = this.activeSection();
    if (key === 'PFMS' || key === 'SLB' || key === 'DUR') return;

    const current = this.annualLogsBySection()[key] ?? EMPTY_SECTION_LOGS_STATE;
    const expanded = !current.expanded;
    this.annualLogsBySection.update((byId) => ({ ...byId, [key]: { ...current, expanded } }));

    if (expanded && !current.loaded) {
      await this.loadAnnualLogs(key);
    }
  }

  private async loadAnnualLogs(section: SectionKey): Promise<void> {
    const id = this.statusData()?.annualAccountId;
    if (!id) return;

    this.annualLogsBySection.update((byId) => ({
      ...byId,
      [section]: { ...(byId[section] ?? EMPTY_SECTION_LOGS_STATE), loading: true },
    }));

    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API_ANNUAL}${id}/logs?section=${section}`));
      const logs = unwrap<AnnualLogEntry[]>(result);
      this.annualLogsBySection.update((byId) => ({
        ...byId,
        [section]: { logs, loaded: true, loading: false, expanded: true },
      }));
    } catch {
      this.utilityService.triggerSnackbar('Failed to load decision history.', 'snackbar-danger');
      this.annualLogsBySection.update((byId) => ({
        ...byId,
        [section]: { ...(byId[section] ?? EMPTY_SECTION_LOGS_STATE), loading: false },
      }));
    }
  }

  private mohuaReturnNote(data: { currentFormStatus: number; returnInfo?: ReturnInfo | null } | null): string | null {
    return data?.currentFormStatus === 14 ? (data.returnInfo?.note ?? '') : null;
  }

  goBack(): void {
    // Carries the currently-active tab back so the submissions list can restore its "Select
    // Form" dropdown instead of resetting to its default (Audited Statements).
    this.router.navigate(['../..'], { relativeTo: this.route, queryParams: { form: this.activeSection() } });
  }

  private async submitDocumentDecision(docId: string, decision: Decision, note: string | undefined): Promise<void> {
    const id = this.statusData()?.annualAccountId;
    if (!id) return;
    this.isDeciding.set(true);
    this.decidingDocId.set(docId);
    const section = this.activeSection() as 'auditedData' | 'unauditedData';
    try {
      // decideDocument's response is the single-section SectionStatusResponse shape (same as
      // loadStatus()'s GET) — consume it directly, merged into just this tab's slot, instead of
      // immediately re-fetching the same data over a second round trip.
      const result = await firstValueFrom(
        this.http.post<unknown>(`${API_ANNUAL}${id}/documents/${docId}/decision`, {
          section,
          decision,
          note,
        }),
      );
      const response = unwrap<SectionStatusResponse>(result);
      this.statusData.update((s) => (s ? { ...s, [section]: response.data } : s));
    } catch {
      this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
      this.decidingDocId.set(null);
    }
  }

  /** Reverts a document's own APPROVED/RETURNED decision back to undecided — only possible
   *  while the section itself hasn't been finalized (canReview() mirrors the backend gate). */
  async undoDocument(docId: string): Promise<void> {
    const id = this.statusData()?.annualAccountId;
    if (!id) return;
    this.isDeciding.set(true);
    this.decidingDocId.set(docId);
    const section = this.activeSection() as 'auditedData' | 'unauditedData';
    try {
      const result = await firstValueFrom(
        this.http.delete<unknown>(`${API_ANNUAL}${id}/documents/${docId}/decision?section=${section}`),
      );
      const response = unwrap<SectionStatusResponse>(result);
      this.statusData.update((s) => (s ? { ...s, [section]: response.data } : s));
    } catch {
      this.utilityService.triggerSnackbar('Something went wrong. Please try again.', 'snackbar-danger');
    } finally {
      this.isDeciding.set(false);
      this.decidingDocId.set(null);
    }
  }

  async loadStatus(): Promise<void> {
    this.isLoading.set(true);
    this.loadError.set(false);

    try {
      const designYearId = this.resolveDesignYearId();
      if (!designYearId) throw new Error('Missing designYearId');

      const [auditedResult, unauditedResult] = await Promise.all([
        firstValueFrom(
          this.http.get<unknown>(`${API_ANNUAL}by-ulb/${this.ulbId}/${designYearId}?section=auditedData`),
        ),
        firstValueFrom(
          this.http.get<unknown>(`${API_ANNUAL}by-ulb/${this.ulbId}/${designYearId}?section=unauditedData`),
        ),
      ]);
      const audited = unwrap<SectionStatusResponse | null>(auditedResult);
      const unaudited = unwrap<SectionStatusResponse | null>(unauditedResult);

      this.statusData.set(
        audited || unaudited
          ? {
              annualAccountId: audited?.annualAccountId ?? unaudited?.annualAccountId ?? null,
              ulbName: audited?.ulbName ?? unaudited?.ulbName ?? this.ulbNameFallback,
              ulbCode: audited?.ulbCode ?? unaudited?.ulbCode ?? null,
              auditedData: audited?.data ?? NOT_STARTED_SECTION,
              unauditedData: unaudited?.data ?? NOT_STARTED_SECTION,
            }
          : {
              annualAccountId: null,
              ulbName: this.ulbNameFallback,
              ulbCode: null,
              auditedData: NOT_STARTED_SECTION,
              unauditedData: NOT_STARTED_SECTION,
            },
      );

      const key = this.activeSection();
      if (key === 'PFMS') await this.loadBankAccount();
      else if (key === 'SLB') await this.loadSlbData();
      else if (key === 'DUR') await this.loadDur();
      else await this.loadConfigForSection(key);
    } catch {
      this.loadError.set(true);
    } finally {
      this.isLoading.set(false);
    }
  }

  private async loadBankAccount(): Promise<void> {
    const designYearId = this.resolveDesignYearId();
    if (!designYearId) return;

    try {
      const result = await firstValueFrom(
        this.http.get<unknown>(`${API_BANK}?ulbId=${this.ulbId}&yearId=${designYearId}`),
      );
      const raw = unwrap<BankAccountApiResponse | null>(result);
      this.bankAccountData.set(raw ? { ...raw, id: raw._id } : null);
      if (raw && !this.bankFormFields().length) {
        // Labels only: if the form config fails, the bank rows still show; the agency rows come back on the next
        // visit to this tab (switchTab retries while the labels are missing).
        const config = await firstValueFrom(this.bankAccountService.getFormConfig(designYearId)).catch(() => null);
        this.bankFormFields.set(config?.data ?? []);
        if (!config) {
          this.utilityService.triggerSnackbar(
            'Could not load the PFMS agency details. Open the PFMS tab again to retry.',
            'snackbar-danger',
          );
        }
      }
    } catch {
      this.utilityService.triggerSnackbar('Failed to load PFMS bank account details.', 'snackbar-danger');
    } finally {
      this.bankAccountLoaded.set(true);
    }
  }

  /** Reuses the exact same endpoint the ULB's own DUR page calls — validateViewAccess already
   *  allows STATE scope (matching state), so no separate STATE-facing detail endpoint is needed. */
  private async loadDur(): Promise<void> {
    const designYearId = this.resolveDesignYearId();
    if (!designYearId) return;

    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API_DUR}by-ulb/${this.ulbId}/${designYearId}`));
      const raw = unwrap<DurApiResponse | null>(result);
      this.durData.set(
        raw
          ? {
              id: raw.id,
              currentFormStatus: raw.currentFormStatus,
              currentFormStatusLabel: raw.currentFormStatusLabel,
              declaredAt: raw.declaredAt,
              stateDecision: raw.stateDecision,
              mohuaDecision: raw.mohuaDecision,
              returnInfo: raw.returnInfo ?? null,
              permissions: raw.permissions,
              documents: raw.documents.map((d) => ({
                docId: d.docId,
                label: d.label,
                processingStatus: d.processingStatus,
                fileName: d.currentUpload?.file.originalName ?? null,
                fileUrl: d.currentUpload?.file.fileUrl ?? null,
                sizeKb: d.currentUpload?.file.sizeKb ?? null,
                uploadedAt: d.currentUpload?.uploadedAt ? new Date(d.currentUpload.uploadedAt) : null,
              })),
            }
          : null,
      );
    } catch {
      this.utilityService.triggerSnackbar('Failed to load Detailed Utilisation Report details.', 'snackbar-danger');
    } finally {
      this.durLoaded.set(true);
    }
  }

  private async loadSlbData(): Promise<void> {
    const designYearId = this.resolveDesignYearId();
    if (!designYearId) return;

    try {
      const data = await firstValueFrom(this.slbService.getSlbForm(this.ulbId, designYearId));
      this.slbData.set(data);
    } catch {
      this.utilityService.triggerSnackbar('Failed to load Service Level Benchmarks.', 'snackbar-danger');
    } finally {
      this.slbDataLoaded.set(true);
    }
  }

  private async loadConfigForSection(section: SectionKey): Promise<void> {
    const sectionData = this.statusData()?.[section];
    const designYearId = this.resolveDesignYearId();
    if (!sectionData || !designYearId) return;

    const type = section === 'auditedData' ? 'audited' : 'provisional';
    try {
      const config = await firstValueFrom(
        this.uploadDocumentsService.getUploadConfig(type, designYearId, this.ulbId),
      );
      this.configBySection.update((byId) => ({ ...byId, [section]: config }));
    } catch {
      this.utilityService.triggerSnackbar('Failed to load document list for this section.', 'snackbar-danger');
    }
  }

  /** The design year the reviewer is currently in — the same value the ULB's own upload-config lookup uses.
   *  Resolved from the route first (matches ulb-submissions.component.ts's own resolveDesignYearId) —
   *  localStorage is a single global value shared across tabs, so it must never win over what the URL
   *  actually says, or a stale/cross-tab value could silently drive this page's approve/return actions
   *  onto the wrong year's data. */
  private resolveDesignYearId(): string | null {
    let current: ActivatedRoute | null = this.route;
    while (current) {
      const yearId = current.snapshot.paramMap.get('yearId');
      if (yearId) return yearId;
      current = current.parent;
    }
    return typeof localStorage !== 'undefined' ? localStorage.getItem(XVIFC_LS_KEYS.selectedYearId) : null;
  }

  private resolveInitialSection(): TabKey {
    const requested = this.route.snapshot.queryParamMap.get('section');
    if (requested === 'unauditedData' || requested === 'PFMS' || requested === 'SLB' || requested === 'DUR')
      return requested;
    return 'auditedData';
  }
}
