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
import Chart from 'chart.js/auto';
import { finalize } from 'rxjs';
import { MaterialModule } from '../../../../material.module';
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
  { label: 'Digitized', value: (m) => m.digitized },
  { label: 'Digitized of unique (%)', value: (m) => (m.unique ? round1((m.digitized / m.unique) * 100) : null) },
  { label: 'Failed', value: (m) => m.failed },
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

const AUDIT_LABELS: Record<string, string> = { audited: 'Audited', unAudited: 'Un-audited' };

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

  readonly metricRows = METRIC_ROWS;
  readonly auditColumns = [
    { key: 'audited', label: 'Audited' },
    { key: 'unAudited', label: 'Un-audited' },
    { key: 'all', label: 'All' },
  ] as const;

  /** Filters of the detail table ('' = all). */
  readonly auditFilter = signal('');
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
      digitized: sum((r) => r.digitized),
      failed: sum((r) => r.failed),
      pass: sum((r) => r.overall.pass),
      partial: sum((r) => r.overall.partial),
      fail: sum((r) => r.overall.fail),
    };
  });

  readonly topYear = computed(() => {
    const rows = this.data()?.rows ?? [];
    return rows.reduce((best, r) => (!best || r.total > best.total ? r : best), rows[0]);
  });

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
        error: () => this.error.set('Could not load digitization progress.'),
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
    this.auditFilter.set('');
    this.yearFilter.set('');
    this.docTypeFilter.set('');
  }

  docTypeLabel(key: string): string {
    return this.data()?.docTypes.find((t) => t.key === key)?.label ?? key;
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

  private drawChart(): void {
    const res = this.data();
    const el = this.canvas?.nativeElement;
    if (!res || !el) return;
    this.chart?.destroy();
    const pct = this.normalized();
    this.chart = new Chart(el, {
      type: 'bar',
      data: {
        labels: res.rows.map((r) => r.year),
        datasets: res.docTypes.map((t, i) => ({
          label: t.label,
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
