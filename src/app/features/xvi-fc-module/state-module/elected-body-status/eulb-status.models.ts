import { UploadedFileMetadata } from '../../../../shared/dynamic-form/components/file/file-metadata.types';
import { ConditionalFieldConfig } from '../../dynamic-form-visibility.service';
import { FormActor } from '../../shared/form-progress/form-progress.component';
import type { TermExpiry, TermExpiryView } from '../../shared/term-expiry/term-expiry.models';

export type SubmitType = 'saveAsDraft' | 'finalSubmit';

/**
 * Backend-configured remarks character limit, used for live character counts.
 * Backend validation remains the source of truth if the limit changes or drifts.
 */
export const EULB_ROW_REMARKS_MAX_LENGTH = 250;

export interface ApiFieldError {
  field?: string;
  message: string;
  code?: string;
}

export type ApiErrorMap = Record<string, ApiFieldError[]>;

export interface ApiErrorResponse {
  success?: false;
  statusCode?: number;
  message?: string;
  errors?: ApiErrorMap;
  timestamp?: string;
  path?: string;
  data?: unknown;
}

/** Canonical dynamic-form uploaded-file shape sent to and returned by the eULB APIs. */
export type EulbFileValue = UploadedFileMetadata;

export type EulbValidationStatus = 'NOT_VALIDATED' | 'VALID' | 'INVALID';
export type EulbRowValidationStatus = 'VALID' | 'INVALID';
export type EulbBodyStatus = 'Constituted' | 'Not Constituted' | '6th Schedule';
export const EULB_EDITABLE_FIELDS = ['electedBodyStatus', 'dateOfConstitution', 'dateOfExpiry', 'remarks'] as const;
export type EulbEditableFieldKey = (typeof EULB_EDITABLE_FIELDS)[number];
// censusCode/ulbName are still rendered as read-only cells (via EulbFieldCellKey) but are never
// editable — every row is registry-backed, so identity fields belong to the ULB registry.
export type EulbFieldCellKey = EulbEditableFieldKey | 'censusCode' | 'ulbName';

export interface EulbValidationSummary {
  dbUlbCount: number;
  maxAllowedExcelRows: number;
  excelRowCount: number;
  matchedDbUlbCount: number;
  missingDbUlbCount: number;
  extraExcelRowCount: number;
  duplicateUlbCount: number;
  errorRowCount: number;
  validationStatus: EulbValidationStatus;
  activeDatasetVersion: number;
}

export interface EulbPermissions {
  canView: boolean;
  canEdit: boolean;
  canFinalSubmit: boolean;
}

export interface EulbFormResponseData {
  _id: string | null;
  formName: string;
  stateId: string;
  yearId: string;
  stateName: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  questions: ConditionalFieldConfig[];
  permissions: EulbPermissions;
  actors?: FormActor[];
  rowEditFields?: ConditionalFieldConfig[];
  validationSummary?: EulbValidationSummary;
  /** Constituted/not-constituted/exempt row breakdown; `null`/absent until the form has reached
   *  UNDER_REVIEW_BY_MOHUA or later. */
  statusSummary?: EulbStatusSummary | null;
  errorExcelFile?: EulbFileValue;
  /** Some backend versions nest errorExcelFile here; normalised in loadForm(). */
  response?: { errorExcelFile?: EulbFileValue; [key: string]: unknown };
  instructions?: unknown[];
  meta?: { version: number };
  rejectionRemarks?: string | null;
}

export interface EulbFormApiResponse {
  success: boolean;
  message: string;
  data: EulbFormResponseData;
}

export interface EulbMutationApiResponse {
  success?: boolean;
  message?: string;
  errors?: ApiErrorMap;
  data?: unknown;
}

export interface EulbValidateExcelPayload {
  stateId: string;
  yearId: string;
  electedBodyExcelFile: EulbFileValue;
}

export interface EulbValidateExcelResponse {
  data: {
    validationStatus: 'VALID' | 'INVALID';
    summary: EulbValidationSummary;
    errorExcelFile?: EulbFileValue;
    validationErrors?: EulbRowError[];
  };
  message?: string;
}

export interface EulbRowError {
  field: string;
  code: string;
  message: string;
  value?: unknown;
}

