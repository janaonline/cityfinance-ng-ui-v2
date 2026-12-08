import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';

import { OtpAuthService } from '../../core/auth/auth.service';
import { SendOtpResponse } from '../../core/auth/otp.models';
import { CopRegistrationComponent } from './cop-registration.component';
import { CopOptions } from './cop-registration.models';
import { CopRegistrationService } from './cop-registration.service';

const OPTIONS: CopOptions = {
  qualifications: ['Chartered Accountant', 'Cost Accountant', 'Consultant', 'Academic or researcher', 'Other'],
  expertise: ['Municipal accounts', 'Audit'],
  states: [{ _id: '64b7f0c2a1b2c3d4e5f60718', name: 'Delhi', code: 'DL', isUT: true }],
  consent: { version: 'v1', text: 'I agree that signed-in users can see my contacts.' },
};
const MOBILE_TOKEN = 'a'.repeat(48);
const EMAIL_TOKEN = 'b'.repeat(48);

describe('CopRegistrationComponent', () => {
  let fixture: ComponentFixture<CopRegistrationComponent>;
  let component: CopRegistrationComponent;
  let api: jasmine.SpyObj<CopRegistrationService>;
  let otpAuth: jasmine.SpyObj<OtpAuthService>;

  const text = (): string => (fixture.nativeElement as HTMLElement).textContent ?? '';

  /** Fills every field validly (contacts not yet verified). */
  function fillValid(): void {
    component.form.patchValue({
      name: 'Asha Rao',
      qualification: 'Consultant',
      stateId: OPTIONS.states[0]._id,
      city: 'Pune',
      expertise: ['Audit'],
      yearsOfExperience: 12,
      ulbsWorkedWith: 'Pune MC',
      workDescription: 'x'.repeat(60),
      mobile: '9876543210',
      email: 'Asha@Example.com',
      consent: true,
    });
  }

  /** Sends and verifies the OTP for one contact. */
  function verify(channel: 'mobile' | 'email'): void {
    component.sendOtp(channel);
    component.otpCode[channel].setValue('1111');
    component.verifyOtp(channel);
  }

  beforeEach(async () => {
    api = jasmine.createSpyObj('CopRegistrationService', ['getOptions', 'checkAvailability', 'register', 'quiet']);
    otpAuth = jasmine.createSpyObj('OtpAuthService', ['sendOtp', 'verifyContactOtp']);
    api.getOptions.and.returnValue(of(OPTIONS));
    api.checkAvailability.and.returnValue(of({ mobile: { available: true }, email: { available: true } }));
    api.register.and.returnValue(
      of({ message: 'Registration received', status: 'PENDING', email: 'asha@example.com' }),
    );
    otpAuth.sendOtp.and.returnValue(of({ success: true, message: 'OTP sent successfully' }));
    otpAuth.verifyContactOtp.and.callFake((purpose) =>
      of({ success: true as const, verificationToken: purpose === 'mobile-verify' ? MOBILE_TOKEN : EMAIL_TOKEN }),
    );

    await TestBed.configureTestingModule({
      imports: [CopRegistrationComponent],
      providers: [
        provideNoopAnimations(),
        { provide: CopRegistrationService, useValue: api },
        { provide: OtpAuthService, useValue: otpAuth },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(CopRegistrationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('loads the options and shows the consent text from the API', () => {
    expect(text()).toContain('Your details');
    expect(text()).toContain(OPTIONS.consent.text);
  });

  it('keeps the mobile number to 10 digits as it is typed', () => {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cop-mobile')!;

    input.value = '898888888888';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.mobile.value).toBe('8988888888');
    // No native maxlength, which would clip formatted text before the spaces are removed.
    expect(input.hasAttribute('maxlength')).toBeFalse();
  });

  it('turns a pasted formatted number into its 10 digits, dropping +91 or a leading 0', () => {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cop-mobile')!;
    const paste = (text: string) => {
      const event = new ClipboardEvent('paste', { clipboardData: new DataTransfer(), cancelable: true });
      event.clipboardData!.setData('text', text);
      input.dispatchEvent(event);
      return event;
    };

    expect(paste('98765 43210').defaultPrevented).toBeTrue();
    expect(component.form.controls.mobile.value).toBe('9876543210');
    paste('+91 98765-43210');
    expect(component.form.controls.mobile.value).toBe('9876543210');
    paste('098765 43210');
    expect(component.form.controls.mobile.value).toBe('9876543210');
  });

  it('ignores Verify while a check is running or after the contact is verified', fakeAsync(() => {
    fillValid();
    verify('mobile');
    expect(component.otp.mobile().status).toBe('verified');
    otpAuth.verifyContactOtp.calls.reset();

    component.verifyOtp('mobile'); // e.g. Enter pressed again
    expect(otpAuth.verifyContactOtp).not.toHaveBeenCalled();
    expect(component.otp.mobile().status).toBe('verified');
    flush();
  }));

  it('ignores a late reply from an earlier send once the contact has changed and been sent again', () => {
    fillValid();
    const first = new Subject<SendOtpResponse>();
    const second = new Subject<SendOtpResponse>();
    otpAuth.sendOtp.and.returnValues(first, second);

    component.sendOtp('mobile'); // send for A
    component.form.controls.mobile.setValue('9876543211'); // change to B …
    component.form.controls.mobile.setValue('9876543210'); // … and back to A
    component.sendOtp('mobile'); // send again for A
    second.next({ success: true, message: 'OTP sent successfully' });
    expect(component.otp.mobile().status).toBe('sent');

    // The first send now fails late: it must not wipe the OTP that was just sent.
    first.error(new HttpErrorResponse({ status: 500, error: { message: 'boom' } }));
    expect(component.otp.mobile().status).toBe('sent');
    expect(component.errorFor('mobile')).toBe('');
  });

  it('takes only whole numbers for years of experience', () => {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cop-years')!;
    const type = (value: string) => {
      input.value = value;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      return component.form.controls.yearsOfExperience.value;
    };

    expect(input.type).toBe('text');
    expect(type('12')).toBe(12);
    expect(type('12.')).toBe(12); // the decimal point is dropped as it is typed
    expect(input.value).toBe('12');
    expect(type('2.5')).toBe(2); // a pasted decimal keeps its whole part
    expect(type('1,5')).toBe(1);
    expect(type('1e2')).toBe(12);
    expect(type('-5')).toBe(5);
    expect(type('123')).toBe(12);
    expect(type('')).toBeNull();
    expect(type('0')).toBe(0);
  });

  it('shows every required-field asterisk in red', () => {
    fixture.detectChanges();
    const markers = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>(
      '.mat-mdc-form-field-required-marker, .cop-req',
    );

    expect(markers.length).toBeGreaterThan(5);
    markers.forEach((m) => expect(getComputedStyle(m).color).toBe('rgb(198, 40, 40)'));
  });

  it('keeps the ICAI number to 6 digits', () => {
    component.form.controls.qualification.setValue('Chartered Accountant');
    fixture.detectChanges();
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cop-icai')!;

    input.value = '01a23456789';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.icaiMembershipNo.value).toBe('012345');
  });

  it('shows the ICAI field only for a Chartered Accountant, and then requires 6 digits', () => {
    const icai = () => (fixture.nativeElement as HTMLElement).querySelector('#cop-icai');
    expect(icai()).toBeNull();

    component.form.controls.qualification.setValue('Chartered Accountant');
    fixture.detectChanges();
    expect(icai()).not.toBeNull();
    expect(component.form.controls.icaiMembershipNo.invalid).toBeTrue();

    component.form.controls.icaiMembershipNo.setValue('012345');
    expect(component.form.controls.icaiMembershipNo.valid).toBeTrue();

    component.form.controls.qualification.setValue('Consultant');
    expect(component.form.controls.icaiMembershipNo.value).toBe('');
    expect(component.form.controls.icaiMembershipNo.valid).toBeTrue();
  });

  it('blocks submit until both the mobile number and the email are verified', fakeAsync(() => {
    fillValid();
    verify('mobile');
    component.submit();
    flush();

    expect(api.register).not.toHaveBeenCalled();
    expect(component.errorFor('email')).toBe('Verify your email address with the OTP.');
    expect(component.errorFor('mobile')).toBe('');
  }));

  it('removes the Verified state when a verified contact changes', fakeAsync(() => {
    fillValid();
    verify('mobile');
    expect(component.otp.mobile().status).toBe('verified');

    component.form.controls.mobile.setValue('9876543211');
    expect(component.otp.mobile().status).toBe('idle');
    flush();
  }));

  it('sends the OTP with the contact-verify purpose, without asking whether the contact is registered', fakeAsync(() => {
    fillValid();
    component.sendOtp('email');

    expect(api.checkAvailability).not.toHaveBeenCalled();
    expect(otpAuth.sendOtp).toHaveBeenCalledWith('asha@example.com', 'email-verify', undefined);
    expect(component.otp.email().status).toBe('sent');
    expect(component.otp.email().resendIn).toBe(30);
    tick(31_000);
    expect(component.otp.email().resendIn).toBe(0);
    flush();
  }));

  it('after a pass, checks availability with the verification token and keeps the token', fakeAsync(() => {
    fillValid();
    verify('mobile');

    expect(api.checkAvailability).toHaveBeenCalledWith({
      mobile: '9876543210',
      mobileVerificationToken: MOBILE_TOKEN,
    });
    expect(component.otp.mobile().status).toBe('verified');
    expect(component.otp.mobile().token).toBe(MOBILE_TOKEN);
    flush();
  }));

  it('does not mark a contact Verified when it is already registered', fakeAsync(() => {
    fillValid();
    api.checkAvailability.and.returnValue(of({ mobile: { available: false } }));

    verify('mobile');

    expect(component.otp.mobile().status).toBe('idle');
    expect(component.otp.mobile().token).toBe('');
    expect(component.errorFor('mobile')).toBe('This mobile number is already registered on CityFinance.');
    flush();
  }));

  it('asks for "Please specify" only when the qualification is Other', () => {
    const other = () => (fixture.nativeElement as HTMLElement).querySelector('#cop-qualification-other');
    const ctrl = component.form.controls.qualificationOther;

    component.form.controls.qualification.setValue('Other');
    fixture.detectChanges();
    expect(other()).not.toBeNull();
    expect(ctrl.invalid).toBeTrue();
    ctrl.setValue('Tax advisor');
    expect(ctrl.valid).toBeTrue();

    component.form.controls.qualification.setValue('Consultant');
    fixture.detectChanges();
    expect(other()).toBeNull();
    expect(ctrl.value).toBe('');
    expect(ctrl.valid).toBeTrue();
  });

  it('shows an error for a wrong OTP and stays unverified', fakeAsync(() => {
    fillValid();
    otpAuth.verifyContactOtp.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 422, error: { message: 'Invalid or expired OTP' } })),
    );

    verify('mobile');

    expect(component.otp.mobile().status).toBe('sent');
    expect(component.otp.mobile().otpError).toBe('The OTP is not correct. Check it, or choose Resend OTP.');
    flush();
  }));

  it('blocks submit without consent', fakeAsync(() => {
    fillValid();
    component.form.controls.consent.setValue(false);
    verify('mobile');
    verify('email');

    component.submit();
    flush();

    expect(api.register).not.toHaveBeenCalled();
    expect(component.errorFor('consent')).toContain('Agree to show your contact details');
  }));

  it('shows an error under each wrong field and scrolls to the first one', fakeAsync(() => {
    const scrolled = spyOn(HTMLElement.prototype, 'scrollIntoView');
    component.submit();
    fixture.detectChanges();
    flush();

    const errors = (fixture.nativeElement as HTMLElement).querySelectorAll('.cop-error');
    expect(errors.length).toBeGreaterThan(5);
    expect(errors[0].textContent).toContain('Enter your full name.');
    expect(scrolled).toHaveBeenCalled();
  }));

  it('submits once both contacts are verified and shows "Registration received"', fakeAsync(() => {
    fillValid();
    verify('mobile');
    verify('email');

    component.submit();
    fixture.detectChanges();
    flush();

    expect(api.register).toHaveBeenCalledWith(
      jasmine.objectContaining({
        name: 'Asha Rao',
        qualification: 'Consultant',
        mobile: '9876543210',
        email: 'asha@example.com',
        consent: true,
        consentVersion: OPTIONS.consent.version,
        mobileVerificationToken: MOBILE_TOKEN,
        emailVerificationToken: EMAIL_TOKEN,
      }),
    );
    expect(api.register.calls.mostRecent().args[0].icaiMembershipNo).toBeUndefined();
    expect(api.register.calls.mostRecent().args[0].qualificationOther).toBeUndefined();
    expect(text()).toContain('Registration received');
    expect(text()).toContain('asha@example.com');
  }));

  it('when the consent wording changed, unticks consent, shows why and loads the new wording', fakeAsync(() => {
    fillValid();
    verify('mobile');
    verify('email');
    api.register.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: {
              code: 'COP_CONSENT_CHANGED',
              message: 'The consent wording has changed. Reload the page, read it and agree again.',
              data: { fields: ['consent'] },
            },
          }),
      ),
    );
    api.getOptions.and.returnValue(of({ ...OPTIONS, consent: { version: 'v2', text: 'New wording.' } }));

    component.submit();
    fixture.detectChanges();
    flush();

    expect(component.form.controls.consent.value).toBeFalse();
    expect(component.errorFor('consent')).toContain('consent wording has changed');
    expect(text()).toContain('New wording.');
    expect(component.otp.mobile().status).toBe('verified'); // nothing else is lost

    component.form.controls.consent.setValue(true);
    expect(component.errorFor('consent')).toBe('');
  }));

  it('shows the API\'s "already registered" error under the field on submit', fakeAsync(() => {
    fillValid();
    verify('mobile');
    verify('email');
    api.register.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 409,
            error: {
              code: 'COP_CONTACT_TAKEN',
              message: 'This email address is already registered on CityFinance.',
              data: { fields: ['email'] },
            },
          }),
      ),
    );

    component.submit();
    flush();

    expect(component.errorFor('email')).toBe('This email address is already registered on CityFinance.');
    expect(text()).not.toContain('Registration received');
  }));
});
