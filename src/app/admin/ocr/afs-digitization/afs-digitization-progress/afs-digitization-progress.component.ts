import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { ChartDataset, LegendItem } from 'chart.js';
import Chart from 'chart.js/auto';
import { finalize } from 'rxjs';
import * as XLSX from 'xlsx-js-style';
import { MaterialModule } from '../../../../material.module';
import { docTypeShort } from '../../doc-type-short';
import { AfsAuditMetrics, AfsAuditYearDocTypeMetrics, AfsProgress } from '../afs-digitization-models';
import { AfsDigitizationService } from '../afs-digitization.service';

const PALETTE = ['#1e3a8a', '#3b82f6', '#0d9488', '#5eead4', '#f59e0b', '#a855f7', '#ef4444', '#6b7280'];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Rows of the audited / un-audited table; `value` is null where the figure is not known yet. */
interface MetricRow {
  label: string;
  value: (m: AfsAuditMetrics) => number | null;
}

const METRIC_ROWS: MetricRow[] = [
  { label: 'Total PDFs', value: (m) => m.total },
  { label: 'Unique PDFs', value: (m) => m.unique },
  { label: 'Unique PDF pages', value: (m) => m.uniquePages },
  { label: 'Digitized', value: (m) => m.digitized },
  { label: 'Pages digitized', value: (m) => m.digitizedPages },
  { label: 'Digitized of unique (%)', value: (m) => (m.unique ? round1((m.digitized / m.unique) * 100) : null) },
  { label: 'Failed', value: (m) => m.failed },
  { label: 'Pages failed', value: (m) => m.failedPages },
  { label: 'Invalid file', value: (m) => m.invalid ?? 0 },
  { label: 'Pages invalid', value: (m) => m.invalidPages ?? 0 },
  { label: 'Overall pass', value: (m) => m.overall.pass },
  { label: 'Overall partial', value: (m) => m.overall.partial },
  { label: 'Overall fail', value: (m) => m.overall.fail },
  { label: 'Confidence ≥ 80%', value: (m) => m.scores.confidenceHigh },
  { label: 'Confidence < 80%', value: (m) => m.scores.confidenceLow },
  { label: 'Avg accuracy (%)', value: (m) => m.scores.avgAccuracy },
  { label: 'Arithmetic pass', value: (m) => m.scores.arithmeticPass },
  { label: 'Arithmetic fail', value: (m) => m.scores.arithmeticFail },
  { label: 'Arithmetic skipped', value: (m) => m.scores.arithmeticSkipped },
  { label: 'Doc mismatches', value: (m) => m.scores.mismatches },
];

/** A sheet from row objects, with the header row in the dashboard's blue (white bold text) and sized columns. */
function styledSheet(rows: Record<string, unknown>[]): XLSX.WorkSheet {
  const ws = XLSX.utils.json_to_sheet(rows);
  const headers = Object.keys(rows[0] ?? {});
  headers.forEach((h, c) => {
    const cell = ws[XLSX.utils.encode_cell({ r: 0, c })];
    if (cell) {
      cell.s = {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { patternType: 'solid', fgColor: { rgb: '1E3A8A' } },
        alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
      };
    }
  });
  ws['!cols'] = headers.map((h) => ({ wch: Math.max(12, h.length + 2) }));
  return ws;
}

const AUDIT_LABELS: Record<string, string> = { audited: 'Audited', unAudited: 'Un-audited' };

/** Display order of the statements. */
const DOC_ORDER = ['bal_sheet', 'bal_sheet_schedules', 'inc_exp', 'inc_exp_schedules', 'cash_flow', 'auditor_report'];

/** A digitized count with the total PDFs it is out of (null where the total is not known yet). */
interface GridCell {
  digitized: number;
  total: number | null;
}

interface GridRow {
  label: string;
  cells: Record<string, GridCell | undefined>;
  sum: GridCell;
}

/** A row of the pending table: pending files per statement, with the total PDFs (with PDF, duplicates included) shown beside them. */
interface PendingRow {
  label: string;
  cells: Record<string, number | null | undefined>;
  sum: number | null;
  uniqueCells: Record<string, number | null | undefined>;
  uniqueSum: number | null;
}

interface OverviewGroup {
  year: string;
  docType: string;
  total: number | null;
  digitized: number;
  failed: number;
  invalid: number;
}