export interface EulbRow {
  _id: string;
  rowNumber: number;
  censusCode?: string;
  ulbName: string;
  electedBodyStatus?: EulbBodyStatus;
  dateOfConstitution?: string;
  dateOfExpiry?: string;
  remarks?: string;
  validationStatus: EulbRowValidationStatus;
  validationErrors: EulbRowError[];
  /** PMU row-review status — `null` pre-submission. Drives the per-row State edit lock
   *  (`canStateEditRow`): once PMU approves a row (`UNDER_REVIEW_BY_MOHUA`+), it renders read-only
   *  here even while the rest of the form stays editable (mixed-approval deadlock fix). */
  rowStatus: number | null;
  /** Set when the term has ended or ends before the cutoff (computed, never stored). */
  expiry?: TermExpiry | null;
}

export interface EulbRowsQuery {
  page?: number;
  limit?: number;
  search?: string;
  validationStatus?: EulbRowValidationStatus | '';
  /** Flag terms ending before this day (YYYY-MM-DD); default from the formjson. */
  expiryBefore?: string | null;
  /** Only the flagged rows. */
  flaggedOnly?: boolean;
}

/** The cutoff in use and how many rows it flags (whole dataset). */
export interface EulbRowsExpiry extends TermExpiryView {
  flaggedCount: number;
}

export interface EulbRowsApiResponse {
  data: {
    rows: EulbRow[];
    total: number;
    page: number;
    limit: number;
    expiry?: EulbRowsExpiry;
  };
}

export interface EulbUpdateRowPayload {
  electedBodyStatus?: EulbBodyStatus;
  dateOfConstitution?: string;
  dateOfExpiry?: string;
  remarks?: string;
}

export interface EulbRowEditFormValue {
  electedBodyStatus?: EulbBodyStatus | '';
  dateOfConstitution?: string;
  dateOfExpiry?: string;
  remarks?: string;
}

export interface EulbRowUpdateApiError {
  rowId?: string;
  rowNumber?: number;
  censusCode?: string;
  ulbName?: string;
  field: string;
  code?: string;
  message: string;
  value?: unknown;
}

export interface EulbUpdateRowResponse {
  data: {
    row: EulbRow;
    validationSummary?: EulbValidationSummary;
  };
  message?: string;
}

export interface EulbSaveDraftPayload {
  stateId: string;
  yearId: string;
  data: EulbFormPayloadData;
}

export interface EulbFinalSubmitPayload {
  stateId: string;
  yearId: string;
  data: EulbFinalSubmitPayloadData;
}

export interface EulbFormPayloadData {
  ulbCount?: number;
  electedBodyExcelFile?: EulbFileValue;
  signedElectedbodyFile?: EulbFileValue;
  checkboxConfirmation?: boolean;
}

export interface EulbFinalSubmitPayloadData {
  ulbCount?: number;
  electedBodyExcelFile: EulbFileValue;
  signedElectedbodyFile: EulbFileValue;
  checkboxConfirmation: boolean;
}

export interface EulbRowsDialogData {
  stateId: string;
  yearId: string;
  rowEditFields?: ConditionalFieldConfig[];
  canEdit: boolean;
  /** Pre-selects the Validation filter to this status on open — used to land the user directly
   *  on Invalid rows when the last known validation had errors, instead of "All". */
  initialValidationStatusFilter?: EulbRowValidationStatus;
}

export interface EulbRowsDialogResult {
  updatedSummary?: EulbValidationSummary;
}

export interface EulbDeleteUploadedExcelResponse {
  success: boolean;
  message: string;
  data?: {
    validationSummary?: EulbValidationSummary;
  };
}

export interface EulbRevalidateExcelResponse {
  success: boolean;
  message: string;
  data: {
    validationSummary: EulbValidationSummary;
    validationErrors?: EulbRowError[];
  };
}

export interface EulbPostSubmissionUpdatePermissions {
  canView: boolean;
  canSubmitUpdate: boolean;
}

export interface EulbPostSubmissionUpdateSummary {
  eligibleRowCount: number;
}

export type EulbPostSubmissionUpdateElectedBodyStatus = Exclude<EulbBodyStatus, '6th Schedule'>;

