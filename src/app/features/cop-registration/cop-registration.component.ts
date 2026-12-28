import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';

import { MaterialModule } from '../../material.module';
import { CopHowItWorksComponent } from './cop-how-it-works/cop-how-it-works.component';
import {
  COP_ERROR_CODES,
  CopApiError,
  CopOptions,
  CopProfileHolder,
  CopProfileResult,
  CopRegisterResult,
  CopStep,
} from './cop-registration.models';
import { CopRegistrationService } from './cop-registration.service';
import { CopStep1Component } from './cop-step1/cop-step1.component';
import { CopStep2Component } from './cop-step2/cop-step2.component';

export type CopScreen = 'step1' | 'mid' | 'midEmailed' | 'step2' | 'done' | 'linkError';

/** The step of "How it works" each screen belongs to. */
const SCREEN_STEP: Record<CopScreen, CopStep> = {
  step1: 1,
  linkError: 1,
  mid: 2,
  midEmailed: 2,
  step2: 2,
  done: 3,
};

/** The emailed link: /cop-registration#profile=<token> (a fragment, so the token never reaches a server log). */
const PROFILE_FRAGMENT = /^#profile=([0-9a-f]{24}\.[0-9a-f]{32}\.[0-9a-f]{64})$/;

/**
 * Public Community of Practitioners registration (route `/cop-registration`, no sign-in), in two steps on one
 * page. Step 1 ("Register") is always accepted when valid (there is no experience check); the person then
 * does Step 2 now, or later from the link we email. Step 2 ("Complete your profile") sends the application to MoHUA's review.
 */
