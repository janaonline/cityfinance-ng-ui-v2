import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { parseContentDispositionFileName, XviFcDownloadedFile } from '../../download-file-name.util';
import { UploadedFileMetadata } from '../../../../shared/dynamic-form/components/file/file-metadata.types';
import {
  CLAIM_LETTER_ULB_ROWS_PAGE_SIZE,
  ClaimLetterApiResponse,
  ClaimLetterBatchSummary,
  ClaimLetterClaimContext,
  ClaimLetterDocument,
  ClaimLetterDocumentUlbPage,
  ClaimLetterEligibilitySummary,
  ClaimLetterFinalPdf,
  ClaimLetterHistoryQuery,
  ClaimLetterHistoryResult,
  ClaimLetterInstallment,
  ClaimLetterLetterDetails,
  ClaimLetterLetterDetailsSaveResult,
  ClaimLetterListKey,
  ClaimLetterUlbOption,
  ClaimLetterUlbOptionsQuery,
  ClaimLetterUlbOptionsResult,
  ClaimLetterUlbRow,
  ClaimLetterUlbRowsQuery,
  ClaimLetterUlbRowsResult,
  CreateClaimLetterDraftPayload,
  UpdateClaimLetterDraftPayload,
} from './claim-letter.models';

function ensureSuccessfulResponse<T>(response: ClaimLetterApiResponse<T>): ClaimLetterApiResponse<T> {
  if (!response.success) {
    // Thrown whole so callers can read its message and errors (readApiError).
    throw response;
  }
  return response;
}

