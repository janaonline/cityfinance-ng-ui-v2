import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { PmuFormOption } from './pmu-review.config';
import {
  PmuApiResponse,
  PmuBulkRowsResult,
  PmuFormReviewData,
  PmuFormSubmitData,
  PmuRow,
  PmuRowsExpiry,
  PmuRowsQuery,
  PmuRowsResult,
  PmuRowsSelection,
} from './pmu-review.models';

function ensureSuccessfulResponse<T>(response: PmuApiResponse<T>): PmuApiResponse<T> {
  if (!response.success) {
    // Throw the full response so the caller can read message + field-keyed errors.
    throw response;
  }
  return response;
}

/** Generic HTTP wrapper for the 2 row-level PMU reviewers (Elected Body / FC Unspent) —
 *  parameterized by `basePath` from `PmuFormOption`, mirroring `FcUnspentMohuaReviewService`'s own
 *  conventions exactly. `eligibility` is accepted on every call but only meaningful for FC Unspent
 *  — Elected Body's own backend endpoint simply ignores a query param it doesn't define. */
@Injectable({ providedIn: 'root' })
export class PmuRowReviewService {
  private readonly http = inject(HttpClient);

  getReview(form: PmuFormOption, stateId: string, yearId: string): Observable<PmuFormReviewData> {
    return this.http
      .get<PmuApiResponse<PmuFormReviewData>>(`${environment.api.url2}${form.basePath}${stateId}/${yearId}`)
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuFormReviewData));
  }

  getRows(form: PmuFormOption, stateId: string, yearId: string, query: PmuRowsQuery): Observable<PmuRowsResult> {
    let params = new HttpParams();
    if (query.search) params = params.set('search', query.search);
    if (query.page !== undefined) params = params.set('page', String(query.page));
    if (query.limit !== undefined) params = params.set('limit', String(query.limit));
    if (query.eligibility !== undefined) params = params.set('eligibility', String(query.eligibility));
    if (query.electedBodyStatus) params = params.set('electedBodyStatus', query.electedBodyStatus);
    if (query.rowStatus) params = params.set('rowStatus', query.rowStatus);
    if (query.expiryBefore) params = params.set('expiryBefore', query.expiryBefore);
    if (query.flaggedOnly) params = params.set('flaggedOnly', 'true');
    if (query.sortBy !== undefined) params = params.set('sortBy', query.sortBy);
    if (query.sortDir !== undefined) params = params.set('sortDir', query.sortDir);

    return this.http
      .get<PmuApiResponse<{ rows: PmuRow[]; expiry?: PmuRowsExpiry }>>(
        `${environment.api.url2}${form.basePath}${stateId}/${yearId}/rows`,
        {
          params,
        },
      )
      .pipe(
        map((res) => {
          const response = ensureSuccessfulResponse(res);
          const rows = response.data?.rows ?? [];
          const meta = response.meta ?? {};
          return {
            rows,
            page: typeof meta['page'] === 'number' ? meta['page'] : (query.page ?? 1),
            limit: typeof meta['limit'] === 'number' ? meta['limit'] : (query.limit ?? rows.length),
            total: typeof meta['total'] === 'number' ? meta['total'] : rows.length,
            expiry: response.data?.expiry ?? null,
          };
        }),
      );
  }

  /** Approves every row still awaiting PMU that matches `selection` (e.g. the rest, after returning some). */
  approveRows(
    form: PmuFormOption,
    stateId: string,
    yearId: string,
    selection: PmuRowsSelection = {},
  ): Observable<PmuBulkRowsResult> {
    return this.http
      .post<PmuApiResponse<PmuBulkRowsResult>>(`${environment.api.url2}${form.basePath}rows/approve`, {
        stateId,
        yearId,
        selectAllMatching: selection,
      })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuBulkRowsResult));
  }

  /** Returns every row still awaiting PMU that matches `selection`, all with one remark. */
  returnRows(
    form: PmuFormOption,
    stateId: string,
    yearId: string,
    selection: PmuRowsSelection,
    rejectionRemark: string,
  ): Observable<PmuBulkRowsResult> {
    return this.http
      .post<PmuApiResponse<PmuBulkRowsResult>>(`${environment.api.url2}${form.basePath}rows/reject`, {
        stateId,
        yearId,
        selectAllMatching: selection,
        rejectionRemark,
      })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuBulkRowsResult));
  }

  approveForm(form: PmuFormOption, stateId: string, yearId: string): Observable<PmuFormSubmitData> {
    return this.http
      .post<
        PmuApiResponse<PmuFormSubmitData>
      >(`${environment.api.url2}${form.basePath}${stateId}/${yearId}/approve`, {})
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuFormSubmitData));
  }

  /** Reverses PMU's own approve/return — the form and every ULB row go back to Under Review by PMU. */
  undoForm(form: PmuFormOption, stateId: string, yearId: string): Observable<PmuFormSubmitData> {
    return this.http
      .post<PmuApiResponse<PmuFormSubmitData>>(`${environment.api.url2}xvi-fc/pmu/undo`, {
        type: form.value,
        stateId,
        yearId,
      })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuFormSubmitData));
  }

  rejectForm(
    form: PmuFormOption,
    stateId: string,
    yearId: string,
    rejectionRemarks: string,
    markIneligible = false,
  ): Observable<PmuFormSubmitData> {
    return this.http
      .post<PmuApiResponse<PmuFormSubmitData>>(`${environment.api.url2}${form.basePath}${stateId}/${yearId}/reject`, {
        rejectionRemarks,
        markIneligible,
      })
      .pipe(map((response) => ensureSuccessfulResponse(response).data as PmuFormSubmitData));
  }
}
