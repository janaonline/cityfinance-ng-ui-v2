import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { LandingComponent } from './landing.component';

describe('LandingComponent', () => {
  let component: LandingComponent;
  let fixture: ComponentFixture<LandingComponent>;

  async function createComponent(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [LandingComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(LandingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function titles(): string[] {
    return component['sections']().flatMap((s) => s.cards.map((c) => c.title));
  }

  afterEach(() => {
    localStorage.removeItem('userData');
  });

  it('should create', async () => {
    await createComponent();
    expect(component).toBeTruthy();
  });

  it('puts the announcements above every module card', async () => {
    await createComponent();
    const column = (fixture.nativeElement as HTMLElement).querySelector('.landing__column');
    expect(column?.firstElementChild?.tagName).toBe('APP-LATEST-ANNOUNCEMENTS-CARD');
  });

  it('shows only the cards open to every role when no role is known', async () => {
    await createComponent();

    expect(titles()).toEqual([
      'XV-FC Data Review',
      'Discussion Board',
      'Newsletters',
      'Public Disclosure',
      'Community of Practitioners',
      'Best Practices',
      'Learning Module',
      'Events and News',
    ]);
  });

  it('groups cards under the prototype headings, in order', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'STATE', name: 'S', stateName: 'Kerala' }));
    await createComponent();

    expect(component['sections']().map((s) => s.title)).toEqual([
      'ULB Data Hub',
      'Finance Commission Modules',
      'Platform',
      'Community of Practice',
      'Older Modules',
    ]);
  });

  it('drops a bucket whose cards are all hidden for the role', async () => {
    await createComponent();

    const sectionTitles = component['sections']().map((s) => s.title);
    expect(sectionTitles).not.toContain('ULB Data Hub');
    expect(sectionTitles).not.toContain('Older Modules');
  });

  it('shows XVI-FC and XV-FC Grants, but not ULB Data Hub, for a ULB outside the pilot states', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'ULB', name: 'Test ULB', stateName: 'Bihar' }));
    await createComponent();

    expect(titles()).toContain('XVI-FC Grants');
    expect(titles()).toContain('XV-FC Grants');
    expect(titles()).not.toContain('ULB Data Hub');
  });

  it('shows ULB Data Hub for MoHUA regardless of state', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'MoHUA', name: 'Test MoHUA' }));
    await createComponent();

    expect(titles()).toContain('ULB Data Hub');
  });

  it('shows ULB Data Hub for a ULB in a pilot state', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'ULB', name: 'Test ULB', stateName: 'Kerala' }));
    await createComponent();

    expect(titles()).toContain('ULB Data Hub');
  });

  it('lists State Dashboard under Older Modules for a State user, without a link', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'STATE', name: 'Test State' }));
    await createComponent();

    const older = component['sections']().find((s) => s.title === 'Older Modules');
    const stateDashboard = older?.cards.find((c) => c.title === 'State Dashboard');
    expect(stateDashboard?.status).toBe('pendingReview');
    expect(stateDashboard && component['isOpenable'](stateDashboard)).toBeFalse();

    const anchors = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLAnchorElement>('a.card'));
    expect(anchors.some((a) => a.textContent?.includes('State Dashboard'))).toBeFalse();
  });

  it('shows a Delhi ULB the announcements and only the ULB Data Submission card', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'ULB', name: 'NDMC', stateCode: 'DL' }));
    await createComponent();

    expect(titles()).toEqual(['Excel Data Submission']);
    expect((fixture.nativeElement as HTMLElement).querySelector('app-latest-announcements-card')).not.toBeNull();
    const hub = component['sections']().find((s) => s.cards.some((c) => c.title === 'Excel Data Submission'));
    expect(hub?.title).toBe('ULB Data Hub');
    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.card[href*="xvifc/year"]');
    expect(link?.getAttribute('href')).toBe('/xvifc/year?next=data-submission');
  });

  it('keeps ULB Data Submission away from every other ULB', async () => {
    localStorage.setItem(
      'userData',
      JSON.stringify({ role: 'ULB', name: 'Test ULB', stateCode: 'AP', stateName: 'Andhra Pradesh' }),
    );
    await createComponent();

    expect(titles()).not.toContain('Excel Data Submission');
    expect(titles()).toContain('XVI-FC Grants');
  });

  it('links Discussion Board to the forum', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'ULB', name: 'Test ULB' }));
    await createComponent();

    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>('a.card[href="/forum"]');
    expect(link?.textContent).toContain('Discussion Board');
  });

  it('has no sign-out button of its own (the navbar account menu owns logout)', async () => {
    localStorage.setItem('userData', JSON.stringify({ role: 'MoHUA', name: 'Test MoHUA' }));
    await createComponent();

    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Sign out');
  });
});
