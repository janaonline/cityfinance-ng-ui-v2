import type { XviFcBankAccountFormConfig } from '../../ulb-module/ulb-forms/xvi-fc-bank-account/xvi-fc-bank-account.models';
import type { UploadPageConfig } from '../../ulb-module/ulb-forms/upload-documents/upload-documents.component';
import type { SlbFormData } from '../../ulb-module/ulb-forms/slb/slb.models';

// Shapes of the existing per-ULB form GETs, narrowed to what the read-only MoHUA page uses.

export type ProcessingStatus = 'NOT_STARTED' | 'PROCESSING' | 'PASSED' | 'FAILED';

export interface DecisionEntry {
  status: 'APPROVED' | 'RETURNED';
  note: string | null;
  decidedAt: string;
  decidedBy?: { name: string | null } | null;
}

/** PMU's return, sent only while the form is at RETURNED_BY_PMU (14). */
export interface PmuReturnInfo {
  note: string | null;
  returnedAt: string | null;
}

/** GET annual-account/by-ulb/:ulbId/:yearId?section=... — one section per call. */
export interface AnnualDocument {
  docId: string;
  processingStatus: ProcessingStatus;
  /** The latest decision on this document; `by` is MOHUA for a PMU or SO decision. */
  stateDecision?: (DecisionEntry & { by?: 'STATE' | 'MOHUA' }) | null;
  currentUpload: {
    file: { originalName: string; sizeKb: number; fileUrl: string | null };
    uploadedAt: string;
    ocrInfo?: { validationStatus?: string | null; failedChecks?: string[] } | null;
  } | null;
}

export interface AnnualSection {
  form_status: string;
  form_status_id: number;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: PmuReturnInfo | null;
  documents: AnnualDocument[];
}

export interface AnnualSectionResponse {
  annualAccountId: string | null;
  ulbName: string | null;
  ulbCode: string | null;
  data: AnnualSection | null;
}

/** GET bank-account?ulbId=&yearId= */
export interface BankAccountRecord {
  /** PFMS agency details (TS-1442); '' on forms submitted before they were added. */
  agencyUniqueId?: string;
  agencyName?: string;
  slsCode?: string;
  ifscCode: string;
  /** False when the IFSC was not in the bank list and the ULB typed the bank details itself. */
  ifscVerified?: boolean;
  bankDetails: { name: string; branch: string; address?: string; city: string; state?: string; micr?: string | null };
  accountNumberMasked: string;
  proofFile: { originalName: string; fileUrl: string | null };
  currentFormStatus: number;
  currentFormStatusLabel: string;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: PmuReturnInfo | null;
  /** Set when the record belongs to another year (the account is submitted once and reused every year). */
  designYearLabel?: string | null;
}

/** GET dur/by-ulb/:ulbId/:yearId */
export interface DurRecord {
  currentFormStatus: number;
  currentFormStatusLabel: string;
  stateDecision: DecisionEntry | null;
  mohuaDecision: DecisionEntry | null;
  returnInfo?: PmuReturnInfo | null;
  documents: Array<{
    docId: string;
    label: string;
    processingStatus: ProcessingStatus;
    currentUpload: {
      file: { originalName: string; sizeKb: number; fileUrl?: string | null };
      uploadedAt: string;
      ocrInfo?: { validationStatus?: string | null; failedChecks?: string[] } | null;
    } | null;
  }>;
}

/** GET mohua/ulb/:ulbId/:yearId/forms — the API decides the status text and whether each form is submitted. */
export interface UlbFormStatus {
  statusCode: number | null;
  statusLabel: string;
  submitted: boolean;
}

export interface UlbFormStatuses {
  forms: {
    audited: UlbFormStatus;
    unaudited: UlbFormStatus;
    pfms: UlbFormStatus;
    slb: UlbFormStatus;
    dur: UlbFormStatus;
  };
}

/** One form's load result: the data (null when the ULB has none) and whether the call failed. */
export interface FormLoad<T> {
  data: T | null;
  failed: boolean;
}

export interface UlbFormsData {
  audited: FormLoad<AnnualSectionResponse>;
  unaudited: FormLoad<AnnualSectionResponse>;
  auditedConfig: FormLoad<UploadPageConfig>;
  provisionalConfig: FormLoad<UploadPageConfig>;
  bank: FormLoad<BankAccountRecord>;
  /** Formjson 33: labels of the PFMS agency rows (TS-1442). */
  bankConfig: FormLoad<XviFcBankAccountFormConfig>;
  slb: FormLoad<SlbFormData>;
  dur: FormLoad<DurRecord>;
  statuses: FormLoad<UlbFormStatuses>;
}
