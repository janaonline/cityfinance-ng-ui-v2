/**
 * `?next=<page>` on /xvifc/year (e.g. from a home-page card) lands the user on that ULB page
 * instead of Overview once year selection — and profile verification, if pending — is done.
 * Allow-listed so the query param can only point at known pages.
 */
export const XVIFC_NEXT_PARAM = 'next';

const NEXT_PAGES: readonly string[] = ['data-submission'];

export function resolveXvifcLandingPage(next: string | null | undefined): string {
  return next && NEXT_PAGES.includes(next) ? next : 'overview';
}

/**
 * Pages that don't depend on the XVI-FC year: year selection picks the current year by itself
 * and goes straight on, without showing the year picker. (The ULB Data Hub upload page lists
 * its own financial years from the backend.)
 */
const SKIP_YEAR_PICKER_PAGES: readonly string[] = ['data-submission'];

export function skipsYearPicker(next: string | null | undefined): boolean {
  return !!next && SKIP_YEAR_PICKER_PAGES.includes(next);
}

export function xvifcNextQueryParams(next: string | null | undefined): Record<string, string> {
  return next && NEXT_PAGES.includes(next) ? { [XVIFC_NEXT_PARAM]: next } : {};
}
