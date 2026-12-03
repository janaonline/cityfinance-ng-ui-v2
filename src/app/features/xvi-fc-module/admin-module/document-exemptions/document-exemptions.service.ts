import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import type { UploadedFileMetadata } from '../../../../shared/dynamic-form/components/file/file-metadata.types';

/** The Annual Accounts forms a document exemption can be set on (TS-1398). */
export type ExemptableFormId = 30 | 31;

/** MoHUA's approval letter behind one State's exemption; `url` is a signed link that opens the PDF. */
export interface ExemptionLetterLink {
  name: string;
  url: string;
  sizeKb: number;
}

/** One document of the form, with the States whose ULBs are exempt from it this year. */
export interface DocumentExemptionRow {
  key: string;
  label: string;
  required: boolean;
  exemptStateIds: string[];
  /** Approval letters keyed by State id. Exemptions added before letters were required have none. */
  letters?: Record<string, ExemptionLetterLink>;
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

  list(yearId: string, formId: ExemptableFormId): Observable<DocumentExemptionRow[]> {
    return this.http.get<Envelope<DocumentExemptionRow[]>>(`${this.base}/${yearId}/${formId}`).pipe(map(unwrap));
  }

  /**
   * Exempts one State from one document, or ends that exemption, and returns the form's refreshed documents. One
   * State per call, so two admins changing the same document at once never overwrite each other.
   * A wrong PIN is a 422 with the tries left, or the lockout time. Adding needs the approval letter, already uploaded
   * to storage by the shared file box.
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
    /** MoHUA's approval letter; required when adding. */
    letter?: UploadedFileMetadata,
  ): Observable<DocumentExemptionRow[]> {
    return this.http
      .put<Envelope<DocumentExemptionRow[]>>(`${this.base}/${yearId}/${formId}/${encodeURIComponent(docKey)}`, {
        stateId,
        exempt,
        pin,
        ...(letter ? { letter } : {}),
      })
      .pipe(map(unwrap));
  }
}