@Component({
  standalone: true,
  selector: 'app-afs-digitization-progress',
  imports: [CommonModule, RouterLink, MaterialModule],
  templateUrl: './afs-digitization-progress.component.html',
  styleUrl: './afs-digitization-progress.component.scss',
})
export class AfsDigitizationProgressComponent implements OnInit, AfterViewInit, OnDestroy {
  private readonly api = inject(AfsDigitizationService);

  @ViewChild('chartCanvas') private canvas?: ElementRef<HTMLCanvasElement>;
  private chart?: Chart;

  readonly loading = signal(true);
  readonly refreshing = signal(false);
  readonly error = signal('');
  readonly data = signal<AfsProgress | null>(null);
  /** Stacked bars as a % of each year, so small years stay readable next to a dominant one. */
  readonly normalized = signal(false);

  /** 'overview': total / digitized / failed per year. 'statement': digitized files per year by statement type. */
  readonly chartView = signal<'overview' | 'statement'>('overview');

  /** Year to show in the chart ('' = all years). */
  readonly chartYear = signal('');

  /** Audit type shown in the chart ('' = both). Audited by default. */
  readonly chartAudit = signal('audited');

  /** Audit type of the year x statement table ('' = both). Audited by default. */
  readonly gridAudit = signal('audited');

  /** Show each cell as digitized / total, or just digitized. */
  readonly gridShowTotal = signal(false);

  /**
   * Year x statement table as digitized / total, for the chosen audit type; null until the detailed metrics are
   * computed (the table then shows the plain digitized counts).
   */
  readonly statementGrid = computed<{ rows: GridRow[]; totals: GridRow } | null>(() => {
    const cells = this.data()?.auditYearDocTypeMetrics;
    if (!cells) return null;
    const add = (a: GridCell | undefined, digitized: number, total: number | null): GridCell => ({
      digitized: (a?.digitized ?? 0) + digitized,
      total: a ? (a.total === null || total === null ? null : a.total + total) : total,
    });
    const byYear = new Map<string, GridRow>();
    const totals: GridRow = { label: 'Total', cells: {}, sum: { digitized: 0, total: 0 } };
    for (const c of cells) {
      if (this.gridAudit() && c.auditType !== this.gridAudit()) continue;
      const row = byYear.get(c.year) ?? { label: c.year, cells: {}, sum: { digitized: 0, total: 0 } };
      row.cells[c.docType] = add(row.cells[c.docType], c.digitized, c.total);
      row.sum = add(row.sum, c.digitized, c.total);
      totals.cells[c.docType] = add(totals.cells[c.docType], c.digitized, c.total);
      totals.sum = add(totals.sum, c.digitized, c.total);
      byYear.set(c.year, row);
    }
    return { rows: [...byYear.values()].sort((a, b) => a.label.localeCompare(b.label)), totals };
  });

  /** Audit type of the pending table ('' = both). Audited by default. */
  readonly pendingAudit = signal('audited');

  /**
   * Year x statement table of files still to digitize: unique PDFs - digitized - failed - invalid (never below 0). A cell is null
   * where the unique count is not known yet (no uniqueness baseline); null until the detailed metrics are computed.
   */
  readonly pendingGrid = computed<{
    rows: PendingRow[];
    totals: PendingRow;
  } | null>(() => {
    const cells = this.data()?.auditYearDocTypeMetrics;
    if (!cells) return null;
    const add = (a: number | null | undefined, b: number | null) => (a === undefined ? b : a === null || b === null ? null : a + b);
    const emptyRow = (label: string): PendingRow => ({ label, cells: {}, sum: 0, uniqueCells: {}, uniqueSum: 0 });
    const byYear = new Map<string, PendingRow>();
    const totals = emptyRow('Total');
    for (const c of cells) {
      if (this.pendingAudit() && c.auditType !== this.pendingAudit()) continue;
      const pending = c.unique === null ? null : Math.max(0, c.unique - c.digitized - c.failed - (c.invalid ?? 0));
      const row = byYear.get(c.year) ?? emptyRow(c.year);
      for (const target of [row, totals]) {
        target.cells[c.docType] = add(target.cells[c.docType], pending);
        target.sum = add(target.sum, pending);
        target.uniqueCells[c.docType] = add(target.uniqueCells[c.docType], c.total);
        target.uniqueSum = add(target.uniqueSum, c.total);
      }
      byYear.set(c.year, row);
    }
    return { rows: [...byYear.values()].sort((a, b) => a.label.localeCompare(b.label)), totals };
  });

