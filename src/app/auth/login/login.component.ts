import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs/operators';
import { environment } from '../../../environments/environment';
import { XvifcModuleService } from '../../features/xvi-fc-module/xvi-fc-module.service';
import {
  IDENTIFIER_SECURITY_VALIDATORS,
  PASSWORD_SECURITY_VALIDATORS,
  noEmailFormat,
} from '../validators/auth-security.validators';
import { LoginService } from './login.service';
import {
  COP_REGISTER_URL,
  LOGIN_FAQS,
  LOGIN_HELP_CARDS,
  LOGIN_HERO_MODULES,
  TICKER_LIVE_STATES,
} from './login.content';

// ─── Types ────────────────────────────────────────────────────────────────────

type LoginRole = 'ULB' | 'STATE' | 'MOHUA' | 'DOE' | 'PARTNER';
type LoginControlName = 'role' | 'identifier' | 'password';

export const LOGIN_TYPES = ['16thFC', '15thFC', 'XVIFC', 'ranking', 'state-dashboard'] as const;
export type LoginType = (typeof LOGIN_TYPES)[number];

interface RoleOption {
  /** Empty for a role that is listed but cannot sign in yet. */
  id: LoginRole | '';
  label: string;
  disabled?: boolean;
}

const POST_LOGIN_KEY = 'postLoginNavigationV2';

// ─── Local validator ──────────────────────────────────────────────────────────

function emailOrCensusCode(control: AbstractControl): ValidationErrors | null {
  const value = (control.value as string)?.trim();
  if (!value) return null;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return null;
  if (/^\d+$/.test(value)) return null;
  return { invalidIdentifier: true };
}

/**
 * Unified sign-in page (login-v3 prototype, https://xvi-fc.vercel.app/login-v3.html):
 * navy hero with the platform's modules and the sign-in card, then the FAQ and help cards.
 * Old portal URLs (/auth/login/:type) render the same page; `type` is still sent with the
 * sign-in request and decides the reset-password link.
 */
