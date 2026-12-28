import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  WritableSignal,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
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
import { Subscription, catchError, finalize, interval, map, of, switchMap, tap } from 'rxjs';

import { OtpAuthService } from '../../../core/auth/auth.service';
import { ContactVerifyPurpose } from '../../../core/auth/otp.models';
import { MaterialModule } from '../../../material.module';
import {
  CHARTERED_ACCOUNTANT,
  COP_ERROR_CODES,
  COP_LIMITS as L,
  COP_OTP,
  CopApiError,
  CopChannel,
  CopOptions,
  CopRegisterPayload,
  CopRegisterResult,
  copAttentionMessage,
} from '../cop-registration.models';
import { CopRegistrationService } from '../cop-registration.service';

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

export type CopStep1Field =
  | 'name'
  | 'qualification'
  | 'icaiMembershipNo'
  | 'qualificationDetail'
  | 'institution'
  | 'firm'
  | 'stateId'
  | 'city'
  | 'expertise'
  | 'expertiseOther'
  | 'yearsOfExperience'
  | 'ulbYearsOfExperience'
  | 'mobile'
  | 'email'
  | 'displayConsent'
  | 'storeConsent';

/** Field order on the page, for counting and scrolling to errors. */
const FIELDS: CopStep1Field[] = [
  'name',
  'qualification',
  'icaiMembershipNo',
  'qualificationDetail',
  'institution',
  'firm',
  'stateId',
  'city',
  'expertise',
  'expertiseOther',
  'yearsOfExperience',
  'ulbYearsOfExperience',
  'mobile',
  'email',
  'displayConsent',
  'storeConsent',
];