  /** "pending / total PDFs", or just the pending count where the total is not known; a dash when neither is. */
  pendingText(pending: number | null | undefined, total: number | null | undefined): string {
    if (pending === undefined) return '—';
    return pending === null || total === null || total === undefined ? this.show(pending) : `${this.show(pending)} / ${this.show(total)}`;
  }

  onPendingAudit(event: Event): void {
    this.pendingAudit.set((event.target as HTMLSelectElement).value);
  }

  /** "59 / 70", or just "59" where the total is not known or hidden. */
  gridText(c: GridCell | undefined): string {
    if (!c) return '—';
    return c.total === null || !this.gridShowTotal() ? this.show(c.digitized) : `${this.show(c.digitized)} / ${this.show(c.total)}`;
  }

  onGridAudit(event: Event): void {
    this.gridAudit.set((event.target as HTMLSelectElement).value);
  }

  /** 'yearDoc': per year, one stacked bar per statement. 'year': per year, one stacked bar (statements combined). */
  readonly chartGroupBy = signal<'year' | 'yearDoc'>('yearDoc');

  /**
   * Total / digitized / failed per year x statement, summed over audit types; null until the detailed metrics are
   * computed. Sorted by year, then statement.
   */
  readonly yearOverview = computed<OverviewGroup[] | null>(() => {
    const cells = this.data()?.auditYearDocTypeMetrics;
    if (!cells) return null;
    const groups = new Map<string, OverviewGroup>();
    for (const c of cells) {
      if (this.chartAudit() && c.auditType !== this.chartAudit()) continue;
      const key = `${c.year}|${c.docType}`;
      const g = groups.get(key) ?? { year: c.year, docType: c.docType, total: 0, digitized: 0, failed: 0, invalid: 0 };
      g.total = g.total === null || c.total === null ? null : g.total + c.total;
      g.digitized += c.digitized;
      g.failed += c.failed;
      g.invalid += c.invalid ?? 0;
      groups.set(key, g);
    }
    const rank = (docType: string) => (DOC_ORDER.indexOf(docType) === -1 ? DOC_ORDER.length : DOC_ORDER.indexOf(docType));
    return [...groups.values()].sort((a, b) => a.year.localeCompare(b.year) || rank(a.docType) - rank(b.docType));
  });

  readonly chartYears = computed(() => [...new Set((this.yearOverview() ?? []).map((g) => g.year))]);

  /** The groups drawn: the year filter applied. */
  readonly chartGroups = computed<OverviewGroup[]>(() => {
    const groups = (this.yearOverview() ?? []).filter((g) => !this.chartYear() || g.year === this.chartYear());
    if (this.chartGroupBy() === 'yearDoc') return groups;
    // One group per year: statements added together (docType '' marks a whole-year group)
    const byYear = new Map<string, OverviewGroup>();
    for (const g of groups) {
      const y = byYear.get(g.year) ?? { year: g.year, docType: '', total: 0, digitized: 0, failed: 0, invalid: 0 };
      y.total = y.total === null || g.total === null ? null : y.total + g.total;
      y.digitized += g.digitized;
      y.failed += g.failed;
      y.invalid += g.invalid;
      byYear.set(g.year, y);
    }
    return [...byYear.values()];
  });

  /** Minimum width of the chart so the bars stay readable; the box scrolls sideways when narrower. */
  readonly chartMinWidth = computed(() => {
    if (this.effectiveView() !== 'overview') return null;
    const groups = this.chartGroups();
    const years = new Set(groups.map((g) => g.year)).size;
    const perYear = this.chartGroupBy() === 'yearDoc' ? new Set(groups.map((g) => g.docType)).size : 1;
    return years * (perYear * 30 + 40);
  });

  /** The view actually drawn: the overview needs the detailed metrics. */
  readonly effectiveView = computed(() => (this.chartView() === 'overview' && this.yearOverview() ? 'overview' : 'statement'));

