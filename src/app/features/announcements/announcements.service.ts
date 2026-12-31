import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { KEEP_SESSION_ON_FORBIDDEN, SUPPRESS_ERROR_TOAST } from '../../core/security/custom-http.interceptor';
import { AnnouncementPage, AnnouncementPayload, AnnouncementQuery, LatestAnnouncements } from './announcements.models';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

/** MoHUA Announcements API. Both reads count as a view. Errors, a refusal (403) included, are shown on the page. */
@Injectable({ providedIn: 'root' })
export class AnnouncementsService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}announcements`;

  getLatest(): Observable<LatestAnnouncements> {
    return this.http
      .get<ApiEnvelope<LatestAnnouncements>>(`${this.baseUrl}/latest`, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  /** With `open` (an id from a link) the API answers with the page that holds it, if the user can see it. */
  getPage(query: AnnouncementQuery, open: string | null = null): Observable<AnnouncementPage> {
    let params = new HttpParams().set('page', query.page).set('status', query.status);
    if (query.audience) params = params.set('audience', query.audience);
    if (open) params = params.set('open', open);
    return this.http
      .get<ApiEnvelope<AnnouncementPage>>(this.baseUrl, { params, context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  /** The form as JSON in `data`, and the optional PDF in `file`. */
  publish(payload: AnnouncementPayload, file: File | null): Observable<{ id: string }> {
    const body = new FormData();
    body.append('data', JSON.stringify(payload));
    if (file) body.append('file', file, file.name);
    return this.http
      .post<ApiEnvelope<{ id: string }>>(this.baseUrl, body, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  withdraw(id: string): Observable<{ id: string }> {
    return this.http
      .post<ApiEnvelope<{ id: string }>>(`${this.baseUrl}/${id}/withdraw`, {}, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  private quiet(): HttpContext {
    return new HttpContext().set(SUPPRESS_ERROR_TOAST, true).set(KEEP_SESSION_ON_FORBIDDEN, true);
  }
}
