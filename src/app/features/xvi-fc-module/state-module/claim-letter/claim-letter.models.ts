import { ConditionalFieldConfig } from '../../dynamic-form-visibility.service';
import type { FormStatusValue } from '../../shared/form-progress/form-progress.component';

/** V1 sends and shows Installment 1 only; the backend rejects 2. */
export type ClaimLetterInstallment = 1 | 2;
export const CLAIM_LETTER_INSTALLMENT: ClaimLetterInstallment = 1;
/** 1 up to the formjson cap (`batchSlotsMax`, default 3). */
export type ClaimLetterBatchNumber = number;
export type ClaimLetterAssemblyStatus = 'BUILDING' | 'READY';
export type ClaimLetterEligibilityResult = 'PASSED' | 'EXEMPTED' | 'FAILED';

/** The backend's `CLAIM_LETTER_MAX_ULBS`: most ULBs per batch, and per ULB-picker load. */
export const CLAIM_LETTER_MAX_ULBS = 1000;

/** `getAllUlbs` page size: the rows endpoint's max, so a whole batch loads in one request. */
export const CLAIM_LETTER_ULB_ROWS_PAGE_SIZE = CLAIM_LETTER_MAX_ULBS;

export interface ClaimLetterUlbEligibilityTally {
  eligible: number;
  ineligible: number;
  exempted: number;
  /** Of `exempted`, those resting on an exemption request still under MoHUA review. */
  exemptedUnderReview?: number;
  total: number;
}

/** A ULB's exemption worth flagging: a request under MoHUA review (it counts) or rejected and now failing, or an
 *  automatic one for a new ULB. `label` names the criterion. */
export interface ClaimLetterExemptionNote {
  label: string;
  status: 'UNDER_REVIEW' | 'REJECTED' | 'AUTOMATIC';
}

/** An Elected Body term that has ended (the ULB can't be claimed) or ends soon (it still can). */
export interface ClaimLetterExpiryNote {
  label: string;
  state: 'ENDED' | 'FLAGGED';
  /** YYYY-MM-DD; null when the end date is missing. */
  expiresOn: string | null;
  daysLeft: number | null;
}

/** The other batch a ULB is locked in; null only when the backend could not read that batch. */
/** The letter a ULB is locked in; `batchNumber` and `statusLabel` are null only when it could not be read. */
export interface ClaimLetterClaimedBatch {
  batchNumber: number | null;
  resubmissionNumber: number;
  /** That letter's status as the State list shows it, e.g. "In Progress". */
  statusLabel: string | null;
}

/** One checklist line: only the fields this UI renders, not the backend's full evaluation result. */
export interface ClaimLetterEligibilitySource {
  formType: string;
  /** Absent for the ULB-only criteria merged in from `ulbLevelCriteria`: they have no State-wide
   *  pass/fail, so the checklist shows them neutral and leaves them out of "all passing". */
  result?: ClaimLetterEligibilityResult;
  reasonCode: string;
  /** Falls back to a humanized `formType` (`describeEligibilitySourceLabel`). */
  displayLabel?: string;
  /** Same wording whatever the result; falls back to a generated sentence. */
  displayDescription?: string;
  /** Relative route for the "View" action (e.g. '../sfc-status'); the requirements page falls back to itself. */
  checklistRoute?: string;
  /** The requirements page's line, tokens already filled by the backend; falls back to the description. */
  checklistSummary?: string;
  /** Set for State forms with per-ULB rows and for the merged ULB-only criteria. */
  ulbBreakdown?: ClaimLetterUlbEligibilityTally;
  /** Backend-evaluated form status, used to show the current status on pass/fail icon hover.
   *  Displayed via getCurrentStatusLabel('state', ...), never as a raw number or PMU/MoHUA distinction.
   */
  statusAtEvaluation?: FormStatusValue | null;
  /** For an EXEMPTED State form: 5 while the Entire State request is under MoHUA review, 7 approved. */
  exemptionStatus?: number | null;
}

