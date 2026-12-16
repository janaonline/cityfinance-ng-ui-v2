import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map } from 'rxjs';
import { environment } from '../../../environments/environment';

export type DigitizationV3Status = 'not-digitized' | 'queued' | 'processing' | 'digitized' | 'failed';

/** Failure category of a failed file; 'other' = none of the named ones */
export type DigitizationV3ErrorType = 'exhausted' | 'no_table' | 'recitation' | 'invalid_json' | 'illegal_character' | 'other';

export interface DigitizationV3Segment {
  docType: string;
  startPage: number;
  endPage: number;
  title?: string;
  isDuplicate?: boolean;
}

export interface DigitizationV3Info {
  status: DigitizationV3Status;
  detectedDocTypes?: string[];
  segments?: DigitizationV3Segment[];
  isConsolidated?: boolean;
  /** Digitized by the old flow: contents unknown; can be re-queued for v3 */
  isLegacy?: boolean;
  expectedDocType?: string;
  noOfPages?: number;
  /** FastAPI job id (`job_id` from `POST /afs-digitization/jobs`) */
  jobId?: string;
  summary?: string;
  error?: string;
  /** When the job finished (completed or failed) */
  digitizedAt?: string;
  /** How long the job took to run, in milliseconds */
  elapsedMs?: number;
  /** Scores of the finished job; absent when the file predates them */
  scores?: DigitizationV3Scores;
}

export interface DigitizationV3Scores {
  /** The uploaded document type is not among the types found in the file */
  isMismatch?: boolean;
  /** 0-100; absent when the OCR engine gives none */
  ocrConfidenceScore?: number;
  /** 0-100 Gemini cross-check */
  accuracyScore?: number;
  /** PASS / FAIL / NOT_APPLICABLE */
  arithmeticAssessment?: string;
  /** PASS / PARTIAL / FAIL / UNVERIFIED */
  overallAssessment?: string;
}

export interface DigitizationV3Row {
  _id: string;
  ulb: string;
  ulbName: string;
  ulbCode?: string;
  stateName: string;
  yearLabel: string;
  docType: string;
  pdfUrl: string | null;
  pdfUrlSigned: string | null;
  /** PDF uploaded from this page (same slot as the AFS dashboard's Upload); null until one is uploaded */
  afsPdfUrl?: string | null;
  afsPdfUrlSigned?: string | null;
  afsPdfPageCount?: number | null;
  /** Size of the uploaded AFS PDF in bytes; null for uploads made before the size was stored */
  afsPdfSizeBytes?: number | null;
  /** Digitization of the uploaded AFS PDF; null until a PDF is uploaded */
  afsDigitization?: DigitizationV3Info | null;
  afsExcelUrlSigned?: string | null;
  /** Digitized Excel, signed by the API like the PDF; null until the file is digitized */
  excelUrl: string | null;
  excelUrlSigned: string | null;
  /** From the annual account's PDF metadata; null until backfilled */
  pdfPageCount: number | null;
  pdfSizeBytes: number | null;
  /** Same file as an earlier slot: not digitized itself, follows `duplicateOfDocType` */
  isDuplicate?: boolean;
  duplicateOfDocType?: string | null;
  digitization: DigitizationV3Info;
}

export interface DigitizationV3ListResponse {
  success: boolean;
  data: DigitizationV3Row[];
  totalCount: number;
  /** Counts for the whole selection, ignoring the status / contents / mismatch filters. */
  metrics: DigitizationV3Metrics;
}

export interface DigitizationV3Metrics {
  total: number;
  withPdf: number;
  notDigitized: number;
  queued: number;
  processing: number;
  digitized: number;
  failed: number;
  /** Failed files whose error says the file is invalid; not counted under `failed` */
  invalid: number;
  consolidated: number;
  mismatch: number;
}

/** Overall counts across every year, audit type and doc type (not tied to the filters). */
export interface DigitizationV3OverallMetrics {
  /** Unique files to digitize; null pages until the uniqueness baseline has been built */
  total: number;
  totalPages: number | null;
  digitized: number;
  queued: number;
  processing: number;
  failed: number;
  /** Score coverage of the digitized files; null until the API has computed it (metrics rebuild / score backfill) */
  scores?: DigitizationV3ScoreMetrics | null;
  /** Old flow vs v3 digitized / failed counts; null until the API has computed it */
  runs?: DigitizationV3RunMetrics | null;
  updatedAt: string | null;
}

