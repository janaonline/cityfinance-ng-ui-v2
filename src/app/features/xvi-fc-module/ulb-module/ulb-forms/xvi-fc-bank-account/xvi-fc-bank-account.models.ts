import { FieldConfig } from '../../../../../shared/dynamic-form/field.interface';
import { DiscretionaryExemptionStatus } from '../../../shared/exemption-notice/discretionary-exemption.util';

export interface XviFcBankDetails {
  name: string;
  branch: string;
  address: string;
  city: string;
  state?: string;
  micr: string | null;
}

export type XviFcBankAccountProofMimeType = 'application/pdf' | 'image/jpeg' | 'image/png';

export interface XviFcBankAccountProofFile {
  originalName: string;
  mimeType: XviFcBankAccountProofMimeType;
  pages: number | null;
  sizeKb: number;
  s3Key: string;
  sha256: string;
  /** Server-signed, ready-to-open inline URL — computed fresh on every response, never stored. */
  fileUrl: string | null;
}

export type FormStatusType = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 14 | 15 | 16;

export const FORM_STATUS = {
  NO_STATUS: 0,
  NOT_STARTED: 1,
  IN_PROGRESS: 2,
  UNDER_REVIEW_BY_STATE: 3,
  RETURNED_BY_STATE: 4,
  UNDER_REVIEW_BY_MOHUA: 5,
  RETURNED_BY_MOHUA: 6,
  SUBMISSION_ACKNOWLEDGED_BY_MOHUA: 7,
  APPROVED_BY_STATE: 8,
  AWAITING_CLAIM_LETTER: 9,
  UNDO: 10,
  ACTION_REQUIRED: 11,
  /** PMU returned the form to the ULB; the ULB sees "Returned by MoHUA". */
  RETURNED_BY_PMU: 14,
  /** PMU approved the form; it waits for a claim letter. The ULB sees "Under Review by MoHUA". */
  UNDER_REVIEW_BY_SO: 15,
  /** The MoHUA Section Officer returned the claim letter this form was in. */
  RETURNED_BY_SO: 16,
} as const satisfies Record<string, FormStatusType>;

export interface SubmitXviFcBankAccountPayload {
  ulbId?: string;
  stateId: string;
  designYearId: string;
  /** PFMS agency details (TS-1442). The server saves the two codes upper case with no spaces. */
  agencyUniqueId: string;
  agencyName: string;
  slsCode: string;
  ifscCode: string;
  accountNumber: string;
  confirmAccountNumber: string;
  bankDetails: XviFcBankDetails;
  /** fileUrl is server-computed on responses only — the backend DTO rejects it as an unknown property. */
  proofFile: Omit<XviFcBankAccountProofFile, 'fileUrl'>;
}

export interface XviFcBankAccountDecision {
  status: 'APPROVED' | 'RETURNED';
  note: string | null;
  decidedAt: string;
}

export type SubmissionScope = 'PER_YEAR' | 'ONCE_EVER';

export interface XviFcBankAccountResponse {
  /** Null when no bank account exists yet but the State has filed an exemption request (only the exemption fields are set). */
  _id?: string | null;
  ulb?: string;
  designYear?: string;
  /** Present only when submissionScope is ONCE_EVER and designYear differs from the requested
   *  year - the label of the year the record actually belongs to, so the caller can redirect
   *  there and update the cached "selected year" display without a second lookup. */
  designYearLabel?: string | null;
  /** Drives the ONCE_EVER redirect on the frontend - never hardcode "this form is special". */
  submissionScope?: SubmissionScope;
  /** PFMS agency details (TS-1442); '' on forms submitted before they were added. */
  agencyUniqueId?: string;
  agencyName?: string;
  slsCode?: string;
  ifscCode: string;
  /** False when the IFSC was not in the bank list and the ULB typed the bank details itself. */
  ifscVerified?: boolean;
  bankDetails: XviFcBankDetails;
  accountNumberMasked?: string;
  accountNumberLast4?: string;
  proofFile: XviFcBankAccountProofFile;
  currentFormStatus: FormStatusType;
  currentFormStatusLabel: string;
  stateDecision?: XviFcBankAccountDecision | null;
  mohuaDecision?: XviFcBankAccountDecision | null;
  /** Set only while the form is at RETURNED_BY_PMU. */
  returnInfo?: { note: string | null } | null;
  submittedBy?: string | null;
  submittedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  /** The State's exemption request for PFMS in the requested year (display only). */
  exemptionStatus?: DiscretionaryExemptionStatus | null;
  exemptionMohuaRemarks?: string | null;
}

export interface XviFcIfscLookupResponse {
  ifscCode: string;
  bankDetails: XviFcBankDetails;
}

export interface ApiResponse<T> {
  success: boolean;
  message?: string;
  data: T;
  timestamp?: string;
}

export interface XviFcBankAccountFormConfig {
  meta: Record<string, unknown>;
  data: FieldConfig[];
}

