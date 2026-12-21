import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { StatusHistoryPage } from './status-history.models';

interface FormHistoryResponse {
  success: boolean;
  message: string;
  data?: StatusHistoryPage;
}

/** Role-neutral status history for any role's table. Every call returns one page (server default 20, hard max
 *  50): omit `cursor` for the newest page, pass the previous page's `nextCursor` for the next, older one. */
@Injectable({ providedIn: 'root' })
export class FormStatusHistoryService {
  private readonly http = inject(HttpClient);
  private readonly api = `${environment.api.url2}xvi-fc/form-history/`;

  /** A State form, by the worklist's form key (`PmuReviewFormId` values — SFC_STATUS, GTC, DEVOLUTION_FORMULA,
   *  ELECTED_BODY, FC_UNSPENT). `installment` is only sent for installment-scoped forms (GTC, Devolution Formula). */
  getHistory(
    form: string,
    stateId: string,
    yearId: string,
    installment?: number,
    cursor?: string,
  ): Observable<StatusHistoryPage> {
    let params = new HttpParams();
    if (installment !== undefined) params = params.set('installment', String(installment));
    return this.fetchPage(`${form}/${stateId}/${yearId}`, params, cursor);
  }

  /** A ULB form (AFS 30, PFS 31, PFMS 33, DUR 36) by its record id. The API words it for the viewer's role. */
  getUlbFormHistory(formId: number, id: string, cursor?: string): Observable<StatusHistoryPage> {
    return this.fetchPage(`ulb/${formId}/${id}`, new HttpParams(), cursor);
  }

  private fetchPage(path: string, params: HttpParams, cursor?: string): Observable<StatusHistoryPage> {
    if (cursor) params = params.set('cursor', cursor);
    return this.http.get<FormHistoryResponse>(`${this.api}${path}`, { params }).pipe(
      map((res) => {
        if (!res.success) throw res;
        return res.data ?? { entries: [], hasMore: false, nextCursor: null };
      }),
    );
  }
}
