/** One of the XVI-FC forms a state reviews, one at a time, across all its ULBs. */
export type ReviewFormId =
  | 'AUDITED_STATEMENTS'
  | 'PROVISIONAL_STATEMENTS'
  | 'PFMS_BANK_ACCOUNT'
  | 'SERVICE_LEVEL_BENCHMARKS'
  | 'DUR';

/** "Select Form" dropdown options. Every option maps to a real backend today — SLB is read-only
 *  (deemed approved on submission, no STATE approve/return workflow), unlike the other four. */
export const FORM_OPTIONS: ReadonlyArray<{ readonly value: ReviewFormId; readonly label: string; readonly live: boolean }> = [
  { value: 'AUDITED_STATEMENTS', label: 'Audited Statements', live: true },
  { value: 'PROVISIONAL_STATEMENTS', label: 'Provisional Statements', live: true },
  { value: 'PFMS_BANK_ACCOUNT', label: 'PFMS Bank Account', live: true },
  { value: 'SERVICE_LEVEL_BENCHMARKS', label: 'Service Level Benchmarks', live: true },
  { value: 'DUR', label: 'Detailed Utilisation Report', live: true },
];

/** Maps a live `ReviewFormId` to the Annual Account section the backend understands. */
export const FORM_TO_SECTION: Partial<Record<ReviewFormId, 'auditedData' | 'unauditedData'>> = {
  AUDITED_STATEMENTS: 'auditedData',
  PROVISIONAL_STATEMENTS: 'unauditedData',
};

/** Maps a live `ReviewFormId` to the review-page tab it should open on — passed as the `?section=` query param. */
export const FORM_TO_TAB: Partial<Record<ReviewFormId, string>> = {
  AUDITED_STATEMENTS: 'auditedData',
  PROVISIONAL_STATEMENTS: 'unauditedData',
  PFMS_BANK_ACCOUNT: 'PFMS',
  SERVICE_LEVEL_BENCHMARKS: 'SLB',
  DUR: 'DUR',
};

/** Reverse of `FORM_TO_TAB` — lets the submissions list restore its "Select Form" dropdown from
 *  the `?form=` query param the review page's "Back to Submissions" link sends back. */
export const TAB_TO_FORM: Readonly<Record<string, ReviewFormId>> = Object.fromEntries(
  Object.entries(FORM_TO_TAB).map(([form, tab]) => [tab, form as ReviewFormId]),
);

export interface SystemChecksContent {
  /** Takes the current FY label (e.g. "FY 2025-26") for the two forms whose caption cites it. */
  readonly caption: (yearLabel: string) => string;
  readonly checkedAutomatically: readonly string[];
  readonly notChecked: readonly string[];
}

/** "What the system checked" info-panel content — genuinely different per form, not a shared
 *  boilerplate list, since each form's automated OCR/validation checks are different. */
export const SYSTEM_CHECKS_CONTENT: Readonly<Record<ReviewFormId, SystemChecksContent>> = {
  AUDITED_STATEMENTS: {
    caption: (year) => `Runs on every document in the ${year} batch.`,
    checkedAutomatically: [
      'The file opens, is legible, and contains a table',
      'The document type, ULB name and financial year all match',
      'The expected header or title is present',
      "Auditor's Report: letterhead, seal and signatures are present",
    ],
    notChecked: ['The figures inside. No arithmetic, no year-on-year check, no external record.'],
  },
  PROVISIONAL_STATEMENTS: {
    caption: (year) => `Runs on every document in the ${year} batch.`,
    checkedAutomatically: [
      'The file opens, is legible, and contains a table',
      'The document type, ULB name and financial year all match',
      'The expected header or title is present',
    ],
    notChecked: ['The figures inside. No arithmetic, and no match against the audited statements.'],
  },
  PFMS_BANK_ACCOUNT: {
    caption: () => 'Runs when the ULB saves the form.',
    checkedAutomatically: ['The IFSC is in the correct format', 'The account number and its re-entry match'],
    notChecked: [
      'Whether the account is linked to PFMS. The platform has no PFMS connection.',
      'Whether the account belongs to the ULB.',
    ],
  },
  SERVICE_LEVEL_BENCHMARKS: {
    caption: () =>
      '28 indicators. Deemed approved on submission - no State review. The portal admin can return it to the ULB on request.',
    checkedAutomatically: [
      'Every indicator has both an actual and a target',
      'The 2026-27 target is greater than the 2025-26 actual',
      'Both values sit inside the permitted range',
    ],
    notChecked: ['Whether the reported actuals are true.'],
  },
  DUR: {
    caption: () => 'Runs when the ULB uploads each document.',
    checkedAutomatically: [
      'The file opens, is legible, and is in the prescribed format',
      'The ULB name and financial year (2025-26) match',
      'The correct grant type (tied/untied) matches the document uploaded',
      'A signature and seal are present',
      'The ULB named on the seal matches the ULB name in the document',
      'The expenditure reported agrees with the component and project sections',
    ],
    notChecked: ['Whether the component amounts add up to the expenditure. No other arithmetic, no external record.'],
  },
};

