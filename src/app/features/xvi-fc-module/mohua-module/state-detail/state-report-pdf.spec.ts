import type { Content, ContextPageSize, DynamicContent } from 'pdfmake/interfaces';
import { StateUlbRow } from './state-detail.models';
import { buildStateReportDoc, stateReportFileName, StateReportInput } from './state-report-pdf';
import { REPORT_COLORS, tint } from './state-report-pdf.theme';

const ulb = (i: number, done: boolean): StateUlbRow => ({
  ulbId: `ulb-${i}`,
  name: `ULB ${i}`,
  censusCode: String(800000 + i),
  allocation: 6.64,
  unspentAmount: null,
  electedBody: 'Constituted',
  forms: { audited: done, unaudited: done, pfms: true, slb: done, dur: done },
});

const input = (overrides: Partial<StateReportInput> = {}): StateReportInput => ({
  stateName: 'Goa',
  yearLabel: '2026-27',
  stageLabel: 'Under Review by MoHUA',
  stageTone: 'orange',
  allocation: 93,
  stats: [{ value: '₹93 cr', label: 'Annual Allocation', note: '', icon: 'bi-bank', tone: 'teal', motion: 'grow' }],
  conditions: [
    { key: 'SFC_STATUS', label: 'SFC Status', icon: 'bi-bank', approved: true, statusCode: 15, statusLabel: 'x' },
    {
      key: 'GTC',
      label: 'Grant Transfer Certificate',
      icon: 'bi-file-earmark-check',
      statusCode: 13,
      statusLabel: 'Under Review by PMU',
    },
  ],
  claimLetters: [
    {
      id: '1',
      number: 'CF_GA_1-1',
      batchNumber: 1,
      receivedOn: '2026-12-02T00:00:00Z',
      ulbCount: 4,
      amount: 133_000_000,
      status: 5,
      statusLabel: '',
    },
    {
      id: '2',
      number: 'CF_GA_1-2',
      batchNumber: 2,
      receivedOn: null,
      ulbCount: 1,
      amount: 10_000_000,
      status: 16,
      statusLabel: 'Returned for Correction',
    },
  ],
  ulbForms: [{ key: 'DUR', label: 'DUR', icon: 'bi-file-earmark-bar-graph', completed: 12, percent: 86 }],
  totalUlbs: 230,
  ulbs: Array.from({ length: 230 }, (_, i) => ulb(i, i % 2 === 0)),
  generatedAt: new Date(2026, 11, 16, 15, 5),
  ...overrides,
});

/** Every text and every svg string in the content tree, and whether any node carries a link. */
function walk(node: unknown, out: { texts: string[]; svgs: string[]; links: number }): typeof out {
  if (Array.isArray(node)) node.forEach((n) => walk(n, out));
  else if (typeof node === 'string') out.texts.push(node);
  else if (node && typeof node === 'object') {
    const obj = node as Record<string, unknown>;
    if ('link' in obj || 'linkToPage' in obj || 'linkToDestination' in obj) out.links += 1;
    if (typeof obj['svg'] === 'string') out.svgs.push(obj['svg']);
    for (const [key, value] of Object.entries(obj)) {
      if (key === 'text' && typeof value === 'string') out.texts.push(value);
      else if (key !== 'layout' && key !== 'svg') walk(value, out);
    }
  }
  return out;
}

const contentOf = (doc: ReturnType<typeof buildStateReportDoc>) => walk(doc.content, { texts: [], svgs: [], links: 0 });

describe('buildStateReportDoc', () => {
  it('heads the report with the State, the stage, the year and the time it was generated', () => {
    const { texts } = contentOf(buildStateReportDoc(input()));

    expect(texts).toContain('Goa');
    expect(texts).toContain('UNDER REVIEW BY MOHUA');
    expect(texts).toContain('FY 2026-27 · ₹93 cr allocated');
    expect(texts.some((t) => t.startsWith('Generated on 16 Dec 2026'))).toBeTrue();
  });

  it('lists every ULB, not one page of them, with a tick or a cross for each of the five forms', () => {
    const doc = buildStateReportDoc(input());
    const { texts, svgs } = contentOf(doc);

    expect(texts.filter((t) => /^ULB \d+$/.test(t)).length).toBe(230);
    expect(texts).toContain('All 230 ULBs of the state, sorted by name.');
    // 230 ULBs x 5 forms, plus the legend's tick and cross.
    const marks = svgs.filter((s) => s.includes(REPORT_COLORS.good) || s.includes(REPORT_COLORS.bad));
    expect(marks.length).toBeGreaterThanOrEqual(230 * 5 + 2);
    expect(texts).toContain('Submitted');
    expect(texts).toContain('Not submitted');
  });

  it("states each State form's status in place of its View link, and has no links at all", () => {
    const { texts, links } = contentOf(buildStateReportDoc(input()));

    expect(texts).toContain('APPROVED');
    expect(texts).toContain('UNDER REVIEW BY PMU');
    expect(links).toBe(0);
  });

  it('lists every claim letter with its status as the claims screens name it', () => {
    const { texts } = contentOf(buildStateReportDoc(input()));

    expect(texts).toContain('CF_GA_1-1');
    expect(texts).toContain('CF_GA_1-2');
    expect(texts).toContain('RETURNED FOR CORRECTION');
    expect(texts).toContain('— · 1 ULB · ₹1 cr');
  });

  it('says so when the claim letters could not be loaded, or when there are none', () => {
    expect(contentOf(buildStateReportDoc(input({ claimLetters: null }))).texts).toContain(
      'Claim letters are not available.',
    );
    expect(contentOf(buildStateReportDoc(input({ claimLetters: [] }))).texts).toContain(
      'No claim letter yet. This state has not submitted a claim letter.',
    );
  });

  it('paints every page in the dashboard background, watermarks it and numbers it', () => {
    const doc = buildStateReportDoc(input());
    const size = { width: 595.28, height: 841.89 } as ContextPageSize;

    const background = (doc.background as (page: number, size: ContextPageSize) => Content)(1, size);
    expect(JSON.stringify(background)).toContain(REPORT_COLORS.page);
    expect(doc.watermark).toEqual(jasmine.objectContaining({ text: 'CityFinance' }));

    const footer = walk((doc.footer as DynamicContent)(2, 5, size), { texts: [], svgs: [], links: 0 }).texts;
    expect(footer).toContain('Page 2 of 5');
    expect(footer.some((t) => t.startsWith('Goa · FY 2026-27 · Generated on'))).toBeTrue();
    expect(doc.pageSize).toBe('A4');
  });
});

describe('stateReportFileName', () => {
  it('names the file after the State, the year and the day', () => {
    expect(stateReportFileName('Goa', '2026-27', new Date(2026, 11, 16))).toBe(
      'Goa-report-card-2026-27-2026-12-16.pdf',
    );
    expect(stateReportFileName('Andaman & Nicobar Islands', '2026-27', new Date(2027, 0, 5))).toBe(
      'Andaman-Nicobar-Islands-report-card-2026-27-2027-01-05.pdf',
    );
  });
});

describe('tint', () => {
  it("mixes a colour over the page background like the page's color-mix", () => {
    expect(tint('#000000', 0)).toBe(REPORT_COLORS.page);
    expect(tint('#0b414d', 100)).toBe('#0b414d');
  });
});