  readonly metricRows = METRIC_ROWS;
  readonly auditColumns = [
    { key: 'audited', label: 'Audited' },
    { key: 'unAudited', label: 'Un-audited' },
    { key: 'all', label: 'All' },
  ] as const;

  /** Filters of the detail table ('' = all). */
  readonly auditFilter = signal('audited');
  readonly yearFilter = signal('');
  readonly docTypeFilter = signal('');

  readonly detailYears = computed(() => [
    ...new Set((this.data()?.auditYearDocTypeMetrics ?? []).map((r) => r.year)),
  ]);

  readonly detailDocTypes = computed(() => {
    const present = new Set((this.data()?.auditYearDocTypeMetrics ?? []).map((r) => r.docType));
    return (this.data()?.docTypes ?? []).filter((t) => present.has(t.key));
  });

  readonly detailRows = computed<AfsAuditYearDocTypeMetrics[]>(() =>
    (this.data()?.auditYearDocTypeMetrics ?? []).filter(
      (r) =>
        (!this.auditFilter() || r.auditType === this.auditFilter()) &&
        (!this.yearFilter() || r.year === this.yearFilter()) &&
        (!this.docTypeFilter() || r.docType === this.docTypeFilter()),
    ),
  );

  /** Column totals of the filtered rows; a column is null when any of its rows is unknown. */
  readonly detailTotals = computed(() => {
    const rows = this.detailRows();
    const sum = (pick: (r: AfsAuditYearDocTypeMetrics) => number | null) =>
      rows.some((r) => pick(r) === null) ? null : rows.reduce((total, r) => total + (pick(r) ?? 0), 0);
    return {
      total: sum((r) => r.total),
      unique: sum((r) => r.unique),
      uniquePages: sum((r) => r.uniquePages),
      digitized: sum((r) => r.digitized),
      digitizedPages: sum((r) => r.digitizedPages),
      failed: sum((r) => r.failed),
      failedPages: sum((r) => r.failedPages),
      invalid: sum((r) => r.invalid ?? 0),
      invalidPages: sum((r) => r.invalidPages ?? 0),
      pass: sum((r) => r.overall.pass),
      partial: sum((r) => r.overall.partial),
      fail: sum((r) => r.overall.fail),
    };
  });

  /** Audit type of the summary tiles at the top ('' = both). Audited by default. */
  readonly summaryAudit = signal('audited');

  /**
   * Summary tiles for the chosen audit type, summed from the detailed metrics. Falls back to the all-audit-types totals
   * when the detailed metrics are not computed yet or both audit types are chosen.
   */
  readonly summary = computed(() => {
    const d = this.data();
    if (!d) return null;
    const cells = d.auditYearDocTypeMetrics;
    const audit = this.summaryAudit();
    if (!cells || !audit) return { totals: d.totals, rows: d.rows, goals: null };
    const counts: Record<string, number> = {};
    // Goal = unique PDFs; null as soon as any is not known yet (no uniqueness baseline)
    const goalDocs: Record<string, number | null> = {};
    let goalFiles: number | null = 0;
    let goalPages: number | null = 0;
    const byYear = new Map<string, number>();
    let total = 0;
    let pages = 0;
    for (const c of cells) {
      if (c.auditType !== audit) continue;
      counts[c.docType] = (counts[c.docType] ?? 0) + c.digitized;
      byYear.set(c.year, (byYear.get(c.year) ?? 0) + c.digitized);
      total += c.digitized;
      pages += c.digitizedPages;
      goalDocs[c.docType] = c.unique === null || goalDocs[c.docType] === null ? null : (goalDocs[c.docType] ?? 0) + c.unique;
      goalFiles = c.unique === null || goalFiles === null ? null : goalFiles + c.unique;
      goalPages = c.uniquePages === null || goalPages === null ? null : goalPages + c.uniquePages;
    }
    return {
      totals: { total, pages, counts },
      rows: [...byYear].map(([year, t]) => ({ year, total: t })),
      goals: { files: goalFiles, pages: goalPages, docs: goalDocs },
    };
  });

  /** Progress of a tile towards its goal (the unique PDFs): digitized, still to go and percent; null when the goal is not known. */
  progress(done: number | undefined, goal: number | null | undefined): { toGo: number; pct: number } | null {
    if (goal === null || goal === undefined || !goal) return null;
    const d = done ?? 0;
    return { toGo: Math.max(0, goal - d), pct: Math.min(100, Math.round((d / goal) * 100)) };
  }