/** Finished files, split into the old flow ("old") and v3 ("new"). A snapshot, not live. */
export interface DigitizationV3RunMetrics {
  /** oldDigitized + newDigitized + oldFailed + newFailed */
  totalRun: number;
  oldDigitized: number;
  newDigitized: number;
  oldFailed: number;
  newFailed: number;
  computedAt: string | null;
}

/** How many v3-digitized files have each score. A snapshot, not live. */
export interface DigitizationV3ScoreMetrics {
  digitized: number;
  withScoresObject: number;
  withTextract: number;
  withAccuracy: number;
  withArithmetic: number;
  withOverall: number;
  mismatches: number;
  /** Crosscheck confidence at or above / below 80 */
  confidenceHigh: number;
  confidenceLow: number;
  arithmeticPass: number;
  arithmeticFail: number;
  /** Arithmetic skipped on a doc mismatch. Absent in snapshots computed before it existed. */
  arithmeticSkipped?: number;
  overallPass: number;
  overallPartial: number;
  overallFail: number;
  /** digitized - mismatches */
  matches: number;
  computedAt: string | null;
}

export interface EnqueueSummary {
  success: boolean;
  /** Groups the jobs queued by this call (also stored on each file and in FastAPI) */
  batchId?: string;
  matched: number;
  queued: number;
  skippedNoPdf: number;
  skippedDuplicate?: number;
  skippedAlreadyQueued: number;
  skippedAlreadyDigitized: number;
  failedToQueue: number;
}

/** FastAPI's log for one job (status, progress, error and warnings, timestamps). */
export interface AfsDigitizationJobLog {
  afsDigitizationJobId: string;
  status: string;
  progressStep: string | null;
  message: string | null;
  errorMessage: string | null;
  warnings: string[];
  filename: string | null;
  ocrEngine: string | null;
  geminiModel: string | null;
  pageCount: number | null;
  detectedDocumentType: string | null;
  multipleDocumentsDetected: boolean | null;
  ocrCostUsd: number | null;
  createdAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
}

export type DigitizationV3OcrEngine = 'textract' | 'sarvam' | 'gemini';

/** What the run-options modal asks: the OCR engine and which FastAPI stages to run. */
export interface DigitizationV3RunOptions {
  ocrEngine: DigitizationV3OcrEngine;
  enableValidation: boolean;
  enableArithmeticValidation: boolean;
  enableDocumentClassification: boolean;
}

/** Body accepted by every afs-digitization-v3 endpoint. */
export interface DigitizationV3Query {
  yearId: string;
  docType: string;
  auditType: string;
  stateId?: string[];
  ulbId?: string[];
  populationCategory?: string;
  digitizationV3Status?: DigitizationV3Status;
  errorType?: DigitizationV3ErrorType[];
  isConsolidated?: boolean;
  isMismatch?: boolean;
  /** 'unique' = not a copy of an earlier slot, 'duplicate' = only the copies; omitted = all */
  duplicate?: 'unique' | 'duplicate';
  /** true = only ULBs with an uploaded PDF, false = only those without */
  hasPdf?: boolean;
  /** ULB isActive flag; omitted = active only */
  ulbStatus?: 'inactive' | 'all';
  /** Enqueue only: also queue files that are already digitized */
  redigitize?: boolean;
  /** Enqueue only: OCR engine for the queued files; omitted = FastAPI default */
  ocrEngine?: DigitizationV3OcrEngine;
  /** Enqueue only: FastAPI stages; omitted = on */
  enableValidation?: boolean;
  enableArithmeticValidation?: boolean;
  enableDocumentClassification?: boolean;
  /** ISO instants; the page sends the start / end of the picked local days */
  digitizedFrom?: string;
  digitizedTo?: string;
  sortColumn?: 'digitizedAt' | 'pages';
  sortDirection?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

/** Body of the plain `afs_xl_files` list. Empty year / doc type = all. */
export interface AfsXlFilesQuery {
  yearId?: string[];
  docType?: string[];
  auditType?: string;
  digitizationStatus?: string;
  /** old = finished by the old flow, new = digitized by v3; omitted = both */
  digitizationFlow?: 'old' | 'new';
  errorType?: DigitizationV3ErrorType[];
  /** ISO instants; the page sends the start / end of the picked local days */
  digitizedFrom?: string;
  digitizedTo?: string;
  jobId?: string;
  batchId?: string;
  filename?: string;
  accuracyMin?: number;
  accuracyMax?: number;
  confidenceMin?: number;
  confidenceMax?: number;
  arithmeticAssessment?: string[];
  overallAssessment?: string[];
  page?: number;
  limit?: number;
}

export interface AfsXlFileSlot {
  digitizationStatus?: string;
  noOfPages?: number;
  pdfUrl?: string;
  excelUrl?: string;
  createdAt?: string;
  jobId?: string;
  batchId?: string;
  error?: string;
  digitizedAt?: string;
  accuracyScore?: number;
  ocrConfidenceScore?: number;
  arithmeticAssessment?: string;
  overallAssessment?: string;
}

export interface AfsXlFileRow {
  _id: string;
  ulbName: string | null;
  ulbCode: string | null;
  stateName: string | null;
  yearId: string;
  yearLabel: string | null;
  auditType: string;
  docType: string;
  docTypeLabel: string;
  ulbFile: AfsXlFileSlot | null;
  afsFile: AfsXlFileSlot | null;
}

export interface AfsXlFilesListResponse {
  success: boolean;
  data: AfsXlFileRow[];
  totalCount: number;
}

@Injectable({ providedIn: 'root' })
export class AfsDigitizationV3Service {
  private readonly base = `${environment.api.url2}afs-digitization-v3`;

