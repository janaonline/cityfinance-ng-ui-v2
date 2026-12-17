import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
  AdminFormActionPayload,
  AdminFormActionType,
  AdminFormBulkPayload,
  AdminFormBulkPreview,
  AdminFormBulkResult,
  AdminFormDetail,
  AdminFormOption,
  AdminFormUlbList,
  AdminFormUlbQuery,
  ApiEnvelope,
} from './admin-form-actions.models';

@Injectable({ providedIn: 'root' })
export class AdminFormActionsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}xvi-fc/admin/form-actions/`;

  listForms(yearId: string): Observable<AdminFormOption[]> {
    return this.http
      .get<ApiEnvelope<AdminFormOption[]>>(`${this.baseUrl}${yearId}/forms`)
      .pipe(map((res) => res.data ?? []));
  }

  listUlbs(formId: number, yearId: string, query: AdminFormUlbQuery): Observable<AdminFormUlbList> {
    let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
    if (query.stateId) params = params.set('stateId', query.stateId);
    if (query.search?.trim()) params = params.set('search', query.search.trim());
    if (query.status?.length) params = params.set('status', query.status.join(','));
    if (query.sortField) params = params.set('sortField', query.sortField);
    if (query.sortDirection) params = params.set('sortDirection', query.sortDirection);
    return this.http
      .get<ApiEnvelope<AdminFormUlbList>>(`${this.baseUrl}${formId}/${yearId}/ulbs`, { params })
      .pipe(map((res) => res.data));
  }

  getDetail(formId: number, yearId: string, ulbId: string): Observable<AdminFormDetail> {
    return this.http
      .get<ApiEnvelope<AdminFormDetail>>(`${this.baseUrl}${formId}/${yearId}/ulb/${ulbId}`)
      .pipe(map((res) => res.data));
  }

  perform(
    formId: number,
    yearId: string,
    ulbId: string,
    payload: AdminFormActionPayload,
  ): Observable<{ status: number; statusLabel: string }> {
    return this.http
      .post<
        ApiEnvelope<{ status: number; statusLabel: string }>
      >(`${this.baseUrl}${formId}/${yearId}/ulb/${ulbId}`, payload)
      .pipe(map((res) => res.data));
  }

  /** A State's forms the action can reach, and those left out with the reason. Writes nothing. */
  bulkPreview(
    formId: number,
    yearId: string,
    action: AdminFormActionType,
    stateId: string,
  ): Observable<AdminFormBulkPreview> {
    const params = new HttpParams().set('action', action).set('stateId', stateId);
    return this.http
      .get<ApiEnvelope<AdminFormBulkPreview>>(`${this.baseUrl}${formId}/${yearId}/bulk-preview`, { params })
      .pipe(map((res) => res.data));
  }

  /** One action on many ULBs; each ULB that can't take it comes back with its reason. */
  performBulk(formId: number, yearId: string, payload: AdminFormBulkPayload): Observable<AdminFormBulkResult> {
    return this.http
      .post<ApiEnvelope<AdminFormBulkResult>>(`${this.baseUrl}${formId}/${yearId}/bulk`, payload)
      .pipe(map((res) => res.data));
  }
}
