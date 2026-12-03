import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { SUPPRESS_ERROR_TOAST } from '../../core/security/custom-http.interceptor';
import {
  CopAvailability,
  CopAvailabilityRequest,
  CopOptions,
  CopRegistrationPayload,
  CopRegistrationResult,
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
    return this.http
      .get<ApiEnvelope<CopOptions>>(`${this.baseUrl}/options`, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  checkAvailability(body: CopAvailabilityRequest): Observable<CopAvailability> {
    return this.http
      .post<ApiEnvelope<CopAvailability>>(`${this.baseUrl}/check-availability`, body, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  register(payload: CopRegistrationPayload): Observable<CopRegistrationResult> {
    return this.http
      .post<ApiEnvelope<CopRegistrationResult>>(this.baseUrl, payload, { context: this.quiet() })
      .pipe(map((res) => res.data));
  }

  quiet(): HttpContext {
    return new HttpContext().set(SUPPRESS_ERROR_TOAST, true);
  }
}
