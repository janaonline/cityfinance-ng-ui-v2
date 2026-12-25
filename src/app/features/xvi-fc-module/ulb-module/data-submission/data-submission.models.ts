export type YearUploadStatus = 'NOT_UPLOADED' | 'UPLOADED' | 'ISSUES_FOUND';

/** Year-to-date reporting period an upload covers; cumulative within the April–March year. */
export type ReportingPeriod = 'Q1' | 'Q2' | 'Q3' | 'ANNUAL';

export interface ReportingPeriodOption {
  value: ReportingPeriod;
  /** e.g. 'Up to Q2 (Apr–Sep)'. */
  label: string;
}

/** One financial year's row on the upload page. A ULB holds one record per year. */
export interface DataSubmissionYear {
  /** The template's Financial Year (YYYY-YY) that the uploaded row must carry. */
  yearCode: string;
  /** e.g. 'FY 2024–25'. */
  label: string;
  status: YearUploadStatus;
  /** Label of the period the stored figures cover; null when none is stored or it came through the API. */
  periodLabel: string | null;
  /** Periods this year can be uploaded for: the stored one (a correction) or a later one. */
  allowedPeriods: ReportingPeriodOption[];
  uploadedAt?: string;
  uploadedBy?: string | null;
}

export interface DataSubmissionOverview {
  ulbName: string;
  /** The data-collection ULB code (census code, else SB code) the file's row must carry. */
  ulbCode: string | null;
  /** ISO date of the last day for submissions; null hides the deadline banner. */
  deadline: string | null;
  years: DataSubmissionYear[];
}

// Mirrors UploadStatusResponse in cf-nest-api-v2 (GET data-collection/excel/status).
export interface UploadStatusResponse {
  periods: ReportingPeriodOption[];
  years: string[];
  ulbs: {
    ulbCode: string;
    ulbName: string;
    years: {
      yearCode: string;
      status: 'SUBMITTED' | 'NOT_SUBMITTED';
      period?: ReportingPeriod | null;
      periodLabel?: string | null;
      allowedPeriods: ReportingPeriod[];
      lastUpdatedAt?: string;
      lastUpdatedBy?: string | null;
    }[];
  }[];
  /** Not sent yet: years open for submission, when narrower than `years`. */
  openYears?: string[];
  /** Not sent yet: ISO date of the last day for submissions. */
  deadline?: string | null;
}

/** One problem found in a file — by the front-end checks or by the backend rulebook. */
export interface UploadIssue {
  message: string;
  /** Template / rulebook rule id, e.g. 'G05', 'S01', 'V07'. */
  ruleId?: string;
  rowNumber?: number;
  cell?: string;
  lineItemCode?: string;
  lineItemName?: string;
}

// Mirrors ExcelUploadResult in cf-nest-api-v2 (data-collection/excel/data-collection-excel.types.ts).
export type ExcelUploadStatus = 'SUCCESS' | 'VALIDATION_FAILED' | 'PARTIALLY_SAVED';

export interface ExcelUploadRowResult {
  rowNumber: number;
  ulbCode: string;
  yearCode: string;
  outcome: 'SUBMITTED' | 'MODIFIED' | 'NO_CHANGE' | 'FAILED';
  message?: string;
}

export interface ExcelErrorReport {
  fileName: string;
  mimeType: string;
  base64: string;
}

export interface ExcelUploadResult {
  /** Upload log id; the original file and error report can be fetched again with it. */
  uploadId?: string;
  status: ExcelUploadStatus;
  templateVersion?: string;
  message: string;
  summary: {
    rowsRead: number;
    rowsWithErrors: number;
    errorCount: number;
    submitted: number;
    modified: number;
    unchanged: number;
    failed: number;
  };
  rows: ExcelUploadRowResult[];
  /** First issues only; the full list is in errorReport. */
  issues: UploadIssue[];
  errorReport?: ExcelErrorReport;
}