@Component({
  selector: 'app-cop-registration',
  standalone: true,
  imports: [MaterialModule, CopHowItWorksComponent, CopStep1Component, CopStep2Component],
  templateUrl: './cop-registration.component.html',
  styleUrl: './cop-registration.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopRegistrationComponent implements OnInit {
  private readonly api = inject(CopRegistrationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly document = inject(DOCUMENT);
  private readonly destroyRef = inject(DestroyRef);

  readonly options = signal<CopOptions | null>(null);
  readonly optionsError = signal('');

  readonly screen = signal<CopScreen>('step1');
  readonly currentStep = computed(() => SCREEN_STEP[this.screen()]);
  /** True while an emailed link is being checked. */
  readonly openingLink = signal(false);

  /** The Step 2 link and whose it is. */
  readonly profileToken = signal('');
  readonly holder = signal<CopProfileHolder | null>(null);

  readonly linkError = signal<string>('');
  /** A link check failed for another reason (connection, server): the link is kept for "Try again". */
  readonly lookupError = signal('');
  readonly done = signal<CopProfileResult | null>(null);
  readonly sendingLink = signal(false);
  readonly midError = signal('');

  /** The link being checked, kept so a failed check can be retried (the address bar no longer has it). */
  private pendingToken = '';
  /** Bumped by every link check, so only the latest one may change the page. */
  private lookupGeneration = 0;

  ngOnInit(): void {
    this.loadOptions();
    this.openLinkFromUrl();
    const onHash = () => this.openLinkFromUrl();
    this.document.defaultView?.addEventListener('hashchange', onHash);
    this.destroyRef.onDestroy(() => this.document.defaultView?.removeEventListener('hashchange', onHash));
  }

  loadOptions(): void {
    this.optionsError.set('');
    this.api.getOptions().subscribe({
      next: (opts) => this.options.set(opts),
      error: () => {
        // A reload for new consent wording keeps the form; only a first load shows the error.
        if (!this.options()) this.optionsError.set('The form could not load. Check your connection and try again.');
      },
    });
  }

  // ─── Step 1 outcomes ─────────────────────────────────────────────────────────

  onRegistered(result: CopRegisterResult): void {
    this.profileToken.set(result.profileToken);
    this.holder.set({ name: result.name, email: result.email });
    this.midError.set('');
    this.show('mid');
  }

  // ─── The choice after Step 1 ─────────────────────────────────────────────────

  continueNow(): void {
    // While "Do this later" is sending, its answer would replace Step 2 (and the answers in it).
    if (this.sendingLink()) return;
    this.show('step2');
  }

  /** "Do this later": email the Step 2 link now. */
  doLater(): void {
    const token = this.profileToken();
    this.sendingLink.set(true);
    this.midError.set('');
    // The answer belongs to this choice screen: ignore it if the page has moved on (another link opened).
    const stillHere = () => this.screen() === 'mid' && this.profileToken() === token;
    this.api.sendLinkLater(token).subscribe({
      next: (res) => {
        this.sendingLink.set(false);
        if (!stillHere()) return;
        this.holder.update((h) => (h ? { ...h, email: res.email } : h));
        this.show('midEmailed');
      },
      error: () => {
        this.sendingLink.set(false);
        if (!stillHere()) return;
        this.midError.set('We could not email the link. Try again, or continue to your profile now.');
      },
    });
  }

  // ─── Step 2 outcomes ─────────────────────────────────────────────────────────

  onSaved(result: CopProfileResult): void {
    this.done.set(result);
    this.profileToken.set('');
    this.show('done');
  }

  onLinkFailed(code: string): void {
    this.linkError.set(code);
    this.show('linkError');
  }

  /** Back to Step 1 (from a link that no longer works). */
  startAgain(): void {
    this.linkError.set('');
    this.show('step1');
  }

  // ─── The emailed link ────────────────────────────────────────────────────────

  /** Opens Step 2 when the page was opened from the emailed link; otherwise leaves the page as it is. */
  private openLinkFromUrl(): void {
    const win = this.document.defaultView;
    const match = PROFILE_FRAGMENT.exec(win?.location.hash ?? '');
    if (!win || !match) return;
    // Take the token out of the address bar, so it is not copied, bookmarked or shared by mistake.
    win.history.replaceState(win.history.state, '', win.location.pathname + win.location.search);
    this.openLink(match[1]);
  }

  /** "Try again" after a link check that failed for a reason other than the link itself. */
  retryLink(): void {
    if (this.pendingToken) this.openLink(this.pendingToken);
  }

  /**
   * Checks a link and opens Step 2 for its holder. Only the latest check may change the page: an earlier
   * answer that arrives late is ignored, so it cannot replace a newer link or its holder.
   */
  private openLink(token: string): void {
    const generation = ++this.lookupGeneration;
    this.pendingToken = token;
    this.lookupError.set('');
    this.openingLink.set(true);
    this.api.getProfile(token).subscribe({
      next: (holder) => {
        if (generation !== this.lookupGeneration) return;
        this.openingLink.set(false);
        this.pendingToken = '';
        this.profileToken.set(token);
        this.holder.set(holder);
        this.show('step2', true);
      },
      error: (err: HttpErrorResponse) => {
        if (generation !== this.lookupGeneration) return;
        this.openingLink.set(false);
        const code = (err.error as CopApiError | null)?.code;
        if (code === COP_ERROR_CODES.LINK_EXPIRED || code === COP_ERROR_CODES.LINK_INVALID) {
          this.pendingToken = '';
          this.onLinkFailed(code);
          return;
        }
        // Not an answer about the link (no connection, server error): the link may still work.
        this.lookupError.set('Could not open your profile. Check your connection and try again.');
      },
    });
  }

  /** Shows one screen, scrolls the card into view and moves focus to its heading. */
  private show(screen: CopScreen, noScroll = false): void {
    this.screen.set(screen);
    setTimeout(() => {
      const card = this.host.nativeElement.querySelector<HTMLElement>('.cop-card');
      if (!card) return;
      if (!noScroll) card.scrollIntoView({ block: 'start', behavior: 'smooth' });
      card.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
    });
  }
}
