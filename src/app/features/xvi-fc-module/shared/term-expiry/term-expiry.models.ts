/** An Elected Body term against a cutoff (computed by the API, never stored). */
export type TermExpiryState = 'ENDED' | 'FLAGGED' | 'OK' | 'NA';

export interface TermExpiry {
  state: TermExpiryState;
  /** YYYY-MM-DD; null when the end date is missing. */
  expiresOn: string | null;
  /** Days from today (IST); negative once ended. */
  daysLeft: number | null;
  /** SO table only: ended after the letter was submitted. */
  afterSubmission?: boolean;
}

/** The cutoff in use and the choices around it, all days YYYY-MM-DD. */
export interface TermExpiryView {
  today: string;
  cutoff: string;
  defaultCutoff: string;
  flagWithin: string;
  filterWindows: string[];
  /** Ended terms can't be claimed. */
  blocksEnded: boolean;
}

const TOKEN = /^([1-9]\d{0,3})([dwmy])$/;
const UNIT_LABELS: Record<string, [string, string]> = {
  d: ['day', 'days'],
  w: ['week', 'weeks'],
  m: ['month', 'months'],
  y: ['year', 'years'],
};
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "1w" -> "1 week", "3m" -> "3 months"; the token itself when unreadable. */
export function windowLabel(token: string): string {
  const match = TOKEN.exec(token);
  if (!match) return token;
  const n = Number(match[1]);
  return `${n} ${UNIT_LABELS[match[2]][n === 1 ? 0 : 1]}`;
}

/** The day `token` after `isoDay` (months clamp to the month end, like the API); null when unreadable. */
export function addWindow(isoDay: string, token: string): string | null {
  const match = TOKEN.exec(token);
  const start = new Date(`${isoDay}T00:00:00Z`);
  if (!match || Number.isNaN(start.getTime())) return null;
  const n = Number(match[1]);
  const unit = match[2];
  if (unit === 'd' || unit === 'w') {
    start.setUTCDate(start.getUTCDate() + n * (unit === 'w' ? 7 : 1));
    return start.toISOString().slice(0, 10);
  }
  const months = n * (unit === 'y' ? 12 : 1);
  const target = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(start.getUTCDate(), lastDay));
  return target.toISOString().slice(0, 10);
}

/** "2026-12-29" -> "29 Dec 2026". */
export function formatTermDay(isoDay: string | null | undefined): string {
  const match = isoDay ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDay) : null;
  if (!match) return '';
  return `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}`;
}

function whenText(daysLeft: number | null): string {
  if (daysLeft === null) return '';
  if (daysLeft === 0) return 'today';
  if (daysLeft === 1) return 'tomorrow';
  return `in ${daysLeft} days`;
}

/** Short text for the Elected Body Term column: "Ended", "Ends in 4 days", "End date missing". */
export function termExpiryText(expiry: TermExpiry): string {
  if (expiry.state === 'ENDED') return expiry.expiresOn ? 'Ended' : 'End date missing';
  return `Ends ${whenText(expiry.daysLeft)}`.trim();
}

/** Full text where no column names the term: "Elected body term ends in 4 days (26 Dec 2026)". */
export function termExpiryFullText(expiry: TermExpiry): string {
  const day = formatTermDay(expiry.expiresOn);
  if (expiry.state === 'ENDED') return day ? `Elected body term ended on ${day}` : 'Elected body term end date missing';
  return `Elected body term ends ${whenText(expiry.daysLeft)} (${day})`;
}

/** Hover text: the full text, plus what the reader can do about it. */
export function termExpiryTooltip(expiry: TermExpiry): string {
  const full = termExpiryFullText(expiry);
  if (expiry.state !== 'ENDED') return full;
  if (!expiry.expiresOn) return `${full}. Update the election details.`;
  return expiry.afterSubmission ? `${full}, after the claim letter was submitted` : full;
}

/** "29 Dec 2026 (1 week from today)", or just the day for a picked date. */
export function cutoffText(view: TermExpiryView): string {
  const day = formatTermDay(view.cutoff);
  const window = view.filterWindows.find((token) => addWindow(view.today, token) === view.cutoff);
  return window ? `${day} (${windowLabel(window)} from today)` : day;
}

/** The return remark offered by default; the reviewer can edit it. */
export function defaultTermReturnRemark(view: TermExpiryView): string {
  return `Elected body term ends before ${formatTermDay(view.cutoff)}. Update with the latest election details.`;
}
