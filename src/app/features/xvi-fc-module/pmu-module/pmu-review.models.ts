import { ConditionalFieldConfig } from '../dynamic-form-visibility.service';
import { WorklistStatusSummary } from '../shared/status-summary-cards/status-summary-cards.models';
import type { EulbStatusSummary } from '../state-module/elected-body-status/eulb-status.models';
import type { TermExpiry, TermExpiryView } from '../shared/term-expiry/term-expiry.models';

// Generic envelope/error types mirror the backend's shared XviFcApiResponse / XviFcValidationErrorMap
// — declared fresh here rather than imported from another module's models file, matching this
// codebase's own established convention (every xvi-fc submodule locally redeclares this same wire
// shape; there is no single shared Angular-side envelope type).
export interface PmuApiFieldError {
  field?: string;
  message: string;
  code?: string;
}

export type PmuApiErrorMap = Record<string, PmuApiFieldError[]>;

export interface PmuApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: PmuApiErrorMap;
  meta?: Record<string, unknown>;
  timestamp?: string;
  requestId?: string;
}

/** Normalizes either an Angular `HttpErrorResponse.error` body or a thrown `success:false` response
 *  object (the shape the PMU services throw on `success:false`) into one type. */
export interface PmuApiErrorResponse {
  success?: false;
  statusCode?: number;
  message?: string;
  errors?: PmuApiErrorMap;
  timestamp?: string;
  path?: string;
  data?: unknown;
}

export interface PmuActor {
  action: 'Created by' | 'Updated by' | 'Submitted by';
  by: string | null;
  date: string | null;
  designation: string;
}

export interface PmuPermissions {
  canView: boolean;
  canApproveForm: boolean;
  canRejectForm: boolean;
  /** Only present for Elected Body / FC Unspent (row-level forms). */
  canReviewRows?: boolean;
  /** PMU may reverse its own approve/return — computed server-side (status 5/14, no claim letter started). */
  canUndo?: boolean;
}

export interface PmuRowSummary {
  total: number;
  active: number;
  updatePending: number;
  rejected: number;
  needsUpdate: number;
  /** Only present for FC Unspent — Elected Body has no eligibility concept. */
  eligible?: number;
  ineligible?: number;
}

/** `GET worklist/:yearId` response row — identical shape across all 5 PMU modules. */
export interface PmuWorklistRow {
  stateId: string;
  stateName: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  /** `null` for a state with no document at all for this form yet (synthesized `NOT_STARTED` row —
   *  there is no real timestamp to report). */
  updatedAt: string | null;
  /** Only present for GTC / Devolution Formula rows — one worklist row per installment. */
  installment?: 1 | 2;
}

/** `sortBy` mirrors whatever field `ReviewWorklistColumn.sortValue` already sorts by client-side
 *  today (`stateName`/`updatedAt`) — resolved server-side instead once `serverDriven` is wired up. */
