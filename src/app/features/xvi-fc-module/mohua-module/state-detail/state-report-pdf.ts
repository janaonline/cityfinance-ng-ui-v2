import type { Content, ContextPageSize, TableCell, TDocumentDefinitions } from 'pdfmake/interfaces';
import {
  ClaimLetterListItem,
  claimStatusBadgeClass,
  claimStatusLabel,
  formatReceivedOn,
  formatRupeesInCrore,
} from '../claims-submission/claims-submission.models';
import { formatCrore } from '../overview/overview.models';
import { StateUlbRow } from './state-detail.models';
import { REPORT_BADGE, REPORT_COLORS as C, iconSvg, tint } from './state-report-pdf.theme';
import { StatItem, Tone } from './state-detail.types';

/** Everything the State report shows: what the State page has on screen, plus every ULB (not one page of them). */
export interface StateReportInput {
  stateName: string;
  yearLabel: string;
  stageLabel: string;
  stageTone: Tone;
  allocation: number;
  stats: StatItem[];
  conditions: {
    key: string;
    label: string;
    icon: string;
    approved?: boolean;
    statusCode: number;
    statusLabel: string;
  }[];
  /** null when the claim letters could not be loaded. */
  claimLetters: ClaimLetterListItem[] | null;
  ulbForms: { key: string; label: string; icon: string; completed: number; percent: number }[];
  totalUlbs: number;
  ulbs: StateUlbRow[];
  generatedAt: Date;
}

const TONE: Record<Tone, string> = { teal: C.primary, orange: C.orange, good: C.good, bad: C.bad, grey: C.grey };
const LINE = tint(C.primary, 22);
const FORM_COLUMNS: { def: keyof StateUlbRow['forms']; label: string }[] = [
  { def: 'audited', label: 'AUDITED' },
  { def: 'unaudited', label: 'PROVISIONAL' },
  { def: 'pfms', label: 'PFMS' },
  { def: 'slb', label: 'SLB' },
  { def: 'dur', label: 'DUR' },
];
/** Space between cards and sections, in points. */
const GAP = 6;

