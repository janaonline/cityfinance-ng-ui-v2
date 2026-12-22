import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { Navigation, Router, provideRouter } from '@angular/router';
import { readEligibilityReturn } from './eligibility-return.util';

const ELIGIBILITY_URL = '/xvifc/y1/mohua/claims-submission/s1/ulb-eligibility?batch=2';

describe('readEligibilityReturn', () => {
  let router: Router;
  let location: Location;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    router = TestBed.inject(Router);
    location = TestBed.inject(Location);
  });

  const arriving = (trigger: 'imperative' | 'popstate', url: string, previousUrl: string | null): Navigation =>
    ({
      trigger,
      extras: { state: { ulbEligibilityUrl: url } },
      previousNavigation: previousUrl ? { finalUrl: router.parseUrl(previousUrl) } : null,
    }) as unknown as Navigation;

  it('goes back in history when a click came straight from the eligibility page', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue(arriving('imperative', ELIGIBILITY_URL, ELIGIBILITY_URL));

    const result = readEligibilityReturn(router, location);

    expect(result.viaHistory).toBeTrue();
    expect(router.serializeUrl(result.link!)).toBe(ELIGIBILITY_URL);
  });

  it('uses the stored link, not history, when the page was reached by Back or Forward', () => {
    // On popstate the previous navigation is the page the user left, not the history entry before this one.
    spyOn(router, 'getCurrentNavigation').and.returnValue(arriving('popstate', ELIGIBILITY_URL, ELIGIBILITY_URL));

    const result = readEligibilityReturn(router, location);

    expect(result.viaHistory).toBeFalse();
    expect(router.serializeUrl(result.link!)).toBe(ELIGIBILITY_URL);
  });

  it('uses the stored link when the previous page was another eligibility view', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue(
      arriving('imperative', ELIGIBILITY_URL, ELIGIBILITY_URL.replace('batch=2', 'batch=3')),
    );

    expect(readEligibilityReturn(router, location).viaHistory).toBeFalse();
  });

  it('ignores a URL that is not an in-app eligibility page', () => {
    spyOn(router, 'getCurrentNavigation').and.returnValue(
      arriving('imperative', 'https://example.com/ulb-eligibility', null),
    );

    expect(readEligibilityReturn(router, location)).toEqual({ link: null, viaHistory: false });
  });
});