  /**
   * Total unique PDFs split into digitized / failed / invalid / pending for the chosen audit type; null until the detailed
   * metrics are computed or while the unique count is not known. Pending = total - digitized - failed - invalid (never below 0),
   * as in the pending table.
   */
  readonly overall = computed(() => {
    const cells = this.data()?.auditYearDocTypeMetrics;
    if (!cells) return null;
    let total = 0;
    let digitized = 0;
    let failed = 0;
    let invalid = 0;
    for (const c of cells) {
      if (this.summaryAudit() && c.auditType !== this.summaryAudit()) continue;
      if (c.unique === null) return null;
      total += c.unique;
      digitized += c.digitized;
      failed += c.failed;
      invalid += c.invalid ?? 0;
    }
    const pending = Math.max(0, total - digitized - failed - invalid);
    const share = (n: number) => (total ? (n / total) * 100 : 0);
    const d = share(digitized);
    const f = d + share(failed);
    const i = f + share(invalid);
    // conic-gradient stops: digitized (green), failed (red), invalid (dark grey), pending (light grey)
    const gradient = `conic-gradient(#22c55e 0 ${d}%, #ef4444 ${d}% ${f}%, #6b7280 ${f}% ${i}%, #e5e7eb ${i}% 100%)`;
    return { total, digitized, failed, invalid, pending, gradient };
  });

  onSummaryAudit(event: Event): void {
    this.summaryAudit.set((event.target as HTMLSelectElement).value);
  }

  ngOnInit(): void {
    this.load();
  }

  ngAfterViewInit(): void {
    this.drawChart();
  }

  ngOnDestroy(): void {
    this.chart?.destroy();
  }