/** State-wide figures, available before any batch exists. */
export interface ClaimLetterFinancialOverview {
  totalInstallmentAllocation: number;
  totalAlreadyAcknowledged: number;
  /** Claimed in batches under MoHUA review (not drafts). */
  totalClaimInProgress: number;
  totalClaimInDraft: number;
  /** Allocation minus the three claimed totals. */
  availableToClaim: number;
}

/** Resolved by the backend per design year; never derive "14th" / "15th" from the year here. */
export type ClaimLetterPriorFcCycleLabel = '14th FC' | '15th FC';

export interface ClaimLetterUlbReadiness {
  eligible: number;
  total: number;
}

export interface ClaimLetterEligibilitySummary {
  stateName: string;
  installment: ClaimLetterInstallment;
  priorFcCycleLabel: ClaimLetterPriorFcCycleLabel;
  stateLevelGate: {
    passed: boolean;
    sources: ClaimLetterEligibilitySource[];
  };
  expectedUlbCount: number;
  batchSlotsUsed: number;
  batchSlotsMax: number;
  /** Slot a new draft would take now; null when every slot is used. */
  nextBatchNumber: ClaimLetterBatchNumber | null;
  financialOverview: ClaimLetterFinancialOverview;
  /** ULB-owned criteria: informational, never part of `stateLevelGate`; the list page merges them
   *  into the checklist. */
  ulbLevelCriteria: {
    displayLabel?: string;
    displayDescription?: string;
    tally: ClaimLetterUlbEligibilityTally;
  }[];
  /** ULBs passing every ULB-bulk criterion at once. Ignores allocation and locks, so it is not the
   *  picker's count of pickable ULBs. */
  ulbReadiness: ClaimLetterUlbReadiness;
  /** Expected ULBs in no letter, eligible or not; once every place is taken, no letter can be submitted while any
   *  remain (drives the last-place warning). */
  remainingUlbCount: number;
  /** formjson 26 switch: off means each ULB's claim is its allocation, so no claim column or ±10% text. */
  claimAmountEditable: boolean;
  /** formjson 26 switch, on unless set false: off lets the last draft leave ULBs out once the State confirms. */
  lastLetterNeedsAllUlbs: boolean;
}

/** Lean sibling of `ClaimLetterEligibilitySummary` for the create/edit page (`GET .../claim-context`, no checklist). */
export interface ClaimLetterClaimContext {
  stateName: string;
  expectedUlbCount: number;
  batchSlotsUsed: number;
  batchSlotsMax: number;
  /** Open drafts now; a new letter that takes the last place with none open is the last draft. */
  openDraftCount: number;
  nextBatchNumber: ClaimLetterBatchNumber | null;
  financialOverview: ClaimLetterFinancialOverview;
  remainingUlbCount: number;
  /** As in `ClaimLetterEligibilitySummary`. */
  claimAmountEditable: boolean;
  /** As in `ClaimLetterEligibilitySummary`. */
  lastLetterNeedsAllUlbs: boolean;
  /** Claimed-vs-allocated band from the backend; pass it straight to `isClaimWithinVariance`. Used
   *  only while `claimAmountEditable` is on. */
  varianceLowerPercent: number;
  varianceUpperPercent: number;
  /** PREPARE_GRANT_LETTERS and a free place under the cap; stands in for `permissions.canEdit` before a batch exists. */
  canCreate: boolean;
  /** Why a new claim can't start: every place under the cap is taken; null otherwise. */
  createBlockedReason: string | null;
}