@Component({
  selector: 'app-login',
  standalone: true,
  imports: [NgTemplateOutlet, ReactiveFormsModule],
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [LoginService],
})
export class LoginComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly loginService = inject(LoginService);
  private readonly xvifcService = inject(XvifcModuleService);

  readonly typeKey = signal<LoginType | null>(null);
  protected readonly isSubmitting = signal(false);
  protected readonly errorMessage = signal('');
  /** Hero module the visitor picked before signing in; sign-in then lands on its page. */

  protected readonly captchaEnabled = environment.captchaEnabled;
  protected readonly heroModules = LOGIN_HERO_MODULES;
  protected readonly faqs = LOGIN_FAQS;
  protected readonly helpCards = LOGIN_HELP_CARDS;
  protected readonly copRegisterUrl = COP_REGISTER_URL;
  protected readonly tickerStates = TICKER_LIVE_STATES;
  /** The ticker runs two copies of its items, so the scroll loops without a gap. */
  protected readonly tickerCopies = [false, true] as const;

  protected isPasswordVisible = false;
  protected isSubmitted = false;

  // The prototype lists the roles in a dropdown. Institutional (PARTNER) stays selectable
  // because Institutional accounts already sign in today; General has no accounts yet.
  protected readonly roleOptions: readonly RoleOption[] = [
    { id: 'ULB', label: 'ULB' },
    { id: 'STATE', label: 'State' },
    { id: 'MOHUA', label: 'MoHUA' },
    { id: 'DOE', label: 'DoE' },
    { id: 'PARTNER', label: 'Institutional' },
    { id: '', label: 'General (coming soon)', disabled: true },
  ];

  protected readonly loginForm = new FormGroup({
    role: new FormControl<LoginRole | ''>('', { nonNullable: true, validators: [Validators.required] }),
    identifier: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.maxLength(254),
        emailOrCensusCode,
        ...IDENTIFIER_SECURITY_VALIDATORS,
      ],
    }),
    password: new FormControl('', {
      nonNullable: true,
      validators: [
        Validators.required,
        Validators.minLength(6),
        Validators.maxLength(128),
        ...PASSWORD_SECURITY_VALIDATORS,
      ],
    }),
  });

  protected readonly selectedRole = signal<LoginRole | ''>('');
  private readonly isUlb = computed(() => this.selectedRole() === 'ULB');

  // ULBs sign in with their census code; every other role with an email address.
  protected readonly cardSubtitle = computed(() =>
    this.isUlb() ? 'ULBs sign in with their census code.' : 'Use your official email address.',
  );
  protected readonly identifierLabel = computed(() => (this.isUlb() ? 'Census code' : 'Email address'));
  protected readonly identifierPlaceholder = computed(() => (this.isUlb() ? 'e.g. 800442' : 'you@gov.in'));
  protected readonly identifierType = computed(() => (this.isUlb() ? 'text' : 'email'));
  protected readonly identifierInputMode = computed(() => (this.isUlb() ? 'numeric' : 'email'));
  protected readonly identifierAutocomplete = computed(() => (this.isUlb() ? 'off' : 'username'));
  protected readonly identifierRequiredMessage = computed(() =>
    this.isUlb() ? 'Census code is required.' : 'Email address is required.',
  );

  // ─── Lifecycle ────────────────────────────────────────────────────────────────

  ngOnInit(): void {
    this.setLoginType();
    this.xvifcService.clearResolvedContext();
    // Fresh Google client on every visit — one left over from before a login/logout round trip
    // hands back blank tokens ("reCAPTCHA verification failed").
    this.loginService.resetRecaptcha();
    this.loginService.showRecaptchaBadge();
  }

  ngOnDestroy(): void {
    this.loginService.hideRecaptchaBadge();
    this.loginService.teardownRecaptcha();
  }

  // ─── Route type detection ─────────────────────────────────────────────────────

  setLoginType(): void {
    this.route.queryParams.subscribe(({ type }) => {
      if (LOGIN_TYPES.includes(type)) this.typeKey.set(type);
    });

    this.route.paramMap.subscribe((params) => {
      const type = params.get('type') as LoginType;
      if (!LOGIN_TYPES.includes(type)) return;

      if (type === '15thFC' || type === 'ranking' || type === 'state-dashboard') {
        sessionStorage.removeItem(POST_LOGIN_KEY);
      } else if (type === '16thFC' || type === 'XVIFC') {
        sessionStorage.removeItem('postLoginNavigation');
      }
      this.typeKey.set(type);
    });
  }

  // ─── Form ─────────────────────────────────────────────────────────────────────

  protected onRoleChange(): void {
    const role = this.loginForm.controls.role.value;
    if (role === this.selectedRole()) return;
    this.selectedRole.set(role);
    // A census code is not an email (and the other way round), so a value typed for the
    // previous role would only fail validation.
    this.loginForm.controls.identifier.reset('');
    this.updateIdentifierValidators(role);
    this.errorMessage.set('');
  }

  protected hasControlError(name: LoginControlName, errorKey?: string): boolean {
    const ctrl = this.loginForm.controls[name];
    if (!(ctrl.touched || this.isSubmitted)) return false;
    return errorKey ? ctrl.hasError(errorKey) : ctrl.invalid;
  }

  /** The one message to show under the identifier field, if any. */
  protected readonly identifierError = (): string | null => {
    if (this.hasControlError('identifier', 'required')) return this.identifierRequiredMessage();
    if (this.hasControlError('identifier', 'maxlength')) return 'Input is too long.';
    if (this.hasControlError('identifier', 'unsafeInput')) return 'Input contains invalid characters.';
    if (this.hasControlError('identifier', 'invalidIdentifier'))
      return 'Enter a valid email address or numeric census code.';
    if (
      this.hasControlError('identifier', 'minlength') ||
      this.hasControlError('identifier', 'emailNotAllowed') ||
      this.hasControlError('identifier', 'email')
    )
      return this.isUlb() ? 'Enter a valid census code.' : 'Enter a valid email address.';
    return null;
  };

  /** The one message to show under the password field, if any. */
  protected readonly passwordError = (): string | null => {
    if (this.hasControlError('password', 'required')) return 'Password is required.';
    if (this.hasControlError('password', 'minlength')) return 'Password must be at least 6 characters.';
    if (this.hasControlError('password', 'maxlength')) return 'Password is too long.';
    if (this.hasControlError('password', 'unsafeInput')) return 'Password contains invalid characters.';
    return null;
  };

  protected togglePasswordVisibility(): void {
    this.isPasswordVisible = !this.isPasswordVisible;
  }

  protected onForgotPassword(event: Event): void {
    event.preventDefault();
    const type = this.typeKey();
    void this.router.navigate(type ? ['/auth/reset-password', type] : ['/auth/reset-password']);
  }

  /** '#' marks a page that does not exist yet; with <base href="/"> it would reload the site root. */
  protected onLink(event: Event, href: string | undefined): void {
    if (href === '#') event.preventDefault();
  }

  // ─── Submit ───────────────────────────────────────────────────────────────────

  protected onSubmit(): void {
    this.isSubmitted = true;
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }
    if (this.isSubmitting()) return;

    this.isSubmitting.set(true);
    this.errorMessage.set('');

    const { identifier, password, role } = this.loginForm.getRawValue();

    this.loginService
      .signInWithPassword(identifier.trim(), password, role, this.typeKey())
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: () => {
          void this.loginService.navigateAfterLogin();
        },
        error: (err: { error?: { message?: string }; message?: string }) => {
          // err.error.message is an HttpErrorResponse from the backend; err.message is a plain
          // Error thrown client-side (e.g. RecaptchaService.execute()'s blank-token rejection,
          // once retry(1) in signInWithPassword has also given up) — check both.
          const message = err?.error?.message ?? err?.message;
          // Every failure gets a fresh Google client for the next attempt.
          this.loginService.resetRecaptcha();
          // Cantonment-Board ULBs get sent straight to the dedicated not-eligible page.
          if (message === 'Cantonment boards are not eligible for XVIFC') {
            void this.router.navigate(['/xvifc-not-eligible']);
            return;
          }
          this.errorMessage.set(message ?? 'Incorrect email or password.');
        },
      });
  }

  // ─── Private ─────────────────────────────────────────────────────────────────

  private updateIdentifierValidators(role: LoginRole | ''): void {
    const ctrl = this.loginForm.controls.identifier;
    if (role === 'ULB') {
      ctrl.setValidators([
        Validators.required,
        Validators.minLength(6), // census codes are at least 6 digits
        Validators.maxLength(254),
        noEmailFormat,
        ...IDENTIFIER_SECURITY_VALIDATORS,
      ]);
    } else if (role) {
      ctrl.setValidators([
        Validators.required,
        Validators.maxLength(254),
        Validators.email,
        ...IDENTIFIER_SECURITY_VALIDATORS,
      ]);
    } else {
      ctrl.setValidators([
        Validators.required,
        Validators.maxLength(254),
        emailOrCensusCode,
        ...IDENTIFIER_SECURITY_VALIDATORS,
      ]);
    }
    ctrl.updateValueAndValidity();
  }
}
