import type { WorkBook, WorkSheet } from 'xlsx';
import type { UploadIssue } from './data-submission.models';

export const SUPPORTED_TEMPLATE_VERSIONS: readonly string[] = ['2026.1'];
/** Same limit as the backend's upload endpoint (DATA_COLLECTION_EXCEL.MAX_FILE_SIZE_BYTES). */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export interface FileCheckResult {
  ok: boolean;
  issues: UploadIssue[];
}

/**
 * First-level checks before the file is sent: right file type and size, the untouched template
 * (read through its own _meta sheet), and exactly one filled row, for the year being uploaded.
 * The backend runs the full rulebook (S01–S07, V01–V18) on whatever passes.
 */
export interface FileCheckExpectations {
  /** Financial Year (YYYY-YY) being uploaded. */
  yearCode: string;
  /** The ULB's data-collection code; when null the backend alone enforces "own ULB only". */
  ulbCode: string | null;
}

export async function checkDataSubmissionFile(
  file: File,
  { yearCode, ulbCode }: FileCheckExpectations,
): Promise<FileCheckResult> {
  const fail = (issue: UploadIssue): FileCheckResult => ({ ok: false, issues: [issue] });

  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    return fail({ message: 'Only Excel files (.xlsx) can be uploaded. Use the downloaded template.' });
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    return fail({ message: `The file is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.` });
  }

  const XLSX = await import('xlsx');
  let workbook: WorkBook;
  try {
    workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
  } catch {
    return fail({ message: 'The file could not be opened as an Excel workbook.' });
  }

  const metaSheet = workbook.Sheets['_meta'];
  if (!metaSheet) {
    return fail({
      ruleId: 'G04',
      message: 'This is not the ULB Financial Data template. Download the template and fill that file.',
    });
  }
  const meta = readMeta(XLSX.utils.sheet_to_json<unknown[]>(metaSheet, { header: 1 }));
  const templateVersion = meta['templateVersion'];
  if (!templateVersion || !SUPPORTED_TEMPLATE_VERSIONS.includes(templateVersion)) {
    return fail({
      message: `Template version ${templateVersion ?? 'unknown'} is not accepted. Download the latest template and fill that.`,
    });
  }

  const dataSheetName = meta['dataSheet'] ?? 'Data Entry';
  const sheet = workbook.Sheets[dataSheetName];
  const codeRow = Number(meta['codeRow']);
  const firstDataRow = Number(meta['firstDataRow']);
  const lastDataRow = Number(meta['lastDataRow']);
  const columns = sheet && codeRow > 0 ? findColumns(sheet, codeRow, ['ulbCode', 'yearCode']) : null;
  if (!sheet || !columns || !(firstDataRow > codeRow) || !(lastDataRow >= firstDataRow)) {
    return fail({
      ruleId: 'G04',
      message: `The structure of the "${dataSheetName}" sheet was changed. Do not rename, delete or insert sheets, rows or columns.`,
    });
  }

  const filledRows: number[] = [];
  for (let row = firstDataRow; row <= lastDataRow; row++) {
    if (cellText(sheet, columns['ulbCode'], row) || cellText(sheet, columns['yearCode'], row)) {
      filledRows.push(row);
    }
  }
  if (filledRows.length === 0) {
    return fail({
      message: `No data found. Fill your ULB's row, starting at row ${firstDataRow} of the "${dataSheetName}" sheet.`,
    });
  }
  if (filledRows.length > 1) {
    return fail({
      ruleId: 'G05',
      message: `Fill only one row per file. Rows ${filledRows.join(', ')} are filled. Upload a separate file for each year.`,
    });
  }

  const [rowNumber] = filledRows;
  const issues: UploadIssue[] = [];
  const ulbCodeCell = `${columns['ulbCode']}${rowNumber}`;
  const yearCell = `${columns['yearCode']}${rowNumber}`;
  const fileYear = cellText(sheet, columns['yearCode'], rowNumber);

  const fileUlbCode = cellText(sheet, columns['ulbCode'], rowNumber);
  if (!fileUlbCode) {
    issues.push({ ruleId: 'G06', rowNumber, cell: ulbCodeCell, message: 'ULB Code is blank. Enter your ULB code.' });
  } else if (ulbCode && fileUlbCode !== ulbCode) {
    issues.push({
      ruleId: 'G06',
      rowNumber,
      cell: ulbCodeCell,
      message: `ULB Code is ${fileUlbCode}, but your ULB's code is ${ulbCode}.`,
    });
  }
  if (fileYear !== yearCode) {
    issues.push({
      ruleId: 'G07',
      rowNumber,
      cell: yearCell,
      message: `Financial Year is "${fileYear || 'blank'}", but this upload is for ${yearCode}.`,
    });
  }

  return { ok: issues.length === 0, issues };
}

function readMeta(rows: unknown[][]): Record<string, string> {
  const meta: Record<string, string> = {};
  for (const [key, value] of rows) {
    if (typeof key === 'string' && value !== undefined && value !== null) meta[key.trim()] = String(value).trim();
  }
  return meta;
}

/** Maps each required field code (read from the template's code row) to its column letter. */
function findColumns(sheet: WorkSheet, codeRow: number, codes: string[]): Record<string, string> | null {
  const found: Record<string, string> = {};
  for (const address of Object.keys(sheet)) {
    const match = /^([A-Z]+)(\d+)$/.exec(address);
    if (!match || Number(match[2]) !== codeRow) continue;
    const value = String(sheet[address]?.v ?? '').trim();
    if (codes.includes(value)) found[value] = match[1];
  }
  return codes.every((code) => found[code]) ? found : null;
}

function cellText(sheet: WorkSheet, column: string, row: number): string {
  const value = sheet[`${column}${row}`]?.v;
  return value === undefined || value === null ? '' : String(value).trim();
}