/** A picker row from `ulb-options`; eligibility is server-computed, never re-derived here. */
export interface ClaimLetterUlbOption {
  ulbId: string;
  ulbName: string;
  censusCode: string | null;
  sbCode: string | null;
  /** Whole Rupees; null when the ULB has no active Devolution allocation. */
  allocationAmount: number | null;
  eligible: boolean;
  ineligibleReasonCode: string | null;
  /** The reason in words, for no allocation or failing forms; null for other codes (the code is humanized). */
  ineligibleReasonDetail: string | null;
  exemptionNotes?: ClaimLetterExemptionNote[];
  expiryNotes?: ClaimLetterExpiryNote[];
  /** Set when the ULB is in another batch (then `eligible` is false); shown instead of "Ineligible". */
  claimedInBatch: ClaimLetterClaimedBatch | null;
}

export interface ClaimLetterUlbOptionsQuery {
  search?: string;
  /** INELIGIBLE leaves out ULBs in another batch; IN_OTHER_BATCH lists only them. */
  eligibilityFilter?: 'ELIGIBLE' | 'INELIGIBLE' | 'IN_OTHER_BATCH';
  /** Lets this draft's own locked ULBs show as selectable; omitted in create mode. */
  claimLetterId?: string;
  page?: number;
  limit?: number;
}

export interface ClaimLetterUlbOptionsResult {
  options: ClaimLetterUlbOption[];
  page: number;
  limit: number;
  total: number;
}

/** A saved row from `GET :claimLetterId/ulbs`, difference and eligibility computed server-side. */
export interface ClaimLetterUlbRow {
  ulbId: string;
  ulbName: string;
  censusCode: string | null;
  sbCode: string | null;
  allocationAmount: number;
  claimAmount: number;
  differencePercentage: number;
  eligible: boolean;
  /** The State-level gate, the same on every row. False makes every row ineligible for a reason that
   *  removing ULBs cannot fix. */
  stateGatePassed?: boolean;
  /** Why the row can't be claimed, in words; null when eligible or when the State gate fails. */
  ineligibleReason?: string | null;
  exemptionNotes?: ClaimLetterExemptionNote[];
  expiryNotes?: ClaimLetterExpiryNote[];
}

export interface ClaimLetterUlbRowsQuery {
  search?: string;
  page?: number;
  limit?: number;
}

export interface ClaimLetterUlbRowsResult {
  rows: ClaimLetterUlbRow[];
  page: number;
  limit: number;
  total: number;
}

/** Whole Rupees; display scaling is `AmountDisplayModeService`'s job. */
export interface ClaimLetterFinancialSummary {
  totalInstallmentAllocation: number;
  totalAlreadyAcknowledged: number;
  /** This and totalClaimInDraft exclude this batch, so the page can subtract its live claim once. */
  totalClaimInProgress: number;
  totalClaimInDraft: number;
  availableToClaim: number;
  selectedAllocation: number;
  currentSelectedClaim: number;
  /** Net of other drafts and batches under review too, not only acknowledged ones. */
  remainingIfAcknowledged: number;
}

/** Authoritative UI gates from the backend; never re-derive them from status. */
export interface ClaimLetterPermissions {
  canView: boolean;
  canEdit: boolean;
  canFinalSubmit: boolean;
}

/** Which final claim letter the page shows: the live merge of a draft, or the copy that was submitted. */
export type ClaimLetterFinalStage = 'DRAFT' | 'SUBMITTED';

