import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  WritableSignal,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  FormBuilder,
  FormControl,
  ReactiveFormsModule,
  ValidationErrors,
  ValidatorFn,
  Validators,
} from '@angular/forms';
import { Subscription, finalize, interval, map, switchMap } from 'rxjs';

import { OtpAuthService } from '../../core/auth/auth.service';
import { MaterialModule } from '../../material.module';
import { ContactVerifyPurpose } from '../../core/auth/otp.models';
import {
  CHARTERED_ACCOUNTANT,
  OTHER_QUALIFICATION,
  COP_DEFAULT_CONSENT_TEXT,
  COP_ERROR_CODES,
  COP_LIMITS as L,
  COP_OTP,
  CopChannel,
  CopOptions,
  CopRegistrationPayload,
} from './cop-registration.models';
import { CopRegistrationService } from './cop-registration.service';

type OtpStatus = 'idle' | 'sending' | 'sent' | 'verifying' | 'verified';

interface ContactOtpState {
  status: OtpStatus;
  /** The value the current OTP was sent for; a response for any other value is stale and ignored. */
  sentFor: string;
  /** Message in the OTP box: where it was sent, or why the code failed. */
  info: string;
  otpError: string;
  /** Seconds until "Resend OTP" is allowed again. */
  resendIn: number;
  /** One-time proof from a passed OTP; sent with the submit. Empty until verified. */
  token: string;
}

