import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flush, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';

import { OtpAuthService } from '../../core/auth/auth.service';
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

  it('keeps the mobile number to 10 digits as it is typed or pasted', () => {
    const input = (fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#cop-mobile')!;

    input.value = '898888888888';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.mobile.value).toBe('8988888888');

    input.value = '+91 98765-43210';
    input.dispatchEvent(new Event('input'));
    expect(component.form.controls.mobile.value).toBe('9198765432');
    expect(input.getAttribute('maxlength')).toBe('10');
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
        mobileVerificationToken: MOBILE_TOKEN,
        emailVerificationToken: EMAIL_TOKEN,
      }),
    );
    expect(api.register.calls.mostRecent().args[0].icaiMembershipNo).toBeUndefined();
    expect(api.register.calls.mostRecent().args[0].qualificationOther).toBeUndefined();
    expect(text()).toContain('Registration received');
    expect(text()).toContain('asha@example.com');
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
