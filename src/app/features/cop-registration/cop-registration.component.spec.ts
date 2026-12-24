import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';

import { OtpAuthService } from '../../core/auth/auth.service';
import { CopRegistrationComponent } from './cop-registration.component';
import { CopRegistrationService } from './cop-registration.service';
import { COP_TEST_OPTIONS as OPTIONS, COP_TEST_PROFILE_TOKEN as TOKEN } from './testing/cop-test-data';

describe('CopRegistrationComponent', () => {
  let fixture: ComponentFixture<CopRegistrationComponent>;
  let component: CopRegistrationComponent;
  let api: jasmine.SpyObj<CopRegistrationService>;
  const startUrl = window.location.pathname + window.location.search;

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (): string => el().textContent ?? '';
  /** The "How it works" step marked as current. */
  const currentStep = (): string =>
    el().querySelector('.cop-path li[aria-current="step"] b')?.textContent?.trim() ?? '';

  function create(): void {
    fixture = TestBed.createComponent(CopRegistrationComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    api = jasmine.createSpyObj('CopRegistrationService', [
      'getOptions',
      'getCities',
      'getUlbs',
      'getProfile',
      'sendLinkLater',
      'completeProfile',
      'quiet',
    ]);
    api.getOptions.and.returnValue(of(OPTIONS));
    api.getUlbs.and.returnValue(of([]));
    api.sendLinkLater.and.returnValue(of({ email: 'asha@example.com' }));
    api.getProfile.and.returnValue(of({ name: 'Asha Rao', email: 'asha@example.com' }));

    await TestBed.configureTestingModule({
      imports: [CopRegistrationComponent],
      providers: [
        provideNoopAnimations(),
        { provide: CopRegistrationService, useValue: api },
        { provide: OtpAuthService, useValue: jasmine.createSpyObj('OtpAuthService', ['sendOtp', 'verifyContactOtp']) },
      ],
    }).compileComponents();
  });

  afterEach(() => window.history.replaceState(null, '', startUrl));

  it('opens on Step 1, marked as the current step in "How it works"', () => {
    create();
    expect(text()).toContain('Step 1 of 2.');
    expect(currentStep()).toBe('Register');
    expect(el().querySelectorAll('.cop-path li.is-next').length).toBe(3);
  });

  it('shows a retry when the form cannot load', () => {
    api.getOptions.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    create();
    expect(text()).toContain('The form could not load.');
  });

  it('after Step 1: asks "now or later"; "Do this now" opens Step 2 for this person', fakeAsync(() => {
    create();
    component.onRegistered({ email: 'asha@example.com', name: 'Asha Rao', profileToken: TOKEN });
    fixture.detectChanges();
    flush();

    expect(text()).toContain('You are registered');
    expect(text()).toContain('Your mobile number and email address are verified.');
    expect(text()).toContain('Step 2: Complete your profile. Do you want to do this now or later?');
    expect(text()).toContain('MoHUA reviews your profile only after you complete it.');
    const buttons = Array.from(el().querySelectorAll('.cop-choice button')).map((b) => b.textContent?.trim());
    expect(buttons).toEqual(['Do this now', 'Do this later']);
    expect(currentStep()).toBe('Complete your profile');

    component.continueNow();
    fixture.detectChanges();
    flush();
    expect(text()).toContain('Step 2 of 2.');
    expect(text()).toContain('Registered as Asha Rao (asha@example.com).');
  }));

  it('"Do this later" emails the link and says so', fakeAsync(() => {
    create();
    component.onRegistered({ email: 'asha@example.com', name: 'Asha Rao', profileToken: TOKEN });
    component.doLater();
    fixture.detectChanges();
    flush();

    expect(api.sendLinkLater).toHaveBeenCalledWith(TOKEN);
    expect(text()).toContain('We have emailed you a link');
    expect(text()).toContain('We sent a link to asha@example.com.');
  }));

  it('after Step 2, says the application was received and when to expect a reply', fakeAsync(() => {
    create();
    component.onSaved({ email: 'asha@example.com', replyDays: 15 });
    fixture.detectChanges();
    flush();

    expect(text()).toContain('We have received your application');
    expect(text()).toContain('within 15 working days');
    expect(currentStep()).toBe('MoHUA reviews it');
  }));

  it('opens Step 2 from the emailed link and takes the token out of the address bar', () => {
    window.history.replaceState(null, '', `${startUrl}#profile=${TOKEN}`);
    create();

    expect(api.getProfile).toHaveBeenCalledWith(TOKEN);
    expect(window.location.hash).toBe('');
    expect(component.screen()).toBe('step2');
    expect(text()).toContain('Registered as Asha Rao (asha@example.com).');
  });

  it('says when the emailed link has expired, and how to get a new one', () => {
    api.getProfile.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { code: 'COP_LINK_EXPIRED' } })),
    );
    window.history.replaceState(null, '', `${startUrl}#profile=${TOKEN}`);
    create();

    expect(text()).toContain('This link has expired');
    expect(text()).toContain('Email me the link again');

    component.startAgain();
    fixture.detectChanges();
    expect(text()).toContain('Step 1 of 2.');
  });

  it('ignores a fragment that is not a profile link', () => {
    window.history.replaceState(null, '', `${startUrl}#profile=nope`);
    create();
    expect(api.getProfile).not.toHaveBeenCalled();
    expect(component.screen()).toBe('step1');
  });
});
