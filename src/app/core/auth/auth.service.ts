import { HttpClient, HttpContext, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { EMPTY, Observable, catchError, finalize, map, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthService as LegacyAuthService } from '../services/auth.service';
import { SUPPRESS_ERROR_TOAST } from '../security/custom-http.interceptor';
import {
  AuthUser,
  ContactVerifyPurpose,
  ContactVerifyResponse,
  ForgotPasswordOtpResult,
  OtpPurpose,
  ResetPasswordPayload,
  ResetPasswordResponse,
  SendOtpResponse,
  VerifyOtpResponse,
} from './otp.models';

const TOKEN_KEY = 'cf_access_token';

@Injectable({ providedIn: 'root' })
export class OtpAuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly legacyAuth = inject(LegacyAuthService);

  private readonly accessToken = signal<string | null>(localStorage.getItem(TOKEN_KEY));
  private readonly currentUser = signal<AuthUser | null>(null);

  readonly isLoggedIn = computed(() => !!this.accessToken());
  readonly user = this.currentUser.asReadonly();

  sendOtp(identifier: string, purpose: OtpPurpose = 'login', context?: HttpContext): Observable<SendOtpResponse> {
    return this.http.post<SendOtpResponse>(
      `${environment.api.url2}auth/sendOtp`,
      { identifier, purpose },
      { withCredentials: true, ...(context ? { context } : {}) },
    );
  }

  /**
   * Forgot-password OTP send. Returns both masked contacts so the component can pick the right
   * one based on role (ULB → maskedMobile, STATE/MoHUA → maskedEmail). For fake accounts both
   * fields are undefined — the component falls back to masking the entered identifier on the
   * frontend. Either way the UI message is identical, preventing account enumeration.
   *
   * Suppresses the global error snackbar — the forgot-password component already renders every
   * error inline and would otherwise show it twice.
   */
  sendForgotPasswordOtp(identifier: string): Observable<ForgotPasswordOtpResult> {
    return this.sendOtp(identifier, 'forgot-password', new HttpContext().set(SUPPRESS_ERROR_TOAST, true)).pipe(
      map((res) => ({ maskedMobile: res.mobile, maskedEmail: res.email })),
    );
  }

  /**
   * Verifies a `mobile-verify` / `email-verify` OTP. Issues no login tokens and stores nothing here: it
   * returns a one-time `verificationToken` that the form needing the check (e.g. CoP registration) keeps
   * and sends with its submit.
   */
  verifyContactOtp(
    purpose: ContactVerifyPurpose,
    identifier: string,
    otp: string,
    context?: HttpContext,
  ): Observable<ContactVerifyResponse> {
    const path = purpose === 'mobile-verify' ? 'auth/verifyMobileOtp' : 'auth/verifyEmailOtp';
    return this.http.post<ContactVerifyResponse>(
      `${environment.api.url2}${path}`,
      { identifier, otp },
      { withCredentials: true, ...(context ? { context } : {}) },
    );
  }

  /** Suppresses the global error snackbar — see sendForgotPasswordOtp above. */
  resetPassword(payload: ResetPasswordPayload): Observable<ResetPasswordResponse> {
    return this.http.post<ResetPasswordResponse>(`${environment.api.url2}auth/forgot-password/reset`, payload, {
      withCredentials: true,
      context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true),
    });
  }

  verifyOtp(identifier: string, otp: string, requestId?: string): Observable<VerifyOtpResponse> {
    const body = requestId ? { identifier, otp, requestId } : { identifier, otp };

    return this.http
      .post<VerifyOtpResponse>(`${environment.api.url2}auth/verifyOtp`, body, { withCredentials: true })
      .pipe(
        tap((res) => {
          localStorage.setItem(TOKEN_KEY, res.token);
          this.accessToken.set(res.token);
          this.currentUser.set(res.user);
          // Bridge into legacy auth service so the existing interceptor
          // and session-restore flow both recognise the token.
          this.legacyAuth.storeTokens(res);
        }),
      );
  }

  logout(): Observable<void> {
    const token = this.accessToken();
    let headers = new HttpHeaders();
    if (token) {
      headers = headers.set('Authorization', `Bearer ${token}`);
    }

    return this.http
      .post<void>(
        `${environment.api.url2}auth/logout`,
        {},
        {
          withCredentials: true,
          headers,
        },
      )
      .pipe(
        // Always clear state whether the server responds or not
        catchError(() => EMPTY),
        finalize(() => {
          const loginType = localStorage.getItem('loginType');
          localStorage.removeItem(TOKEN_KEY);
          this.accessToken.set(null);
          this.currentUser.set(null);
          this.legacyAuth.clearLocalStorage();
          if (loginType) {
            void this.router.navigate(['/auth/login'], { queryParams: { type: loginType } });
          } else {
            void this.router.navigate(['/auth/login']);
          }
        }),
      );
  }

  getToken(): string | null {
    return this.accessToken();
  }
}
