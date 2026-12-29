import { AnnouncementPayload, checkAnnouncement, countWords, fileError, istDay } from './announcements.models';

const valid: AnnouncementPayload = {
  title: 'Submit the claim letter',
  message: 'Please submit it by Friday.',
  audience: 'EVERYONE',
  roles: [],
  states: [],
  expiryDate: '2027-01-10',
};
const check = (change: Partial<AnnouncementPayload>) => checkAnnouncement({ ...valid, ...change }, '2027-01-01');

describe('announcement rules', () => {
  it('accepts a complete form', () => {
    expect(check({})).toEqual({});
    expect(check({ expiryDate: null })).toEqual({});
  });

  it('checks the title and message limits', () => {
    expect(check({ title: '  short  ' }).title).toContain('at least 8');
    expect(check({ title: 'a'.repeat(121) }).title).toContain('up to 120');
    expect(check({ message: ' \n ' }).message).toBe('Enter the message.');
    expect(check({ message: 'word '.repeat(250) }).message).toBeUndefined();
    expect(check({ message: 'word '.repeat(251) }).message).toContain('250 words');
  });

  it('needs a role or a State only for that audience', () => {
    expect(check({ audience: 'ROLES' })).toEqual({ roles: 'Select at least one role.' });
    expect(check({ audience: 'STATES' })).toEqual({ states: 'Select at least one State.' });
    expect(check({ audience: 'STATES', states: ['kl'] })).toEqual({});
  });

  it('needs an expiry date after today', () => {
    expect(check({ expiryDate: '' }).expiryDate).toBe('Select an expiry date.');
    expect(check({ expiryDate: '2027-01-01' }).expiryDate).toContain('after today');
    expect(check({ expiryDate: '2027-01-02' }).expiryDate).toBeUndefined();
  });

  it('uses the Indian calendar day', () => {
    // 18:29 UTC is 23:59 IST; one minute later it is the next day in India.
    expect(istDay(0, new Date('2026-12-31T18:29:00Z'))).toBe('2026-12-31');
    expect(istDay(0, new Date('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
    expect(istDay(30, new Date('2026-12-01T06:00:00Z'))).toBe('2026-12-31');
  });

  it('counts words and checks the file', () => {
    expect(countWords('  one two\nthree ')).toBe(3);
    expect(countWords('')).toBe(0);
    expect(fileError(new File(['x'], 'a.PDF'))).toBe('');
    expect(fileError(new File(['x'], 'a.docx'))).toContain('not a PDF');
    expect(fileError(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'a.pdf'))).toContain('5 MB');
  });
});
