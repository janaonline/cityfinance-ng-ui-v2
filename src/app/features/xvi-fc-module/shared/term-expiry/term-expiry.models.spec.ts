import {
  addWindow,
  cutoffText,
  defaultTermReturnRemark,
  formatTermDay,
  termExpiryFullText,
  termExpiryText,
  termExpiryTooltip,
  windowLabel,
  TermExpiryView,
} from './term-expiry.models';

const view = (cutoff: string): TermExpiryView => ({
  today: '2026-12-22',
  cutoff,
  defaultCutoff: '2026-12-29',
  flagWithin: '1w',
  filterWindows: ['1w', '1m', '3m', '6m', '1y'],
  blocksEnded: true,
});

describe('term expiry helpers', () => {
  it('labels windows', () => {
    expect(windowLabel('1w')).toBe('1 week');
    expect(windowLabel('3m')).toBe('3 months');
    expect(windowLabel('1y')).toBe('1 year');
    expect(windowLabel('soon')).toBe('soon');
  });

  it('adds windows like the API, months clamped to the month end', () => {
    expect(addWindow('2026-12-22', '1w')).toBe('2026-12-29');
    expect(addWindow('2026-12-22', '1m')).toBe('2027-01-22');
    expect(addWindow('2027-01-31', '1m')).toBe('2027-02-28');
    expect(addWindow('2028-02-29', '1y')).toBe('2029-02-28');
    expect(addWindow('2026-12-22', '10d')).toBe('2027-01-01');
    expect(addWindow('2026-12-22', 'x')).toBeNull();
  });

  it('formats days', () => {
    expect(formatTermDay('2026-12-29')).toBe('29 Dec 2026');
    expect(formatTermDay(null)).toBe('');
  });

  it('describes a term', () => {
    expect(termExpiryText({ state: 'ENDED', expiresOn: '2026-12-20', daysLeft: -2 })).toBe('Ended');
    expect(termExpiryText({ state: 'ENDED', expiresOn: null, daysLeft: null })).toBe('End date missing');
    expect(termExpiryText({ state: 'FLAGGED', expiresOn: '2026-12-26', daysLeft: 4 })).toBe('Ends in 4 days');
    expect(termExpiryText({ state: 'FLAGGED', expiresOn: '2026-12-22', daysLeft: 0 })).toBe('Ends today');
    expect(termExpiryFullText({ state: 'FLAGGED', expiresOn: '2026-12-26', daysLeft: 4 })).toBe(
      'Elected body term ends in 4 days (26 Dec 2026)',
    );
    expect(termExpiryFullText({ state: 'ENDED', expiresOn: '2026-12-20', daysLeft: -2 })).toBe(
      'Elected body term ended on 20 Dec 2026',
    );
    expect(termExpiryFullText({ state: 'ENDED', expiresOn: null, daysLeft: null })).toBe(
      'Elected body term end date missing',
    );
    expect(termExpiryTooltip({ state: 'FLAGGED', expiresOn: '2026-12-23', daysLeft: 1 })).toBe(
      'Elected body term ends tomorrow (23 Dec 2026)',
    );
    expect(termExpiryTooltip({ state: 'ENDED', expiresOn: '2026-12-20', daysLeft: -2, afterSubmission: true })).toBe(
      'Elected body term ended on 20 Dec 2026, after the claim letter was submitted',
    );
    expect(termExpiryTooltip({ state: 'ENDED', expiresOn: null, daysLeft: null })).toBe(
      'Elected body term end date missing. Update the election details.',
    );
  });

  it('names the cutoff by its window when it is one', () => {
    expect(cutoffText(view('2026-12-29'))).toBe('29 Dec 2026 (1 week from today)');
    expect(cutoffText(view('2027-03-31'))).toBe('31 Mar 2027');
    expect(defaultTermReturnRemark(view('2026-12-29'))).toBe(
      'Elected body term ends before 29 Dec 2026. Update with the latest election details.',
    );
  });
});