/** The shape every batch endpoint returns. */
export interface ClaimLetterBatchSummary {
  claimLetterId: string;
  installment: ClaimLetterInstallment;
  batchNumber: ClaimLetterBatchNumber;
  /** Above 0 for a letter built in a slot a returned letter held: shown as "2-R1", as in its Ref No. */
  resubmissionNumber: number;
  version: number;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  assemblyStatus: ClaimLetterAssemblyStatus;
  ulbCount: number;
  isAbandoned: boolean;
  hasSignedFile: boolean;
  /** null: nothing to show (no signed letter yet, abandoned, or a State-level condition fails). */
  finalClaimLetterStage: ClaimLetterFinalStage | null;
  financialSummary: ClaimLetterFinancialSummary;
  /** Sent back as `expectedRevision` on `updateDraft`. */
  revision: number;
  submittedAt: string | null;
  resolvedAt: string | null;
  supersedes: string | null;
  supersededBy: string | null;
  createdAt: string;
  /** The letter's last write; History is sorted by it (newest first) and shows it as "Last activity". */
  updatedAt: string;
  /** The SO's (or MoHUA's) remark when the letter was returned; null otherwise. */
  mohuaRemarks?: string | null;
  /** Set when the letter was returned because another letter's State form was returned. */
  returnedWithNote?: string | null;
  // Set by getDetail only, down to letterDetailsComplete.
  /** Formjson fields except the letter details (those come from `GET .../letter-details`). */
  questions?: ConditionalFieldConfig[];
  stateName?: string;
  claimAmountEditable?: boolean;
  varianceLowerPercent?: number;
  varianceUpperPercent?: number;
  /** Mandatory letter details saved and valid (Submit needs them). */
  letterDetailsComplete?: boolean;
  /** getDetail only: ULBs in this draft relying on an exemption still under MoHUA review. */
  exemptionUnderReviewUlbCount?: number;
  /** getDetail only: State forms whose Entire State exemption request is still under MoHUA review. */
  stateExemptionsUnderReview?: string[];
  /** getDetail only, drafts: a State-level condition fails (e.g. a State form returned with another letter is being
   *  corrected), so letter details and preview, the signed-letter upload and submit are unavailable. */
  blockedReason?: string | null;
  /** getDetail only, drafts: banner after another letter's State form return, or while State conditions fail. */
  stateFormNotice?: string | null;
  /** getDetail only, drafts: every place is taken and no other draft is open, so every ULB must be in a letter
   *  before this one can be submitted. */
  isLastPlace?: boolean;
  /** getDetail only, the last draft: expected ULBs in no letter, read with `isLastPlace`; null otherwise. */
  remainingUlbCount?: number | null;
  /** getDetail only: as in `ClaimLetterEligibilitySummary`. */
  lastLetterNeedsAllUlbs?: boolean;
  /** getDetail only, a letter the SO returned itself: what went back. null for a letter returned with another
   *  letter's State form (`returnedWithNote` explains that one). */
  returnSummary?: ClaimLetterReturnSummary | null;
  permissions: ClaimLetterPermissions;
}

/** What a return reopened: the returned-letter box and the red ULB rows. */
export interface ClaimLetterReturnSummary {
  /** `ulbCount` > 0 when the State form went back through its ULB rows. */
  stateForms: { formId: number; name: string; ulbCount: number }[];
  /** Sorted by name. */
  ulbs: ClaimLetterReturnedUlb[];
}

/** One returned ULB: the forms (or exemptions) reopened for it and the remark. */
export interface ClaimLetterReturnedUlb {
  ulbId: string;
  ulbName: string;
  items: string[];
  remark: string | null;
}

// ─── Claim letter document (GET :claimLetterId/document, .../document/ulbs) ─────────────────

/** One run of letter text, rendered verbatim (the backend owns every word); a '\n' is a line break. */
export interface ClaimLetterRun {
  text: string;
  bold?: boolean;
  /** A highlighted `< >` the State still has to fill. */
  placeholder?: boolean;
  /** Letter-detail key of a slot, drawn as an inline box while editing. */
  field?: string;
  /** Printed before a filled value only. */
  lead?: string;
  /** Explains a placeholder that is filled in another form. */
  hint?: string;
}

/** `number` (e.g. "2.") renders as a hanging-indent list item. */
export interface ClaimLetterParagraph {
  runs: ClaimLetterRun[];
  number?: string;
}

export interface ClaimLetterComplianceRow {
  key: string;
  condition: ClaimLetterParagraph[];
  status: ClaimLetterParagraph[];
}