/** "16 Dec 2026, 3:05 pm". */
export function formatGeneratedOn(date: Date): string {
  return date.toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/** "Goa-report-card-2026-27-2026-12-16.pdf". */
export function stateReportFileName(stateName: string, yearLabel: string, date: Date): string {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((n) => String(n).padStart(2, '0'))
    .join('-');
  const slug = (s: string) =>
    s
      .trim()
      .replace(/[^A-Za-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '');
  return `${slug(stateName) || 'State'}-report-card-${slug(yearLabel)}-${day}.pdf`;
}

/** A round tinted bubble with the icon in the tone colour (the page's .sd-stat__icon / .sd-cond__badge), plus the green
 *  check stamp of an approved form. */
function bubble(icon: string, tone: string, size: number, stamp = false): Content {
  const glyph = iconSvg(icon, tone).replace(/^<svg[^>]*>|<\/svg>$/g, '');
  const check = iconSvg('bi-check-lg', C.white).replace(/^<svg[^>]*>|<\/svg>$/g, '');
  const stampSvg = stamp
    ? `<circle cx="27" cy="27" r="6.5" fill="${C.good}" stroke="${C.page}" stroke-width="1.5"/>` +
      `<g transform="translate(22.5 22.5) scale(0.5625)" fill="${C.white}">${check}</g>`
    : '';
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="34" height="34" viewBox="0 0 34 34">` +
      `<circle cx="16" cy="16" r="16" fill="${tint(tone, 14)}"/>` +
      `<g transform="translate(8.5 8.5) scale(0.9375)" fill="${tone}">${glyph}</g>${stampSvg}</svg>`,
    width: size,
  };
}

/** The progress ring of a ULB form card (.sd-ring): the % as an arc, the form icon inside. */
function ring(icon: string, percent: number, size: number): Content {
  const r = 15.915;
  const p = Math.min(100, Math.max(0, percent)) / 100;
  const angle = 2 * Math.PI * p;
  const x = 21 + r * Math.sin(angle);
  const y = 21 - r * Math.cos(angle);
  const arc =
    p >= 1
      ? `<circle cx="21" cy="21" r="${r}" fill="none" stroke="${C.primary}" stroke-width="4"/>`
      : p > 0
        ? `<path d="M21 ${21 - r} A${r} ${r} 0 ${p > 0.5 ? 1 : 0} 1 ${x.toFixed(3)} ${y.toFixed(3)}" fill="none" ` +
          `stroke="${C.primary}" stroke-width="4" stroke-linecap="round"/>`
        : '';
  const glyph = iconSvg(icon, C.primary).replace(/^<svg[^>]*>|<\/svg>$/g, '');
  return {
    svg:
      `<svg xmlns="http://www.w3.org/2000/svg" width="42" height="42" viewBox="0 0 42 42">` +
      `<circle cx="21" cy="21" r="${r}" fill="none" stroke="${tint(C.primary, 14)}" stroke-width="4"/>${arc}` +
      `<g transform="translate(15.5 15.5) scale(0.6875)" fill="${C.primary}">${glyph}</g></svg>`,
    width: size,
  };
}

/** One cell with a thin outline (the page's outlined cards). */
function box(content: Content, border: string, padding: [number, number] = [8, 6], marginTop = 0): Content {
  return {
    margin: [0, marginTop, 0, 0],
    table: { widths: ['*'], body: [[content]] },
    layout: {
      hLineColor: () => border,
      vLineColor: () => border,
      hLineWidth: () => 0.75,
      vLineWidth: () => 0.75,
      paddingLeft: () => padding[0],
      paddingRight: () => padding[0],
      paddingTop: () => padding[1],
      paddingBottom: () => padding[1],
    },
  };
}

/** A pill (.sd-chip / .cs-badge): tinted fill, coloured bold capitals. */
function chip(text: string, color: string, fill: string): Content {
  return {
    table: { body: [[{ text: text.toUpperCase(), color, bold: true, fontSize: 6.5, characterSpacing: 0.4 }]] },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      fillColor: () => fill,
      paddingLeft: () => 5,
      paddingRight: () => 5,
      paddingTop: () => 1.5,
      paddingBottom: () => 1,
    },
  };
}

/** Lays cards side by side with the page's gap; a short last row keeps the card width. */
function grid(cells: Content[], perRow: number, marginTop = 0): Content {
  const rows: TableCell[][] = [];
  for (let i = 0; i < cells.length; i += perRow) {
    const row: TableCell[] = cells.slice(i, i + perRow);
    while (row.length < perRow) row.push({ text: '' });
    rows.push(row);
  }
  return {
    margin: [0, marginTop, 0, 0],
    table: { widths: Array(perRow).fill('*'), body: rows, dontBreakRows: true },
    layout: {
      hLineWidth: () => 0,
      vLineWidth: () => 0,
      paddingLeft: (i) => (i === 0 ? 0 : GAP / 2),
      paddingRight: (i, node) => (i === (node.table.widths?.length ?? 1) - 1 ? 0 : GAP / 2),
      paddingTop: (i) => (i === 0 ? 0 : GAP / 2),
      paddingBottom: (i, node) => (i === node.table.body.length - 1 ? 0 : GAP / 2),
    },
  };
}

/** A section card (.sd-panel): heading, one muted line, then its body. */
function panel(title: string, subtitle: string, body: Content): Content {
  return box(
    {
      stack: [
        { text: title, bold: true, fontSize: 10, color: C.ink },
        { text: subtitle, fontSize: 7.5, color: C.muted, margin: [0, 1, 0, GAP] },
        body,
      ],
    },
    LINE,
    [10, 8],
    GAP,
  );
}

function header(input: StateReportInput): Content {
  const tone = TONE[input.stageTone];
  return {
    columns: [
      {
        width: '*',
        stack: [
          {
            columns: [
              { width: 'auto', text: input.stateName, bold: true, fontSize: 18, color: C.primary },
              { width: 'auto', margin: [8, 5, 0, 0], stack: [chip(input.stageLabel, tone, tint(tone, 14))] },
            ],
          },
          {
            text: `FY ${input.yearLabel} · ${formatCrore(input.allocation)} allocated`,
            fontSize: 8,
            color: C.muted,
            margin: [0, 2, 0, 0],
          },
        ],
      },
      {
        width: 'auto',
        alignment: 'right',
        stack: [
          { text: 'State Report Card', bold: true, fontSize: 9, color: C.primary },
          { text: `Generated on ${formatGeneratedOn(input.generatedAt)}`, fontSize: 7.5, color: C.muted },
        ],
      },
    ],
  };
}

function stats(input: StateReportInput): Content {
  const cards = input.stats.map((stat): Content => {
    const tone = TONE[stat.tone];
    return box(
      {
        columns: [
          { width: 22, stack: [bubble(stat.icon, tone, 20)] },
          {
            width: '*',
            margin: [6, 0, 0, 0],
            stack: [
              { text: stat.value, bold: true, fontSize: 11, color: tone },
              { text: stat.label, bold: true, fontSize: 7.5, color: C.ink },
              ...(stat.note ? [{ text: stat.note, fontSize: 6.5, color: C.muted }] : []),
            ],
          },
        ],
      },
      tint(tone, 30),
    );
  });
  return grid(cards, 3, GAP * 2);
}

function stateForms(input: StateReportInput): Content {
  const cards = input.conditions.map((cond): Content => {
    const tone = cond.approved ? C.good : cond.statusCode === 13 ? C.orange : C.grey;
    // The page's "View" button becomes the form's status, so the paper copy says where each form stands.
    const status = cond.approved ? 'Approved' : cond.statusLabel;
    return box(
      {
        alignment: 'center',
        stack: [
          bubble(cond.icon, tone, 26, cond.approved),
          { text: cond.label, bold: true, fontSize: 7.5, color: C.ink, margin: [0, 3, 0, 3] },
          {
            columns: [
              { width: '*', text: '' },
              { width: 'auto', stack: [chip(status, tone, tint(tone, 14))] },
              { width: '*', text: '' },
            ],
          },
        ],
      },
      tint(tone, 30),
      [4, 6],
    );
  });
  return panel(
    'State Form Completion',
    'The five conditions the State DMA submits for the 1st Instalment before any claim can be processed.',
    grid(cards, 5),
  );
}

function claimLetters(input: StateReportInput): Content {
  const letters = input.claimLetters;
  if (!letters || !letters.length) {
    return panel('Claim Letters', 'Claim letters submitted by the state, newest first.', {
      text: letters
        ? 'No claim letter yet. This state has not submitted a claim letter.'
        : 'Claim letters are not available.',
      fontSize: 8,
      color: C.muted,
      margin: [0, 2, 0, 2],
    });
  }
  const rows: TableCell[][] = letters.map((letter) => {
    const badge =
      REPORT_BADGE[claimStatusBadgeClass(letter.status).replace('cs-badge--', '') as keyof typeof REPORT_BADGE];
    const ulbs = `${letter.ulbCount} ${letter.ulbCount === 1 ? 'ULB' : 'ULBs'}`;
    return [
      bubble('bi-file-earmark-text', C.grey, 16),
      {
        stack: [
          { text: letter.number, bold: true, fontSize: 8, color: C.ink },
          {
            text: `${formatReceivedOn(letter.receivedOn)} · ${ulbs} · ${formatRupeesInCrore(letter.amount)}`,
            fontSize: 7,
            color: C.muted,
          },
        ],
      },
      {
        stack: [chip(claimStatusLabel(letter.status, letter.statusLabel), badge.color, badge.fill)],
        margin: [0, 3, 0, 0],
      },
    ];
  });
  return panel('Claim Letters', 'Claim letters submitted by the state, newest first.', {
    table: { widths: [18, '*', 'auto'], body: rows, dontBreakRows: true },
    layout: {
      hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : 0.75),
      vLineWidth: () => 0,
      hLineColor: () => LINE,
      paddingTop: () => 4,
      paddingBottom: () => 4,
      paddingLeft: () => 2,
      paddingRight: () => 2,
    },
  });
}

function ulbFormCompletion(input: StateReportInput): Content {
  const cards = input.ulbForms.map(
    (form): Content =>
      box(
        {
          columns: [
            { width: 30, stack: [ring(form.icon, form.percent, 28)] },
            {
              width: '*',
              margin: [4, 0, 0, 0],
              stack: [
                { text: form.label, bold: true, fontSize: 7, color: C.ink },
                { text: `${form.completed}/${input.totalUlbs}`, bold: true, fontSize: 11, color: C.primary },
                { text: `${form.percent}% completed`, fontSize: 6.5, color: C.muted },
              ],
            },
          ],
        },
        tint(C.primary, 30),
        [5, 5],
      ),
  );
  return panel(
    'ULB Form Completion',
    `Form completion status across the state's ${input.totalUlbs} ULBs.`,
    grid(cards, 5),
  );
}

function ulbTable(input: StateReportInput): Content {
  const head = (text: string, alignment: 'left' | 'right' | 'center' = 'left'): TableCell => ({
    text,
    alignment,
    bold: true,
    fontSize: 6,
    color: C.ink,
    characterSpacing: 0.3,
  });
  const mark = (done: boolean): TableCell => ({
    svg: iconSvg(done ? 'bi-check-lg' : 'bi-x-lg', done ? C.good : C.bad),
    width: 7,
    alignment: 'center',
  });
  const body: TableCell[][] = [
    [
      head('ULB NAME'),
      head('CENSUS CODE'),
      head('ALLOCATION', 'right'),
      head('UNSPENT BALANCE', 'right'),
      head('ELECTED BODY'),
      ...FORM_COLUMNS.map((c) => head(c.label, 'center')),
    ],
    ...input.ulbs.map((ulb): TableCell[] => [
      { text: ulb.name, bold: true, color: C.primary },
      { text: ulb.censusCode ?? '--', color: C.muted },
      { text: formatCrore(ulb.allocation), alignment: 'right' },
      { text: formatCrore(ulb.unspentAmount), alignment: 'right' },
      { text: ulb.electedBody ?? '--' },
      ...FORM_COLUMNS.map((c) => mark(ulb.forms[c.def])),
    ]),
  ];
  const table: Content = input.ulbs.length
    ? {
        table: {
          headerRows: 1,
          dontBreakRows: true,
          widths: ['*', 42, 46, 50, 54, 30, 42, 24, 20, 20],
          body,
        },
        fontSize: 7,
        color: C.ink,
        layout: {
          hLineWidth: (i, node) => (i === 0 || i === node.table.body.length ? 0 : i === 1 ? 1 : 0.6),
          vLineWidth: () => 0,
          hLineColor: (i) => (i === 1 ? tint(C.primary, 45) : LINE),
          fillColor: (row) => (row === 0 ? tint(C.primary, 6) : null),
          paddingTop: () => 4,
          paddingBottom: () => 4,
          paddingLeft: () => 3,
          paddingRight: () => 3,
        },
      }
    : { text: 'No ULBs found for this state.', fontSize: 8, color: C.muted };

  const legend: Content = {
    columns: [
      { width: 7, svg: iconSvg('bi-check-lg', C.good), margin: [0, 1, 0, 0] },
      { width: 'auto', text: 'Submitted', margin: [2, 0, 10, 0] },
      { width: 7, svg: iconSvg('bi-x-lg', C.bad), margin: [0, 1, 0, 0] },
      { width: 'auto', text: 'Not submitted', margin: [2, 0, 0, 0] },
    ],
    fontSize: 7,
    color: C.muted,
    margin: [0, 0, 0, GAP],
  };

  // Not boxed like the other sections: this table runs over several pages, and an outline around it would break at
  // every page (the repeated header row would sit outside it).
  return {
    margin: [0, GAP * 2, 0, 0],
    stack: [
      { text: 'ULB-wise Progress', bold: true, fontSize: 10, color: C.ink },
      {
        text: `All ${input.ulbs.length} ULBs of the state, sorted by name.`,
        fontSize: 7.5,
        color: C.muted,
        margin: [0, 1, 0, GAP],
      },
      legend,
      table,
    ],
  };
}

/** The State report as a pdfmake document: A4, the dashboard's colours and light-blue page, a CityFinance watermark,
 *  and a footer with the State, the generated date and the page number on every page. */
export function buildStateReportDoc(input: StateReportInput): TDocumentDefinitions {
  const generatedOn = formatGeneratedOn(input.generatedAt);
  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    pageMargins: [28, 28, 28, 34],
    info: { title: `${input.stateName} - State Report Card - FY ${input.yearLabel}`, creator: 'CityFinance' },
    defaultStyle: { font: 'Roboto', fontSize: 8, color: C.ink, lineHeight: 1.15 },
    background: (_page: number, size: ContextPageSize): Content => ({
      canvas: [{ type: 'rect', x: 0, y: 0, w: size.width, h: size.height, color: C.page }],
    }),
    watermark: { text: 'CityFinance', color: C.primary, opacity: 0.05, bold: true, angle: -45 },
    footer: (currentPage: number, pageCount: number): Content => ({
      margin: [28, 10, 28, 0],
      fontSize: 7,
      color: C.muted,
      columns: [
        { text: `${input.stateName} · FY ${input.yearLabel} · Generated on ${generatedOn}` },
        { text: `Page ${currentPage} of ${pageCount}`, alignment: 'right', width: 'auto' },
      ],
    }),
    content: [
      header(input),
      stats(input),
      stateForms(input),
      claimLetters(input),
      ulbFormCompletion(input),
      ulbTable(input),
    ],
  };
}

