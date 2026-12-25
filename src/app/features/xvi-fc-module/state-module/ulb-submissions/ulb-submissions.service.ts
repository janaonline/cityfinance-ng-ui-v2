import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { parseContentDispositionFileName, XviFcDownloadedFile } from '../../download-file-name.util';
import {
  BulkReviewPayload,
  BulkReviewResult,
  FORM_TO_SECTION,
  ReviewStatus,
  UlbSubmissionRow,
  UlbSubmissionsListResponse,
  UlbSubmissionsQuery,
} from './ulb-submissions.models';

const ANNUAL_ACCOUNT_API = `${environment.api.url2}xvi-fc/annual-account/`;
const BANK_ACCOUNT_API = `${environment.api.url2}xvi-fc/bank-account/`;
const SLB_API = `${environment.api.url2}xvi-fc/ulb/slb/`;
const DUR_API = `${environment.api.url2}xvi-fc/dur/`;
const STATE_API = `${environment.api.url2}xvi-fc/state/`;

// The bank-account module's FORM_STATUS constant uses this exact 1-7 numbering,
// matching the Annual Account module's form_status_id — one shared status vocabulary.
const NUMERIC_TO_REVIEW_STATUS: Record<number, ReviewStatus> = {
  1: 'NOT_STARTED',
  2: 'IN_PROGRESS',
  3: 'UNDER_REVIEW_BY_STATE',
  4: 'RETURNED_BY_STATE',
  5: 'UNDER_REVIEW_BY_MOHUA',
  6: 'RETURNED_BY_MOHUA',
  7: 'SUBMISSION_ACKNOWLEDGED_BY_MOHUA',
  8: 'APPROVED_BY_STATE',
  9: 'AWAITING_CLAIM_LETTER',
  12: 'EXEMPTED', // FORM_STATUS.EXEMPTED_ACKNOWLEDGED - only ever set on SLB today
  14: 'RETURNED_BY_PMU',
  15: 'UNDER_REVIEW_BY_SO',
};

const REVIEW_STATUS_TO_NUMERIC: Partial<Record<ReviewStatus, number>> = {
  NOT_STARTED: 1,
  IN_PROGRESS: 2,
  UNDER_REVIEW_BY_STATE: 3,
  RETURNED_BY_STATE: 4,
  UNDER_REVIEW_BY_MOHUA: 5,
  RETURNED_BY_MOHUA: 6,
  SUBMISSION_ACKNOWLEDGED_BY_MOHUA: 7,
  APPROVED_BY_STATE: 8,
  AWAITING_CLAIM_LETTER: 9,
  EXEMPTED: 12,
  RETURNED_BY_PMU: 14,
  UNDER_REVIEW_BY_SO: 15,
};

// The dev backend may return bare objects instead of { success, data } wrappers.
function unwrap<T>(response: unknown): T {
  const r = response as Record<string, unknown>;
  return (r && 'data' in r ? r['data'] : r) as T;
}

interface AnnualAccountSubmissionRow {
  ulbId: string;
  ulbCode: string;
  censusCode: string;
  ulbName: string;
  formStatus: ReviewStatus;
  formStatusId: number;
  lastUpdatedAt: string | null;
  enteredReviewAt: string | null;
  annualAccountId: string | null;
  adcName?: string | null;
  canReview?: boolean;
}

interface AnnualAccountListResponse {
  total: number;
  page: number;
  pageSize: number;
  rows: AnnualAccountSubmissionRow[];
  counts: Record<ReviewStatus, number>;
}

interface BankAccountSubmissionRow {
  ulbId: string;
  ulbCode: string;
  censusCode: string;
  ulbName: string;
  formStatus: number;
  lastUpdatedAt: string | null;
  enteredReviewAt: string | null;
  bankAccountId: string | null;
  adcName?: string | null;
  canReview?: boolean;
}

interface BankAccountListResponse {
  total: number;
  page: number;
  pageSize: number;
  rows: BankAccountSubmissionRow[];
  counts: Record<number, number>;
}

interface DurSubmissionRow {
  ulbId: string;
  ulbCode: string;
  censusCode: string;
  ulbName: string;
  formStatus: number;
  lastUpdatedAt: string | null;
  enteredReviewAt: string | null;
  durId: string | null;
  adcName?: string | null;
  canReview?: boolean;
}

interface DurListResponse {
  total: number;
  page: number;
  pageSize: number;
  rows: DurSubmissionRow[];
  counts: Record<number, number>;
}

interface SlbSubmissionRow {
  ulbId: string;
  ulbCode: string;
  censusCode: string;
  ulbName: string;
  formStatus: number;
  formStatusLabel?: string;
  lastUpdatedAt: string | null;
  slbFormId: string | null;
  adcName?: string | null;
  canReview?: boolean;
}

interface SlbListResponse {
  total: number;
  page: number;
  pageSize: number;
  rows: SlbSubmissionRow[];
  counts: Record<number, number>;
  statusLabels?: Record<number, string>;
}

@Injectable({ providedIn: 'root' })
export class UlbSubmissionsService {
  private readonly http = inject(HttpClient);

