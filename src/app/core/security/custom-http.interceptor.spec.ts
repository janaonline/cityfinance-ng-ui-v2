import { HttpClient, HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router } from '@angular/router';

import { AuthService } from '../services/auth.service';
import { KEEP_SESSION_ON_FORBIDDEN, customHttpInterceptor } from './custom-http.interceptor';

describe('customHttpInterceptor on a 403', () => {
  let router: jasmine.SpyObj<Router>;
  let auth: jasmine.SpyObj<AuthService>;

  const forbid = (context?: HttpContext): number | undefined => {
    let status: number | undefined;
    TestBed.inject(HttpClient)
      .get('/api/x', { context })
      .subscribe({ error: (err) => (status = err.status) });
    TestBed.inject(HttpTestingController).expectOne('/api/x').flush({}, { status: 403, statusText: 'Forbidden' });
    return status;
  };

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate'], { url: '/x' });
    auth = jasmine.createSpyObj('AuthService', {
      isApiRequest: true,
      isAuthRequest: false,
      isLoginRequest: false,
      getAccessToken: '',
      shouldAttachAccessToken: false,
      shouldSendCredentials: false,
      clearLocalStorage: undefined,
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([customHttpInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
        { provide: Router, useValue: router },
        { provide: MatSnackBar, useValue: { open: () => undefined } },
      ],
    });
  });

  it('logs the user out', () => {
    expect(forbid()).toBe(403);
    expect(auth.clearLocalStorage).toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalled();
  });

  it('keeps the session when the request asks for it, and still passes the error on', () => {
    expect(forbid(new HttpContext().set(KEEP_SESSION_ON_FORBIDDEN, true))).toBe(403);
    expect(auth.clearLocalStorage).not.toHaveBeenCalled();
    expect(router.navigate).not.toHaveBeenCalled();
  });
});
