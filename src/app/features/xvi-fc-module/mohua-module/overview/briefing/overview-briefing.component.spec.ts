import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ClaimLettersOverview } from '../../claims-submission/claims-submission.models';
import { OverviewTotals } from '../overview.models';
import { OverviewBriefingComponent } from './overview-briefing.component';

const totals: OverviewTotals = { stateCount: 1, ulbsCovered: 30, allocation: 37272, instalment1: 18636 };

const stage = { claims: 0, states: 0, amount: 0 };
const overview = (extra: Partial<ClaimLettersOverview> = {}): ClaimLettersOverview => ({
  totalAllocation: 0,
  stateCount: 1,
  submitted: stage,
  underReview: stage,
  approved: { claims: 1, states: 1, amount: 10_056_000_000 },
  returned: stage,
  ...extra,
});

describe('OverviewBriefingComponent', () => {
  const create = (claims: ClaimLettersOverview | null) => {
    TestBed.configureTestingModule({ imports: [OverviewBriefingComponent], providers: [provideNoopAnimations()] });
    const fixture = TestBed.createComponent(OverviewBriefingComponent);
    fixture.componentRef.setInput('rows', []);
    fixture.componentRef.setInput('totals', totals);
    fixture.componentRef.setInput('claims', claims);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  // Each line of the card as the user reads it: the value line (with the State count), then the label.
  const recommendedText = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('[data-cy="overview-recommended-to-doe"] > *')).map((el) =>
      el.textContent?.replace(/\s+/g, ' ').trim(),
    );
  const soonLabels = (host: HTMLElement) =>
    Array.from(host.querySelectorAll('.ob-stat--soon span')).map((el) => el.textContent?.trim());

  it('shows the signed OMs as Recommended to DoE, with the number of States', () => {
    const host = create(overview({ recommendedToDoe: { oms: 1, states: 1, ulbs: 34, amount: 10_056_000_000 } }));

    expect(recommendedText(host)).toEqual(['₹1,005.6 cr · 1 state', 'Recommended to DoE']);
  });

  it('keeps the card to two lines like the status cards beside it', () => {
    const host = create(overview({ recommendedToDoe: { oms: 1, states: 1, ulbs: 34, amount: 10_056_000_000 } }));
    const card = host.querySelector('[data-cy="overview-recommended-to-doe"]');

    expect(card?.children.length).toBe(2);
    expect(card?.querySelector('b .ob-stat__sub')?.textContent?.trim()).toBe('· 1 state');
  });

  it('says how many States when there are several', () => {
    const host = create(overview({ recommendedToDoe: { oms: 3, states: 2, ulbs: 50, amount: 20_000_000_000 } }));

    expect(recommendedText(host)).toEqual(['₹2,000 cr · 2 states', 'Recommended to DoE']);
  });

  it('shows ₹0 cr before any signed OM is uploaded', () => {
    const host = create(overview({ recommendedToDoe: { oms: 0, states: 0, ulbs: 0, amount: 0 } }));

    expect(recommendedText(host)).toEqual(['₹0 cr · No signed OM yet', 'Recommended to DoE']);
  });

  it('shows "--", never "Coming soon", while the claim figures are missing', () => {
    expect(recommendedText(create(null))).toEqual(['--', 'Recommended to DoE']);

    TestBed.resetTestingModule();
    // An API released before TS-1623 sends no figure.
    expect(recommendedText(create(overview()))).toEqual(['--', 'Recommended to DoE']);
  });

  it('keeps Released by DoE as "Coming soon"', () => {
    const host = create(overview({ recommendedToDoe: { oms: 1, states: 1, ulbs: 34, amount: 10_056_000_000 } }));

    expect(soonLabels(host)).toEqual(['Released by DoE']);
    expect(host.querySelector('.ob-stat--soon b')?.textContent?.trim()).toBe('Coming soon');
  });
});
