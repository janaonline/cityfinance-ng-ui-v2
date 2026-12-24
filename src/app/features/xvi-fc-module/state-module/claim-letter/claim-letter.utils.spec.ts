import { HttpErrorResponse } from '@angular/common/http';
import { ClaimLetterUlbOption, ClaimLetterUlbRow } from './claim-letter.models';
import {
  buildBatchNarrative,
  buildExemptionBadges,
  computeClaimDifferencePercentage,
  copiedLetterNote,
  copyReturnedLetterUlbs,
  formatClaimLetterBatchLabel,
  formatUnderReviewSuffix,
  inAnotherLetterText,
  refusedUlbsMessage,
  describeEligibilitySourceDescription,
  describeEligibilitySourceLabel,
  formatUlbBreakdown,
  humanizeToken,
  isClaimWithinVariance,
  readApiError,
} from './claim-letter.utils';

describe('readApiError', () => {
  it('reads an HttpErrorResponse body, joining a class-validator message array', () => {
    const api = readApiError({
      error: { statusCode: 400, message: ['a must be a number', 'b is required'], code: 'X' },
    });
    expect(api).toEqual({
      statusCode: 400,
      message: 'a must be a number b is required',
      messages: ['a must be a number', 'b is required'],
      code: 'X',
      errors: undefined,
    });
  });

  it('reads a thrown success:false response and keeps a well-formed errors map only', () => {
    expect(readApiError({ success: false, message: 'Bad.', errors: { a: [{ message: 'Too long.' }] } }).errors).toEqual(
      {
        a: [{ message: 'Too long.' }],
      },
    );
    expect(readApiError({ error: { message: 'Bad.', errors: { a: 'not a list' } } }).errors).toBeUndefined();
  });

  it('is empty-handed for an error without a body', () => {
    expect(readApiError(null)).toEqual({});
    expect(readApiError({ error: { statusCode: 500 } }).message).toBeUndefined();
  });

  it('ignores the HttpErrorResponse message when the body is not JSON or is empty', () => {
    expect(readApiError(new HttpErrorResponse({ status: 502, error: '<html>Bad Gateway</html>' }))).toEqual({});
    expect(readApiError(new HttpErrorResponse({ status: 504, error: null }))).toEqual({});
  });
});

describe('computeClaimDifferencePercentage', () => {
  it('returns 0 when allocation is 0 (avoids divide-by-zero)', () =>
    expect(computeClaimDifferencePercentage(0, 5)).toBe(0));
  it('returns a positive percentage when claimed exceeds allocation', () =>
    expect(computeClaimDifferencePercentage(10, 11)).toBeCloseTo(10, 5));
  it('returns a negative percentage when claimed is below allocation', () =>
    expect(computeClaimDifferencePercentage(10, 9)).toBeCloseTo(-10, 5));
  it('returns 0 when claimed equals allocation', () => expect(computeClaimDifferencePercentage(10, 10)).toBe(0));
});

describe('isClaimWithinVariance', () => {
  it('is true exactly at the lower 90% boundary', () => expect(isClaimWithinVariance(10, 9, 90, 110)).toBe(true));
  it('is true exactly at the upper 110% boundary', () => expect(isClaimWithinVariance(10, 11, 90, 110)).toBe(true));
  it('is false just below the lower boundary', () => expect(isClaimWithinVariance(10, 8.9, 90, 110)).toBe(false));
  it('is false just above the upper boundary', () => expect(isClaimWithinVariance(10, 11.1, 90, 110)).toBe(false));
  it('is true when claimed equals allocation', () => expect(isClaimWithinVariance(10, 10, 90, 110)).toBe(true));
  it('respects a configured non-default variance band', () => {
    expect(isClaimWithinVariance(10, 10, 100, 100)).toBe(true);
    expect(isClaimWithinVariance(10, 9.9, 100, 100)).toBe(false);
    expect(isClaimWithinVariance(10, 10.1, 100, 100)).toBe(false);
  });
});

describe('formatClaimLetterBatchLabel', () => {
  it('is the batch number for a letter that is not a resubmission', () =>
    expect(formatClaimLetterBatchLabel(2, 0)).toBe('2'));
  it('adds -R<n> for a letter built after a return', () => expect(formatClaimLetterBatchLabel(2, 1)).toBe('2-R1'));
});

