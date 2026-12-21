import { FORM_STATUS } from '../../common/constants/form-status.constants';

const RETURNED = new Set<number>([
  FORM_STATUS.RETURNED_BY_STATE,
  FORM_STATUS.RETURNED_BY_MOHUA,
  FORM_STATUS.RETURNED_BY_PMU,
  FORM_STATUS.RETURNED_BY_SO,
]);
const APPROVED = new Set<number>([
  FORM_STATUS.APPROVED_BY_STATE,
  // A ULB form PMU approved, waiting for a claim letter.
  FORM_STATUS.UNDER_REVIEW_BY_SO,
  FORM_STATUS.UNDER_REVIEW_BY_MOHUA,
  FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA,
  FORM_STATUS.EXEMPTED_ACKNOWLEDGED,
]);

/** Soft rounded pill per status, same treatment as the Manual Review History "Decision" chips. */
export function adminStatusPillClass(status: number): string {
  if (RETURNED.has(status)) return 'badge rounded-pill bg-danger-subtle text-danger-emphasis';
  if (APPROVED.has(status)) return 'badge rounded-pill bg-success-subtle text-success-emphasis';
  if (status === FORM_STATUS.IN_PROGRESS) return 'badge rounded-pill bg-warning-subtle text-warning-emphasis';
  return 'badge rounded-pill bg-secondary-subtle text-secondary-emphasis';
}