  constructor(private http: HttpClient) {}

  /** Excel of every `afs_xl_files` record matching `query` (send it without page / limit). */
  downloadFilesDump(query: AfsXlFilesQuery) {
    return this.http.post(`${this.base}/files/dump`, query, { responseType: 'blob', observe: 'response' }).pipe(
      map((res) => ({
        blob: res.body as Blob,
        fileName: /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? null,
      })),
    );
  }

  /** Plain paginated `afs_xl_files` list with multi-select year / doc type filters. */
  listFiles(query: AfsXlFilesQuery) {
    return this.http.post<AfsXlFilesListResponse>(`${this.base}/files`, query);
  }

  list(query: DigitizationV3Query) {
    return this.http.post<DigitizationV3ListResponse>(`${this.base}/list`, query);
  }

  /**
   * Excel of every row matching `query` (all pages; send it without page / limit). `fileName` is the name the API
   * chose (filters + date), or null when the Content-Disposition header could not be read.
   */
  downloadDump(query: DigitizationV3Query) {
    return this.http.post(`${this.base}/dump`, query, { responseType: 'blob', observe: 'response' }).pipe(
      map((res) => ({
        blob: res.body as Blob,
        fileName: /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? null,
      })),
    );
  }

  /** Excel of every year, audit type and doc type (rows with a PDF), ignoring the filters. Can take a minute or two. */
  downloadDumpAll() {
    return this.http.post(`${this.base}/dump-all`, {}, { responseType: 'blob', observe: 'response' }).pipe(
      map((res) => ({
        blob: res.body as Blob,
        fileName: /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') ?? '')?.[1] ?? null,
      })),
    );
  }

  getOverallMetrics() {
    return this.http
      .get<{ success: boolean; data: DigitizationV3OverallMetrics }>(`${this.base}/metrics`)
      .pipe(map((res) => res.data));
  }

  /** Recounts the score / run snapshot on the server right now and returns the fresh overall metrics. */
  refreshOverallMetrics() {
    return this.http
      .post<{ success: boolean; data: DigitizationV3OverallMetrics }>(`${this.base}/metrics/refresh`, {})
      .pipe(map((res) => res.data));
  }

  getJobLog(afsDigitizationJobId: string) {
    return this.http
      .get<{ success: boolean; data: AfsDigitizationJobLog }>(`${this.base}/jobs/${afsDigitizationJobId}/log`)
      .pipe(map((res) => res.data));
  }

  enqueueByFilter(query: DigitizationV3Query) {
    return this.http.post<EnqueueSummary>(`${this.base}/enqueue-by-filter`, query);
  }

  /** Digitizes the PDFs uploaded from this page for the ULBs in `query.ulbId` */
  enqueueAfs(query: DigitizationV3Query) {
    return this.http.post<EnqueueSummary>(`${this.base}/enqueue-afs`, query);
  }
}