  list(query: UlbSubmissionsQuery): Observable<UlbSubmissionsListResponse> {
    if (query.form === 'PFMS_BANK_ACCOUNT') return this.listBankAccounts(query);
    if (query.form === 'SERVICE_LEVEL_BENCHMARKS') return this.listSlb(query);
    if (query.form === 'DUR') return this.listDur(query);
    return this.listAnnualAccounts(query);
  }

  bulkReview(payload: BulkReviewPayload): Observable<BulkReviewResult> {
    if (payload.form === 'PFMS_BANK_ACCOUNT') return this.bulkReviewBankAccounts(payload);
    if (payload.form === 'DUR') return this.bulkReviewDur(payload);
    return this.bulkReviewAnnualAccounts(payload);
  }

  /** Combined "every ULB × every form" CSV for the single "Export Data" button — always the full
   *  unfiltered ULB list for the design year, independent of the page's own form/bucket/search state. */
  exportAllForms(designYearId: string): Observable<XviFcDownloadedFile> {
    const params = new HttpParams().set('designYearId', designYearId);
    return this.http.get(`${STATE_API}ulb-submissions/export`, { params, responseType: 'blob', observe: 'response' }).pipe(
      map((response) => ({
        blob: response.body as Blob,
        fileName: parseContentDispositionFileName(response.headers.get('Content-Disposition')),
      })),
    );
  }

  private listAnnualAccounts(query: UlbSubmissionsQuery): Observable<UlbSubmissionsListResponse> {
    const section = FORM_TO_SECTION[query.form];
    if (!section) throw new Error(`No backend support yet for form: ${query.form}`);

    let params = new HttpParams()
      .set('designYearId', query.designYearId)
      .set('section', section)
      .set('page', query.page)
      .set('pageSize', query.pageSize)
      .set('sortField', query.sortField)
      .set('sortDirection', query.sortDirection);

    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status?.length) params = params.set('status', query.status.join(','));