export interface EulbPostSubmissionUpdateMetadata {
  stateId: string;
  questions: ConditionalFieldConfig[];
  formStatus: number;
  canUpdate: boolean;
  permissions: EulbPostSubmissionUpdatePermissions;
  summary: EulbPostSubmissionUpdateSummary;
  rowEditFields: ConditionalFieldConfig[];
}

export interface EulbPostSubmissionUpdateMetadataResponse {
  success: boolean;
  message?: string;
  data: EulbPostSubmissionUpdateMetadata;
  timestamp?: string;
}

export interface EulbPostUpdateRowError {
  field?: string;
  code?: string;
  message: string;
  value?: unknown;
}

export interface EulbPostSubmissionUpdateRow {
  _id: string;
  rowNumber: number;
  censusCode: string;
  ulbName: string;
  electedBodyStatus: EulbBodyStatus;
  dateOfConstitution: string | null;
  dateOfExpiry: string | null;
  remarks: string | null;
  validationStatus: EulbRowValidationStatus;
  validationErrors: EulbPostUpdateRowError[];
}

export interface EulbStatusSummary {
  totalUlbCount: number;
  constitutedCount: number;
  notConstitutedCount: number;
  exemptCount: number;
}

export interface EulbPostSubmissionUpdateRowsData {
  rows: EulbPostSubmissionUpdateRow[];
  total: number;
  page: number;
  limit: number;
  eligibleRule: {
    allowedFormStatuses: number[];
    today: string;
  };
  statusSummary?: EulbStatusSummary;
}

export interface EulbPostSubmissionUpdateRowsResponse {
  success: boolean;
  message?: string;
  data: EulbPostSubmissionUpdateRowsData;
  timestamp?: string;
}

export interface EulbPostSubmissionUpdateRowsQuery {
  page?: number;
  limit?: number;
  search?: string;
  electedBodyStatus?: EulbPostSubmissionUpdateElectedBodyStatus;
  validationStatus?: EulbRowValidationStatus;
}

export interface EulbPostSubmissionUpdateValidateRowPayload {
  rowId: string;
  electedBodyStatus: EulbBodyStatus;
  dateOfConstitution: string | null;
  dateOfExpiry: string | null;
  remarks: string;
}

export interface EulbPostSubmissionUpdateValidatePayload {
  rows: EulbPostSubmissionUpdateValidateRowPayload[];
}

export interface EulbPostSubmissionUpdateValidateRow {
  rowId: string;
  rowNumber: number;
  censusCode: string;
  ulbName: string;
  electedBodyStatus: EulbBodyStatus;
  dateOfConstitution: string | null;
  dateOfExpiry: string | null;
  remarks: string;
  validationStatus: EulbRowValidationStatus;
  validationErrors: EulbPostUpdateRowError[];
}

export interface EulbPostSubmissionUpdateValidateData {
  validationStatus: EulbRowValidationStatus;
  rows: EulbPostSubmissionUpdateValidateRow[];
  errorRowCount: number;
  validRowCount: number;
  totalRowCount: number;
}

export interface EulbPostSubmissionUpdateValidateResponse {
  success: boolean;
  message?: string;
  data: EulbPostSubmissionUpdateValidateData;
  timestamp?: string;
}

export type EulbPostSubmissionUpdateDocument = UploadedFileMetadata;

export interface EulbPostSubmissionUpdateSubmitPayload {
  rows: EulbPostSubmissionUpdateValidateRowPayload[];
  document: EulbPostSubmissionUpdateDocument;
}

export interface EulbPostSubmissionUpdateSubmitData {
  batchId: string;
  updatedRowCount: number;
  document: EulbPostSubmissionUpdateDocument;
  validationSummary: EulbValidationSummary;
}

export interface EulbPostSubmissionUpdateSubmitResponse {
  success: boolean;
  message?: string;
  data: EulbPostSubmissionUpdateSubmitData;
  timestamp?: string;
}

export interface EulbPostSubmissionUpdateSubmitRowError {
  rowId: string;
  rowNumber: number;
  censusCode: string;
  ulbName: string;
  validationErrors: EulbPostUpdateRowError[];
}