type FieldKey =
  | 'name'
  | 'qualification'
  | 'qualificationOther'
  | 'icaiMembershipNo'
  | 'firm'
  | 'stateId'
  | 'city'
  | 'expertise'
  | 'yearsOfExperience'
  | 'ulbsWorkedWith'
  | 'workDescription'
  | 'mobile'
  | 'email'
  | 'consent';

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Letters (any script), spaces, full stop, apostrophe and hyphen — same rule as the API. */
const NAME_REGEX = /^[\p{L}\p{M} .'-]+$/u;
const PURPOSE: Record<CopChannel, ContactVerifyPurpose> = { mobile: 'mobile-verify', email: 'email-verify' };

/** Required + length on the trimmed value, so a field of spaces counts as empty. */
function trimmedText(min: number, max: number, required = true): ValidatorFn {
  return (c: AbstractControl): ValidationErrors | null => {
    const v = String(c.value ?? '').trim();
    if (!v) return required ? { required: true } : null;
    if (v.length < min) return { minlength: { requiredLength: min } };
    if (v.length > max) return { maxlength: { requiredLength: max } };
    return null;
  };
}

const regexOn =
  (re: RegExp, normalize: (v: string) => string = (v) => v.trim()): ValidatorFn =>
  (c: AbstractControl): ValidationErrors | null => {
    const v = normalize(String(c.value ?? ''));
    return v && !re.test(v) ? { pattern: true } : null;
  };

const nonEmptyArray: ValidatorFn = (c) => (Array.isArray(c.value) && c.value.length > 0 ? null : { required: true });

const wholeNumber: ValidatorFn = (c) =>
  c.value === null || c.value === '' || Number.isInteger(Number(c.value)) ? null : { integer: true };

const initialOtpState = (): ContactOtpState => ({
  status: 'idle',
  sentFor: '',
  info: '',
  otpError: '',
  resendIn: 0,
  token: '',
});

/**
 * Public Community of Practitioners registration (route `/cop-registration`, no sign-in). Mobile and email
 * are each verified by the existing OTP flow, which returns a one-time verification token; right after a
 * pass the page checks (with that token) that the contact is not already registered. The submit sends
 * both tokens, and the API uses them up and saves a PRACTITIONER user with status PENDING.
 */
@Component({
  selector: 'app-cop-registration',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule],
  templateUrl: './cop-registration.component.html',
  styleUrl: './cop-registration.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopRegistrationComponent implements OnInit {
  private readonly api = inject(CopRegistrationService);
  private readonly otpAuth = inject(OtpAuthService);
  private readonly fb = inject(FormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly limits = L;
  readonly otpLength = COP_OTP.length;
  readonly chartered = CHARTERED_ACCOUNTANT;
  readonly otherQualification = OTHER_QUALIFICATION;
  /** The two OTP-verified contact fields, rendered by one template block. */
  readonly contactChannels = [
    {
      key: 'mobile',
      label: 'Mobile number',
      type: 'tel',
      inputmode: 'numeric',
      autocomplete: 'tel',
      // No native maxlength: the browser would clip a pasted "98765 43210" before keepDigits strips the
      // space. keepDigits / onDigitsPaste enforce the 10 digits instead.
      maxlength: null,
      digitsOnly: 10,
      hint: '10 digits. We send an OTP to this number to check it.',
    },
    {
      key: 'email',
      label: 'Email',
      type: 'email',
      inputmode: 'email',
      autocomplete: 'email',
      maxlength: L.email.max,
      digitsOnly: 0,
      hint: 'We send an OTP to this address to check it.',
    },
  ] as const;

  readonly options = signal<CopOptions | null>(null);
  readonly optionsError = signal('');
  readonly consentText = signal(COP_DEFAULT_CONSENT_TEXT);

  readonly submitted = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal('');
  /** Set after a successful submit: the page then shows "Registration received". */
  readonly receivedEmail = signal<string | null>(null);

  /** Errors from the API for one field (contact taken, OTP could not be sent, unknown State). */
  readonly serverErrors = signal<Partial<Record<FieldKey, string>>>({});

  readonly otp: Record<CopChannel, WritableSignal<ContactOtpState>> = {
    mobile: signal(initialOtpState()),
    email: signal(initialOtpState()),
  };
  readonly otpCode: Record<CopChannel, FormControl<string>> = {
    mobile: new FormControl('', { nonNullable: true }),
    email: new FormControl('', { nonNullable: true }),
  };
  private readonly resendTimers: Partial<Record<CopChannel, Subscription>> = {};
  /** Bumped by every send and reset, so a late response from an earlier request is ignored. */
  private readonly otpGeneration: Record<CopChannel, number> = { mobile: 0, email: 0 };

  readonly form = this.fb.nonNullable.group({
    name: ['', [trimmedText(L.name.min, L.name.max), regexOn(NAME_REGEX)]],
    qualification: ['', Validators.required],
    qualificationOther: [''],
    icaiMembershipNo: [''],
    firm: ['', trimmedText(0, L.firm.max, false)],
    stateId: ['', Validators.required],
    city: ['', trimmedText(L.city.min, L.city.max)],
    expertise: this.fb.nonNullable.control<string[]>([], nonEmptyArray),
    yearsOfExperience: this.fb.control<number | null>(null, [
      Validators.required,
      Validators.min(L.yearsOfExperience.min),
      Validators.max(L.yearsOfExperience.max),
      wholeNumber,
    ]),
    ulbsWorkedWith: ['', trimmedText(L.ulbsWorkedWith.min, L.ulbsWorkedWith.max)],
    workDescription: ['', trimmedText(L.workDescription.min, L.workDescription.max)],
    mobile: ['', [Validators.required, regexOn(MOBILE_REGEX, (v) => v.replace(/\s/g, ''))]],
    email: ['', [Validators.required, Validators.maxLength(L.email.max), regexOn(EMAIL_REGEX)]],
    consent: [false, Validators.requiredTrue],
  });

  constructor() {
    const c = this.form.controls;

    // The ICAI number is asked for, and required, only for a Chartered Accountant; "Please specify" only
    // for Other. A field that stops applying is cleared.
    c.qualification.valueChanges.pipe(takeUntilDestroyed()).subscribe((q) => {
      this.toggleRequired(c.icaiMembershipNo, q === CHARTERED_ACCOUNTANT, [Validators.required, regexOn(/^\d{6}$/)]);
      this.toggleRequired(c.qualificationOther, q === OTHER_QUALIFICATION, [
        trimmedText(L.qualificationOther.min, L.qualificationOther.max),
      ]);
    });

    // Changing a contact removes its Verified state: the person must verify the new value.
    for (const channel of ['mobile', 'email'] as const) {
      c[channel].valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
        this.clearServerError(channel);
        this.resetOtp(channel);
      });
    }
    c.stateId.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.clearServerError('stateId'));
    // Agreeing again (after the wording changed) clears that message.
    c.consent.valueChanges.pipe(takeUntilDestroyed()).subscribe((agreed) => agreed && this.clearServerError('consent'));

    this.destroyRef.onDestroy(() => Object.values(this.resendTimers).forEach((t) => t?.unsubscribe()));
  }

  ngOnInit(): void {
    this.loadOptions();
  }

  loadOptions(): void {
    this.optionsError.set('');
    this.api.getOptions().subscribe({
      next: (opts) => {
        this.options.set(opts);
        if (opts.consent?.text) this.consentText.set(opts.consent.text);
      },
      error: () => this.optionsError.set('The form could not load. Check your connection and try again.'),
    });
  }

  /** Fetches the current consent wording (and version) again, keeping everything the person has entered. */
  private reloadConsent(): void {
    this.api.getOptions().subscribe({
      next: (opts) => {
        this.options.set(opts);
        if (opts.consent?.text) this.consentText.set(opts.consent.text);
      },
      error: () => this.formError.set('Reload the page to see the new consent wording.'),
    });
  }

  /**
   * Keeps only digits, at most `max`, as the person types (so "98765 43210" becomes "9876543210"). For the
   * mobile number (10) and the ICAI number (6). These fields have no native maxlength, which would clip
   * formatted text before the spaces or dashes are removed.
   */
  keepDigits(name: 'mobile' | 'email' | 'icaiMembershipNo', max: number): void {
    if (!max) return;
    const ctrl = this.form.controls[name];
    const clean = ctrl.value.replace(/\D/g, '').slice(0, max);
    if (clean !== ctrl.value) ctrl.setValue(clean);
  }

  /**
   * A paste into the mobile number replaces the field with the pasted number's digits, dropping a
   * country code or trunk prefix first ("+91 98765 43210" or "098765 43210" becomes "9876543210"), then
   * keeping at most 10 digits.
   */
  /**
   * Years of experience takes whole numbers only, at most 2 digits: anything from a "." or "," on is
   * dropped (so typing a decimal point does nothing and a pasted "2.5" becomes 2), as is any other
   * character. The 0 to 60 range is still checked by the validators.
   */
  onYearsInput(): void {
    const ctrl = this.form.controls.yearsOfExperience;
    const raw = String(ctrl.value ?? '');
    const digits = raw.split(/[.,]/)[0].replace(/\D/g, '').slice(0, 2);
    const next = digits === '' ? null : Number(digits);
    if (ctrl.value !== next) ctrl.setValue(next);
  }

  onMobilePaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') ?? '';
    let digits = text.replace(/\D/g, '');
    if (digits.length > 10) digits = digits.replace(/^(91|0)/, '');
    event.preventDefault();
    this.form.controls.mobile.setValue(digits.slice(0, 10));
  }

  private toggleRequired(ctrl: FormControl<string>, applies: boolean, validators: ValidatorFn[]): void {
    if (applies) {
      ctrl.setValidators(validators);
    } else {
      ctrl.clearValidators();
      ctrl.setValue('', { emitEvent: false });
    }
    ctrl.updateValueAndValidity({ emitEvent: false });
  }

  // ─── Expertise checkboxes ────────────────────────────────────────────────────

  isExpertiseChecked(area: string): boolean {
    return this.form.controls.expertise.value.includes(area);
  }

  toggleExpertise(area: string, checked: boolean): void {
    const ctrl = this.form.controls.expertise;
    const next = checked ? [...ctrl.value, area] : ctrl.value.filter((a) => a !== area);
    ctrl.setValue(next);
    ctrl.markAsTouched();
  }

  // ─── OTP ─────────────────────────────────────────────────────────────────────

  sendOtp(channel: CopChannel): void {
    const ctrl = this.form.controls[channel];
    ctrl.markAsTouched();
    if (ctrl.invalid) return;

    const value = this.normalized(channel);
    const before = this.otp[channel]().status;
    const generation = ++this.otpGeneration[channel];
    this.clearServerError(channel);
    // A new OTP replaces any earlier pass for this contact.
    this.patchOtp(channel, { status: 'sending', sentFor: value, otpError: '', token: '' });

    this.otpAuth.sendOtp(value, PURPOSE[channel], this.api.quiet()).subscribe({
      next: (res) => {
        if (this.isStale(channel, value, generation)) return;
        const shown = (channel === 'mobile' ? res.mobile : res.email) || value;
        this.patchOtp(channel, {
          status: 'sent',
          info: `We sent a ${COP_OTP.length}-digit OTP to ${shown}. It is valid for ${COP_OTP.validMinutes} minutes.`,
        });
        this.otpCode[channel].reset();
        this.startResendTimer(channel, COP_OTP.resendSeconds);
        this.focus(`#cop-${channel}-code`);
      },
      error: (err: unknown) => {
        if (this.isStale(channel, value, generation)) return;
        this.onSendError(channel, err, before);
      },
    });
  }

  verifyOtp(channel: CopChannel): void {
    // Only an OTP that was sent and is not already being checked (Enter can be pressed repeatedly, and a
    // second check of a used OTP would fail and undo the Verified state).
    if (this.otp[channel]().status !== 'sent') return;
    const code = this.otpCode[channel].value.trim();
    if (!new RegExp(`^\\d{${COP_OTP.length}}$`).test(code)) {
      this.patchOtp(channel, { otpError: `Enter the ${COP_OTP.length}-digit OTP.` });
      return;
    }
    const value = this.otp[channel]().sentFor;
    const generation = this.otpGeneration[channel];
    this.patchOtp(channel, { status: 'verifying', otpError: '' });
    let otpPassed = false;

    // After a pass, check with its token that the contact is not already registered. The API answers
    // only for a contact verified this way, so the check cannot be used to probe other people's contacts.
    this.otpAuth
      .verifyContactOtp(PURPOSE[channel], value, code, this.api.quiet())
      .pipe(
        switchMap(({ verificationToken }) => {
          otpPassed = true;
          const body =
            channel === 'mobile'
              ? { mobile: value, mobileVerificationToken: verificationToken }
              : { email: value, emailVerificationToken: verificationToken };
          return this.api
            .checkAvailability(body)
            .pipe(map((av) => ({ token: verificationToken, taken: av[channel]?.available === false })));
        }),
      )
      .subscribe({
        next: ({ token, taken }) => {
          if (this.isStale(channel, value, generation)) return;
          this.stopResendTimer(channel);
          if (taken) {
            this.resetOtp(channel);
            this.setServerError(
              channel,
              channel === 'mobile'
                ? 'This mobile number is already registered on CityFinance.'
                : 'This email address is already registered on CityFinance.',
            );
            return;
          }
          this.patchOtp(channel, { status: 'verified', info: '', otpError: '', resendIn: 0, token });
        },
        error: (err: HttpErrorResponse) => {
          if (this.isStale(channel, value, generation)) return;
          if (otpPassed) {
            // The OTP was used up but the follow-up check failed: start again with a new OTP.
            this.resetOtp(channel);
            this.setServerError(channel, 'We could not finish checking this contact. Send a new OTP.');
            return;
          }
          const otpError =
            err.status === 422
              ? 'The OTP is not correct. Check it, or choose Resend OTP.'
              : err.status === 429
                ? this.withWait(this.apiMessage(err) || 'Too many attempts. Please request a new OTP.', err)
                : 'The OTP could not be checked. Try again.';
          this.patchOtp(channel, { status: 'sent', otpError });
        },
      });
  }

  private onSendError(channel: CopChannel, err: unknown, before: OtpStatus): void {
    const httpErr = err as HttpErrorResponse;
    const code = (httpErr.error as { code?: string } | null)?.code;

    // A cooldown means a valid OTP was already sent: show the box so the person can enter it.
    if (httpErr.status === 429 && code === 'OTP_COOLDOWN_ACTIVE') {
      this.patchOtp(channel, {
        status: 'sent',
        info: this.otp[channel]().info || `Enter the ${COP_OTP.length}-digit OTP we sent.`,
      });
      this.startResendTimer(channel, this.retryAfter(httpErr) || COP_OTP.resendSeconds);
      return;
    }

    const message =
      httpErr.status === 429
        ? this.withWait(this.apiMessage(httpErr) || 'Too many OTP requests.', httpErr)
        : this.apiMessage(httpErr) || 'The OTP could not be sent. Try again.';

    if (before === 'sent') {
      // Keep the box open: the earlier OTP may still be valid.
      this.patchOtp(channel, { status: 'sent', otpError: message });
    } else {
      this.patchOtp(channel, { status: 'idle' });
      this.setServerError(channel, message);
    }
  }

  private resetOtp(channel: CopChannel): void {
    // Any send or verify still in flight for this channel is now out of date.
    this.otpGeneration[channel]++;
    if (this.otp[channel]().status === 'idle' && !this.otp[channel]().sentFor) return;
    this.stopResendTimer(channel);
    this.otpCode[channel].reset();
    this.otp[channel].set(initialOtpState());
  }

  private startResendTimer(channel: CopChannel, seconds: number): void {
    this.stopResendTimer(channel);
    const endsAt = Date.now() + seconds * 1000;
    this.patchOtp(channel, { resendIn: seconds });
    this.resendTimers[channel] = interval(1000).subscribe(() => {
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      this.patchOtp(channel, { resendIn: left });
      if (!left) this.stopResendTimer(channel);
    });
  }

  private stopResendTimer(channel: CopChannel): void {
    this.resendTimers[channel]?.unsubscribe();
    delete this.resendTimers[channel];
  }

  /**
   * True when a send/verify response no longer belongs to the current OTP: a newer send or a reset has
   * happened since (generation), or the contact no longer matches.
   */
  private isStale(channel: CopChannel, value: string, generation: number): boolean {
    return (
      generation !== this.otpGeneration[channel] ||
      this.normalized(channel) !== value ||
      this.otp[channel]().sentFor !== value
    );
  }

  private patchOtp(channel: CopChannel, patch: Partial<ContactOtpState>): void {
    this.otp[channel].update((s) => ({ ...s, ...patch }));
  }

  // ─── Submit ──────────────────────────────────────────────────────────────────

  submit(): void {
    this.submitted.set(true);
    this.formError.set('');
    this.form.markAllAsTouched();

    const verified = this.otp.mobile().status === 'verified' && this.otp.email().status === 'verified';
    if (this.form.invalid || !verified) {
      this.scrollToFirstError();
      return;
    }

    this.submitting.set(true);
    this.api
      .register(this.buildPayload())
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: (res) => {
          this.receivedEmail.set(res.email);
          setTimeout(() => this.host.nativeElement.scrollIntoView({ block: 'start', behavior: 'smooth' }));
        },
        error: (err: HttpErrorResponse) => this.onSubmitError(err),
      });
  }

  private onSubmitError(err: HttpErrorResponse): void {
    const body = (err.error ?? {}) as { code?: string; message?: string | string[]; data?: { fields?: string[] } };
    const fields = (body.data?.fields ?? []) as FieldKey[];
    const message = Array.isArray(body.message) ? body.message[0] : body.message;

    if (body.code === COP_ERROR_CODES.CONTACT_NOT_VERIFIED) {
      // The OTP pass expired or was used: ask for a fresh OTP.
      fields.forEach((f) => (f === 'mobile' || f === 'email') && this.resetOtp(f));
    } else if (body.code === COP_ERROR_CODES.CONTACT_TAKEN || body.code === COP_ERROR_CODES.INVALID_STATE) {
      fields.forEach((f) => this.setServerError(f, message ?? ''));
    } else if (body.code === COP_ERROR_CODES.CONSENT_CHANGED) {
      // The wording changed while the form was open: show the new wording and ask for consent again.
      this.form.controls.consent.setValue(false);
      this.setServerError('consent', message ?? 'The consent wording has changed. Read it and agree again.');
      this.reloadConsent();
    } else if (err.status === 400) {
      this.formError.set(message ? `Check your answers: ${message}` : 'Check your answers and try again.');
    } else {
      this.formError.set(message || 'Your registration could not be submitted. Try again.');
    }
    this.scrollToFirstError();
  }

  private buildPayload(): CopRegistrationPayload {
    const v = this.form.getRawValue();
    const isCa = v.qualification === CHARTERED_ACCOUNTANT;
    const isOther = v.qualification === OTHER_QUALIFICATION;
    return {
      name: v.name.trim(),
      qualification: v.qualification,
      ...(isOther ? { qualificationOther: v.qualificationOther.trim() } : {}),
      ...(isCa ? { icaiMembershipNo: v.icaiMembershipNo.trim() } : {}),
      ...(v.firm.trim() ? { firm: v.firm.trim() } : {}),
      stateId: v.stateId,
      city: v.city.trim(),
      expertise: v.expertise,
      yearsOfExperience: Number(v.yearsOfExperience),
      ulbsWorkedWith: v.ulbsWorkedWith.trim(),
      workDescription: v.workDescription.trim(),
      mobile: this.normalized('mobile'),
      email: this.normalized('email'),
      consent: true,
      consentVersion: this.options()?.consent.version ?? '',
      mobileVerificationToken: this.otp.mobile().token,
      emailVerificationToken: this.otp.email().token,
    };
  }

  // ─── Errors shown under each field ───────────────────────────────────────────

  /** The one message shown under a field, or '' for none. */
  errorFor(key: FieldKey): string {
    const server = this.serverErrors()[key];
    if (server) return server;

    const ctrl = this.form.controls[key] as AbstractControl;
    if (!(ctrl.touched || this.submitted())) return '';
    const e = ctrl.errors;

    if (e) {
      switch (key) {
        case 'name':
          if (e['pattern']) return 'Use only letters, spaces, full stops, apostrophes and hyphens.';
          if (e['maxlength']) return `Use at most ${L.name.max} characters.`;
          return 'Enter your full name.';
        case 'qualification':
          return 'Select your qualification.';
        case 'qualificationOther':
          return e['maxlength'] ? `Use at most ${L.qualificationOther.max} characters.` : 'Enter your qualification.';
        case 'icaiMembershipNo':
          return 'Enter your 6-digit ICAI membership number.';
        case 'firm':
          return `Use at most ${L.firm.max} characters.`;
        case 'stateId':
          return 'Select a State.';
        case 'city':
          return e['maxlength'] ? `Use at most ${L.city.max} characters.` : 'Enter a city.';
        case 'expertise':
          return 'Select at least one area of expertise.';
        case 'yearsOfExperience':
          return 'Enter a whole number from 0 to 60.';
        case 'ulbsWorkedWith':
          return e['maxlength'] ? `Use at most ${L.ulbsWorkedWith.max} characters.` : 'Name at least one ULB.';
        case 'workDescription':
          if (e['required']) return 'Describe your work with ULBs.';
          if (e['minlength']) return `Write at least ${L.workDescription.min} characters.`;
          return `Use at most ${L.workDescription.max} characters.`;
        case 'mobile':
          return 'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.';
        case 'email':
          return 'Enter a valid email address.';
        case 'consent':
          return 'Agree to show your contact details, or the list cannot include you.';
      }
    }

    // A valid contact still needs its OTP before submit.
    if (this.submitted() && (key === 'mobile' || key === 'email') && this.otp[key]().status !== 'verified') {
      return key === 'mobile' ? 'Verify your mobile number with the OTP.' : 'Verify your email address with the OTP.';
    }
    return '';
  }

  textLength(key: 'workDescription' | 'ulbsWorkedWith'): number {
    return this.form.controls[key].value.trim().length;
  }

  private setServerError(key: FieldKey, message: string): void {
    this.serverErrors.update((s) => ({ ...s, [key]: message }));
  }

  private clearServerError(key: FieldKey): void {
    if (!this.serverErrors()[key]) return;
    this.serverErrors.update((s) => {
      const next = { ...s };
      delete next[key];
      return next;
    });
  }

  /** Scrolls to, and focuses, the first field showing an error (after the errors render). */
  private scrollToFirstError(): void {
    setTimeout(() => {
      const first = this.host.nativeElement.querySelector<HTMLElement>('.cop-error, .cop-form-error');
      if (!first) return;
      const field = first.closest<HTMLElement>('.cop-field') ?? first;
      field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      field.querySelector<HTMLElement>('input, textarea, mat-select')?.focus({ preventScroll: true });
    });
  }

  // ─── Small helpers ───────────────────────────────────────────────────────────

  private normalized(channel: CopChannel): string {
    const raw = this.form.controls[channel].value;
    return channel === 'mobile' ? raw.replace(/\s/g, '') : raw.trim().toLowerCase();
  }

  private apiMessage(err: HttpErrorResponse): string {
    const m = (err.error as { message?: string | string[] } | null)?.message;
    return Array.isArray(m) ? m[0] : (m ?? '');
  }

  private retryAfter(err: HttpErrorResponse): number {
    return Number((err.error as { data?: { retryAfterSeconds?: number } } | null)?.data?.retryAfterSeconds) || 0;
  }

  private withWait(message: string, err: HttpErrorResponse): string {
    const seconds = this.retryAfter(err);
    if (!seconds) return message;
    const wait = seconds >= 60 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
    return `${message.replace(/\s*Please try again later\.?$/, '')} Try again in ${wait}.`;
  }

  private focus(selector: string): void {
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus());
  }
}