@Injectable({ providedIn: 'root' })
export class ClaimLetterService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}xvi-fc/state/claim-letter/`;

  getEligibilitySummary(
    stateId: string,
    yearId: string,
    installment: ClaimLetterInstallment,
  ): Observable<ClaimLetterEligibilitySummary> {
    return this.http
      .get<
        ClaimLetterApiResponse<ClaimLetterEligibilitySummary>
      >(`${this.baseUrl}${stateId}/${yearId}/${installment}/eligibility-summary`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterEligibilitySummary));
  }

  /** Lean sibling of `getEligibilitySummary` for the create/edit page (no checklist evaluation). */
  getClaimContext(
    stateId: string,
    yearId: string,
    installment: ClaimLetterInstallment,
  ): Observable<ClaimLetterClaimContext> {
    return this.http
      .get<
        ClaimLetterApiResponse<ClaimLetterClaimContext>
      >(`${this.baseUrl}${stateId}/${yearId}/${installment}/claim-context`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterClaimContext));
  }

  /** Lazy, paginated, State-scoped ULB lookup list for the select dialog. */
  getUlbOptions(
    stateId: string,
    yearId: string,
    installment: ClaimLetterInstallment,
    query: ClaimLetterUlbOptionsQuery = {},
  ): Observable<ClaimLetterUlbOptionsResult> {
    let params = new HttpParams();
    if (query.search) params = params.set('search', query.search);
    if (query.eligibilityFilter) params = params.set('eligibilityFilter', query.eligibilityFilter);
    if (query.claimLetterId) params = params.set('claimLetterId', query.claimLetterId);
    if (query.page !== undefined) params = params.set('page', String(query.page));
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));

    return this.http
      .get<
        ClaimLetterApiResponse<ClaimLetterUlbOption[]>
      >(`${this.baseUrl}${stateId}/${yearId}/${installment}/ulb-options`, { params })
      .pipe(
        map((res) => {
          const response = ensureSuccessfulResponse(res);
          const options = response.data ?? [];
          const meta = response.meta ?? {};
          return {
            options,
            page: typeof meta['page'] === 'number' ? meta['page'] : (query.page ?? 1),
            limit: typeof meta['limit'] === 'number' ? meta['limit'] : (query.limit ?? options.length),
            total: typeof meta['total'] === 'number' ? meta['total'] : options.length,
          };
        }),
      );
  }

  createDraft(
    stateId: string,
    yearId: string,
    installment: ClaimLetterInstallment,
    payload: CreateClaimLetterDraftPayload,
  ): Observable<ClaimLetterBatchSummary> {
    return this.http
      .post<
        ClaimLetterApiResponse<ClaimLetterBatchSummary>
      >(`${this.baseUrl}${stateId}/${yearId}/${installment}/draft`, payload)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  updateDraft(claimLetterId: string, payload: UpdateClaimLetterDraftPayload): Observable<ClaimLetterBatchSummary> {
    return this.http
      .patch<ClaimLetterApiResponse<ClaimLetterBatchSummary>>(`${this.baseUrl}${claimLetterId}/draft`, payload)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  abandonDraft(claimLetterId: string): Observable<ClaimLetterBatchSummary> {
    return this.http
      .post<ClaimLetterApiResponse<ClaimLetterBatchSummary>>(`${this.baseUrl}${claimLetterId}/abandon`, {})
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  uploadSignedFile(claimLetterId: string, fileRef: UploadedFileMetadata): Observable<ClaimLetterBatchSummary> {
    return this.http
      .post<ClaimLetterApiResponse<ClaimLetterBatchSummary>>(`${this.baseUrl}${claimLetterId}/signed-file`, fileRef)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  /** `finalPdfSourceKey` is the reviewed final PDF's key; the backend refuses a stale one. `confirmedUlbsLeftOut`: how
   *  many ULBs the State accepted leaving with no place (only read while that rule is switched off; more is a 409). */
  submit(
    claimLetterId: string,
    finalPdfSourceKey: string,
    confirmedUlbsLeftOut = 0,
  ): Observable<ClaimLetterBatchSummary> {
    return this.http
      .post<ClaimLetterApiResponse<ClaimLetterBatchSummary>>(`${this.baseUrl}${claimLetterId}/submit`, {
        finalPdfSourceKey,
        ...(confirmedUlbsLeftOut > 0 && { confirmedUlbsLeftOut }),
      })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  listHistory(
    stateId: string,
    yearId: string,
    query: ClaimLetterHistoryQuery = {},
  ): Observable<ClaimLetterHistoryResult> {
    let params = new HttpParams();
    if (query.installment !== undefined) params = params.set('installment', String(query.installment));
    if (query.page !== undefined) params = params.set('page', String(query.page));
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));
    if (query.status) params = params.set('status', query.status);
    if (query.batchNumber !== undefined) params = params.set('batchNumber', String(query.batchNumber));
    if (query.sortBy) params = params.set('sortBy', query.sortBy);
    if (query.sortOrder) params = params.set('sortOrder', query.sortOrder);

    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterBatchSummary[]>>(`${this.baseUrl}${stateId}/${yearId}/history`, { params })
      .pipe(
        map((res) => {
          const response = ensureSuccessfulResponse(res);
          const claims = response.data ?? [];
          const meta = response.meta ?? {};
          return {
            claims,
            page: typeof meta['page'] === 'number' ? meta['page'] : (query.page ?? 1),
            limit: typeof meta['limit'] === 'number' ? meta['limit'] : (query.limit ?? claims.length),
            total: typeof meta['total'] === 'number' ? meta['total'] : claims.length,
            batchNumbers: Array.isArray(meta['batchNumbers'])
              ? meta['batchNumbers'].filter((n): n is number => typeof n === 'number')
              : [],
          };
        }),
      );
  }

  getDetail(claimLetterId: string): Observable<ClaimLetterBatchSummary> {
    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterBatchSummary>>(`${this.baseUrl}${claimLetterId}`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterBatchSummary));
  }

  getUlbs(claimLetterId: string, query: ClaimLetterUlbRowsQuery = {}): Observable<ClaimLetterUlbRowsResult> {
    let params = new HttpParams();
    if (query.search) params = params.set('search', query.search);
    if (query.page !== undefined) params = params.set('page', String(query.page));
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));

    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterUlbRow[]>>(`${this.baseUrl}${claimLetterId}/ulbs`, { params })
      .pipe(
        map((res) => {
          const response = ensureSuccessfulResponse(res);
          const rows = response.data ?? [];
          const meta = response.meta ?? {};
          return {
            rows,
            page: typeof meta['page'] === 'number' ? meta['page'] : (query.page ?? 1),
            limit: typeof meta['limit'] === 'number' ? meta['limit'] : (query.limit ?? rows.length),
            total: typeof meta['total'] === 'number' ? meta['total'] : rows.length,
          };
        }),
      );
  }

  /** The letter for preview (covering letter + annexure headings, no ULB rows). */
  getDocument(claimLetterId: string): Observable<ClaimLetterDocument> {
    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterDocument>>(`${this.baseUrl}${claimLetterId}/document`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterDocument));
  }

  /** One page (20 rows) of an annexure list. */
  getDocumentUlbs(
    claimLetterId: string,
    list: ClaimLetterListKey,
    page: number,
  ): Observable<ClaimLetterDocumentUlbPage> {
    const params = new HttpParams().set('list', list).set('page', String(page));
    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterDocumentUlbPage['rows']>>(
        `${this.baseUrl}${claimLetterId}/document/ulbs`,
        {
          params,
        },
      )
      .pipe(
        map((res) => {
          const response = ensureSuccessfulResponse(res);
          const rows = response.data ?? [];
          const meta = response.meta ?? {};
          return {
            rows,
            page: typeof meta['page'] === 'number' ? meta['page'] : page,
            limit: typeof meta['limit'] === 'number' ? meta['limit'] : rows.length,
            total: typeof meta['total'] === 'number' ? meta['total'] : rows.length,
          };
        }),
      );
  }

  /** Server-built .docx named by Content-Disposition; an error body arrives as a Blob (`readBinaryApiError`). */
  downloadDocumentDocx(claimLetterId: string): Observable<XviFcDownloadedFile> {
    return this.http
      .get(`${this.baseUrl}${claimLetterId}/document/docx`, { responseType: 'blob', observe: 'response' })
      .pipe(
        map((response) => ({
          blob: response.body as Blob,
          fileName: parseContentDispositionFileName(response.headers.get('Content-Disposition')),
        })),
      );
  }

  getLetterDetails(claimLetterId: string): Observable<ClaimLetterLetterDetails> {
    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterLetterDetails>>(`${this.baseUrl}${claimLetterId}/letter-details`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterLetterDetails));
  }

  /** Saves the changed letter details; `confirmSignedFileRemoval` acknowledges that a change removes the
   *  uploaded signed letter. */
  saveLetterDetails(
    claimLetterId: string,
    data: Record<string, unknown>,
    confirmSignedFileRemoval = false,
  ): Observable<ClaimLetterLetterDetailsSaveResult> {
    return this.http
      .patch<
        ClaimLetterApiResponse<ClaimLetterLetterDetailsSaveResult>
      >(`${this.baseUrl}${claimLetterId}/letter-details`, { data, confirmSignedFileRemoval })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterLetterDetailsSaveResult));
  }

  /** Builds (or reuses) the final merged PDF and returns what it contains. */
  getFinalPdf(claimLetterId: string): Observable<ClaimLetterFinalPdf> {
    return this.http
      .get<ClaimLetterApiResponse<ClaimLetterFinalPdf>>(`${this.baseUrl}${claimLetterId}/final-pdf`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as ClaimLetterFinalPdf));
  }

  /** The final claim letter (merged PDF) bytes, for View (new tab) and Download. */
  getFinalPdfFile(claimLetterId: string): Observable<{ bytes: ArrayBuffer; fileName: string | null }> {
    return this.http
      .get(`${this.baseUrl}${claimLetterId}/final-pdf/file`, { responseType: 'arraybuffer', observe: 'response' })
      .pipe(
        map((response) => ({
          bytes: response.body as ArrayBuffer,
          fileName: parseContentDispositionFileName(response.headers.get('Content-Disposition')),
        })),
      );
  }

  /** Every row of the batch, page by page (a batch can hold 700+ ULBs); emits once. */
  getAllUlbs(claimLetterId: string, search?: string): Observable<ClaimLetterUlbRow[]> {
    const limit = CLAIM_LETTER_ULB_ROWS_PAGE_SIZE;
    return this.getUlbs(claimLetterId, { search, page: 1, limit }).pipe(
      expand((result) =>
        result.rows.length > 0 && result.page * result.limit < result.total
          ? this.getUlbs(claimLetterId, { search, page: result.page + 1, limit })
          : EMPTY,
      ),
      reduce((allRows: ClaimLetterUlbRow[], result) => allRows.concat(result.rows), []),
    );
  }
}