/** The Annual Account form-status lifecycle, shared with the backend's AnnualAccountFormStatus enum.
 * The last four are a display-layer overlay, not real form_status values
 * Computed from the discretionary Request Exemption flow (state/request-exemption)
 */
export type ReviewStatus =
  | 'NOT_STARTED'
  | 'IN_PROGRESS'
  | 'UNDER_REVIEW_BY_STATE'
  | 'RETURNED_BY_STATE'
  | 'UNDER_REVIEW_BY_MOHUA'
  | 'RETURNED_BY_MOHUA'
  | 'SUBMISSION_ACKNOWLEDGED_BY_MOHUA'
  | 'APPROVED_BY_STATE'
  | 'AWAITING_CLAIM_LETTER'
  /** PMU's return and approval of a ULB form; the State sees them as MoHUA's. */
  | 'RETURNED_BY_PMU'
  | 'UNDER_REVIEW_BY_SO'
  | 'EXEMPTED'
  | 'EXEMPTION_PENDING'
  | 'EXEMPTION_REJECTED'
  | 'EXEMPTION_APPROVED'
  | 'AUTO_EXEMPTED';

/** One clickable stat card, grouping one or more underlying statuses into a single reviewer-facing bucket. */
export interface StatusBucket {
  readonly key: string;
  readonly label: string;
  readonly statuses: readonly ReviewStatus[];
  /** Bootstrap icon name (without the "bi-" prefix) shown as a corner badge on the stat card. */
  readonly icon: string;
}

export const STATUS_BUCKETS: readonly StatusBucket[] = [
  { key: 'NOT_STARTED', label: 'ULB Not Started', statuses: ['NOT_STARTED'], icon: 'circle' },
  {
    key: 'IN_PROGRESS',
    label: 'ULB In Progress',
    statuses: ['IN_PROGRESS', 'RETURNED_BY_MOHUA', 'RETURNED_BY_PMU'],
    icon: 'hourglass-split',
  },
  {
    key: 'EXEMPTED',
    label: 'Exemption Status',
    statuses: ['EXEMPTED', 'EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED', 'AUTO_EXEMPTED'],
    // Matches the claim letter's existing "Exempted" visual language (shield-check, primary color).
    icon: 'shield-check',
  },
  { key: 'UNDER_STATE_REVIEW', label: 'Under Review by State', statuses: ['UNDER_REVIEW_BY_STATE'], icon: 'pencil-square' },
  {
    key: 'APPROVED_BY_STATE',
    label: 'Approved by State',
    statuses: ['APPROVED_BY_STATE'],
    icon: 'check-circle',
  },
  {
    key: 'RETURNED_BY_STATE',
    label: 'Returned by State',
    statuses: ['RETURNED_BY_STATE'],
    icon: 'arrow-counterclockwise',
  },
  {
    key: 'UNDER_REVIEW_BY_MOHUA',
    label: 'Under Review by MoHUA',
    statuses: ['UNDER_REVIEW_BY_MOHUA', 'UNDER_REVIEW_BY_SO'],
    icon: 'send-check',
  },
];

/** SLB is deemed approved on submission — no STATE approve/return workflow (same rationale as
 *  `isBulkReviewable` on the component) — so these stat-card buckets never apply to it. The Returned
 *  bucket stays: the Portal Admin can return an SLB to the ULB on request (shown as "Returned"). */
export const SLB_UNAVAILABLE_BUCKET_KEYS: ReadonlySet<string> = new Set(['UNDER_STATE_REVIEW', 'UNDER_REVIEW_BY_MOHUA']);

/** Forms with no exemption mechanism at all - the Exemption Status card is disabled for these. Every
 *  form has one today: SLB and DUR (automatic + discretionary), Audited/Provisional Statements
 *  (automatic + discretionary) and PFMS Bank Account (discretionary only). */
export const EXEMPTION_UNAVAILABLE_FOR_FORMS: ReadonlySet<ReviewFormId> = new Set<ReviewFormId>();

