import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';

/** The Annual Accounts forms a document exemption can be set on (TS-1398). */
export type ExemptableFormId = 30 | 31;

/** One document of the form, with the States whose ULBs are exempt from it this year. */
export interface DocumentExemptionRow {
  key: string;
  label: string;
  required: boolean;
  exemptStateIds: string[];
}

/** A design year as GET xvi-fc/years returns it. */
export interface YearOption {
  _id: string;
  year: string;
}

type Envelope<T> = { success: boolean; data: T } | T;

/** Local NestJS wraps responses as { success, data }; the dev server may return the raw payload. */
function unwrap<T>(res: Envelope<T>): T {
  return res !== null && typeof res === 'object' && 'success' in res && 'data' in res ? res.data : (res as T);
}

/** ADMIN: State-wise document exemptions for Audited (30) / Provisional (31), stored on that year's formjson. */
@Injectable({ providedIn: 'root' })
export class DocumentExemptionsService {
  private readonly http = inject(HttpClient);
  private readonly base = `${environment.api.url2}xvi-fc/admin/document-exemptions`;

  years(): Observable<YearOption[]> {
    return this.http.get<Envelope<YearOption[]>>(`${environment.api.url2}xvi-fc/years`).pipe(map(unwrap));
  }

  list(yearId: string, formId: ExemptableFormId): Observable<DocumentExemptionRow[]> {
    return this.http.get<Envelope<DocumentExemptionRow[]>>(`${this.base}/${yearId}/${formId}`).pipe(map(unwrap));
  }

  /**
   * Exempts one State from one document, or ends that exemption, and returns the form's refreshed documents. One
   * State per call, so two admins changing the same document at once never overwrite each other.
   * A wrong PIN is a 422 with the tries left, or the lockout time.
   */
  save(
    yearId: string,
    formId: ExemptableFormId,
    docKey: string,
    stateId: string,
    /** true exempts the State, false ends its exemption. */
    exempt: boolean,
    /** The 6-digit admin security PIN; the server checks it before saving. */
    pin: string,
  ): Observable<DocumentExemptionRow[]> {
    return this.http
      .put<Envelope<DocumentExemptionRow[]>>(`${this.base}/${yearId}/${formId}/${encodeURIComponent(docKey)}`, {
        stateId,
        exempt,
        pin,
      })
      .pipe(map(unwrap));
  }
}
