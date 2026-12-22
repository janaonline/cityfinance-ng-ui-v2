/**
 * The State's discretionary exemption request for one ULB form (Request Exemption, state-module), as the
 * DUR / SLB / PFMS GETs return it in `exemptionStatus`. The API never changes the form's own status for it.
 */
export type DiscretionaryExemptionStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface DiscretionaryExemptionFields {
  exemptionStatus?: DiscretionaryExemptionStatus | null;
  exemptionMohuaRemarks?: string | null;
}

/** Pending or approved: the ULB can't edit or submit (the API answers 409). A rejected request blocks nothing. */
export function isLockedByDiscretionaryExemption(status: DiscretionaryExemptionStatus | null): boolean {
  return status === 'PENDING' || status === 'APPROVED';
}

/** Locked-banner text while the request waits for MoHUA. */
export function discretionaryPendingMessage(formLabel: string): string {
  return `Your state has filed an exemption request for the ${formLabel}, pending MoHUA review. No submission is needed until it is decided.`;
}

/** Exemption-notice body once MoHUA approved the request (follows the notice's "Dear <ULB>," greeting). */
export function discretionaryApprovedMessage(formLabel: string): string {
  return `your state's exemption request for the ${formLabel} was approved by MoHUA. No submission is required for this form.`;
}

/**
 * Notice shown after MoHUA rejects the request, only while the ULB hasn't started the form: once it has,
 * the live status says more. Null when there is nothing to show.
 */
export function discretionaryRejectedNotice(
  status: DiscretionaryExemptionStatus | null,
  remarks: string | null,
  formNotStarted: boolean,
  formLabel: string,
): string | null {
  if (status !== 'REJECTED' || !formNotStarted) return null;
  const message = `Your state's exemption request for the ${formLabel} was rejected by MoHUA. Please submit the form.`;
  return remarks ? `${message} Remarks: ${remarks}` : message;
}
