import { UlbSubmissionRow } from './ulb-submissions.models';
import {
  daysPending,
  getRowActionLabel,
  getStatusBadgeClass,
  getStatusLabel,
  isRowReviewable,
} from './ulb-submissions.utils';

function makeRow(overrides: Partial<UlbSubmissionRow>): UlbSubmissionRow {
  return {
    ulbId: 'ulb-1',
    ulbCode: 'AP-001',
    censusCode: '123456',
    ulbName: 'Adanki (TP)',
    formStatus: 'UNDER_REVIEW_BY_STATE',
    formStatusId: 3,
    lastUpdatedAt: '2026-01-01',
    enteredReviewAt: null,
    recordId: 'account-1',
    ...overrides,
  };
}

describe('ulb-submissions.utils', () => {
  it('getStatusBadgeClass maps every status to a non-empty class', () => {
    expect(getStatusBadgeClass('SUBMISSION_ACKNOWLEDGED_BY_MOHUA')).toBe('text-bg-success');
    expect(getStatusBadgeClass('RETURNED_BY_STATE')).toBe('text-bg-danger');
    expect(getStatusBadgeClass('NOT_STARTED')).toBe('text-bg-light text-dark border');
    expect(getStatusBadgeClass('EXEMPTED')).toBe('text-bg-primary');
  });

  it("getStatusLabel names a new ULB's automatic exemption as the claim letter does", () => {
    expect(getStatusLabel('AUTO_EXEMPTED')).toBe('Newly Formed ULB');
    expect(getStatusLabel('EXEMPTED')).toBe('Exempted');
  });

  it('isRowReviewable is true only for UNDER_REVIEW_BY_STATE rows', () => {
    expect(isRowReviewable(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE' }))).toBe(true);
    expect(isRowReviewable(makeRow({ formStatus: 'SUBMISSION_ACKNOWLEDGED_BY_MOHUA' }))).toBe(false);
    expect(isRowReviewable(makeRow({ formStatus: 'NOT_STARTED' }))).toBe(false);
  });

  it('isRowReviewable is false for an ADC-owned row the caller may not decide (canReview: false), true when canReview is true or absent', () => {
    expect(isRowReviewable(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', canReview: false }))).toBe(false);
    expect(isRowReviewable(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', canReview: true }))).toBe(true);
    expect(isRowReviewable(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE' }))).toBe(true);
  });

  it('getRowActionLabel shows View, not Review, for an under-review row the caller may not decide', () => {
    expect(getRowActionLabel(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', canReview: false }))).toBe('View');
    expect(getRowActionLabel(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', canReview: false, recordId: null }))).toBeNull();
  });

  it('getRowActionLabel returns Review while under state review, View once an account exists, null before one exists', () => {
    expect(getRowActionLabel(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE' }))).toBe('Review');
    expect(getRowActionLabel(makeRow({ formStatus: 'SUBMISSION_ACKNOWLEDGED_BY_MOHUA' }))).toBe('View');
    expect(getRowActionLabel(makeRow({ formStatus: 'NOT_STARTED', recordId: null }))).toBeNull();
  });

  it('daysPending only returns a value for UNDER_REVIEW_BY_STATE rows, using enteredReviewAt', () => {
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const fiveDaysAgo = new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString();

    expect(
      daysPending(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', enteredReviewAt: twoDaysAgo, lastUpdatedAt: fiveDaysAgo })),
    ).toBe(2);
    // Never shown outside the review bucket, even if lastUpdatedAt/enteredReviewAt are present.
    expect(
      daysPending(makeRow({ formStatus: 'APPROVED_BY_STATE', enteredReviewAt: twoDaysAgo, lastUpdatedAt: fiveDaysAgo })),
    ).toBeNull();
    // Falls back to lastUpdatedAt for a review-bucket row missing enteredReviewAt (e.g. it reached
    // this status outside the normal submit-for-review flow) rather than showing a blank dash.
    expect(
      daysPending(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', enteredReviewAt: null, lastUpdatedAt: fiveDaysAgo })),
    ).toBe(5);
    expect(
      daysPending(makeRow({ formStatus: 'UNDER_REVIEW_BY_STATE', enteredReviewAt: null, lastUpdatedAt: null })),
    ).toBeNull();
  });
});