export interface PmuWorklistQuery {
  stateId?: string;
  /** Only sent for installment-scoped forms (GTC, Devolution Formula); the backend ignores it elsewhere. */
  installment?: number;
  status?: number;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

export interface PmuWorklistResult {
  rows: PmuWorklistRow[];
  /** Counts for the overview cards: over the whole scope (form, state, installment), not just this
   *  page, and unaffected by the `status` filter. */
  summary: WorklistStatusSummary;
  page: number;
  limit: number;
  total: number;
}

/** `GET :stateId/:yearId[/:installment]` response `data`, covering all 5 PMU modules — for
 *  Devolution Formula, `questions` carries only its 3 main-form summary fields (`ulbCount`,
 *  `excelFile`, `checkboxConfirmation`), not a full per-row field list: its real per-ULB data lives
 *  in its row collection, snapshotted at FINAL_SUBMIT, and stays reviewed via the read-only rows
 *  table (PMU only does whole-form approve/reject for it). `rowSummary` only exists for Elected
 *  Body/FC Unspent. One concrete type with optional fields, not a type parameter, since no
 *  consumer ever needs the forms' shapes kept genuinely distinct. */
export interface PmuFormReviewData {
  formId: string;
  stateId: string;
  stateName: string;
  yearId: string;
  installment?: 1 | 2;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  /** Set on PMU reject, never cleared until the next transition overwrites it. */
  rejectionRemarks: string | null;
  questions?: ConditionalFieldConfig[];
  rowSummary?: PmuRowSummary;
  /** Only present for Elected Body — the Excel upload's validation status ('VALID'/'INVALID'/
   *  'NOT_VALIDATED'), needed to bridge the synthetic `electedBodyExcelValidationStatus` form
   *  control that `signedElectedbodyFile`'s `visibleWhen` condition gates on (same mechanism
   *  `ElectedBodyStatusComponent`'s own State-side page already uses). */
  validationStatus?: string;
  /** Only present for Elected Body — ULBs per elected-body status (the State page's summary cards). */
  statusSummary?: EulbStatusSummary;
  /** Only present for Elected Body — the formjson's statuses, for the row table's status filter. */
  electedBodyStatusOptions?: string[];
  permissions: PmuPermissions;
  actors: PmuActor[];
}

/** Response `data` shared by complete-form approve/reject. */
export interface PmuFormSubmitData {
  currentFormStatus: number;
  currentFormStatusLabel: string;
}

export interface PmuRejectFormPayload {
  rejectionRemarks: string;
}

export interface PmuRowPermissions {
  canApprove: boolean;
  canReject: boolean;
}

/** One row from `GET :stateId/:yearId/rows` — covers both Elected Body and FC Unspent (confirmed
 *  field-for-field identical for everything the shared UI actually renders). */
export interface PmuRow {
  _id: string;
  rowNumber: number;
  ulbId: string | null;
  censusCode: string | null;
  ulbName: string;
  rowStatus: number | null;
  rejectionRemark: string | null;
  /** Only present for FC Unspent rows. */
  eligibility?: boolean;
  /** Only present for FC Unspent rows — already returned by the backend today, just not
   *  previously surfaced on this type. */
  allocationAmount?: number | null;
  unspentAmount?: number;
  previousFcUnspentBalance?: number;
  /** Only present for FC Unspent rows — fallback display when `censusCode` is absent. */
  sbCode?: string | null;
  /** Only present for Elected Body rows. */
  electedBodyStatus?: string | null;
  dateOfConstitution?: string | null;
  dateOfExpiry?: string | null;
  remarks?: string | null;
  /** Elected Body only: set when the term has ended or ends before the cutoff. */
  expiry?: TermExpiry | null;
  permissions: PmuRowPermissions;
}

/** Read-only — Devolution Formula's PMU reviewer never mutates row data (whole-form reject only).
 *  Mirrors the columns the State's own read side already shows (censusCode/ulbName/the 3 amount
 *  fields/devolutionFormula), just view-only. */
export interface PmuDevolutionRow {
  rowNumber: number;
  censusCode: string;
  ulbName: string;
  totalGrantAllocation: number;
  installment1Amount: number;
  installment2Amount: number;
  devolutionFormula: string;
}

/** Columns the ULB-wise Allocation row list sorts by (the API's `DF_PMU_SORT_FIELDS`). */
export type PmuDevolutionSortField =
  | 'rowNumber'
  | 'censusCode'
  | 'ulbName'
  | 'installment1Amount'
  | 'installment2Amount'
  | 'totalGrantAllocation';

/** Search and sort only: unlike `PmuRowsQuery`, this list has no status or eligibility filter. */
export interface PmuDevolutionRowsQuery {
  search?: string;
  page?: number;
  limit?: number;
  sortBy?: PmuDevolutionSortField;
  sortDir?: 'asc' | 'desc';
}

export interface PmuDevolutionRowsResult {
  rows: PmuDevolutionRow[];
  page: number;
  limit: number;
  total: number;
}

/** Columns the Elected Body / FC Unspent row lists sort by (each form's API allowlist takes its own columns). */
export type PmuRowSortField =
  | 'ulbName'
  | 'censusCode'
  | 'rowStatus'
  | 'electedBodyStatus'
  | 'dateOfConstitution'
  | 'dateOfExpiry'
  | 'allocationAmount'
  | 'unspentAmount'
  | 'previousFcUnspentBalance'
  | 'eligibility';

export interface PmuRowsQuery {
  search?: string;
  page?: number;
  limit?: number;
  /** Only meaningful for FC Unspent — silently ignored by Elected Body's endpoint. */
  eligibility?: boolean;
  /** Only meaningful for Elected Body: one of the review's `electedBodyStatusOptions`. */
  electedBodyStatus?: string;
  /** Review status codes, comma separated (e.g. "15,5,7" for Approved). */
  rowStatus?: string;
  /** Elected Body only: flag terms ending before this day (YYYY-MM-DD). */
  expiryBefore?: string;
  /** Elected Body only: list just the flagged rows. */
  flaggedOnly?: boolean;
  sortBy?: PmuRowSortField;
  sortDir?: 'asc' | 'desc';
}

/** Elected Body: the cutoff in use and how many rows it flags (whole form). */
export interface PmuRowsExpiry extends TermExpiryView {
  flaggedCount: number;
  /** Of those, rows still awaiting PMU: what "Return these" acts on. */
  flaggedPendingCount: number;
}

export interface PmuRowsResult {
  rows: PmuRow[];
  page: number;
  limit: number;
  total: number;
  /** Elected Body only. */
  expiry: PmuRowsExpiry | null;
}

/** "Select all matching" for a bulk row decision: always rows awaiting PMU, narrowed by these. */
export interface PmuRowsSelection {
  search?: string;
  electedBodyStatus?: string;
  expiryBefore?: string;
}

/** Response `data` of a bulk row approve/reject. */
export interface PmuBulkRowsResult {
  updatedRowCount: number;
  currentFormStatus: number;
  currentFormStatusLabel: string;
}
