import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SUPPRESS_ERROR_TOAST } from '../../core/security/custom-http.interceptor';
import {
  CopAvailability,
  CopAvailabilityRequest,
  CopOptions,
  CopProfileHolder,
  CopProfilePayload,
  CopProfileResult,
  CopRegisterPayload,
  CopRegisterResult,
  CopResendLinkPayload,
  CopUlbOption,
} from './cop-registration.models';

interface ApiEnvelope<T> {
  success: boolean;
  data: T;
}

/**
 * Public Community of Practitioners registration API (no sign-in). Every call suppresses the global
 * error snackbar: the page shows each error under its field instead.
 */
@Injectable({ providedIn: 'root' })
export class CopRegistrationService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}cop-registration`;

  getOptions(): Observable<CopOptions> {
    return this.get<CopOptions>('options');
  }

  /** The City list of a State (Step 1). */
  getCities(stateId: string): Observable<string[]> {
    return this.get<string[]>('cities', new HttpParams().set('stateId', stateId));
  }

  /** ULBs of one or more States (Step 2 work blocks). */
  getUlbs(stateIds: string[]): Observable<CopUlbOption[]> {
    return this.get<CopUlbOption[]>('ulbs', new HttpParams().set('stateIds', stateIds.join(',')));
  }

  checkAvailability(body: CopAvailabilityRequest): Observable<CopAvailability> {
    return this.post<CopAvailability>('check-availability', body);
  }

  /** Step 1. */
  register(payload: CopRegisterPayload): Observable<CopRegisterResult> {
    return this.post<CopRegisterResult>('', payload);
  }

  /**
   * Whose Step 2 link this is (for the greeting); fails when the link is used, replaced or expired. A POST
   * body, so the token is never part of a request URL (which servers and proxies log).
   */
  getProfile(token: string): Observable<CopProfileHolder> {
    return this.post<CopProfileHolder>('profile/lookup', { token });
  }

  /** "Do this later": emails the Step 2 link now. */
  sendLinkLater(token: string): Observable<{ email: string }> {
    return this.post<{ email: string }>('profile/link', { token });
  }

  /** "Email me the link again", for someone who did Step 1 but not Step 2. */
  resendLink(payload: CopResendLinkPayload): Observable<{ email: string }> {
    return this.post<{ email: string }>('profile/resend-link', payload);
  }

  /** Step 2: the answers as JSON in `data`, and the optional CV PDF in `cv`. */
  completeProfile(payload: CopProfilePayload, cv: File | null): Observable<CopProfileResult> {
    const body = new FormData();
    body.append('data', JSON.stringify(payload));
    if (cv) body.append('cv', cv, cv.name);
    return this.post<CopProfileResult>('profile', body);
  }

  quiet(): HttpContext {
    return new HttpContext().set(SUPPRESS_ERROR_TOAST, true);
  }

  private get<T>(path: string, params?: HttpParams): Observable<T> {
    return this.http
      .get<ApiEnvelope<T>>(`${this.baseUrl}/${path}`, { params, context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  private post<T>(path: string, body: unknown): Observable<T> {
    const url = path ? `${this.baseUrl}/${path}` : this.baseUrl;
    return this.http.post<ApiEnvelope<T>>(url, body, { context: this.quiet() }).pipe(map((res) => res.data));
  }
}