type PdfMakeApi = typeof import('pdfmake/build/pdfmake');
/** pdfmake's virtual file system: font file name -> base64 font. */
type Vfs = Record<string, string>;

/**
 * Builds and downloads the report. pdfmake and its fonts load only now, so they stay out of the page's bundle.
 * Needs pdfmake 0.2+: 0.1.x parses fonts with `new Function`, which the site's CSP (no 'unsafe-eval') blocks.
 */
export async function downloadStateReport(input: StateReportInput, fileName: string): Promise<void> {
  const [pdfMakeModule, fontsModule] = await Promise.all([
    import('pdfmake/build/pdfmake'),
    import('pdfmake/build/vfs_fonts') as Promise<unknown>,
  ]);
  // Both are CommonJS bundles: depending on the bundler the export is the module itself or its `default`.
  const pdfMakeApi = pdfMakeModule as unknown as PdfMakeApi & { default?: PdfMakeApi };
  const pdfMake = pdfMakeApi.default ?? pdfMakeApi;
  const fonts = fontsModule as Vfs & { default?: Vfs };
  const vfs = fonts.default ?? fonts;
  if (!vfs['Roboto-Regular.ttf']) throw new Error('pdfmake fonts did not load');

  await new Promise<void>((resolve) =>
    pdfMake.createPdf(buildStateReportDoc(input), undefined, undefined, vfs).download(fileName, () => resolve()),
  );
}
