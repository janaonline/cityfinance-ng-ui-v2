import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';

/** The State's own department details and PFMS SLS Code (API: xvi-fc/state-profile). */
export interface StateProfile {
  departmentName: string;
  departmentEmail: string;
  departmentAddress: string;
  slsCode: string;
  /** Only the State Admin edits these. */
  canEdit: boolean;
}

export type StateDepartmentPayload = Pick<StateProfile, 'departmentName' | 'departmentEmail' | 'departmentAddress'>;

/** Local NestJS wraps `{ success, data }`; some servers return the payload as is. */
function unwrap<T>(res: unknown): T {
  return (res !== null && typeof res === 'object' && 'success' in res ? (res as unknown as { data: T }).data : res) as T;
}

@Injectable({ providedIn: 'root' })
export class StateTeamProfileService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}xvi-fc/state-profile`;

  get(): Observable<StateProfile> {
    return this.http.get<unknown>(this.baseUrl).pipe(map((res) => unwrap<StateProfile>(res)));
  }

  saveDepartment(payload: StateDepartmentPayload): Observable<StateProfile> {
    return this.http.put<unknown>(`${this.baseUrl}/department`, payload).pipe(map((res) => unwrap<StateProfile>(res)));
  }

  savePfms(slsCode: string): Observable<StateProfile> {
    return this.http.put<unknown>(`${this.baseUrl}/pfms`, { slsCode }).pipe(map((res) => unwrap<StateProfile>(res)));
  }
}
