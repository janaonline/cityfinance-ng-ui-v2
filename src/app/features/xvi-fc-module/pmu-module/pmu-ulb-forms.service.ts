import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { PmuApiResponse } from './pmu-review.models';
import {
  PmuUlbAction,
  PmuUlbBulkApproveRequest,
  PmuUlbBulkApproveResult,
  PmuUlbForm,
  PmuUlbReview,
  PmuUlbWorklist,
  PmuUlbWorklistQuery,
} from './pmu-ulb-forms.models';

function unwrap<T>(response: PmuApiResponse<T>): T {
  // Thrown whole so callers can read message + `_form` errors (extractFormLevelErrorMessage).
  if (!response.success || response.data === undefined) throw response;
  return response.data;
}

/** PMU review of ULB forms. Form contents come from each form's own GET (MohuaUlbFormsService). */
@Injectable({ providedIn: 'root' })
export class PmuUlbFormsService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.api.url2}xvi-fc/pmu/ulb-forms/`;

  /** The forms PMU review is switched on for. */
  getForms(yearId: string): Observable<PmuUlbForm[]> {
    return this.http.get<PmuApiResponse<PmuUlbForm[]>>(`${this.api}forms/${yearId}`).pipe(map(unwrap));
  }

  getWorklist(yearId: string, query: PmuUlbWorklistQuery): Observable<PmuUlbWorklist> {
    let params = new HttpParams().set('formId', String(query.formId));
    if (query.stateId) params = params.set('stateId', query.stateId);
    if (query.status?.length) params = params.set('status', query.status.join(','));
    if (query.exemptionStatus?.length) params = params.set('exemptionStatus', query.exemptionStatus.join(','));
    if (query.search) params = params.set('search', query.search);
    if (query.sortBy) params = params.set('sortBy', query.sortBy);
    if (query.sortDir) params = params.set('sortDir', query.sortDir);
    if (query.page) params = params.set('page', String(query.page));
    if (query.limit) params = params.set('limit', String(query.limit));
    return this.http.get<PmuApiResponse<PmuUlbWorklist>>(`${this.api}worklist/${yearId}`, { params }).pipe(map(unwrap));
  }

  getUlbReview(ulbId: string, yearId: string): Observable<PmuUlbReview> {
    return this.http.get<PmuApiResponse<PmuUlbReview>>(`${this.api}ulb/${ulbId}/${yearId}`).pipe(map(unwrap));
  }

  /**
   * `expectedStatus` (and on approve/return `expectedStateDecidedAt`) is what the page showed; the API answers 409 if
   * the form moved, or the State approved it again, meanwhile.
   */
  act(
    action: PmuUlbAction,
    formId: number,
    id: string,
    body: { expectedStatus: number; expectedStateDecidedAt?: string | null; remark?: string; docIds?: string[] },
  ): Observable<{ currentFormStatus: number; currentFormStatusLabel: string }> {
    return this.http
      .post<
        PmuApiResponse<{ currentFormStatus: number; currentFormStatusLabel: string }>
      >(`${this.api}${formId}/${id}/${action}`, body)
      .pipe(map(unwrap));
  }

  bulkApprove(body: PmuUlbBulkApproveRequest): Observable<PmuUlbBulkApproveResult> {
    return this.http.post<PmuApiResponse<PmuUlbBulkApproveResult>>(`${this.api}bulk-approve`, body).pipe(map(unwrap));
  }
}
