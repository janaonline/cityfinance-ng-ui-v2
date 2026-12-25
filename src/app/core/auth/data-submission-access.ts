/**
 * ULBs in these states upload their income & expenditure data as Excel (the Municipal Data Hub
 * submission), and get a reduced home page built around it. Add a state code here to roll it out.
 */
export const DATA_SUBMISSION_STATE_CODES: readonly string[] = ['DL'];

export function isDataSubmissionUlb(user: unknown): boolean {
  const { role, stateCode } = (user ?? {}) as { role?: unknown; stateCode?: unknown };
  return (
    role === 'ULB' &&
    typeof stateCode === 'string' &&
    DATA_SUBMISSION_STATE_CODES.includes(stateCode.trim().toUpperCase())
  );
}