    return this.http.get<unknown>(`${ANNUAL_ACCOUNT_API}state/ulb-submissions`, { params }).pipe(
      map((res) => {
        const raw = unwrap<AnnualAccountListResponse>(res);
        const rows: UlbSubmissionRow[] = raw.rows.map((row) => ({
          ulbId: row.ulbId,
          ulbCode: row.ulbCode,
          censusCode: row.censusCode,
          ulbName: row.ulbName,
          formStatus: row.formStatus,
          formStatusId: row.formStatusId,
          lastUpdatedAt: row.lastUpdatedAt,
          enteredReviewAt: row.enteredReviewAt,
          recordId: row.annualAccountId,
          adcName: row.adcName ?? null,
          canReview: row.canReview,
        }));

        return { total: raw.total, page: raw.page, pageSize: raw.pageSize, rows, counts: raw.counts };
      }),
    );
  }

  private listBankAccounts(query: UlbSubmissionsQuery): Observable<UlbSubmissionsListResponse> {
    let params = new HttpParams()
      .set('designYearId', query.designYearId)
      .set('page', query.page)
      .set('pageSize', query.pageSize)
      .set('sortField', query.sortField)
      .set('sortDirection', query.sortDirection);

    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status?.length) {
      const numericStatuses = query.status
        .map((status) => REVIEW_STATUS_TO_NUMERIC[status])
        .filter((n): n is number => n !== undefined);
      if (numericStatuses.length) params = params.set('status', numericStatuses.join(','));
    }

    return this.http.get<unknown>(`${BANK_ACCOUNT_API}state/ulb-submissions`, { params }).pipe(
      map((res) => {
        const raw = unwrap<BankAccountListResponse>(res);
        const rows: UlbSubmissionRow[] = raw.rows.map((row) => ({
          ulbId: row.ulbId,
          ulbCode: row.ulbCode,
          censusCode: row.censusCode,
          ulbName: row.ulbName,
          formStatus: NUMERIC_TO_REVIEW_STATUS[row.formStatus] ?? 'NOT_STARTED',
          formStatusId: row.formStatus,
          lastUpdatedAt: row.lastUpdatedAt,
          enteredReviewAt: row.enteredReviewAt,
          recordId: row.bankAccountId,
          adcName: row.adcName ?? null,
          canReview: row.canReview,
        }));
        const counts = Object.fromEntries(
          Object.entries(raw.counts).map(([numeric, count]) => [NUMERIC_TO_REVIEW_STATUS[Number(numeric)], count]),
        ) as Record<ReviewStatus, number>;

        return { total: raw.total, page: raw.page, pageSize: raw.pageSize, rows, counts };
      }),
    );
  }

  private listDur(query: UlbSubmissionsQuery): Observable<UlbSubmissionsListResponse> {
    let params = new HttpParams()
      .set('designYearId', query.designYearId)
      .set('page', query.page)
      .set('pageSize', query.pageSize)
      .set('sortField', query.sortField)
      .set('sortDirection', query.sortDirection);

    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status?.length) {
      const numericStatuses = query.status.map((status) => REVIEW_STATUS_TO_NUMERIC[status]);
      params = params.set('status', numericStatuses.join(','));
    }

    return this.http.get<unknown>(`${DUR_API}state/ulb-submissions`, { params }).pipe(
      map((res) => {
        const raw = unwrap<DurListResponse>(res);
        const rows: UlbSubmissionRow[] = raw.rows.map((row) => ({
          ulbId: row.ulbId,
          ulbCode: row.ulbCode,
          censusCode: row.censusCode,
          ulbName: row.ulbName,
          formStatus: NUMERIC_TO_REVIEW_STATUS[row.formStatus] ?? 'NOT_STARTED',
          formStatusId: row.formStatus,
          lastUpdatedAt: row.lastUpdatedAt,
          enteredReviewAt: row.enteredReviewAt,
          recordId: row.durId,
          adcName: row.adcName ?? null,
          canReview: row.canReview,
        }));
        const counts = Object.fromEntries(
          Object.entries(raw.counts).map(([numeric, count]) => [NUMERIC_TO_REVIEW_STATUS[Number(numeric)], count]),
        ) as Record<ReviewStatus, number>;

        return { total: raw.total, page: raw.page, pageSize: raw.pageSize, rows, counts };
      }),
    );
  }

  private listSlb(query: UlbSubmissionsQuery): Observable<UlbSubmissionsListResponse> {
    let params = new HttpParams()
      .set('designYearId', query.designYearId)
      .set('page', query.page)
      .set('pageSize', query.pageSize)
      .set('sortField', query.sortField)
      .set('sortDirection', query.sortDirection);

    if (query.search.trim()) params = params.set('search', query.search.trim());
    if (query.status?.length) {
      const numericStatuses = query.status
        .map((status) => REVIEW_STATUS_TO_NUMERIC[status])
        .filter((n): n is number => n !== undefined);
      if (numericStatuses.length) params = params.set('status', numericStatuses.join(','));
    }

    return this.http.get<unknown>(`${SLB_API}state/ulb-submissions`, { params }).pipe(
      map((res) => {
        const raw = unwrap<SlbListResponse>(res);
        const rows: UlbSubmissionRow[] = raw.rows.map((row) => ({
          ulbId: row.ulbId,
          ulbCode: row.ulbCode,
          censusCode: row.censusCode,
          ulbName: row.ulbName,
          formStatus: NUMERIC_TO_REVIEW_STATUS[row.formStatus] ?? 'NOT_STARTED',
          formStatusId: row.formStatus,
          lastUpdatedAt: row.lastUpdatedAt,
          // SLB never reaches UNDER_REVIEW_BY_STATE (deemed approved on submission — no state
          // review workflow), so there's no equivalent timestamp to project here.
          enteredReviewAt: null,
          recordId: row.slbFormId,
          adcName: row.adcName ?? null,
          canReview: row.canReview,
          ...(row.formStatusLabel ? { formStatusLabel: row.formStatusLabel } : {}),
        }));
        const counts = Object.fromEntries(
          Object.entries(raw.counts).map(([numeric, count]) => [NUMERIC_TO_REVIEW_STATUS[Number(numeric)], count]),
        ) as Record<ReviewStatus, number>;
        const statusLabels = Object.fromEntries(
          Object.entries(raw.statusLabels ?? {})
            .map(([numeric, label]) => [NUMERIC_TO_REVIEW_STATUS[Number(numeric)], label])
            .filter(([status]) => status !== undefined),
        ) as Partial<Record<ReviewStatus, string>>;

        return { total: raw.total, page: raw.page, pageSize: raw.pageSize, rows, counts, statusLabels };
      }),
    );
  }

  private bulkReviewAnnualAccounts(payload: BulkReviewPayload): Observable<BulkReviewResult> {
    const section = FORM_TO_SECTION[payload.form];
    if (!section) throw new Error(`No backend support yet for form: ${payload.form}`);

    const body = {
      section,
      decision: payload.action === 'APPROVE' ? 'APPROVED' : 'RETURNED',
      note: payload.reason ?? null,
      ids: payload.recordIds,
    };
    return this.http
      .post<unknown>(`${ANNUAL_ACCOUNT_API}bulk-decision`, body)
      .pipe(map((res) => unwrap<BulkReviewResult>(res)));
  }

  private bulkReviewBankAccounts(payload: BulkReviewPayload): Observable<BulkReviewResult> {
    const body = {
      decision: payload.action === 'APPROVE' ? 'APPROVED' : 'RETURNED',
      note: payload.reason ?? null,
      ids: payload.recordIds,
    };
    return this.http
      .post<unknown>(`${BANK_ACCOUNT_API}bulk-decision`, body)
      .pipe(map((res) => unwrap<BulkReviewResult>(res)));
  }

  private bulkReviewDur(payload: BulkReviewPayload): Observable<BulkReviewResult> {
    const body = {
      decision: payload.action === 'APPROVE' ? 'APPROVED' : 'RETURNED',
      note: payload.reason ?? null,
      ids: payload.recordIds,
    };
    return this.http.post<unknown>(`${DUR_API}bulk-decision`, body).pipe(map((res) => unwrap<BulkReviewResult>(res)));
  }
}
