import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../environments/environment';
import { DigitizationV3Status } from '../afs-digitization-v3/afs-digitization-v3.service';

/** The four statements standardization needs, in display order */
export const STANDARDIZATION_DOC_TYPES = [
  { key: 'bal_sheet', short: 'BS', label: 'Balance Sheet' },
  { key: 'bal_sheet_schedules', short: 'BSS', label: 'Balance Sheet Schedules' },
  { key: 'inc_exp', short: 'IE', label: 'Income & Expenditure' },
  { key: 'inc_exp_schedules', short: 'IES', label: 'Income & Expenditure Schedules' },
] as const;

/** The name FastAPI knows each statement by */
export const FASTAPI_DOC_TYPE: Record<string, string> = {
  bal_sheet: 'BALANCE_SHEET',
  bal_sheet_schedules: 'BALANCE_SHEET_SCHEDULE',
  inc_exp: 'INCOME_EXPENDITURE',
  inc_exp_schedules: 'INCOME_EXPENDITURE_SCHEDULE',
};

export type StandardizationDocKey = (typeof STANDARDIZATION_DOC_TYPES)[number]['key'];

/** Standardization has no API yet: until it does, a row is either not eligible or eligible and not started */
export type StandardizationStatus = 'not-eligible' | 'eligible';

/** One statement of a row, as the API returns it */
export interface StandardizationApiDocument {
  status: DigitizationV3Status;
  hasPdf: boolean;
  isDuplicate: boolean;
  digitizedAt: string | null;
  error: string | null;
  /** Which files exist: the ULB's PDF, the digitized Excel, and the admin upload's PDF / Excel */
  hasExcel: boolean;
  hasAfsPdf: boolean;
  hasAfsExcel: boolean;
  /** Bucket keys of those files, null when absent */
  pdfUrl: string | null;
  excelUrl: string | null;
  afsPdfUrl: string | null;
  afsExcelUrl: string | null;
  /** Digitization job of this statement; null until it is digitized */
  jobId: string | null;
  /** Digitized by the old flow (backfilled job id); its result is not graded */
  isLegacy: boolean;
  /** PASS / PARTIAL / FAIL / UNVERIFIED of the digitization; null when not recorded */
  overallAssessment: string | null;
  /** PASS / FAIL / NOT_APPLICABLE / SKIPPED; null when not recorded */
  arithmeticAssessment: string | null;
}

/** One ULB for the chosen year and audit type, as the API returns it */
interface StandardizationApiRow {
  /** Annual account id; null when the ULB has none. With a statement and a file kind it fetches a file */
  id: string | null;
  ulb: string;
  ulbName: string;
  ulbCode?: string;
  stateName: string;
  yearId: string;
  auditType: string;
  documents: Record<StandardizationDocKey, StandardizationApiDocument>;
  eligible: boolean;
  standardized: StandardizedRef | null;
}

export interface StandardizationDoc {
  key: StandardizationDocKey;
  short: string;
  label: string;
  /** 'missing' when the ULB has no PDF for this statement and it is not digitized */
  status: string;
  error: string | null;
  /** Which files can be opened, by kind */
  files: Record<StandardizationFileKind, boolean>;
  /** Digitization job id of the statement, null until it is digitized */
  jobId: string | null;
  isLegacy: boolean;
  overallAssessment: string | null;
  arithmeticAssessment: string | null;
  /** Bucket key of each file, null when absent (to open one, use `fileUrl`) */
  paths: Record<StandardizationFileKind, string | null>;
}

/** The files of a statement: the ULB's PDF, the digitized Excel, and the admin upload's PDF / Excel */
export type StandardizationFileKind = 'pdf' | 'excel' | 'afsPdf' | 'afsExcel';

/** The ULB-year's standardized data, once standardized (from the main database's refs) */
export interface StandardizedRef {
  standardizedDataId: string;
  annualAccountsId: string | null;
  /** Bucket key of the standardized Excel; open it with `standardizedExcelUrl` */
  excelKey: string | null;
  jobId: string | null;
  sourceJobIds: Record<string, string>;
  updatedAt: string | null;
}

/** One ULB + financial year, covering all four statements */
export interface StandardizationRow {
  /** Annual account id used to fetch the row's files; null when the ULB has none */
  id: string | null;
  auditType: string;
  ulb: string;
  ulbName: string;
  ulbCode?: string;
  stateName: string;
  docs: StandardizationDoc[];
  /** Every statement is digitized */
  eligible: boolean;
  status: StandardizationStatus;
  /** Set once standardized; null before */
  standardized: StandardizedRef | null;
}

/** A standardization job as the API reports it: coded rows are written to an Excel once it has stopped */
export type StandardizationJobStatus = 'queued' | 'processing' | 'completed' | 'partial' | 'failed';