describe('refusedUlbsMessage', () => {
  it('lists every code up to five, in the backend wording', () => {
    expect(refusedUlbsMessage(['802896'])).toBe("1 selected ULB can't be claimed in the current batch: 802896.");
    expect(refusedUlbsMessage(['802896', '802903'])).toBe(
      "2 selected ULBs can't be claimed in the current batch: 802896, 802903.",
    );
  });

  it('names only the first five past that', () => {
    const codes = Array.from({ length: 300 }, (_, i) => `c${i + 1}`);
    expect(refusedUlbsMessage(codes)).toBe(
      "300 selected ULBs can't be claimed in the current batch, including c1, c2, c3, c4 and c5.",
    );
  });
});

describe('inAnotherLetterText', () => {
  it("names the letter, with -R<n> after a return, and the State list's status", () => {
    expect(inAnotherLetterText({ batchNumber: 2, resubmissionNumber: 0, statusLabel: 'In Progress' })).toBe(
      'Already in Claim Letter 2 (In Progress).',
    );
    expect(inAnotherLetterText({ batchNumber: 1, resubmissionNumber: 1, statusLabel: 'Under Review by SO' })).toBe(
      'Already in Claim Letter 1-R1 (Under Review by SO).',
    );
  });

  it('stays generic when the letter could not be read', () =>
    expect(inAnotherLetterText({ batchNumber: null, resubmissionNumber: 0, statusLabel: null })).toBe(
      'Already in another claim letter.',
    ));
});

describe('humanizeToken', () => {
  it('title-cases an underscore-separated token', () =>
    expect(humanizeToken('DEVOLUTION_FORMULA')).toBe('Devolution Formula'));
  it('handles a single-word token', () => expect(humanizeToken('FAILED')).toBe('Failed'));
  it('handles a token with digits', () =>
    expect(humanizeToken('FORM_STATUS_3_NOT_ACCEPTED')).toBe('Form Status 3 Not Accepted'));
});

describe('describeEligibilitySourceLabel', () => {
  it('prefers displayLabel when the backend configured one', () =>
    expect(describeEligibilitySourceLabel({ formType: 'DEVOLUTION_FORMULA', displayLabel: 'Devolution Formula' })).toBe(
      'Devolution Formula',
    ));
  it('falls back to a humanized formType when displayLabel is absent', () =>
    expect(describeEligibilitySourceLabel({ formType: 'SFC_STATUS' })).toBe('Sfc Status'));
});

describe('describeEligibilitySourceDescription', () => {
  it('prefers displayDescription when the backend configured one', () =>
    expect(
      describeEligibilitySourceDescription({
        formType: 'DEVOLUTION_FORMULA',
        displayDescription: 'Devolution Formula must be submitted by the state.',
      }),
    ).toBe('Devolution Formula must be submitted by the state.'));
  it('falls back to a generated "must be submitted" sentence when displayDescription is absent', () =>
    expect(describeEligibilitySourceDescription({ formType: 'SFC_STATUS' })).toBe(
      'Sfc Status must be submitted by the state.',
    ));
  it('appends the ULB count breakdown in parentheses when ulbBreakdown is present', () =>
    expect(
      describeEligibilitySourceDescription({
        formType: 'ELECTED_BODY',
        displayDescription: 'Elected Body constitution must be submitted by the state.',
        ulbBreakdown: { eligible: 100, ineligible: 20, exempted: 3, total: 123 },
      }),
    ).toBe(
      'Elected Body constitution must be submitted by the state. (100 eligible, 3 exempted, 20 ineligible out of 123 ULBs)',
    ));
});

describe('formatUlbBreakdown', () => {
  it('formats the tally as "N eligible, N exempted, N ineligible out of N ULBs"', () =>
    expect(formatUlbBreakdown({ eligible: 100, ineligible: 20, exempted: 3, total: 123 })).toBe(
      '100 eligible, 3 exempted, 20 ineligible out of 123 ULBs',
    ));

  it('adds how many exempted ULBs rest on a request still under MoHUA review', () =>
    expect(formatUlbBreakdown({ eligible: 100, ineligible: 20, exempted: 3, exemptedUnderReview: 1, total: 123 })).toBe(
      '100 eligible, 3 exempted (1 under review), 20 ineligible out of 123 ULBs',
    ));
});