const MOBILE_REGEX = /^[6-9]\d{9}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Letters (any script), spaces, full stop, apostrophe and hyphen — same rule as the API. */
const NAME_REGEX = /^[\p{L}\p{M} .'-]+$/u;
const PURPOSE: Record<CopChannel, ContactVerifyPurpose> = { mobile: 'mobile-verify', email: 'email-verify' };
const EDUCATION_LABEL = 'Highest educational qualification';
const DESIGNATION_LABEL = 'Please state your highest/last held designation.';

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

const yearsValidators = [
  Validators.required,
  Validators.min(L.yearsOfExperience.min),
  Validators.max(L.yearsOfExperience.max),
  wholeNumber,
];

const initialOtpState = (): ContactOtpState => ({
  status: 'idle',
  sentFor: '',
  info: '',
  otpError: '',
  resendIn: 0,
  token: '',
});

/**
 * Step 1 of the Community of Practitioners registration ("Register"). Mobile and email are each verified by
 * the existing OTP flow, which returns a one-time verification token; right after a pass the page checks
 * (with that token) that the contact is not already registered. Submitting sends both tokens. There is no
 * experience check (0 years is fine): a valid Step 1 always saves the practitioner and returns the token for
 * Step 2; someone who registered before but never did Step 2 can have the link emailed again from here.
 */
@Component({
  selector: 'app-cop-step1',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule],
  templateUrl: './cop-step1.component.html',
  styleUrl: './cop-step1.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopStep1Component {
  private readonly api = inject(CopRegistrationService);
  private readonly otpAuth = inject(OtpAuthService);
  private readonly fb = inject(FormBuilder);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly destroyRef = inject(DestroyRef);

  readonly options = input.required<CopOptions>();
  readonly registered = output<CopRegisterResult>();
  /** The consent wording changed while the form was open: the page loads the new wording. */
  readonly consentChanged = output<void>();

  readonly limits = L;
  readonly otpLength = COP_OTP.length;
  readonly chartered = CHARTERED_ACCOUNTANT;
  /** The two OTP-verified contact fields, rendered by one template block. */
  readonly contactChannels = [
    {
      key: 'mobile',
      label: 'Mobile Number',
      type: 'tel',
      inputmode: 'numeric',
      autocomplete: 'tel',
      // No native maxlength: the browser would clip a pasted "98765 43210" before keepDigits strips the
      // space. keepDigits / onMobilePaste enforce the 10 digits instead.
      maxlength: null,
      digitsOnly: 10,
      hint: '10 digits. We send an OTP to this number to check it.',
    },
    {
      key: 'email',
      label: 'Email Id',
      type: 'email',
      inputmode: 'email',
      autocomplete: 'email',
      maxlength: L.email.max,
      digitsOnly: 0,
      hint: 'We send an OTP to this address to check it.',
    },
  ] as const;

  readonly submitted = signal(false);
  readonly submitting = signal(false);
  readonly formError = signal('');
  /** "N answers need attention" after a failed submit. */
  readonly attention = signal('');

  /** The contacts belong to someone who did Step 1 but not Step 2: offer to email the link again. */
  readonly incomplete = signal(false);
  readonly resending = signal(false);
  readonly resendMessage = signal('');
  readonly resendError = signal('');

  readonly cities = signal<string[]>([]);
  readonly citiesLoading = signal(false);

  /** Errors from the API for one field (contact taken, unknown State or city, a field the API refused). */
  readonly serverErrors = signal<Partial<Record<CopStep1Field, string>>>({});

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
    icaiMembershipNo: [''],
    qualificationDetail: [''],
    institution: [''],
    firm: ['', trimmedText(0, L.firm.max, false)],
    stateId: ['', Validators.required],
    city: ['', Validators.required],
    expertise: this.fb.nonNullable.control<string[]>([], nonEmptyArray),
    expertiseOther: [''],
    yearsOfExperience: this.fb.control<number | null>(null, yearsValidators),
    ulbYearsOfExperience: this.fb.control<number | null>(null, yearsValidators),
    mobile: ['', [Validators.required, regexOn(MOBILE_REGEX, (v) => v.replace(/\s/g, ''))]],
    email: ['', [Validators.required, Validators.maxLength(L.email.max), regexOn(EMAIL_REGEX)]],
    displayConsent: [false, Validators.requiredTrue],
    storeConsent: [false, Validators.requiredTrue],
  });

  /** The follow-up the chosen qualification asks for, if any. */
  private readonly qualification = signal('');
  readonly followUp = computed(() => this.options().qualificationFollowUps[this.qualification()] ?? null);
  readonly followUpLabel = computed(() =>
    this.followUp() === 'EDUCATION' ? EDUCATION_LABEL : this.followUp() === 'DESIGNATION' ? DESIGNATION_LABEL : '',
  );

  constructor() {
    const c = this.form.controls;

    // The ICAI number is asked for only from a Chartered Accountant; the education question (and the
    // institution) only for the two education qualifications; the designation only for a Retired Government
    // Officer. A field that stops applying is cleared.
    c.qualification.valueChanges.pipe(takeUntilDestroyed()).subscribe((q) => {
      const before = this.followUp();
      this.qualification.set(q);
      const now = this.followUp();
      this.toggleRequired('icaiMembershipNo', q === CHARTERED_ACCOUNTANT, [Validators.required, regexOn(/^\d{6}$/)]);
      if (before !== now) {
        // A different question starts empty (an education answer is not a designation).
        c.qualificationDetail.setValue('', { emitEvent: false });
        this.clearServerError('qualificationDetail');
        this.toggleRequired('qualificationDetail', !!now, [
          trimmedText(L.qualificationDetail.min, L.qualificationDetail.max),
        ]);
        this.toggleRequired('institution', now === 'EDUCATION', [trimmedText(L.institution.min, L.institution.max)]);
      }
    });

    // "Please specify" applies while "Other" is ticked.
    c.expertise.valueChanges.pipe(takeUntilDestroyed()).subscribe((areas) => {
      const other = areas.includes(this.options().otherArea);
      if (other !== !!c.expertiseOther.validator) {
        this.toggleRequired('expertiseOther', other, [trimmedText(L.areasOther.min, L.areasOther.max)]);
      }
    });

    // The City list holds the chosen State's cities only, so State and City always match.
    c.stateId.valueChanges
      .pipe(
        tap(() => {
          this.clearServerError('stateId');
          this.clearServerError('city');
          c.city.setValue('');
          this.cities.set([]);
        }),
        switchMap((stateId) => {
          if (!stateId) return of([]);
          this.citiesLoading.set(true);
          return this.api.getCities(stateId).pipe(
            catchError(() => {
              this.setServerError('city', 'The city list could not load. Choose the State again.');
              return of([]);
            }),
            finalize(() => this.citiesLoading.set(false)),
          );
        }),
        takeUntilDestroyed(),
      )
      .subscribe((cities) => this.cities.set(cities));

    // Total years changing can make the ULB years valid or invalid again.
    c.yearsOfExperience.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.clearServerError('ulbYearsOfExperience'));

    // Changing a contact removes its Verified state: the person must verify the new value.
    for (const channel of ['mobile', 'email'] as const) {
      c[channel].valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
        this.clearServerError(channel);
        this.resetOtp(channel);
        this.incomplete.set(false);
      });
    }
    // Any error the API gave for an answer goes away as soon as that answer changes, so a corrected answer
    // never stays blocked by an old message.
    for (const key of FIELDS) {
      (c[key] as AbstractControl).valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.clearServerError(key));
    }
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.refreshAttention());

    // A tick always refers to the consent wording on screen: when new wording arrives (after the API refused
    // an outdated version), both boxes are emptied again, even if they were ticked while the old wording showed.
    let shownVersion: string | null = null;
    effect(() => {
      const version = this.options().consent.version;
      if (shownVersion !== null && version !== shownVersion) {
        untracked(() => {
          this.form.patchValue({ displayConsent: false, storeConsent: false });
          this.setServerError('displayConsent', 'The consent wording has changed. Read it and agree again.');
        });
      }
      shownVersion = version;
    });

    this.destroyRef.onDestroy(() => Object.values(this.resendTimers).forEach((t) => t?.unsubscribe()));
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
   * Years take whole numbers only, at most 2 digits: anything from a "." or "," on is dropped (so typing a
   * decimal point does nothing and a pasted "2.5" becomes 2), as is any other character. The 0 to 60 range
   * is still checked by the validators.
   */
  onYearsInput(name: 'yearsOfExperience' | 'ulbYearsOfExperience'): void {
    const ctrl = this.form.controls[name];
    const raw = String(ctrl.value ?? '');
    const digits = raw.split(/[.,]/)[0].replace(/\D/g, '').slice(0, 2);
    const next = digits === '' ? null : Number(digits);
    if (ctrl.value !== next) ctrl.setValue(next);
  }

  /**
   * A paste into the mobile number replaces the field with the pasted number's digits, dropping a country
   * code or trunk prefix first ("+91 98765 43210" or "098765 43210" becomes "9876543210").
   */
  onMobilePaste(event: ClipboardEvent): void {
    const text = event.clipboardData?.getData('text') ?? '';
    let digits = text.replace(/\D/g, '');
    if (digits.length > 10) digits = digits.replace(/^(91|0)/, '');
    event.preventDefault();
    this.form.controls.mobile.setValue(digits.slice(0, 10));
  }

  private toggleRequired(
    key: 'icaiMembershipNo' | 'qualificationDetail' | 'institution' | 'expertiseOther',
    applies: boolean,
    validators: ValidatorFn[],
  ): void {
    const ctrl = this.form.controls[key];
    if (applies) {
      ctrl.setValidators(validators);
    } else {
      ctrl.clearValidators();
      ctrl.setValue('', { emitEvent: false });
      // A question that no longer applies cannot keep an error from the API.
      this.clearServerError(key);
    }
    ctrl.updateValueAndValidity({ emitEvent: false });
  }

  // ─── Expertise checkboxes ────────────────────────────────────────────────────

  isExpertiseChecked(area: string): boolean {
    return this.form.controls.expertise.value.includes(area);
  }

  toggleExpertise(area: string, checked: boolean): void {
    const ctrl = this.form.controls.expertise;
    const rest = ctrl.value.filter((a) => a !== area);
    ctrl.setValue(checked ? [...rest, area] : rest);
    ctrl.markAsTouched();
  }

  otherExpertiseTicked(): boolean {
    return this.isExpertiseChecked(this.options().otherArea);
  }

  // ─── OTP ─────────────────────────────────────────────────────────────────────

  /**
   * Whether an OTP may be sent now: the same rule as the Send / Resend buttons, also applied to Enter. Not
   * while one is being sent or checked, not during the resend wait, and not once the contact is verified.
   */
  canSendOtp(channel: CopChannel): boolean {
    const s = this.otp[channel]();
    return s.status === 'idle' || (s.status === 'sent' && s.resendIn === 0);
  }

  sendOtp(channel: CopChannel): void {
    if (!this.canSendOtp(channel)) return;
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
          this.refreshAttention();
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
    const code = (httpErr.error as CopApiError | null)?.code;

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
    this.incomplete.set(false);
    this.form.markAllAsTouched();
    this.refreshAttention();

    if (this.errorCount()) {
      this.scrollToFirstError();
      return;
    }

    const payload = this.buildPayload();
    this.submitting.set(true);
    this.api
      .register(payload)
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: (res) => this.registered.emit(res),
        error: (err: HttpErrorResponse) => this.onSubmitError(err),
      });
  }

  private onSubmitError(err: HttpErrorResponse): void {
    const body = (err.error ?? {}) as CopApiError;
    const fields = (body.data?.fields ?? []).filter((f): f is CopStep1Field => FIELDS.includes(f as CopStep1Field));
    const message = (Array.isArray(body.message) ? body.message[0] : body.message) ?? '';

    if (body.code === COP_ERROR_CODES.PROFILE_INCOMPLETE) {
      // Registered before, never did Step 2: offer the link again instead of a second registration.
      this.incomplete.set(true);
      this.resendMessage.set('');
      this.resendError.set('');
      setTimeout(() =>
        this.host.nativeElement.querySelector<HTMLElement>('.cop-incomplete')?.scrollIntoView({ block: 'center' }),
      );
      return;
    }
    if (body.code === COP_ERROR_CODES.CONTACT_NOT_VERIFIED) {
      // The OTP pass expired or was used: ask for a fresh OTP.
      fields.forEach((f) => (f === 'mobile' || f === 'email') && this.resetOtp(f));
    } else if (body.code === COP_ERROR_CODES.CONSENT_CHANGED) {
      // The wording changed while the form was open: show the new wording and ask for consent again.
      this.form.patchValue({ displayConsent: false, storeConsent: false });
      this.setServerError('displayConsent', message || 'The consent wording has changed. Read it and agree again.');
      this.consentChanged.emit();
    } else if (fields.length) {
      // A field the API refused (contact taken, State or city not valid, any other field): show it there.
      fields.forEach((f) => this.setServerError(f, body.data?.errors?.[f] ?? message));
    } else if (err.status === 400) {
      this.formError.set(message ? `Check your answers: ${message}` : 'Check your answers and try again.');
    } else {
      this.formError.set(message || 'Your registration could not be submitted. Try again.');
    }
    this.refreshAttention();
    this.scrollToFirstError();
  }

  /** "Email me the link again": both OTP passes are still valid (the refused submit did not use them). */
  resendLink(): void {
    this.resending.set(true);
    this.resendMessage.set('');
    this.resendError.set('');
    this.api
      .resendLink({
        mobile: this.normalized('mobile'),
        email: this.normalized('email'),
        mobileVerificationToken: this.otp.mobile().token,
        emailVerificationToken: this.otp.email().token,
      })
      .pipe(finalize(() => this.resending.set(false)))
      .subscribe({
        next: (res) =>
          this.resendMessage.set(`We have emailed a new link to ${res.email}. Open it to complete your profile.`),
        error: (err: HttpErrorResponse) => {
          const code = (err.error as CopApiError | null)?.code;
          if (code === COP_ERROR_CODES.CONTACT_NOT_VERIFIED) {
            this.incomplete.set(false);
            this.resetOtp('mobile');
            this.resetOtp('email');
            this.formError.set('Verify your mobile number and email address again, then choose Register.');
            this.scrollToFirstError();
            return;
          }
          this.resendError.set(this.apiMessage(err) || 'The link could not be sent. Try again.');
        },
      });
  }

  private buildPayload(): CopRegisterPayload {
    const v = this.form.getRawValue();
    const followUp = this.followUp();
    const other = v.expertise.includes(this.options().otherArea);
    return {
      name: v.name.trim(),
      qualification: v.qualification,
      ...(v.qualification === CHARTERED_ACCOUNTANT ? { icaiMembershipNo: v.icaiMembershipNo.trim() } : {}),
      ...(followUp ? { qualificationDetail: v.qualificationDetail.trim() } : {}),
      ...(followUp === 'EDUCATION' ? { institution: v.institution.trim() } : {}),
      ...(v.firm.trim() ? { firm: v.firm.trim() } : {}),
      stateId: v.stateId,
      city: v.city,
      expertise: v.expertise,
      ...(other ? { expertiseOther: v.expertiseOther.trim() } : {}),
      yearsOfExperience: Number(v.yearsOfExperience),
      ulbYearsOfExperience: Number(v.ulbYearsOfExperience),
      mobile: this.normalized('mobile'),
      email: this.normalized('email'),
      displayConsent: true,
      storeConsent: true,
      consentVersion: this.options().consent.version,
      mobileVerificationToken: this.otp.mobile().token,
      emailVerificationToken: this.otp.email().token,
    };
  }

  // ─── Errors shown under each field ───────────────────────────────────────────

  /** The one message shown under a field, or '' for none. */
  errorFor(key: CopStep1Field): string {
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
        case 'icaiMembershipNo':
          return 'Enter your 6-digit ICAI membership number.';
        case 'qualificationDetail':
          if (e['maxlength']) return `Use at most ${L.qualificationDetail.max} characters.`;
          return this.followUp() === 'EDUCATION'
            ? 'Enter your highest educational qualification.'
            : 'Answer this question.';
        case 'institution':
          if (e['maxlength']) return `Use at most ${L.institution.max} characters.`;
          return 'Enter the name of the university or institution.';
        case 'firm':
          return `Use at most ${L.firm.max} characters.`;
        case 'stateId':
          return 'Select a State.';
        case 'city':
          return this.form.controls.stateId.value ? 'Select a city.' : 'Select a State, then a city.';
        case 'expertise':
          return 'Select at least one area of expertise.';
        case 'expertiseOther':
          return e['maxlength']
            ? `Use at most ${L.areasOther.max} characters.`
            : 'Specify the other area of expertise.';
        case 'yearsOfExperience':
        case 'ulbYearsOfExperience':
          return 'Enter a whole number from 0 to 60.';
        case 'mobile':
          return 'Enter a 10-digit mobile number that starts with 6, 7, 8 or 9.';
        case 'email':
          return 'Enter a valid email address.';
        case 'displayConsent':
          return 'Agree to show your contact details, or the list cannot include you.';
        case 'storeConsent':
          return 'Agree to this so that we can save your registration.';
      }
    }

    if (key === 'ulbYearsOfExperience') {
      const total = this.form.controls.yearsOfExperience;
      if (total.valid && Number(ctrl.value) > Number(total.value)) {
        return 'This cannot be more than your total years of experience.';
      }
    }

    // A valid contact still needs its OTP before submit.
    if (this.submitted() && (key === 'mobile' || key === 'email') && this.otp[key]().status !== 'verified') {
      return key === 'mobile' ? 'Verify your mobile number with the OTP.' : 'Verify your email address with the OTP.';
    }
    return '';
  }

  private errorCount(): number {
    return FIELDS.filter((f) => this.errorFor(f)).length;
  }

  /** Keeps "N answers need attention" in step with the answers, once a submit has failed. */
  private refreshAttention(): void {
    if (!this.submitted()) return;
    const n = this.errorCount();
    this.attention.set(n ? copAttentionMessage(n) : '');
  }

  private setServerError(key: CopStep1Field, message: string): void {
    this.serverErrors.update((s) => ({ ...s, [key]: message }));
  }

  private clearServerError(key: CopStep1Field): void {
    if (!this.serverErrors()[key]) return;
    this.serverErrors.update((s) => {
      const next = { ...s };
      delete next[key];
      return next;
    });
    this.refreshAttention();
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
    const m = (err.error as CopApiError | null)?.message;
    return Array.isArray(m) ? m[0] : (m ?? '');
  }

  private retryAfter(err: HttpErrorResponse): number {
    return Number((err.error as CopApiError | null)?.data?.retryAfterSeconds) || 0;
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
