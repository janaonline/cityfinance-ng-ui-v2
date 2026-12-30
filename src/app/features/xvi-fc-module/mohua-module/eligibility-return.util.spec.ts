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

  const arrivingWith = (url: string): void => {
    spyOn(router, 'getCurrentNavigation').and.returnValue({
      extras: { state: { ulbEligibilityUrl: url } },
    } as unknown as Navigation);
  };

  it('reads the URL a click on the eligibility page passed along, filters included', () => {
    arrivingWith(ELIGIBILITY_URL);

    expect(router.serializeUrl(readEligibilityReturn(router, location)!)).toBe(ELIGIBILITY_URL);
  });

  it('reads it from the browser history after a refresh', () => {
    spyOn(location, 'getState').and.returnValue({ ulbEligibilityUrl: ELIGIBILITY_URL });

    expect(router.serializeUrl(readEligibilityReturn(router, location)!)).toBe(ELIGIBILITY_URL);
  });

  it('ignores a URL that is not an in-app eligibility page', () => {
    arrivingWith('https://example.com/ulb-eligibility');

    expect(readEligibilityReturn(router, location)).toBeNull();
  });
});