export interface ClaimLetterCoveringLetter {
  letterhead: ClaimLetterParagraph;
  letterNo: ClaimLetterParagraph;
  refAndDate: ClaimLetterParagraph;
  addressee: ClaimLetterParagraph;
  subject: ClaimLetterParagraph;
  referencesTitle: string;
  references: ClaimLetterParagraph[];
  salutation: ClaimLetterParagraph;
  body: ClaimLetterParagraph[];
  complianceHeaders: string[];
  compliance: ClaimLetterComplianceRow[];
  note: ClaimLetterParagraph;
  closing: ClaimLetterParagraph[];
  signOff: ClaimLetterParagraph;
  signature: ClaimLetterParagraph;
}

/** Drives alignment: serial centre, name left, value / yesNo centre, amount right. */
export type ClaimLetterColumnKind = 'serial' | 'name' | 'value' | 'yesNo' | 'amount';

export interface ClaimLetterColumn {
  header: string;
  kind: ClaimLetterColumnKind;
}

export type ClaimLetterListKey = 'ELIGIBLE' | 'INELIGIBLE';

/** One annexure row; `cells` follow `ClaimLetterDocument.annexure.columns` (S. No. included). */
export interface ClaimLetterAnnexureRow {
  ulbId: string;
  cells: string[];
}

export interface ClaimLetterListMeta {
  key: ClaimLetterListKey;
  heading: string;
  subheading: string;
  total: number;
  /** The Total row, in `columns` order: the Tied / Untied sums of this list's rows. Absent from a
   *  document cached before the backend added it. */
  totalCells?: string[];
}

export interface ClaimLetterDocument {
  refNo: string;
  stateName: string;
  designYearLabel: string;
  installment: ClaimLetterInstallment;
  batchNumber: ClaimLetterBatchNumber;
  /** When (IST, "07 Oct 2026, 14:30") the eligibility behind rows C-K and the lists was evaluated. */
  asOn: string;
  letter: ClaimLetterCoveringLetter;
  /** `note`: when the lists were generated, printed above the first list (absent from an older API). */
  annexure: { title: string; note?: ClaimLetterParagraph; columns: ClaimLetterColumn[]; lists: ClaimLetterListMeta[] };
}

/** Annexure rows are paged server-side, 20 per page per list. */
export const CLAIM_LETTER_DOCUMENT_PAGE_SIZE = 20;

export interface ClaimLetterDocumentUlbPage {
  rows: ClaimLetterAnnexureRow[];
  page: number;
  limit: number;
  total: number;
}

// ─── Letter details (GET / PATCH :claimLetterId/letter-details) ─────────────────────────────

export interface ClaimLetterLetterDetailsState {
  values: Record<string, unknown>;
  /** Mandatory fields saved and every saved value valid - Download and Submit need it. */
  isComplete: boolean;
  missingFields: string[];
  hasSignedFile: boolean;
  letterDetailsUpdatedAt: string | null;
}

export interface ClaimLetterLetterDetails extends ClaimLetterLetterDetailsState {
  /** In formjson `meta.letterDetailKeys` order (= letter order); fields carry their saved `value`. */
  fields: ConditionalFieldConfig[];
  canEdit: boolean;
  /** The State's latest saved details from another batch, minus Letter No. / date. */
  previous: {
    source: { yearLabel: string; installment: number; batchNumber: number; resubmissionNumber: number };
    values: Record<string, unknown>;
  } | null;
}

export interface ClaimLetterLetterDetailsSaveResult extends ClaimLetterLetterDetailsState {
  signedFileRemoved: boolean;
}

// ─── Final claim letter, the merged PDF (GET :claimLetterId/final-pdf) ──────────────────────

export interface ClaimLetterFinalPdf {
  /** Sent back on Submit; a stale key is refused with 409 FINAL_PDF_OUTDATED. */
  sourceKey: string;
  fileName: string;
  included: string[];
  missing: string[];
  /** Non-optional documents missing now; Submit waits until they are uploaded in their forms. */
  missingRequired: string[];
  pageCount: number | null;
  builtAt: string;
}

