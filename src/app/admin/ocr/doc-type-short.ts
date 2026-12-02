/** Short display names for document types. Keys cover the backend enum values
 * (BALANCE_SHEET, ...) and the legacy keys used by the AFS v3 screens (bal_sheet, ...). */
const DOC_TYPE_SHORT: Record<string, string> = {
  BALANCE_SHEET: 'BS',
  BALANCE_SHEET_SCHEDULE: 'BSS',
  INCOME_EXPENDITURE: 'IE',
  INCOME_EXPENDITURE_SCHEDULE: 'IES',
  CASH_FLOW: 'CF',
  RECEIPTS_AND_PAYMENTS: 'RP',
  AUDITOR_REPORT: 'AR',
  UNKNOWN: 'Unknown',
  MULTIPLE_DOCUMENTS: 'Multiple',
  BAL_SHEET: 'BS',
  BAL_SHEET_SCHEDULES: 'BSS',
  INC_EXP: 'IE',
  INC_EXP_SCHEDULES: 'IES',
  CASH_FLOW_STATEMENT: 'CF',
};

/** Short name for a document type; unmapped values are returned unchanged, empty -> `fallback`. */
export function docTypeShort(type: string | null | undefined, fallback = '—'): string {
  if (!type) return fallback;
  return DOC_TYPE_SHORT[type.trim().toUpperCase()] ?? type;
}
