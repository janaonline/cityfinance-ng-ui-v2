import { FORM_STATUS } from '../common/constants/form-status.constants';
import { SummaryCardAccent } from '../shared/status-summary-cards/status-summary-cards.models';

/** Shapes of `xvi-fc/pmu/ulb-forms` (PMU review of ULB forms: AFS, PFS, PFMS, DUR). */

export interface PmuUlbForm {
  formId: number;
  label: string;
}

export interface PmuUlbLetter {
  id: string;
  stateId: string;
  installment: number;
  batchNumber: number;
  status: number;
  submitted: boolean;
}

export interface PmuUlbWorklistRow {
  id: string;
  formId: number;
  ulbId: string;
  ulbName: string;
  ulbCode: string | null;
  censusCode: string | null;
  sbCode: string | null;
  stateId: string;
  stateName: string | null;
  /** The form's status; null on an exemption request row. */
  status: number | null;
  /** An exemption request row's status (5 under review, 6 rejected, 7 approved); null on a form row. */
  exemptionStatus: number | null;
  statusLabel: string;
  stateApprovedAt: string | null;
  pmuDecidedAt: string | null;
  letter: PmuUlbLetter | null;
}

export interface PmuUlbWorklistSummary {
  pending: number;
  approved: number;
  returned: number;
  withMohua: number;
  soReturned: number;
  total: number;
}

export interface PmuUlbWorklist {
  formId: number;
  formLabel: string;
  /** When the API read the list; bulk approve sends it back as `listedAt`. */
  asOf: string;
  total: number;
  page: number;
  limit: number;
  summary: PmuUlbWorklistSummary;
  rows: PmuUlbWorklistRow[];
  /** False for PMU viewers: no selection or bulk approve. */
  canApprove: boolean;
}

export type PmuUlbWorklistSort = 'ulbName' | 'stateName' | 'stateApprovedAt' | 'pmuDecidedAt';

