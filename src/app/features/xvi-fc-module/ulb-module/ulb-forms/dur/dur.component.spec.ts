import { LOCKED_BANNER_MESSAGE, durEffectiveDecision } from './dur.component';

// No component test harness exists yet for DurComponent (a large, dependency-heavy component) -
// this covers just the LOCKED_BANNER_MESSAGE map the dynamic year access exemption fix touched,
// rather than standing up a full TestBed just for one new entry.
describe('DurComponent LOCKED_BANNER_MESSAGE', () => {
  it('shows an exemption-specific message for EXEMPTED_ACKNOWLEDGED (12)', () => {
    expect(LOCKED_BANNER_MESSAGE[12]).toBe('Your ULB has been exempted from this requirement. No submission is needed.');
  });

  it('still has the pre-existing messages for the other locked statuses', () => {
    expect(LOCKED_BANNER_MESSAGE[3]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[5]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[7]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[8]).toBeDefined();
  });
});

describe('durEffectiveDecision', () => {
  const approved = { status: 'APPROVED' as const, note: null };

  it('treats every returned status as RETURNED, though stateDecision stays APPROVED after a MoHUA, PMU or SO return', () => {
    for (const status of [4, 6, 14, 16]) {
      expect(durEffectiveDecision(status, approved)?.status).withContext(String(status)).toBe('RETURNED');
    }
  });

  it("keeps the State's decision on any other status", () => {
    expect(durEffectiveDecision(8, approved)).toBe(approved);
    expect(durEffectiveDecision(15, approved)).toBe(approved);
    expect(durEffectiveDecision(2, null)).toBeNull();
  });

  it('locks 15 with the MoHUA wording, as 5', () => {
    expect(LOCKED_BANNER_MESSAGE[15]).toBe(LOCKED_BANNER_MESSAGE[5]);
  });
});
