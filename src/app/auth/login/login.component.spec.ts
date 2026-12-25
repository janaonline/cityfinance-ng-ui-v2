import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { USER_TYPE } from '../../core/models/user/userType';
import { AuthService } from '../../core/services/auth.service';
import { RecaptchaService } from '../../core/services/recaptcha.service';
import { XvifcModuleService } from '../../features/xvi-fc-module/xvi-fc-module.service';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let component: LoginComponent;
  let fixture: ComponentFixture<LoginComponent>;
  let authSpy: jasmine.SpyObj<AuthService>;
  let recaptchaSpy: jasmine.SpyObj<RecaptchaService>;
  let routerSpy: jasmine.SpyObj<Router>;
  let xvifcSpy: jasmine.SpyObj<XvifcModuleService>;

  beforeEach(async () => {
    authSpy = jasmine.createSpyObj<AuthService>('AuthService', [
      'extractUser',
      'getCurrentUserSnapshot',
      'login',
      'otpSignIn',
      'otpVerify',
    ]);
    recaptchaSpy = jasmine.createSpyObj<RecaptchaService>('RecaptchaService', [
      'execute',
      'loadScript',
      'showBadge',
      'hideBadge',
      'reset',
      'teardown',
    ]);
    routerSpy = jasmine.createSpyObj<Router>('Router', ['navigate', 'navigateByUrl']);
    xvifcSpy = jasmine.createSpyObj<XvifcModuleService>('XvifcModuleService', ['clearResolvedContext']);

    routerSpy.navigate.and.resolveTo(true);
    routerSpy.navigateByUrl.and.resolveTo(true);
    authSpy.getCurrentUserSnapshot.and.returnValue(null);
    recaptchaSpy.execute.and.returnValue(of(''));

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, LoginComponent],
      providers: [
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        provideNoopAnimations(),
        { provide: AuthService, useValue: authSpy },
        { provide: RecaptchaService, useValue: recaptchaSpy },
        { provide: Router, useValue: routerSpy },
        { provide: XvifcModuleService, useValue: xvifcSpy },
        {
          provide: ActivatedRoute,
          useValue: { queryParams: of({ type: '16thFC' }), paramMap: of({ get: (_: string) => null }) },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(LoginComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    sessionStorage.removeItem('postLoginNavigationV2');
  });

  it('should create and initialize the 16th FC login context', () => {
    expect(component).toBeTruthy();
    expect(component['typeKey']()).toBe('16thFC');
    expect(xvifcSpy.clearResolvedContext).toHaveBeenCalledTimes(1);
  });

  it('should keep the generic (null) login type for unsupported query params', async () => {
    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, LoginComponent],
      providers: [
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        provideNoopAnimations(),
        { provide: AuthService, useValue: authSpy },
        { provide: RecaptchaService, useValue: recaptchaSpy },
        { provide: Router, useValue: routerSpy },
        { provide: XvifcModuleService, useValue: xvifcSpy },
        {
          provide: ActivatedRoute,
          useValue: { queryParams: of({ type: 'unsupported' }), paramMap: of({ get: (_: string) => null }) },
        },
      ],
    }).compileComponents();

    const localFixture = TestBed.createComponent(LoginComponent);
    localFixture.detectChanges();

    expect(localFixture.componentInstance['typeKey']()).toBeNull();
  });

  it('should switch the identifier field to census code for ULB and email for other roles', () => {
    const form = component['loginForm'];

    form.controls.role.setValue('ULB');
    component['onRoleChange']();
    expect(component['identifierLabel']()).toBe('Census code');
    form.controls.identifier.setValue('ulb@example.com');
    expect(form.controls.identifier.valid).toBeFalse();

    form.controls.role.setValue('STATE');
    component['onRoleChange']();
    expect(component['identifierLabel']()).toBe('Email address');
    expect(form.controls.identifier.value).toBe('');
    form.controls.identifier.setValue('state@example.gov.in');
    expect(form.controls.identifier.valid).toBeTrue();
  });

  it('should list the prototype roles, with General not selectable yet', () => {
    const roles = component['roleOptions'];
    expect(roles.map((r) => r.label)).toEqual([
      'ULB',
      'State',
      'MoHUA',
      'DoE',
      'Institutional',
      'General (coming soon)',
    ]);
    expect(roles.filter((r) => r.disabled).map((r) => r.label)).toEqual(['General (coming soon)']);
  });

  it('should show the hero modules as plain boxes, with Live and Coming soon badges', () => {
    const el = fixture.nativeElement as HTMLElement;
    const boxes = el.querySelectorAll('.lv3-mod');
    expect(boxes.length).toBe(6);
    expect(el.querySelectorAll('.lv3-mods button, .lv3-mods a').length).toBe(0);
    expect(el.querySelectorAll('.lv3-mod__status--live').length).toBe(3);
  });

  it('should run the ticker with the Data Hub states, and link CoP to its registration page', () => {
    const el = fixture.nativeElement as HTMLElement;
    const firstCopy = el.querySelector('.lv3-ticker__item:not([aria-hidden])')!;
    expect(firstCopy.textContent).toContain('Andhra Pradesh, Kerala, Odisha and Telangana.');
    expect(el.querySelectorAll('.lv3-ticker__item[aria-hidden="true"]').length).toBe(2);
    expect(el.querySelector('.lv3-ticker button')).toBeNull();

    const copLinks = Array.from(el.querySelectorAll<HTMLAnchorElement>('a')).filter((a) =>
      /Community of Practitioners/.test(a.textContent ?? ''),
    );
    expect(copLinks.length).toBeGreaterThan(0);
    copLinks.forEach((a) => expect(a.getAttribute('href')).toBe('cop-registration'));
  });

  it('should render the six FAQs and the sign-in card', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.lv3-faq__item').length).toBe(6);
    expect(el.querySelector('.lv3-card__title')?.textContent).toContain('Sign in');
    expect(el.querySelector('.lv3-card__note')?.textContent).toContain('Register for the Community of Practitioners');
  });

  it('should toggle password visibility', () => {
    expect(component['isPasswordVisible']).toBeFalse();
    component['togglePasswordVisibility']();
    expect(component['isPasswordVisible']).toBeTrue();
  });

  it('should show validation errors only after controls are touched or submitted', () => {
    expect(component['hasControlError']('identifier', 'required')).toBeFalse();

    component['loginForm'].controls.identifier.markAsTouched();

    expect(component['hasControlError']('identifier', 'required')).toBeTrue();
  });

  it('should not submit password login when the form is invalid', () => {
    component['onSubmit']();

    expect(authSpy.login).not.toHaveBeenCalled();
    expect(component['loginForm'].touched).toBeTrue();
  });

  it('should submit password login with trimmed identifier, selected role, and current login type', fakeAsync(() => {
    authSpy.login.and.returnValue(of({ user: { role: USER_TYPE.ULB } }));
    authSpy.extractUser.and.returnValue({ role: USER_TYPE.ULB } as any);
    component['loginForm'].setValue({
      role: 'ULB',
      identifier: '  ulb@example.com  ',
      password: 'secret1',
    });

    component['onSubmit']();
    tick();

    expect(authSpy.login).toHaveBeenCalledWith({
      identifier: 'ulb@example.com',
      password: 'secret1',
      role: 'ULB',
      type: '16thFC',
      recaptchaToken: '',
    });
    // Login always lands on the unified home page by default (TS-1262) — the home page's own
    // cards, not login, decide where to go for XVI-FC/XV-FC/etc.
    expect(routerSpy.navigate).toHaveBeenCalledWith(['/'], { replaceUrl: true });
  }));

  it('should honor stored post-login navigation before the default home redirect', fakeAsync(() => {
    component['typeKey'].set('XVIFC');
    sessionStorage.setItem('postLoginNavigationV2', '/saved/path');
    authSpy.login.and.returnValue(of({ user: { role: USER_TYPE.ULB } }));
    authSpy.extractUser.and.returnValue({ role: USER_TYPE.ULB } as any);
    component['loginForm'].setValue({
      role: 'ULB',
      identifier: '123456',
      password: 'secret1',
    });

    component['onSubmit']();
    tick();

    expect(routerSpy.navigateByUrl).toHaveBeenCalledWith('/saved/path', { replaceUrl: true });
    expect(sessionStorage.getItem('postLoginNavigationV2')).toBeNull();
  }));

  it('should show an API error when password login fails', fakeAsync(() => {
    authSpy.login.and.returnValue(throwError(() => ({ error: { message: 'Bad credentials' } })));
    component['loginForm'].setValue({
      role: 'ULB',
      identifier: '123456',
      password: 'secret1',
    });

    component['onSubmit']();
    tick();

    expect(component['errorMessage']()).toBe('Bad credentials');
    expect(component['isSubmitting']()).toBeFalse();
  }));

  it('should redirect to the not-eligible page instead of showing an inline error for Cantonment Board ULBs', fakeAsync(() => {
    authSpy.login.and.returnValue(
      throwError(() => ({ error: { message: 'Cantonment boards are not eligible for XVIFC' } })),
    );
    component['loginForm'].setValue({
      role: 'ULB',
      identifier: '123456',
      password: 'secret1',
    });

    component['onSubmit']();
    tick();

    expect(routerSpy.navigate).toHaveBeenCalledWith(['/xvifc-not-eligible']);
    expect(component['errorMessage']()).toBe('');
    expect(component['isSubmitting']()).toBeFalse();
  }));

  it('should navigate to forgot password with the current type', () => {
    component['onForgotPassword'](new Event('click'));

    expect(routerSpy.navigate).toHaveBeenCalledWith(['/auth/reset-password', '16thFC']);
  });
});