  /** Reads the stored breakdown from afs_metrics. */
  load(): void {
    this.loading.set(true);
    this.error.set('');
    this.api
      .getProgress()
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (res) => {
          this.data.set(res);
          // The canvas only exists once the data block renders, so draw after change detection.
          setTimeout(() => this.drawChart());
        },
        error: () => this.error.set('Could not load the digitization dashboard.'),
      });
  }

  /** Recomputes afs_metrics from the files collection, then reloads. */
  refresh(): void {
    this.refreshing.set(true);
    this.error.set('');
    this.api
      .recomputeMetrics()
      .pipe(finalize(() => this.refreshing.set(false)))
      .subscribe({
        next: () => this.load(),
        error: () => this.error.set('Could not recompute metrics.'),
      });
  }

  /** "Download dump": the dashboard's tables (with page counts) as an Excel workbook, from the data already loaded. */
  downloadDump(): void {
    const d = this.data();
    if (!d) return;
    const wb = XLSX.utils.book_new();
    const num = (v: number | null | undefined) => (v === null || v === undefined ? '' : v);

    // Sheet 1: audited / un-audited / all, one row per metric
    if (d.auditTypeMetrics) {
      const a = d.auditTypeMetrics;
      const rows = METRIC_ROWS.map((m) => ({
        Metric: m.label,
        ...Object.fromEntries(this.auditColumns.map((c) => [c.label, num(m.value(a[c.key]))])),
      }));
      XLSX.utils.book_append_sheet(wb, styledSheet(rows), 'Audit type');
    }

    // Sheet 2: year x statement x audit type
    if (d.auditYearDocTypeMetrics) {
      const rows = d.auditYearDocTypeMetrics.map((r) => ({
        Year: r.year,
        Statement: this.docTypeLabel(r.docType),
        'Audit type': this.auditLabel(r.auditType),
        'Total PDFs': num(r.total),
        'Unique PDFs': num(r.unique),
        'Unique pages': num(r.uniquePages),
        Digitized: r.digitized,
        'Pages digitized': r.digitizedPages,
        'Digitized of unique (%)': r.unique ? round1((r.digitized / r.unique) * 100) : '',
        Failed: r.failed,
        'Pages failed': r.failedPages,
        'Invalid file': r.invalid ?? 0,
        'Pages invalid': r.invalidPages ?? 0,
        'Overall pass': r.overall.pass,
        'Overall partial': r.overall.partial,
        'Overall fail': r.overall.fail,
        'Avg accuracy (%)': num(r.scores.avgAccuracy),
      }));
      XLSX.utils.book_append_sheet(wb, styledSheet(rows), 'Year x statement x audit');
    }

    // Pending files (unique - digitized - failed - invalid) per year and statement, for the audit type chosen on the page
    const pending = this.pendingGrid();
    if (pending) {
      const line = (label: string, cells: Record<string, number | null | undefined>, sum: number | null) => ({
        Year: label,
        ...Object.fromEntries(d.docTypes.map((t) => [this.docTypeLabel(t.key), num(cells[t.key])])),
        Total: num(sum),
      });
      const rows = [
        ...pending.rows.map((r) => line(r.label, r.cells, r.sum)),
        line('Total', pending.totals.cells, pending.totals.sum),
      ];
      XLSX.utils.book_append_sheet(wb, styledSheet(rows), `Pending (${this.auditLabel(this.pendingAudit()) || 'All'})`.slice(0, 31));
    }

    // Sheet 3: digitized files per year and statement
    const yearRows = d.rows.map((r) => ({
      Year: r.year,
      ...Object.fromEntries(d.docTypes.map((t) => [this.docTypeLabel(t.key), r.counts[t.key] ?? 0])),
      Total: r.total,
      Pages: r.pages,
    }));
    XLSX.utils.book_append_sheet(wb, styledSheet(yearRows), 'By year');

    XLSX.writeFile(wb, `afs_digitization_dashboard_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.xlsx`);
  }

  onChartGroupBy(event: Event): void {
    this.chartGroupBy.set((event.target as HTMLSelectElement).value === 'yearDoc' ? 'yearDoc' : 'year');
    this.drawChart();
  }

  onChartAudit(event: Event): void {
    this.chartAudit.set((event.target as HTMLSelectElement).value);
    this.drawChart();
  }

  onChartYear(event: Event): void {
    this.chartYear.set((event.target as HTMLSelectElement).value);
    this.drawChart();
  }

  setChartView(view: 'overview' | 'statement'): void {
    this.chartView.set(view);
    this.drawChart();
  }

  toggleNormalized(): void {
    this.normalized.update((v) => !v);
    this.drawChart();
  }

  /** Share of a year's total, as a percent (0 when the year is empty). */
  pct(count: number, total: number): number {
    return total ? Math.round((count / total) * 1000) / 10 : 0;
  }

  onFilter(target: WritableSignal<string>, event: Event): void {
    target.set((event.target as HTMLSelectElement).value);
  }

  resetFilters(): void {
    this.auditFilter.set('audited');
    this.yearFilter.set('');
    this.docTypeFilter.set('');
  }

  docTypeLabel(key: string): string {
    return docTypeShort(key, key);
  }

  auditLabel(type: string): string {
    return AUDIT_LABELS[type] ?? type;
  }

  /** A figure for display: an en-IN number with at most one decimal, or a dash when not known. */
  show(value: number | null | undefined): string {
    return value === null || value === undefined ? '—' : value.toLocaleString('en-IN', { maximumFractionDigits: 1 });
  }

  /** Digitized as a percent of the unique PDFs, or a dash when there are none / not known. */
  digitizedShare(digitized: number | null, unique: number | null): string {
    return unique ? `${round1(((digitized ?? 0) / unique) * 100)}%` : '—';
  }

  /**
   * Years along the x-axis. Per year, one stacked bar per statement (or a single bar with statements combined): Digitized
   * + Failed + Invalid + Remaining add up to the Total PDFs, and the tooltip shows the total. Remaining is total - digitized -
   * failed - invalid, and 0 where the total is not known yet (no uniqueness baseline). In the per-statement view each statement
   * has its own colour (digitized solid, remaining light); failed is red throughout.
   */
  private overviewChart(el: HTMLCanvasElement, groups: OverviewGroup[]): Chart {
    const perDoc = this.chartGroupBy() === 'yearDoc';
    const years = [...new Set(groups.map((g) => g.year))];
    const docs = perDoc ? [...new Set(groups.map((g) => g.docType))] : [''];
    const cell = (year: string, doc: string) => groups.find((g) => g.year === year && g.docType === doc);
    const remaining = (g: OverviewGroup) => (g.total === null ? 0 : Math.max(g.total - g.digitized - g.failed - g.invalid, 0));
    const FAILED = '#ef4444';
    const INVALID = '#6b7280';
    const colorOf = (i: number) => (perDoc ? PALETTE[i % PALETTE.length] : '#0d9488');
    const lightOf = (i: number) => (perDoc ? `${PALETTE[i % PALETTE.length]}40` : '#d1d5db');
    const nameOf = (doc: string) => (doc ? docTypeShort(doc, doc) : '');

    const datasets: ChartDataset<'bar'>[] = [];
    docs.forEach((doc, i) => {
      const series = (pick: (g: OverviewGroup) => number) =>
        years.map((y) => {
          const g = cell(y, doc);
          return g ? pick(g) : null;
        });
      const prefix = doc ? `${nameOf(doc)} · ` : '';
      const stack = doc || 'all';
      datasets.push(
        { label: `${prefix}Digitized`, stack, backgroundColor: colorOf(i), data: series((g) => g.digitized) },
        { label: `${prefix}Failed`, stack, backgroundColor: FAILED, data: series((g) => g.failed) },
        { label: `${prefix}Invalid file`, stack, backgroundColor: INVALID, data: series((g) => g.invalid) },
        { label: `${prefix}Remaining`, stack, backgroundColor: lightOf(i), data: series(remaining) },
      );
    });

    // One legend entry per statement (its colour) plus failed / remaining; datasets are not toggled from the legend
    const legendItems = (): LegendItem[] => [
      ...(perDoc
        ? docs.map((doc, i) => ({ text: nameOf(doc), fillStyle: colorOf(i), strokeStyle: colorOf(i), hidden: false }))
        : [{ text: 'Digitized', fillStyle: colorOf(0), strokeStyle: colorOf(0), hidden: false }]),
      { text: 'Failed', fillStyle: FAILED, strokeStyle: FAILED, hidden: false },
      { text: 'Invalid file', fillStyle: INVALID, strokeStyle: INVALID, hidden: false },
      { text: perDoc ? 'Remaining (lighter)' : 'Remaining', fillStyle: '#d1d5db', strokeStyle: '#d1d5db', hidden: false },
    ];

    const groupOf = (datasetIndex: number, dataIndex: number) =>
      cell(years[dataIndex] ?? '', docs[Math.floor(datasetIndex / 4)] ?? '');

    return new Chart(el, {
      type: 'bar',
      data: { labels: years, datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true },
          y: { stacked: true, beginAtZero: true, title: { display: true, text: 'Files' } },
        },
        plugins: {
          legend: { position: 'bottom', onClick: () => undefined, labels: { generateLabels: legendItems } },
          tooltip: {
            callbacks: {
              title: (items) => {
                const item = items[0];
                const g = item ? groupOf(item.datasetIndex, item.dataIndex) : undefined;
                return g ? (g.docType ? `${g.year} · ${this.docTypeLabel(g.docType)}` : g.year) : '';
              },
              footer: (items) => {
                const item = items[0];
                const g = item ? groupOf(item.datasetIndex, item.dataIndex) : undefined;
                return g ? `Total: ${this.show(g.total)}` : '';
              },
            },
          },
        },
      },
    });
  }

  private drawChart(): void {
    const res = this.data();
    const el = this.canvas?.nativeElement;
    if (!res || !el) return;
    this.chart?.destroy();
    if (this.effectiveView() === 'overview') {
      this.chart = this.overviewChart(el, this.chartGroups());
      return;
    }
    const pct = this.normalized();
    this.chart = new Chart(el, {
      type: 'bar',
      data: {
        labels: res.rows.map((r) => r.year),
        datasets: res.docTypes.map((t, i) => ({
          label: this.docTypeLabel(t.key),
          backgroundColor: PALETTE[i % PALETTE.length],
          data: res.rows.map((r) => (pct ? this.pct(r.counts[t.key] ?? 0, r.total) : (r.counts[t.key] ?? 0))),
        })),
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: { stacked: true },
          y: {
            stacked: true,
            max: pct ? 100 : undefined,
            title: { display: true, text: pct ? '% of year' : 'Files' },
          },
        },
        plugins: { legend: { position: 'bottom' } },
      },
    });
  }
}
