import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map, tap } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { UploadedFileMetadata } from '../../../../shared/dynamic-form/components/file/file-metadata.types';
import { XviFcDownloadedFile, parseContentDispositionFileName } from '../../download-file-name.util';
import { ApiEnvelope, unwrapResponse } from '../api-response.util';
import type { JSONContent } from '@tiptap/core';
import {
  OM_INSTALLMENT,
  OmDocumentSaved,
  OmEditorValues,
  OmEditorView,
  OmHistoryRow,
  OmStates,
} from './om-generation.models';

/** MoHUA's Office Memorandums: verified letters by State, the OM editor, Generate, the signed copy and history. */
@Injectable({ providedIn: 'root' })
export class OmGenerationService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}xvi-fc/mohua/om/`;

  getStates(yearId: string): Observable<OmStates> {
    return this.get<OmStates>(`${yearId}/${OM_INSTALLMENT}`);
  }

  getEditor(claimLetterId: string): Observable<OmEditorView> {
    return this.get<OmEditorView>(`letter/${claimLetterId}/document`);
  }

  /** Saves the boxes that changed; the response is the refreshed OM. */
  saveDraft(claimLetterId: string, values: Partial<OmEditorValues>): Observable<OmEditorView> {
    return this.http
      .patch<ApiEnvelope<OmEditorView> | OmEditorView>(`${this.baseUrl}letter/${claimLetterId}/draft`, values)
      .pipe(map((response) => unwrapResponse(response)));
  }

  /** Issues the OM and returns its editor view (a repeat call returns the same OM). */
  generate(claimLetterId: string): Observable<OmEditorView> {
    return this.http
      .post<ApiEnvelope<OmEditorView> | OmEditorView>(`${this.baseUrl}letter/${claimLetterId}/generate`, {})
      .pipe(map((response) => unwrapResponse(response)));
  }

  /** Saves the SO's edit of the OM (draft or generated); a 409 means someone saved since `revision`. */
  saveDocument(claimLetterId: string, document: JSONContent, revision: number): Observable<OmDocumentSaved> {
    return this.http
      .put<ApiEnvelope<OmDocumentSaved> | OmDocumentSaved>(`${this.baseUrl}letter/${claimLetterId}/document`, {
        document,
        revision,
      })
      .pipe(map((response) => unwrapResponse(response)));
  }

  /** Puts the system OM text back. */
  resetDocument(claimLetterId: string, revision: number): Observable<OmDocumentSaved> {
    return this.http
      .post<ApiEnvelope<OmDocumentSaved> | OmDocumentSaved>(`${this.baseUrl}letter/${claimLetterId}/document/reset`, {
        revision,
      })
      .pipe(map((response) => unwrapResponse(response)));
  }

  /**
   * The OM's PDF. `documentRevision` is the revision the caller has on screen (all edits saved): it is remembered as
   * the revision of this download, so the signed copy uploaded later is checked against the PDF that was signed.
   */
  downloadPdf(omId: string, documentRevision: number): Observable<XviFcDownloadedFile> {
    return this.http.get(`${this.baseUrl}${omId}/pdf`, { responseType: 'blob', observe: 'response' }).pipe(
      map(toDownloadedFile),
      tap(() => writeStored(downloadKey(omId), String(documentRevision))),
    );
  }

  /**
   * The revision of the OM's last PDF downloaded in this browser (it stays in e-Office for days, so it is kept across
   * sessions), else `fallback`. ponytail: a PDF downloaded in another browser is checked against `fallback` (the
   * current revision), so an edit after that download is not caught; the API could return the revision with the PDF.
   */
  downloadedRevision(omId: string, fallback: number): number {
    const stored = Number.parseInt(readStored(downloadKey(omId)) ?? '', 10);
    return Number.isInteger(stored) ? stored : fallback;
  }

  /** `documentRevision` = the OM PDF that was signed; a 409 means the OM was edited after that download. */
  uploadSignedFile(omId: string, file: UploadedFileMetadata, documentRevision: number): Observable<OmHistoryRow> {
    return this.http
      .put<ApiEnvelope<OmHistoryRow> | OmHistoryRow>(`${this.baseUrl}${omId}/signed-file`, file, {
        params: { documentRevision },
      })
      .pipe(map((response) => unwrapResponse(response)));
  }

  getHistory(yearId: string): Observable<OmHistoryRow[]> {
    return this.get<OmHistoryRow[]>(`history/${yearId}/${OM_INSTALLMENT}`);
  }

  private get<T>(path: string): Observable<T> {
    return this.http
      .get<ApiEnvelope<T> | T>(`${this.baseUrl}${path}`)
      .pipe(map((response) => unwrapResponse(response)));
  }
}

function downloadKey(omId: string): string {
  return `xvifc-om-downloaded-revision:${omId}`;
}

/** Storage can be unavailable (private mode, blocked); the check then falls back to the current revision. */
function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Not remembered: the upload falls back to the current revision.
  }
}

function toDownloadedFile(response: HttpResponse<Blob>): XviFcDownloadedFile {
  return {
    blob: response.body ?? new Blob(),
    fileName: parseContentDispositionFileName(response.headers.get('Content-Disposition')),
  };
}
