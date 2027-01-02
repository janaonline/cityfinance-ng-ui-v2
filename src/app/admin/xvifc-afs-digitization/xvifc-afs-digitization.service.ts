import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map } from 'rxjs';
import { environment } from '../../../environments/environment';

export type XvifcDigitizationStatus = 'not-digitized' | 'queued' | 'processing' | 'digitized' | 'failed';
export type XvifcOverallResult = 'PASS' | 'PARTIAL' | 'FAIL' | 'UNVERIFIED';
export type XvifcSectionType = 'audited' | 'unaudited';
export type XvifcOcrEngine = 'textract' | 'sarvam' | 'gemini';

/** Scores of a digitized file; each is absent when that step did not run */
export interface XvifcDigitizationScores {
  /** 0-100 Gemini cross-check */
  accuracyScore?: number;
  /** PASS / FAIL / NOT_APPLICABLE */
  arithmeticAssessment?: string;
  overallAssessment?: string;
}

export interface XvifcDigitizationInfo {
  status: XvifcDigitizationStatus;
  result?: XvifcOverallResult;
  digitizedAt?: string;
  elapsedMs?: number;
  noOfPages?: number;
  jobId?: string;
  error?: string;
  /** Sent for digitized files only */
  scores?: XvifcDigitizationScores;
}

export interface XvifcDigitizationRow {
  key: string;
  ulb: string;
  ulbName: string;
  ulbCode: string;
  stateId: string;
  stateName: string;
  stateCode?: string;
  yearId: string;
  yearLabel: string;
  sectionType: XvifcSectionType;
  docType: string;
  docTypeLabel: string;
  pdfUrl: string | null;
  pdfUrlSigned: string | null;
  pdfPageCount: number | null;
  /** Size of the uploaded PDF in KB; null when not recorded */
  pdfSizeKb: number | null;
  excelUrlSigned: string | null;
  digitization: XvifcDigitizationInfo;
}

export interface XvifcDigitizationMetrics {
  total: number;
  notDigitized: number;
  queued: number;
  processing: number;
  digitized: number;
  failed: number;
  pass: number;
  partial: number;
  fail: number;
  unverified: number;
}

export interface XvifcOverallMetrics extends XvifcDigitizationMetrics {
  updatedAt: string | null;
}

export interface XvifcListResponse {
  success: boolean;
  data: XvifcDigitizationRow[];
  totalCount: number;
  /** Counts for the whole filter selection, ignoring the status / result filters */
  metrics: XvifcDigitizationMetrics;
}

export interface XvifcFilterOptions {
  years: { _id: string; year: string }[];
  states: { _id: string; name: string }[];
  docTypes: { key: string; label: string }[];
  sectionTypes: { key: XvifcSectionType; label: string }[];
  /** Form status of the annual account, e.g. IN_PROGRESS / UNDER_REVIEW_BY_STATE */
  formStatuses: { key: string; label: string }[];
}

export interface XvifcUlbOption {
  _id: string;
  name: string;
  code: string;
}

/** Filter fields shared by /list and /enqueue-by-filter */
export interface XvifcFilterQuery {
  yearId?: string;
  docType?: string;
  sectionType?: XvifcSectionType;
  stateId?: string[];
  ulbId?: string[];
  formStatus?: string;
  status?: XvifcDigitizationStatus;
  result?: XvifcOverallResult;
}

export interface XvifcListQuery extends XvifcFilterQuery {
  page?: number;
  limit?: number;
}

/** What the run-options modal asks: the OCR engine and which FastAPI stages to run (no classification for 16th FC). */
export interface XvifcRunOptions {
  ocrEngine: XvifcOcrEngine;
  enableValidation: boolean;
  enableArithmeticValidation: boolean;
}

export interface XvifcEnqueueItem {
  ulb: string;
  yearId: string;
  sectionType: string;
  docType: string;
}

export interface XvifcEnqueueRequest extends Partial<XvifcRunOptions> {
  items: XvifcEnqueueItem[];
  redigitize?: boolean;
}

export type XvifcEnqueueByFilterRequest = XvifcFilterQuery & Partial<XvifcRunOptions> & { redigitize?: boolean };

export interface XvifcEnqueueSummary {
  success: boolean;
  batchId?: string;
  matched: number;
  queued: number;
  skippedNoPdf: number;
  skippedAlreadyQueued: number;
  skippedAlreadyDigitized: number;
  failedToQueue: number;
}

@Injectable({ providedIn: 'root' })
export class XvifcAfsDigitizationService {
  private readonly base = `${environment.api.url2}xvi-fc/admin/afs-digitization`;

  constructor(private http: HttpClient) {}

  getFilters() {
    return this.http.get<{ success: boolean; data: XvifcFilterOptions }>(`${this.base}/filters`).pipe(map((res) => res.data));
  }

  getUlbs(stateIds: string[]) {
    let params = new HttpParams();
    for (const id of stateIds) params = params.append('stateId', id);
    return this.http
      .get<{ success: boolean; data: XvifcUlbOption[] }>(`${this.base}/filters/ulbs`, { params })
      .pipe(map((res) => res.data));
  }

  list(query: XvifcListQuery) {
    return this.http.post<XvifcListResponse>(`${this.base}/list`, query);
  }

  getOverallMetrics() {
    return this.http.get<{ success: boolean; data: XvifcOverallMetrics }>(`${this.base}/metrics`).pipe(map((res) => res.data));
  }

  enqueue(body: XvifcEnqueueRequest) {
    return this.http.post<XvifcEnqueueSummary>(`${this.base}/enqueue`, body);
  }

  enqueueByFilter(body: XvifcEnqueueByFilterRequest) {
    return this.http.post<XvifcEnqueueSummary>(`${this.base}/enqueue-by-filter`, body);
  }
}