export interface StandardizationJob {
  jobId: string;
  status: StandardizationJobStatus;
  progress: number;
  stage: string | null;
  error: string | null;
  warnings: string[];
  stateName: string | null;
  /** The chart the codes came from (the state's SMAM, else NMAM) and which of the two it was */
  manualCode: string | null;
  manualSource: 'SMAM' | 'NMAM_FALLBACK' | null;
  missingStatements: string[];
  /** Statements that share a PDF with another one (statement -> the one it shares with) */
  sharedStatements: Record<string, string>;
  statements: Record<string, { rows: number; matched: number; coverage: number | null }>;
  excelUrl: string | null;
}

export const STANDARDIZATION_JOB_DONE: StandardizationJobStatus[] = ['completed', 'partial', 'failed'];

export interface StandardizationQuery {
  yearId: string;
  auditType: string;
  stateId?: string[];
  ulbId?: string[];
  populationCategory?: string;
  eligibility?: 'eligible' | 'not-eligible';
  page: number;
  limit: number;
}

export interface StandardizationMetrics {
  total: number;
  eligible: number;
  notEligible: number;
}

export interface StandardizationPage {
  rows: StandardizationRow[];
  totalCount: number;
  metrics: StandardizationMetrics;
}

@Injectable({ providedIn: 'root' })
export class AfsStandardizationService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.api.url2}afs-digitization-v3/standardization`;

  /** One page of ULB rows; the API groups the four statements and pages by ULB */
  list(query: StandardizationQuery): Observable<StandardizationPage> {
    return this.http
      .post<{ success: boolean; data: StandardizationApiRow[]; totalCount: number; metrics: StandardizationMetrics }>(
        `${this.base}/list`,
        query,
      )
      .pipe(
        map((res) => ({
          rows: res.data.map((row) => this.toRow(row)),
          totalCount: res.totalCount,
          metrics: res.metrics,
        })),
      );
  }

  /** Link to one file of a row, made by the API when the file is opened (the list carries no links) */
  fileUrl(row: Pick<StandardizationRow, 'id' | 'auditType'>, docType: StandardizationDocKey, kind: StandardizationFileKind) {
    return this.http
      .get<{ success: boolean; data: { url: string } }>(`${this.base}/${row.id}/files/${docType}/${kind}`, {
        params: { auditType: row.auditType },
      })
      .pipe(map((res) => res.data.url));
  }

  /** Link to the standardized Excel, read from the ULB-year's ref (404 until it has been standardized) */
  standardizedExcelUrl(ulbId: string, yearId: string, auditType: string): Observable<string> {
    return this.http
      .get<{ success: boolean; data: { url: string } }>(`${this.base}/excel`, { params: { ulbId, yearId, auditType } })
      .pipe(map((res) => res.data.url));
  }

  /** Queues the standardization of one ULB-year; progress is read with `job` */
  start(
    ulbId: string,
    yearId: string,
    auditType: string,
    statementJobs: Record<string, string>,
    annualAccountsId?: string | null,
  ): Observable<string> {
    return this.http
      .post<{ success: boolean; data: { jobId: string } }>(`${this.base}/jobs`, {
        ulbId,
        yearId,
        auditType,
        statementJobs,
        ...(annualAccountsId && { annualAccountsId }),
      })
      .pipe(map((res) => res.data.jobId));
  }

  job(jobId: string): Observable<StandardizationJob> {
    return this.http
      .get<{ success: boolean; data: StandardizationJob }>(`${this.base}/jobs/${jobId}`)
      .pipe(map((res) => res.data));
  }

  private toRow(row: StandardizationApiRow): StandardizationRow {
    return {
      id: row.id,
      auditType: row.auditType,
      ulb: row.ulb,
      ulbName: row.ulbName,
      ulbCode: row.ulbCode,
      stateName: row.stateName,
      docs: STANDARDIZATION_DOC_TYPES.map((d) => {
        const doc = row.documents[d.key];
        // A statement that is not digitized and has no PDF is "missing", so it reads differently from one waiting to run
        const status = doc.status === 'not-digitized' && !doc.hasPdf ? 'missing' : doc.status;
        return {
          ...d,
          status,
          error: doc.error,
          jobId: doc.jobId,
          isLegacy: doc.isLegacy,
          overallAssessment: doc.overallAssessment,
          arithmeticAssessment: doc.arithmeticAssessment,
          files: { pdf: doc.hasPdf, excel: doc.hasExcel, afsPdf: doc.hasAfsPdf, afsExcel: doc.hasAfsExcel },
          paths: { pdf: doc.pdfUrl, excel: doc.excelUrl, afsPdf: doc.afsPdfUrl, afsExcel: doc.afsExcelUrl },
        };
      }),
      eligible: row.eligible,
      status: row.eligible ? 'eligible' : 'not-eligible',
      standardized: row.standardized ?? null,
    };
  }
}