/** The EXEMPTED stat-card bucket spans two disjoint status vocabularies - SLB / DUR mark an automatic
 *  exemption with the plain `EXEMPTED` value (numeric 12), while Annual Accounts calls it
 *  `AUTO_EXEMPTED` (its DTO's allow-list doesn't include `EXEMPTED` at all). The three discretionary
 *  values go to SLB / DUR / PFMS as a separate `exemptionStatus` filter (ulb-submissions.service.ts).
 *  The bucket's own `statuses` (all of them, for the stat-card's aggregate count -
 *  see ulb-submissions.utils.ts) can't be sent to either backend as-is as a status *filter*; this
 *  is the subset actually valid for the currently selected form. Forms with no key here never
 *  reach this lookup - the EXEMPTED bucket is disabled for them (EXEMPTION_UNAVAILABLE_FOR_FORMS). */
export const EXEMPTED_BUCKET_STATUSES_BY_FORM: Readonly<Partial<Record<ReviewFormId, readonly ReviewStatus[]>>> = {
  SERVICE_LEVEL_BENCHMARKS: ['EXEMPTED', 'EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED'],
  AUDITED_STATEMENTS: ['EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED', 'AUTO_EXEMPTED'],
  PROVISIONAL_STATEMENTS: ['EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED', 'AUTO_EXEMPTED'],
  PFMS_BANK_ACCOUNT: ['EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED'],
  DUR: ['EXEMPTED', 'EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED'],
};

export const STATUS_LABELS: Readonly<Record<ReviewStatus, string>> = {
  NOT_STARTED: 'Not Started',
  IN_PROGRESS: 'In Progress',
  UNDER_REVIEW_BY_STATE: 'Under Review',
  RETURNED_BY_STATE: 'Returned by State',
  UNDER_REVIEW_BY_MOHUA: 'Forwarded to MoHUA',
  RETURNED_BY_MOHUA: 'Returned by MoHUA',
  SUBMISSION_ACKNOWLEDGED_BY_MOHUA: 'Approved by MoHUA',
  APPROVED_BY_STATE: 'Approved by State',
  AWAITING_CLAIM_LETTER: 'Awaiting Claim Letter',
  RETURNED_BY_PMU: 'Returned by MoHUA',
  UNDER_REVIEW_BY_SO: 'Under Review by MoHUA',
  EXEMPTED: 'Exempted',
  EXEMPTION_PENDING: 'Exemption Pending',
  EXEMPTION_REJECTED: 'Exemption Rejected',
  EXEMPTION_APPROVED: 'Exemption Approved',
  AUTO_EXEMPTED: 'Newly Formed ULB',
};

export interface UlbSubmissionRow {
  readonly ulbId: string;
  readonly ulbCode: string;
  readonly censusCode: string;
  readonly ulbName: string;
  readonly formStatus: ReviewStatus;
  readonly formStatusId: number;
  readonly lastUpdatedAt: string | null;
  /** When this row entered UNDER_REVIEW_BY_STATE — the precise anchor `daysPending()` uses instead
   *  of `lastUpdatedAt` for rows in that status. Null for every other status. */
  readonly enteredReviewAt: string | null;
  /** The selected form's own record id (annual account doc, bank account doc, ...) — null if not started. */
  readonly recordId: string | null;
  /** Owning ADC's name, or null/absent when the ULB belongs to the State DMA directly. */
  readonly adcName?: string | null;
  /** Whether the caller may approve/return this row. Absent (older API) means yes; false for a State user
   *  looking at an ADC-owned ULB, which is read-only for them. */
  readonly canReview?: boolean;
  /** The form's configured label from the API (SLB: "Returned" for 4); wins over STATUS_LABELS. */
  readonly formStatusLabel?: string;
}

export interface UlbSubmissionsListResponse {
  readonly total: number;
  readonly page: number;
  readonly pageSize: number;
  readonly rows: readonly UlbSubmissionRow[];
  readonly counts: Readonly<Record<ReviewStatus, number>>;
  /** Configured label overrides for this form, e.g. SLB `{ RETURNED_BY_STATE: 'Returned' }`. */
  readonly statusLabels?: Readonly<Partial<Record<ReviewStatus, string>>>;
}

export type UlbSubmissionSortField = 'ulbName' | 'formStatus';

export interface UlbSubmissionsQuery {
  readonly designYearId: string;
  readonly form: ReviewFormId;
  readonly search: string;
  /** Underlying statuses for the currently selected stat-card bucket, or null to show every status. */
  readonly status: readonly ReviewStatus[] | null;
  readonly page: number;
  readonly pageSize: number;
  readonly sortField: UlbSubmissionSortField;
  readonly sortDirection: 'asc' | 'desc';
}

export type BulkReviewAction = 'APPROVE' | 'RETURN';

export interface BulkReviewPayload {
  readonly recordIds: readonly string[];
  readonly form: ReviewFormId;
  readonly action: BulkReviewAction;
  readonly reason?: string;
}

export interface BulkReviewResult {
  readonly total: number;
  readonly succeeded: number;
  readonly failed: number;
}