export interface PmuUlbWorklistQuery {
  formId: number;
  stateId?: string;
  status?: number[];
  exemptionStatus?: number[];
  search?: string;
  sortBy?: PmuUlbWorklistSort;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface PmuUlbDecision {
  status: 'APPROVED' | 'RETURNED';
  note: string | null;
  decidedAt: string | null;
  decidedBy: { name: string | null };
}

export type PmuUlbAction = 'approve' | 'return' | 'undo';

/** One form of one ULB on the review page. `id`/`status` are null when the ULB has no record yet. */
export interface PmuUlbReviewForm {
  formId: number;
  label: string;
  /** False until the form's claim gate includes 15; then nothing can be decided. */
  reviewOn: boolean;
  id: string | null;
  status: number | null;
  statusLabel?: string;
  stateDecision?: PmuUlbDecision | null;
  pmuDecision?: (PmuUlbDecision & { docIds: string[] }) | null;
  /** AFS/PFS at 8: the required documents a return may re-open. */
  pickableDocIds?: string[];
  permissions?: { canApprove: boolean; canReturn: boolean; canUndo: boolean };
  /** Null means allowed; otherwise why the action is off. */
  blockedReasons?: Record<PmuUlbAction, string | null>;
}

export interface PmuUlbReview {
  ulbId: string;
  ulbName: string;
  ulbCode: string | null;
  censusCode: string | null;
  sbCode: string | null;
  stateId: string;
  forms: PmuUlbReviewForm[];
}

export interface PmuUlbBulkApproveRequest {
  formId: number;
  yearId: string;
  /** The list's `asOf` when the selection began: forms the State approved after it are skipped. */
  listedAt: string;
  ids?: string[];
  selectAllMatching?: { stateId?: string; search?: string };
  excludeIds?: string[];
}

export interface PmuUlbBulkApproveResult {
  approved: number;
  skipped: number;
  failed: number;
  remaining: number;
  batchId: string;
}

export const PMU_ULB_FORM_ID = { AUDITED: 30, PROVISIONAL: 31, PFMS: 33, DUR: 36 } as const;

export interface PmuUlbStatusOption {
  /** Filter key, kept in the URL ("mohua" covers 5 and 7). */
  value: string;
  label: string;
  statuses: number[];
  summaryKey: Exclude<keyof PmuUlbWorklistSummary, 'total'>;
  accent: SummaryCardAccent;
  /** What the status means, for the card's info tooltip. */
  info: string;
  /** Who acts next. */
  next: string;
}

const ULB_CORRECTS = 'The ULB corrects it, then the State reviews it again';

/** The statuses PMU's worklist tracks, in the order a form moves through them. Drives the Form Status filter, the
 *  overview cards and the review page's next step. */
export const PMU_ULB_STATUS_OPTIONS: readonly PmuUlbStatusOption[] = [
  {
    value: 'pending',
    label: 'Pending PMU Review',
    statuses: [FORM_STATUS.APPROVED_BY_STATE],
    summaryKey: 'pending',
    accent: 'warning',
    info: 'The State approved this form. It is waiting for PMU to approve or return it.',
    next: 'PMU approves or returns it',
  },
  {
    value: 'approved',
    label: 'Approved by PMU',
    statuses: [FORM_STATUS.UNDER_REVIEW_BY_SO],
    summaryKey: 'approved',
    accent: 'success',
    info:
      'PMU approved this form. The ULB and State see it as "Under Review by MoHUA", and a claim letter can now ' +
      'be generated for it.',
    next: 'The State puts it in a claim letter',
  },
  {
    value: 'returned',
    label: 'Returned by PMU',
    statuses: [FORM_STATUS.RETURNED_BY_PMU],
    summaryKey: 'returned',
    accent: 'danger',
    info: 'PMU returned this form. The ULB sees it as "Returned by MoHUA" and has to correct and resubmit it.',
    next: ULB_CORRECTS,
  },
  {
    value: 'mohua',
    label: 'Claim Approved by SO',
    statuses: [FORM_STATUS.UNDER_REVIEW_BY_MOHUA, FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA],
    summaryKey: 'withMohua',
    accent: 'success',
    info:
      'The Section Officer approved the claim letter this form is in. MoHUA reviews it next, or has already ' +
      'acknowledged it.',
    next: "MoHUA's final review",
  },
  {
    value: 'so-returned',
    label: 'Returned for Correction',
    statuses: [FORM_STATUS.RETURNED_BY_SO],
    summaryKey: 'soReturned',
    accent: 'danger',
    info: 'The Section Officer returned this form while reviewing its claim letter.',
    next: ULB_CORRECTS,
  },
];

/** The status's meaning and next step, or null for a status the worklist doesn't track. */
export function pmuUlbStatusOption(status: number | null): PmuUlbStatusOption | null {
  return status === null ? null : (PMU_ULB_STATUS_OPTIONS.find((o) => o.statuses.includes(status)) ?? null);
}

export const PMU_ULB_DEFAULT_STATUS = 'pending';

export interface PmuUlbFilterOption {
  /** Filter key, kept in the URL. */
  value: string;
  label: string;
  statuses: number[];
  /** Exemption request statuses, sent as their own param (5 and 7 in `statuses` are form statuses). */
  exemptionStatuses: number[];
}

const formOption = (value: string, label: string, statuses: number[]): PmuUlbFilterOption => ({
  value,
  label,
  statuses,
  exemptionStatuses: [],
});
const exemptionOption = (value: string, label: string, status: number): PmuUlbFilterOption => ({
  value,
  label,
  statuses: [],
  exemptionStatuses: [status],
});

/** The Form Status filter: every stage in the order a form moves, then exemptions. The cards keep PMU's 5 only. */
export const PMU_ULB_FILTER_OPTIONS: readonly PmuUlbFilterOption[] = [
  formOption('in-progress', 'In Progress', [FORM_STATUS.IN_PROGRESS]),
  formOption('state-review', 'Under Review by State', [FORM_STATUS.UNDER_REVIEW_BY_STATE]),
  formOption('state-returned', 'Returned by State', [FORM_STATUS.RETURNED_BY_STATE]),
  ...PMU_ULB_STATUS_OPTIONS.map((o) => formOption(o.value, o.label, o.statuses)),
  formOption('exempted-auto', 'Exempted (Auto)', [FORM_STATUS.EXEMPTED_ACKNOWLEDGED]),
  exemptionOption('exemption-review', 'Exemption Under Review', FORM_STATUS.UNDER_REVIEW_BY_MOHUA),
  exemptionOption('exemption-rejected', 'Exemption Rejected', FORM_STATUS.RETURNED_BY_MOHUA),
  exemptionOption('exemption-approved', 'Exemption Approved', FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA),
];

/** Everything the filter offers, for "All Statuses". */
export const PMU_ULB_ALL_STATUSES = PMU_ULB_FILTER_OPTIONS.flatMap((o) => o.statuses);
export const PMU_ULB_ALL_EXEMPTION_STATUSES = PMU_ULB_FILTER_OPTIONS.flatMap((o) => o.exemptionStatuses);

const BADGE_DANGER = 'bg-danger-subtle text-danger-emphasis';
const BADGE_INFO = 'bg-info-subtle text-info-emphasis';
const BADGE_NEUTRAL = 'bg-secondary-subtle text-secondary-emphasis';

export function pmuUlbStatusBadgeClass(status: number | null): string {
  switch (status) {
    case FORM_STATUS.APPROVED_BY_STATE:
      return 'bg-warning-subtle text-warning-emphasis';
    case FORM_STATUS.RETURNED_BY_STATE:
    case FORM_STATUS.RETURNED_BY_PMU:
    case FORM_STATUS.RETURNED_BY_SO:
      return BADGE_DANGER;
    case FORM_STATUS.EXEMPTED_ACKNOWLEDGED:
      return BADGE_INFO;
    case FORM_STATUS.UNDER_REVIEW_BY_SO:
    case FORM_STATUS.UNDER_REVIEW_BY_MOHUA:
    case FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA:
      return 'bg-success-subtle text-success-emphasis';
    default:
      return BADGE_NEUTRAL;
  }
}

/** A worklist row's pill: an exemption request by its own status, a form by its status. */
export function pmuUlbRowBadgeClass(row: Pick<PmuUlbWorklistRow, 'status' | 'exemptionStatus'>): string {
  if (row.exemptionStatus === null) return pmuUlbStatusBadgeClass(row.status);
  if (row.exemptionStatus === FORM_STATUS.RETURNED_BY_MOHUA) return BADGE_DANGER;
  if (row.exemptionStatus === FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA) return BADGE_INFO;
  return BADGE_NEUTRAL;
}

export function pmuUlbLetterLabel(letter: PmuUlbLetter | null): string {
  return letter ? `Inst. ${letter.installment} · Letter ${letter.batchNumber}` : '—';
}

/** Where the letter is: a draft the State is building, with the SO, approved by the SO, or acknowledged. */
export function pmuUlbLetterStage(letter: PmuUlbLetter): { label: string; badgeClass: string } {
  if (!letter.submitted) return { label: 'Draft', badgeClass: 'bg-secondary-subtle text-secondary-emphasis' };
  switch (letter.status) {
    case FORM_STATUS.UNDER_REVIEW_BY_MOHUA:
      return { label: 'Approved by SO', badgeClass: 'bg-success-subtle text-success-emphasis' };
    case FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA:
      return { label: 'Acknowledged', badgeClass: 'bg-success-subtle text-success-emphasis' };
    default:
      return { label: 'Under SO review', badgeClass: 'bg-warning-subtle text-warning-emphasis' };
  }
}

/** Census code, else SB code, as the other ULB tables show it. */
export function pmuUlbCode(ulb: { censusCode: string | null; sbCode: string | null }): string | null {
  return ulb.censusCode || ulb.sbCode || null;
}
