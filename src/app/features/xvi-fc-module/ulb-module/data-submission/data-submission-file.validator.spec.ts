import * as XLSX from 'xlsx';
import { checkDataSubmissionFile, MAX_UPLOAD_BYTES } from './data-submission-file.validator';
import { UploadStatusResponse } from './data-submission.models';
import { toOverview } from './data-submission.service';

const META: string[][] = [
  ['templateVersion', '2026.1'],
  ['dataSheet', 'Data Entry'],
  ['codeRow', '6'],
  ['firstDataRow', '10'],
  ['lastDataRow', '20'],
];

interface WorkbookOptions {
  meta?: string[][] | null;
  codeRow?: string[];
  /** Data rows from row 10 onward: [ulbCode, ulbName, yearCode]. */
  dataRows?: (string | number)[][];
  dataSheetName?: string;
}

function workbookFile({
  meta = META,
  codeRow = ['ulbCode', 'ulbName', 'yearCode'],
  dataRows = [['800442', 'New Delhi Municipal Council', '2024-25']],
  dataSheetName = 'Data Entry',
}: WorkbookOptions = {}): File {
  const rows: (string | number)[][] = Array.from({ length: 9 }, () => []);
  rows[5] = codeRow;
  rows[8] = ['802992', 'EXAMPLE – sample data, not submitted', '2022-23'];
  rows.push(...dataRows);

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), dataSheetName);
  if (meta) XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(meta), '_meta');
  const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new File([bytes], 'filled.xlsx');
}

describe('checkDataSubmissionFile', () => {
  it('accepts a filled template whose row matches the period', async () => {
    const result = await checkDataSubmissionFile(workbookFile(), { yearCode: '2024-25', ulbCode: null });
    expect(result).toEqual({ ok: true, issues: [] });
  });

  it('rejects a file that is not .xlsx', async () => {
    const result = await checkDataSubmissionFile(new File(['a,b'], 'data.csv'), { yearCode: '2024-25', ulbCode: null });
    expect(result.ok).toBeFalse();
    expect(result.issues[0].message).toContain('.xlsx');
  });

  it('rejects a file over the size limit without reading it', async () => {
    const big = new File([new Uint8Array(MAX_UPLOAD_BYTES + 1)], 'big.xlsx');
    const result = await checkDataSubmissionFile(big, { yearCode: '2024-25', ulbCode: null });
    expect(result.issues[0].message).toContain('larger than');
  });

  it('rejects bytes that are not a workbook', async () => {
    const result = await checkDataSubmissionFile(new File(['not excel'], 'broken.xlsx'), {
      yearCode: '2024-25',
      ulbCode: null,
    });
    expect(result.ok).toBeFalse();
  });

  it('rejects a workbook that is not the template (no _meta sheet)', async () => {
    const result = await checkDataSubmissionFile(workbookFile({ meta: null }), { yearCode: '2024-25', ulbCode: null });
    expect(result.issues[0].ruleId).toBe('G04');
  });

  it('rejects an unsupported template version', async () => {
    const meta = META.map(([key, value]) => [key, key === 'templateVersion' ? '2025.9' : value]);
    const result = await checkDataSubmissionFile(workbookFile({ meta }), { yearCode: '2024-25', ulbCode: null });
    expect(result.issues[0].message).toContain('2025.9');
  });

  it('rejects a template whose code row was changed', async () => {
    const result = await checkDataSubmissionFile(workbookFile({ codeRow: ['code', 'name', 'year'] }), {
      yearCode: '2024-25',
      ulbCode: null,
    });
    expect(result.issues[0].ruleId).toBe('G04');
  });

  it('rejects a template whose data sheet was renamed', async () => {
    const result = await checkDataSubmissionFile(workbookFile({ dataSheetName: 'Sheet1' }), {
      yearCode: '2024-25',
      ulbCode: null,
    });
    expect(result.issues[0].ruleId).toBe('G04');
  });

  it('rejects a template with no filled row', async () => {
    const result = await checkDataSubmissionFile(workbookFile({ dataRows: [] }), {
      yearCode: '2024-25',
      ulbCode: null,
    });
    expect(result.issues[0].message).toContain('No data found');
  });

  it('rejects more than one filled row', async () => {
    const dataRows = [
      ['800442', 'NDMC', '2024-25'],
      ['800442', 'NDMC', '2025-26'],
    ];
    const result = await checkDataSubmissionFile(workbookFile({ dataRows }), { yearCode: '2024-25', ulbCode: null });
    expect(result.issues[0].ruleId).toBe('G05');
    expect(result.issues[0].message).toContain('10, 11');
  });

  it('flags a year that does not match the period, with its cell', async () => {
    const result = await checkDataSubmissionFile(workbookFile(), { yearCode: '2025-26', ulbCode: null });
    expect(result.ok).toBeFalse();
    expect(result.issues).toEqual([jasmine.objectContaining({ ruleId: 'G07', rowNumber: 10, cell: 'C10' })]);
  });

  it('flags a blank ULB code', async () => {
    const result = await checkDataSubmissionFile(workbookFile({ dataRows: [['', 'NDMC', '2024-25']] }), {
      yearCode: '2024-25',
      ulbCode: null,
    });
    expect(result.issues).toEqual([jasmine.objectContaining({ ruleId: 'G06', cell: 'A10' })]);
  });

  it("accepts the file when the row's ULB code is the user's own", async () => {
    const result = await checkDataSubmissionFile(workbookFile(), { yearCode: '2024-25', ulbCode: '800442' });
    expect(result.ok).toBeTrue();
  });

  it("flags another ULB's code", async () => {
    const result = await checkDataSubmissionFile(workbookFile(), { yearCode: '2024-25', ulbCode: '800001' });
    expect(result.issues).toEqual([jasmine.objectContaining({ ruleId: 'G06', cell: 'A10' })]);
    expect(result.issues[0].message).toContain('800001');
  });
});