describe('formatUnderReviewSuffix', () => {
  it('is empty unless an exemption is still under review', () => {
    expect(formatUnderReviewSuffix({ eligible: 1, ineligible: 0, exempted: 2, exemptedUnderReview: 2, total: 3 })).toBe(
      ' (2 under review)',
    );
    expect(formatUnderReviewSuffix({ eligible: 1, ineligible: 0, exempted: 2, exemptedUnderReview: 0, total: 3 })).toBe(
      '',
    );
    expect(formatUnderReviewSuffix({ eligible: 1, ineligible: 0, exempted: 2, total: 3 })).toBe('');
  });
});

describe('buildExemptionBadges', () => {
  it('makes one badge per status, under review first and automatic last, naming the criteria', () =>
    expect(
      buildExemptionBadges([
        { label: 'DUR', status: 'AUTOMATIC' },
        { label: 'Provisional Accounts', status: 'REJECTED' },
        { label: 'Audited Accounts', status: 'UNDER_REVIEW' },
        { label: 'Election Status', status: 'UNDER_REVIEW' },
      ]),
    ).toEqual([
      {
        status: 'UNDER_REVIEW',
        text: 'Exemption under review',
        tooltip: 'Exemption request under MoHUA review: Audited Accounts, Election Status',
        cssClass: 'text-bg-warning',
      },
      {
        status: 'REJECTED',
        text: 'Exemption rejected by MoHUA',
        tooltip: 'Exemption request rejected by MoHUA: Provisional Accounts',
        cssClass: 'text-bg-danger',
      },
      {
        status: 'AUTOMATIC',
        text: 'Auto Exempted',
        tooltip: 'Automatically exempt as a new ULB: DUR',
        cssClass: 'text-bg-info',
      },
    ]));

  it('makes only "Auto Exempted" for a ULB with no request', () =>
    expect(
      buildExemptionBadges([
        { label: 'AFS', status: 'AUTOMATIC' },
        { label: 'DUR', status: 'AUTOMATIC' },
      ]).map((badge) => [badge.text, badge.tooltip]),
    ).toEqual([['Auto Exempted', 'Automatically exempt as a new ULB: AFS, DUR']]));

  it('makes none without notes', () => {
    expect(buildExemptionBadges(undefined)).toEqual([]);
    expect(buildExemptionBadges([])).toEqual([]);
  });
});

describe('buildBatchNarrative', () => {
  const baseInput = {
    rowCount: 0,
    expectedUlbCount: 10,
    liveClaimedTotal: 0,
    totalInstallmentAllocation: 25,
    remainingAfterThisBatch: 25,
    installment: 1 as const,
    formatAmount: (value: number) => `${value} Cr.`,
  };

  it('shows a neutral placeholder when no rows have been added yet', () => {
    expect(buildBatchNarrative(baseInput)).toEqual([
      "Add ULBs below to see how this batch affects your state's overall allocation.",
    ]);
  });

  it('builds three bullets once rows exist, interpolating the installment number dynamically', () => {
    const narrative = buildBatchNarrative({
      ...baseInput,
      rowCount: 2,
      liveClaimedTotal: 5,
      remainingAfterThisBatch: 20,
      installment: 2,
    });

    expect(narrative.length).toBe(3);
    expect(narrative[0]).toBe('This batch includes 2 of 10 eligible ULBs (20.0%).');
    expect(narrative[1]).toContain('Installment 2 allocation');
    expect(narrative[1]).toContain('20.0%'); // 5 / 25
    // TS-1540: no count of the batches left (the claim letter limit is not shown to the State).
    expect(narrative[2]).toBe('20 Cr. of the allocation will remain unclaimed after this batch.');
  });

  it('avoids divide-by-zero when expectedUlbCount or totalInstallmentAllocation is 0', () => {
    const narrative = buildBatchNarrative({
      ...baseInput,
      rowCount: 1,
      expectedUlbCount: 0,
      totalInstallmentAllocation: 0,
    });
    expect(narrative[0]).toContain('(0.0%)');
    expect(narrative[1]).toContain('0.0%');
  });
});

