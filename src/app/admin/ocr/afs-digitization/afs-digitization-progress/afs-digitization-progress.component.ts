import { CommonModule } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import Chart from 'chart.js/auto';
import { finalize } from 'rxjs';
import { MaterialModule } from '../../../../material.module';
import { AfsProgress } from '../afs-digitization-models';
import { AfsDigitizationService } from '../afs-digitization.service';

const PALETTE = ['#1e3a8a', '#3b82f6', '#0d9488', '#5eead4', '#f59e0b', '#a855f7', '#ef4444', '#6b7280'];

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
