/**
 * Which module an Excel Data Submission ULB opened the XVI-FC shell from. The same ULB can open
 * Excel Data Submission (navy theme, its own short menu) or XVI-FC Grants (teal theme, the full
 * API menu), and pages both modules share (e.g. People and Roles) follow the one they came from.
 * Kept in sessionStorage so a page refresh stays in the same module.
 */
const MODULE_KEY = 'xvifc_module';
const EXCEL_DATA_SUBMISSION = 'excel-data-submission';

/** On when the upload page is opened; off when year selection opens XVI-FC Grants. */
export function setExcelDataSubmissionModule(on: boolean): void {
  try {
    if (on) sessionStorage.setItem(MODULE_KEY, EXCEL_DATA_SUBMISSION);
    else sessionStorage.removeItem(MODULE_KEY);
  } catch {
    /* storage unavailable: the shell falls back to XVI-FC Grants */
  }
}

export function isInExcelDataSubmissionModule(): boolean {
  try {
    return sessionStorage.getItem(MODULE_KEY) === EXCEL_DATA_SUBMISSION;
  } catch {
    return false;
  }
}