/** Backend error `code`s the letter dialogs react to. */
export const CLAIM_LETTER_ERROR_CODE = {
  SIGNED_FILE_REMOVAL_NOT_CONFIRMED: 'SIGNED_FILE_REMOVAL_NOT_CONFIRMED',
  LETTER_DETAILS_CHANGED: 'LETTER_DETAILS_CHANGED',
  LETTER_DETAILS_INCOMPLETE: 'LETTER_DETAILS_INCOMPLETE',
  FINAL_PDF_OUTDATED: 'FINAL_PDF_OUTDATED',
  /** The last draft leaves ULBs with no place and the submit did not confirm it (the rule is switched off). */
  ULBS_LEFT_OUT_NOT_CONFIRMED: 'ULBS_LEFT_OUT_NOT_CONFIRMED',
  FINAL_PDF_SOURCE_UNREADABLE: 'FINAL_PDF_SOURCE_UNREADABLE',
  /** A save refused some ULBs; `errors` names their rows (`ulbSelections.<index>.<field>`). */
  ULBS_REJECTED: 'CLAIM_LETTER_ULBS_REJECTED',
} as const;

/** History Status filter, as the API names it: under review covers SO and MoHUA review. */
export type ClaimLetterHistoryStatusFilter = 'IN_PROGRESS' | 'UNDER_REVIEW' | 'RETURNED' | 'ACKNOWLEDGED' | 'DISCARDED';

/** Sortable history columns; `updatedAt` is Last activity, the default. */
export type ClaimLetterHistorySortField = 'updatedAt' | 'submittedAt' | 'batchNumber' | 'ulbCount' | 'claimedTotal';

export interface ClaimLetterHistoryQuery {
  installment?: ClaimLetterInstallment;
  page?: number;
  limit?: number;
  status?: ClaimLetterHistoryStatusFilter;
  /** "Batch 2" also returns 2-R1, 2-R2. */
  batchNumber?: number;
  sortBy?: ClaimLetterHistorySortField;
  sortOrder?: 'asc' | 'desc';
}

export interface ClaimLetterHistoryResult {
  claims: ClaimLetterBatchSummary[];
  page: number;
  limit: number;
  total: number;
  /** The batch numbers the State has used, for the Batch filter (not one per place: the cap isn't shown). */
  batchNumbers: number[];
}

/** Only what the State chose; allocation and eligibility are resolved server-side. */
export interface ClaimLetterUlbSelection {
  ulbId: string;
  /** Sent only while `claimAmountEditable` is on; otherwise the server stores the allocation. */
  claimedAmount?: number;
}

export interface CreateClaimLetterDraftPayload {
  ulbSelections: ClaimLetterUlbSelection[];
  idempotencyKey?: string;
}

export interface UpdateClaimLetterDraftPayload {
  ulbSelections: ClaimLetterUlbSelection[];
  expectedRevision: number;
}

// ─── API response / error shapes (same envelope as FC Unspent) ───────────────────────────────

export interface ClaimLetterApiFieldError {
  field?: string;
  message: string;
  code?: string;
}

export type ClaimLetterApiErrorMap = Record<string, ClaimLetterApiFieldError[]>;

export interface ClaimLetterApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: ClaimLetterApiErrorMap;
  meta?: Record<string, unknown>;
  timestamp?: string;
}

/** What `readApiError` extracts from an `HttpErrorResponse` body or a thrown `success: false` response. */
export interface ClaimLetterApiErrorResponse {
  success?: false;
  statusCode?: number;
  /** `messages` joined; a class-validator 400 sends an array. */
  message?: string;
  messages?: string[];
  code?: string;
  errors?: ClaimLetterApiErrorMap;
  timestamp?: string;
  path?: string;
  data?: unknown;
}
