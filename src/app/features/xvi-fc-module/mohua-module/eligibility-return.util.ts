import { Location } from '@angular/common';
import { Router, UrlTree } from '@angular/router';

/**
 * The ULB Eligibility page's URL, filters included, when this page was opened from it; else null. The Back button needs
 * it only after a refresh, when the page before is no longer known. That page passes it as navigation state
 * (`ulbEligibilityUrl`) on its ULB and Batch links. Call it while the page is being created: a refresh restores the
 * state from `history.state`. Only an in-app URL of that page is accepted.
 */
export function readEligibilityReturn(router: Router, location: Location): UrlTree | null {
  const state = (router.getCurrentNavigation()?.extras.state ?? location.getState()) as {
    ulbEligibilityUrl?: unknown;
  } | null;
  const url = state?.ulbEligibilityUrl;
  if (typeof url !== 'string' || !url.startsWith('/') || !url.includes('/ulb-eligibility')) {
    return null;
  }
  return router.parseUrl(url);
}
