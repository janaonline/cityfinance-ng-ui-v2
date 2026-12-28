import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';

import { OtpAuthService } from '../../../core/auth/auth.service';
import { SendOtpResponse } from '../../../core/auth/otp.models';
import { CopRegisterResult } from '../cop-registration.models';
import { CopRegistrationService } from '../cop-registration.service';
import { COP_TEST_MH, COP_TEST_OPTIONS as OPTIONS } from '../testing/cop-test-data';
import { CopStep1Component } from './cop-step1.component';

const MOBILE_TOKEN = 'a'.repeat(48);
const EMAIL_TOKEN = 'b'.repeat(48);

const apiError = (status: number, error: object) => throwError(() => new HttpErrorResponse({ status, error }));

describe('CopStep1Component', () => {
  let fixture: ComponentFixture<CopStep1Component>;
  let component: CopStep1Component;
  let api: jasmine.SpyObj<CopRegistrationService>;
  let otpAuth: jasmine.SpyObj<OtpAuthService>;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (): string => el().textContent ?? '';

  /** Fills every field validly (contacts not yet verified). */
  function fillValid(): void {
    component.form.patchValue({
      name: 'Asha Rao',
      qualification: 'Cost Accountant',
      stateId: COP_TEST_MH,
    });
    component.form.patchValue({
      city: 'Pune',
      expertise: ['Municipal Accounts'],
      yearsOfExperience: 12,
      ulbYearsOfExperience: 4,
      mobile: '9876543210',
      email: 'Asha@Example.com',
      displayConsent: true,
      storeConsent: true,
    });
  }

  /** Sends and verifies the OTP for one contact. */
  function verify(channel: 'mobile' | 'email'): void {
    component.sendOtp(channel);
    component.otpCode[channel].setValue('1111');
    component.verifyOtp(channel);
  }

  function fillAndVerify(): void {
    fillValid();
    verify('mobile');
    verify('email');
  }

  beforeEach(async () => {
    api = jasmine.createSpyObj('CopRegistrationService', [
      'getCities',
      'checkAvailability',
      'register',
      'resendLink',
      'quiet',
    ]);
    otpAuth = jasmine.createSpyObj('OtpAuthService', ['sendOtp', 'verifyContactOtp']);
    api.getCities.and.returnValue(of(['Mumbai', 'Pune']));
    api.checkAvailability.and.returnValue(of({ mobile: { available: true }, email: { available: true } }));
    api.register.and.returnValue(
      of<CopRegisterResult>({ email: 'asha@example.com', name: 'Asha Rao', profileToken: 't' }),
    );
    otpAuth.sendOtp.and.returnValue(of({ success: true, message: 'OTP sent successfully' }));
    otpAuth.verifyContactOtp.and.callFake((purpose) =>
      of({ success: true as const, verificationToken: purpose === 'mobile-verify' ? MOBILE_TOKEN : EMAIL_TOKEN }),
    );

    await TestBed.configureTestingModule({
      imports: [CopStep1Component],
      providers: [
        provideNoopAnimations(),
        { provide: CopRegistrationService, useValue: api },
        { provide: OtpAuthService, useValue: otpAuth },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CopStep1Component);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.detectChanges();
  });

  it('shows the three sections, both years fields with no minimum, and both consents', () => {
    for (const s of ['General Information', 'Professional Background', 'Contact Details']) expect(text()).toContain(s);
    expect(text()).toContain('Total years of experience');
    expect(text()).toContain('Years of experience of working with ULBs');
    expect(text()).not.toContain('Minimum experience');
    expect(text()).toContain(OPTIONS.consent.displayText);
    expect(text()).toContain(OPTIONS.consent.storeText);
  });

  // ─── Qualification follow-ups ──────────────────────────────────────────────

  it('asks the education question and the institution for the two education qualifications', () => {
    const c = component.form.controls;
    c.qualification.setValue('Public Finance Consultant');
    fixture.detectChanges();

    expect(text()).toContain('Highest educational qualification');
    expect(el().querySelector('#cop-institution')).not.toBeNull();
    expect(c.qualificationDetail.invalid).toBeTrue();
    expect(c.institution.invalid).toBeTrue();
  });

  it('asks only the designation from a Retired Government Officer, and nothing from Other', () => {
    const c = component.form.controls;
    c.qualification.setValue('Public Finance Consultant');
    c.qualificationDetail.setValue('MBA');
    c.qualification.setValue('Retired Government Officer');
    fixture.detectChanges();

    expect(text()).toContain('Please state your highest/last held designation.');
    expect(el().querySelector('#cop-institution')).toBeNull();
    expect(c.qualificationDetail.value).toBe(''); // a different question starts empty

    c.qualification.setValue('Other');
    fixture.detectChanges();
    expect(el().querySelector('#cop-qualification-detail')).toBeNull();
    expect(c.qualificationDetail.valid).toBeTrue();
  });

  it('shows the ICAI field only for a Chartered Accountant, and then requires 6 digits', () => {
    const icai = () => el().querySelector('#cop-icai');
    expect(icai()).toBeNull();

    component.form.controls.qualification.setValue('Chartered Accountant');
    fixture.detectChanges();
    expect(icai()).not.toBeNull();
    expect(component.form.controls.icaiMembershipNo.invalid).toBeTrue();

    const input = el().querySelector<HTMLInputElement>('#cop-icai')!;
    input.value = '01a23456789';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.icaiMembershipNo.value).toBe('012345');
    expect(component.form.controls.icaiMembershipNo.valid).toBeTrue();

    component.form.controls.qualification.setValue('Cost Accountant');
    expect(component.form.controls.icaiMembershipNo.value).toBe('');
  });

  it('asks "Please specify" only while Other expertise is ticked', () => {
    const ctrl = component.form.controls.expertiseOther;
    component.toggleExpertise('Other', true);
    fixture.detectChanges();
    expect(el().querySelector('#cop-expertise-other')).not.toBeNull();
    expect(ctrl.invalid).toBeTrue();

    component.toggleExpertise('Other', false);
    fixture.detectChanges();
    expect(el().querySelector('#cop-expertise-other')).toBeNull();
    expect(ctrl.valid).toBeTrue();
  });

  // ─── State and City ────────────────────────────────────────────────────────

  it("loads the State's cities and clears the city when the State changes", () => {
    const c = component.form.controls;
    c.stateId.setValue(COP_TEST_MH);
    expect(api.getCities).toHaveBeenCalledWith(COP_TEST_MH);
    expect(component.cities()).toEqual(['Mumbai', 'Pune']);
    c.city.setValue('Pune');

    api.getCities.and.returnValue(of(['Bengaluru (Bangalore)']));
    c.stateId.setValue(OPTIONS.states[1]._id);
    expect(c.city.value).toBe('');
    expect(component.cities()).toEqual(['Bengaluru (Bangalore)']);
  });

  it('asks for a State first when the city is missing', () => {
    component.submit();
    expect(component.errorFor('city')).toBe('Select a State, then a city.');
    component.form.controls.stateId.setValue(COP_TEST_MH);
    expect(component.errorFor('city')).toBe('Select a city.');
  });

  // ─── Years ─────────────────────────────────────────────────────────────────

  it('takes only whole numbers for years of experience', () => {
    const input = el().querySelector<HTMLInputElement>('#cop-years')!;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      return component.form.controls.yearsOfExperience.value;
    };

    expect(input.type).toBe('text');
    expect(type('12')).toBe(12);
    expect(type('2.5')).toBe(2);
    expect(type('1e2')).toBe(12);
    expect(type('123')).toBe(12);
    expect(type('')).toBeNull();
    expect(type('0')).toBe(0);
  });

  it('accepts 0 years but not more years with ULBs than in total', () => {
    const c = component.form.controls;
    c.yearsOfExperience.setValue(0);
    c.ulbYearsOfExperience.setValue(0);
    component.submitted.set(true);
    expect(component.errorFor('yearsOfExperience')).toBe('');
    expect(component.errorFor('ulbYearsOfExperience')).toBe('');

    c.yearsOfExperience.setValue(3);
    c.ulbYearsOfExperience.setValue(4);
    expect(component.errorFor('ulbYearsOfExperience')).toBe('This cannot be more than your total years of experience.');
  });

  // ─── Mobile and OTP ────────────────────────────────────────────────────────

  it('turns a pasted formatted number into its 10 digits, dropping +91 or a leading 0', () => {
    const input = el().querySelector<HTMLInputElement>('#cop-mobile')!;
    const paste = (value: string) => {
      const event = new ClipboardEvent('paste', { clipboardData: new DataTransfer(), cancelable: true });
      event.clipboardData!.setData('text', value);
      input.dispatchEvent(event);
    };

    paste('+91 98765-43210');
    expect(component.form.controls.mobile.value).toBe('9876543210');
    paste('098765 43210');
    expect(component.form.controls.mobile.value).toBe('9876543210');
    expect(input.hasAttribute('maxlength')).toBeFalse();
  });

  it('sends the OTP with the contact-verify purpose, then counts down to Resend', fakeAsync(() => {
    fillValid();
    component.sendOtp('email');

    expect(otpAuth.sendOtp).toHaveBeenCalledWith('asha@example.com', 'email-verify', undefined);
    expect(component.otp.email().status).toBe('sent');
    expect(component.otp.email().resendIn).toBe(30);
    tick(31_000);
    expect(component.otp.email().resendIn).toBe(0);
    flush();
  }));

  it('ignores a late reply from an earlier send once the contact has changed and been sent again', () => {
    fillValid();
    const first = new Subject<SendOtpResponse>();
    const second = new Subject<SendOtpResponse>();
    otpAuth.sendOtp.and.returnValues(first, second);

    component.sendOtp('mobile');
    component.form.controls.mobile.setValue('9876543211');
    component.form.controls.mobile.setValue('9876543210');
    component.sendOtp('mobile');
    second.next({ success: true, message: 'OTP sent successfully' });

    first.error(new HttpErrorResponse({ status: 500, error: { message: 'boom' } }));
    expect(component.otp.mobile().status).toBe('sent');
    expect(component.errorFor('mobile')).toBe('');
  });

  it('after a pass, checks availability with the token; a taken contact is not Verified', fakeAsync(() => {
    fillValid();
    verify('mobile');
    expect(api.checkAvailability).toHaveBeenCalledWith({ mobile: '9876543210', mobileVerificationToken: MOBILE_TOKEN });
    expect(component.otp.mobile().token).toBe(MOBILE_TOKEN);

    api.checkAvailability.and.returnValue(of({ email: { available: false } }));
    verify('email');
    expect(component.otp.email().status).toBe('idle');
    expect(component.errorFor('email')).toBe('This email address is already registered on CityFinance.');
    flush();
  }));

  it('shows an error for a wrong OTP and stays unverified', fakeAsync(() => {
    fillValid();
    otpAuth.verifyContactOtp.and.returnValue(apiError(422, { message: 'Invalid or expired OTP' }));
    verify('mobile');
    expect(component.otp.mobile().status).toBe('sent');
    expect(component.otp.mobile().otpError).toBe('The OTP is not correct. Check it, or choose Resend OTP.');
    flush();
  }));

  // ─── Submit ────────────────────────────────────────────────────────────────

  it('shows an error under each wrong field, counts them and scrolls to the first one', fakeAsync(() => {
    const scrolled = spyOn(HTMLElement.prototype, 'scrollIntoView');
    component.submit();
    fixture.detectChanges();
    flush();

    const errors = el().querySelectorAll('p.cop-error');
    expect(errors.length).toBeGreaterThan(5);
    expect(errors[0].textContent).toContain('Enter your full name.');
    expect(component.attention()).toMatch(/^\d+ answers need attention\. Each one is marked in red\.$/);
    expect(scrolled).toHaveBeenCalled();
    expect(api.register).not.toHaveBeenCalled();
  }));

  it('needs both consents', fakeAsync(() => {
    fillAndVerify();
    component.form.patchValue({ displayConsent: false, storeConsent: false });
    component.submit();
    flush();
    expect(api.register).not.toHaveBeenCalled();
    expect(component.errorFor('displayConsent')).toContain('Agree to show your contact details');
    expect(component.errorFor('storeConsent')).toBe('Agree to this so that we can save your registration.');
  }));

  it('blocks submit until both contacts are verified', fakeAsync(() => {
    fillValid();
    verify('mobile');
    component.submit();
    flush();
    expect(api.register).not.toHaveBeenCalled();
    expect(component.errorFor('email')).toBe('Verify your email address with the OTP.');
  }));

  it('submits the Step 1 answers with both consents and tokens, then reports REGISTERED', fakeAsync(() => {
    const registered = jasmine.createSpy('registered');
    component.registered.subscribe(registered);
    fillAndVerify();

    component.submit();
    flush();

    const payload = api.register.calls.mostRecent().args[0];
    expect(payload).toEqual(
      jasmine.objectContaining({
        name: 'Asha Rao',
        qualification: 'Cost Accountant',
        stateId: COP_TEST_MH,
        city: 'Pune',
        yearsOfExperience: 12,
        ulbYearsOfExperience: 4,
        mobile: '9876543210',
        email: 'asha@example.com',
        displayConsent: true,
        storeConsent: true,
        consentVersion: OPTIONS.consent.version,
        mobileVerificationToken: MOBILE_TOKEN,
        emailVerificationToken: EMAIL_TOKEN,
      }),
    );
    expect(payload.icaiMembershipNo).toBeUndefined();
    expect(payload.qualificationDetail).toBeUndefined();
    expect(payload.expertiseOther).toBeUndefined();
    expect(registered).toHaveBeenCalledWith(jasmine.objectContaining({ profileToken: 't' }));
  }));

  it('has no experience check: 0 years is sent and Step 1 goes on to Step 2', fakeAsync(() => {
    const registered = jasmine.createSpy('registered');
    component.registered.subscribe(registered);
    fillAndVerify();
    component.form.patchValue({ yearsOfExperience: 0, ulbYearsOfExperience: 0 });

    component.submit();
    flush();

    expect(api.register).toHaveBeenCalledWith(
      jasmine.objectContaining({ yearsOfExperience: 0, ulbYearsOfExperience: 0 }),
    );
    expect(registered).toHaveBeenCalledWith(jasmine.objectContaining({ profileToken: 't' }));
  }));

  it('offers "Email me the link again" to someone who never did Step 2, using the same OTP passes', fakeAsync(() => {
    api.register.and.returnValue(apiError(409, { code: 'COP_PROFILE_INCOMPLETE', message: 'x' }));
    api.resendLink.and.returnValue(of({ email: 'asha@example.com' }));
    fillAndVerify();

    component.submit();
    fixture.detectChanges();
    flush();
    expect(text()).toContain('Email me the link again');

    component.resendLink();
    fixture.detectChanges();
    expect(api.resendLink).toHaveBeenCalledWith({
      mobile: '9876543210',
      email: 'asha@example.com',
      mobileVerificationToken: MOBILE_TOKEN,
      emailVerificationToken: EMAIL_TOKEN,
    });
    expect(text()).toContain('We have emailed a new link to asha@example.com.');
  }));

  it('shows the wait message when the link was emailed a moment ago', fakeAsync(() => {
    api.register.and.returnValue(apiError(409, { code: 'COP_PROFILE_INCOMPLETE' }));
    api.resendLink.and.returnValue(apiError(429, { code: 'COP_RESEND_COOLDOWN', message: 'Wait a minute.' }));
    fillAndVerify();
    component.submit();
    flush();

    component.resendLink();
    expect(component.resendError()).toBe('Wait a minute.');
  }));

  it('shows a field the API refused (a city outside the State) under that field', fakeAsync(() => {
    api.register.and.returnValue(
      apiError(400, { code: 'COP_INVALID_CITY', message: 'Select a city.', data: { fields: ['city'] } }),
    );
    fillAndVerify();
    component.submit();
    flush();
    expect(component.errorFor('city')).toBe('Select a city.');
  }));

  it('when the consent wording changed, unticks both consents and asks for the new wording', fakeAsync(() => {
    const changed = jasmine.createSpy('consentChanged');
    component.consentChanged.subscribe(changed);
    api.register.and.returnValue(
      apiError(400, { code: 'COP_CONSENT_CHANGED', message: 'The consent wording has changed.' }),
    );
    fillAndVerify();

    component.submit();
    flush();

    expect(component.form.controls.displayConsent.value).toBeFalse();
    expect(component.form.controls.storeConsent.value).toBeFalse();
    expect(component.errorFor('displayConsent')).toContain('consent wording has changed');
    expect(changed).toHaveBeenCalled();
    expect(component.otp.mobile().status).toBe('verified'); // nothing else is lost
  }));

  it('empties both consents again when the new wording arrives, even if ticked while the old one showed', () => {
    fillValid();
    expect(component.form.controls.displayConsent.value).toBeTrue();

    fixture.componentRef.setInput('options', { ...OPTIONS, consent: { ...OPTIONS.consent, version: 'v-next' } });
    fixture.detectChanges();

    expect(component.form.controls.displayConsent.value).toBeFalse();
    expect(component.form.controls.storeConsent.value).toBeFalse();
    expect(component.errorFor('displayConsent')).toContain('consent wording has changed');
  });

  it('Enter does not send another OTP while one is being sent, or during the resend wait', fakeAsync(() => {
    fillValid();
    const pending = new Subject<SendOtpResponse>();
    otpAuth.sendOtp.and.returnValue(pending);
    fixture.detectChanges();
    const mobile = el().querySelector<HTMLInputElement>('#cop-mobile')!;
    const enter = () => mobile.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));

    enter();
    expect(component.otp.mobile().status).toBe('sending');
    enter();
    component.sendOtp('mobile');
    expect(otpAuth.sendOtp).toHaveBeenCalledTimes(1);

    pending.next({ success: true, message: 'OTP sent successfully' });
    expect(component.otp.mobile().resendIn).toBe(30);
    enter();
    component.sendOtp('mobile');
    expect(otpAuth.sendOtp).toHaveBeenCalledTimes(1);

    tick(31_000);
    component.sendOtp('mobile'); // "Resend OTP" once the wait is over
    expect(otpAuth.sendOtp).toHaveBeenCalledTimes(2);
    flush();
  }));

  it('an error the API gave for any answer goes away when that answer changes', fakeAsync(() => {
    api.register.and.returnValue(
      apiError(400, {
        code: 'COP_INVALID_FIELDS',
        message: 'Check your answers.',
        data: {
          fields: ['name', 'expertiseOther', 'qualificationDetail'],
          errors: { name: 'Name refused.', expertiseOther: 'Other refused.', qualificationDetail: 'Detail refused.' },
        },
      }),
    );
    fillAndVerify();
    component.form.patchValue({ qualification: 'Retired Government Officer', qualificationDetail: 'Joint Secretary' });
    component.toggleExpertise(OPTIONS.otherArea, true);
    component.form.controls.expertiseOther.setValue('Valuation');
    component.submit();
    flush();
    expect(component.errorFor('name')).toBe('Name refused.');
    expect(component.errorFor('expertiseOther')).toBe('Other refused.');
    expect(component.errorFor('qualificationDetail')).toBe('Detail refused.');

    // Corrected: the old message goes, so the person can submit again.
    component.form.controls.name.setValue('Asha R Rao');
    expect(component.errorFor('name')).toBe('');
    // No longer applies: the question is gone, and so is its error.
    component.toggleExpertise(OPTIONS.otherArea, false);
    expect(component.errorFor('expertiseOther')).toBe('');
    component.form.controls.qualification.setValue('Cost Accountant');
    expect(component.errorFor('qualificationDetail')).toBe('');

    api.register.and.returnValue(of({ email: 'asha@example.com', name: 'Asha Rao', profileToken: 't' }));
    component.submit();
    flush();
    expect(api.register).toHaveBeenCalledTimes(2);
  }));
});