describe('toOverview', () => {
  const periods: UploadStatusResponse['periods'] = [
    { value: 'Q1', label: 'Q1 (Apr–Jun)' },
    { value: 'Q2', label: 'Up to Q2 (Apr–Sep)' },
    { value: 'Q3', label: 'Up to Q3 (Apr–Dec)' },
    { value: 'ANNUAL', label: 'Annual (Apr–Mar)' },
  ];
  const status: UploadStatusResponse = {
    periods,
    years: ['2024-25', '2023-24', '2022-23'],
    ulbs: [
      {
        ulbCode: '800442',
        ulbName: 'New Delhi Municipal Council',
        years: [
          {
            yearCode: '2024-25',
            status: 'SUBMITTED',
            period: 'Q2',
            periodLabel: 'Up to Q2 (Apr–Sep)',
            allowedPeriods: ['Q2', 'Q3', 'ANNUAL'],
            lastUpdatedAt: '2026-11-20T10:00:00Z',
            lastUpdatedBy: 'NDMC',
          },
          { yearCode: '2023-24', status: 'SUBMITTED', period: null, allowedPeriods: ['Q1', 'Q2', 'Q3', 'ANNUAL'] },
          { yearCode: '2022-23', status: 'NOT_SUBMITTED', allowedPeriods: ['Q1', 'Q2', 'Q3', 'ANNUAL'] },
        ],
      },
    ],
  };

  it("lists every year the backend sends, oldest first, with this ULB's status", () => {
    expect(toOverview(status).years.map((y) => [y.yearCode, y.status])).toEqual([
      ['2022-23', 'NOT_UPLOADED'],
      ['2023-24', 'UPLOADED'],
      ['2024-25', 'UPLOADED'],
    ]);
  });

  it('shows the period on file and offers only the periods the backend allows, labelled', () => {
    const year = toOverview(status).years[2];
    expect(year.periodLabel).toBe('Up to Q2 (Apr–Sep)');
    expect(year.allowedPeriods).toEqual([
      { value: 'Q2', label: 'Up to Q2 (Apr–Sep)' },
      { value: 'Q3', label: 'Up to Q3 (Apr–Dec)' },
      { value: 'ANNUAL', label: 'Annual (Apr–Mar)' },
    ]);
    expect(year).toEqual(jasmine.objectContaining({ uploadedBy: 'NDMC', uploadedAt: '2026-11-20T10:00:00Z' }));
  });

  it('has no period label for API-submitted or empty years', () => {
    const [empty, apiSubmitted] = toOverview(status).years;
    expect(empty.periodLabel).toBeNull();
    expect(apiSubmitted.periodLabel).toBeNull();
  });

  it("uses the ULB's code and name, and no deadline unless the backend sends one", () => {
    expect(toOverview(status)).toEqual(
      jasmine.objectContaining({ ulbCode: '800442', ulbName: 'New Delhi Municipal Council', deadline: null }),
    );
  });

  it('prefers the open years and deadline the backend sends', () => {
    const overview = toOverview({ ...status, openYears: ['2023-24'], deadline: '2027-01-15' });
    expect(overview.years.map((y) => y.yearCode)).toEqual(['2023-24']);
    expect(overview.deadline).toBe('2027-01-15');
  });
});