describe('copyReturnedLetterUlbs', () => {
  const row = (ulbId: string, claimAmount = 25): ClaimLetterUlbRow => ({
    ulbId,
    ulbName: `Old ${ulbId}`,
    censusCode: null,
    sbCode: null,
    allocationAmount: 20,
    claimAmount,
    differencePercentage: 25,
    eligible: true,
  });
  const option = (ulbId: string, overrides: Partial<ClaimLetterUlbOption> = {}): ClaimLetterUlbOption => ({
    ulbId,
    ulbName: `Fresh ${ulbId}`,
    censusCode: '800001',
    sbCode: null,
    allocationAmount: 40,
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleReasonDetail: null,
    claimedInBatch: null,
    ...overrides,
  });

  it('leaves out returned ULBs, ULBs in another letter and ULBs no longer eligible, counting each', () => {
    const copied = copyReturnedLetterUlbs(
      [row('a'), row('b'), row('c'), row('d'), row('e')],
      [{ ulbId: 'b', ulbName: 'Old b', items: ['Bank Account'], remark: null }],
      [
        option('a'),
        option('b'),
        option('c', {
          eligible: false,
          claimedInBatch: { batchNumber: 2, resubmissionNumber: 0, statusLabel: 'In Progress' },
        }),
        option('d', { eligible: false }),
      ],
      true,
    );

    expect(copied.rows.map((r) => r.ulbId)).toEqual(['a']);
    expect(copied).toEqual(jasmine.objectContaining({ returned: 1, inOtherLetter: 1, ineligible: 2 })); // e has no option
  });

  it('takes fresh names and allocation, and keeps the old claim amount only while it is editable', () => {
    const [editable] = copyReturnedLetterUlbs([row('a', 44)], [], [option('a')], true).rows;
    const [fixed] = copyReturnedLetterUlbs([row('a', 44)], [], [option('a')], false).rows;

    expect(editable).toEqual(
      jasmine.objectContaining({ ulbName: 'Fresh a', censusCode: '800001', allocationAmount: 40, claimAmount: 44 }),
    );
    expect(editable.differencePercentage).toBeCloseTo(10);
    expect(fixed).toEqual(jasmine.objectContaining({ claimAmount: 40, differencePercentage: 0 }));
  });
});

describe('copiedLetterNote', () => {
  const copied = (kept: number, returned = 0, inOtherLetter = 0, ineligible = 0) => ({
    rows: Array.from({ length: kept }) as ClaimLetterUlbRow[],
    returned,
    inOtherLetter,
    ineligible,
  });

  it('says how many were copied and only the reasons that apply', () => {
    expect(copiedLetterNote('2-R1', copied(12))).toBe('12 ULBs copied from Claim Letter 2-R1.');
    expect(copiedLetterNote('2-R1', copied(12, 2, 2))).toBe(
      '12 ULBs copied from Claim Letter 2-R1. 4 ULBs were not copied because 2 ULBs were returned for correction ' +
        'and 2 ULBs are already in another claim letter.',
    );
  });

  it('uses singular words for one ULB', () => {
    expect(copiedLetterNote('2', copied(1, 1, 1, 1))).toBe(
      '1 ULB copied from Claim Letter 2. 3 ULBs were not copied because 1 ULB was returned for correction, ' +
        '1 ULB is already in another claim letter and 1 ULB is no longer eligible.',
    );
    expect(copiedLetterNote('2', copied(3, 0, 0, 1))).toBe(
      '3 ULBs copied from Claim Letter 2. 1 ULB was not copied because 1 ULB is no longer eligible.',
    );
  });

  it('says none were copied, and why, when nothing was kept', () => {
    expect(copiedLetterNote('1', copied(0, 2, 2))).toBe(
      'No ULBs copied from Claim Letter 1 because 2 ULBs were returned for correction and 2 ULBs are already in ' +
        'another claim letter.',
    );
    expect(copiedLetterNote('1', copied(0))).toBe('No ULBs copied from Claim Letter 1.');
  });
});
