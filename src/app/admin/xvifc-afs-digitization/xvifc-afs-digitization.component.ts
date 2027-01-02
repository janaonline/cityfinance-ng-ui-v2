import { SelectionModel } from '@angular/cdk/collections';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatRadioModule } from '@angular/material/radio';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EMPTY, Subject, catchError, switchMap } from 'rxjs';
import {
  AfsDigitizationV3ConfirmDialogComponent,
  DigitizationV3ConfirmDialogData,
} from '../afs-digitization-v3/afs-digitization-v3-confirm-dialog.component';
import {
  AfsDigitizationV3ResultDialogComponent,
  DigitizationV3ResultDialogData,
} from '../afs-digitization-v3/afs-digitization-v3-result-dialog.component';
import {
  XvifcAfsDigitizationRedigitizeDialogComponent,
  XvifcRedigitizeDialogData,
} from './xvifc-afs-digitization-redigitize-dialog.component';
import {
  XvifcAfsDigitizationService,
  XvifcDigitizationInfo,
  XvifcDigitizationMetrics,
  XvifcDigitizationRow,
  XvifcDigitizationStatus,
  XvifcEnqueueSummary,
  XvifcFilterOptions,
  XvifcFilterQuery,
  XvifcOverallMetrics,
  XvifcOverallResult,
  XvifcRunOptions,
  XvifcSectionType,
  XvifcUlbOption,
} from './xvifc-afs-digitization.service';

/** Same abbreviations as the other AFS screens (see ocr/doc-type-short.ts), keyed by the 16th FC docId */
const DOC_SHORT: Record<string, string> = {
  'balance-sheet': 'BS',
  'balance-sheet-schedules': 'BSS',
  'income-expenditure': 'IE',
  'income-statement-schedules': 'IES',
  'cash-flow': 'CF',
};

interface MetricCard {
  key: keyof XvifcDigitizationMetrics;
  title: string;
  icon: string;
  class: string;
}

/** The filters as picked in the sidebar; copied to `filters` when Apply Filter is pressed */
interface XvifcFilterDraft {
  yearId: string;
  docType: string;
  sectionType: XvifcSectionType | '';
  stateId: string[];
  ulbId: string[];
  formStatus: string;
  status: XvifcDigitizationStatus | '';
  result: XvifcOverallResult | '';
}

const EMPTY_FILTERS = (): XvifcFilterDraft => ({
  yearId: '',
  docType: '',
  // Radio buttons, no "all": a file is audited or provisional, never both
  sectionType: 'audited',
  stateId: [],
  ulbId: [],
  formStatus: '',
  status: '',
  result: '',
});

@Component({
  standalone: true,
  selector: 'app-xvifc-afs-digitization',
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatMenuModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatRadioModule,
    MatSelectModule,
    MatTableModule,
    MatTooltipModule,
  ],
  templateUrl: './xvifc-afs-digitization.component.html',
  styleUrl: './xvifc-afs-digitization.component.scss',
})
export class XvifcAfsDigitizationComponent implements OnInit {
  private readonly api = inject(XvifcAfsDigitizationService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  readonly displayedColumns = [
    'ulb',
    'year',
    'status',
    'scores',
    'digitizedAt',
    'actions',
  ];

  /** Cards for the current filter selection (from the /list response) */
  readonly cards: MetricCard[] = [
    { key: 'total', title: 'Files', icon: 'bi bi-files', class: 'text-info' },
    { key: 'digitized', title: 'Digitized', icon: 'bi bi-check-circle', class: 'text-success' },
    { key: 'queued', title: 'Queued', icon: 'bi bi-hourglass-split', class: 'text-warning' },
    { key: 'failed', title: 'Failed', icon: 'bi bi-x-circle', class: 'text-danger' },
    { key: 'notDigitized', title: 'Remaining', icon: 'bi bi-hourglass-top', class: 'text-secondary' },
    { key: 'pass', title: 'Pass', icon: 'bi bi-patch-check', class: 'text-success' },
    { key: 'partial', title: 'Partial', icon: 'bi bi-exclamation-circle', class: 'text-warning' },
    { key: 'fail', title: 'Fail', icon: 'bi bi-x-octagon', class: 'text-danger' },
    { key: 'unverified', title: 'Unverified', icon: 'bi bi-question-circle', class: 'text-secondary' },
  ];

  /** Overall cards: the whole 16th FC set, whatever the filters say */
  readonly overallCards: MetricCard[] = [
    { key: 'total', title: 'Total files', icon: 'bi bi-collection', class: 'text-info' },
    { key: 'digitized', title: 'Job Digitized', icon: 'bi bi-check-circle', class: 'text-success' },
    { key: 'queued', title: 'Job Queued', icon: 'bi bi-hourglass-split', class: 'text-warning' },
    { key: 'failed', title: 'Job Failed', icon: 'bi bi-x-circle', class: 'text-danger' },
    { key: 'pass', title: 'Pass', icon: 'bi bi-patch-check', class: 'text-success' },
    { key: 'partial', title: 'Partial', icon: 'bi bi-exclamation-circle', class: 'text-warning' },
    { key: 'fail', title: 'Fail', icon: 'bi bi-x-octagon', class: 'text-danger' },
    { key: 'unverified', title: 'Unverified', icon: 'bi bi-question-circle', class: 'text-secondary' },
  ];

  readonly statusOptions: { value: XvifcDigitizationStatus | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'not-digitized', label: 'Not digitized' },
    { value: 'queued', label: 'Queued' },
    { value: 'processing', label: 'Processing' },
    { value: 'digitized', label: 'Digitized' },
    { value: 'failed', label: 'Failed' },
  ];

  readonly resultOptions: { value: XvifcOverallResult | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'PASS', label: 'Pass' },
    { value: 'PARTIAL', label: 'Partial' },
    { value: 'FAIL', label: 'Fail' },
    { value: 'UNVERIFIED', label: 'Unverified' },
  ];

  /** Option lists from GET /filters and GET /filters/ulbs */
  options = signal<XvifcFilterOptions>({ years: [], states: [], docTypes: [], sectionTypes: [], formStatuses: [] });
  ulbs = signal<XvifcUlbOption[]>([]);
  loadingUlbs = signal(false);

  /** What the sidebar is editing */
  draft: XvifcFilterDraft = EMPTY_FILTERS();
  /** What the list is currently filtered by */
  filters: XvifcFilterDraft = EMPTY_FILTERS();

  rows = signal<XvifcDigitizationRow[]>([]);
  metrics = signal<XvifcDigitizationMetrics | null>(null);
  overall = signal<XvifcOverallMetrics | null>(null);
  refreshingMetrics = signal(false);
  totalCount = signal(0);
  loading = signal(false);
  queueing = signal(false);
  showSideBar = signal(false);

  pageIndex = 0;
  pageSize = 25;

  /** Selected row keys. Kept across pages, cleared when the filters change. */
  readonly selection = new SelectionModel<string>(true, []);
  /** Rows seen so far by key, so a selection made on another page can still be sent to /enqueue */
  private readonly knownRows = new Map<string, XvifcDigitizationRow>();

  /** One list request at a time: a newer request cancels the one still in flight, so old responses never win. */
  private readonly load$ = new Subject<{ silent: boolean }>();

  ngOnInit(): void {
    this.listenForLoads();
    this.loadFilterOptions();
    this.reload();
  }

  // ---------------------------------------------------------------------------
  // Filters
  // ---------------------------------------------------------------------------

  private loadFilterOptions(): void {
    this.api
      .getFilters()
      .pipe(
        catchError((err: HttpErrorResponse) => {
          this.notify(this.errorMessage(err, 'Could not load the filters'));
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((options) => this.options.set(options));
  }

  toggleSideBar(open: boolean = !this.showSideBar()): void {
    this.showSideBar.set(open);
  }

  /** ULBs depend on the picked states: reload the ULB options and drop the ULBs that are no longer in scope */
  onStatesChanged(): void {
    const stateIds = this.draft.stateId;
    if (!stateIds.length) {
      this.ulbs.set([]);
      this.draft.ulbId = [];
      return;
    }
    this.loadingUlbs.set(true);
    this.api
      .getUlbs(stateIds)
      .pipe(
        catchError((err: HttpErrorResponse) => {
          this.loadingUlbs.set(false);
          this.notify(this.errorMessage(err, 'Could not load the ULBs'));
          return EMPTY;
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ulbs) => {
        this.loadingUlbs.set(false);
        this.ulbs.set(ulbs);
        const ids = new Set(ulbs.map((u) => u._id));
        this.draft.ulbId = this.draft.ulbId.filter((id) => ids.has(id));
      });
  }

  applyFilters(): void {
    this.filters = { ...this.draft, stateId: [...this.draft.stateId], ulbId: [...this.draft.ulbId] };
    this.pageIndex = 0;
    this.clearSelection();
    this.showSideBar.set(false);
    this.reload();
  }

  resetFilters(): void {
    this.draft = EMPTY_FILTERS();
    this.ulbs.set([]);
    this.applyFilters();
  }

  /** Chips for the filters currently applied, shown above the metrics */
  activeFilters(): { label: string; value: string; clear: () => void }[] {
    const f = this.filters;
    const o = this.options();
    const chips: { label: string; value: string; clear: () => void }[] = [];
    const names = (label: string, ids: string[], lookup: (id: string) => string | undefined, key: 'stateId' | 'ulbId') => {
      const found = ids.map(lookup).filter(Boolean) as string[];
      chips.push({
        label,
        value: ids.length <= 3 && found.length === ids.length ? found.join(', ') : `${ids.length} selected`,
        clear: () => this.clearFilter(key),
      });
    };

    if (f.yearId) {
      chips.push({ label: 'Year', value: o.years.find((y) => y._id === f.yearId)?.year ?? '…', clear: () => this.clearFilter('yearId') });
    }
    if (f.docType) {
      chips.push({ label: 'Document', value: o.docTypes.find((d) => d.key === f.docType)?.label ?? f.docType, clear: () => this.clearFilter('docType') });
    }
    if (f.stateId.length) names('State', f.stateId, (id) => o.states.find((s) => s._id === id)?.name, 'stateId');
    if (f.ulbId.length) names('ULB', f.ulbId, (id) => this.ulbs().find((u) => u._id === id)?.name, 'ulbId');
    if (f.status) {
      chips.push({ label: 'Job Status', value: this.statusOptions.find((s) => s.value === f.status)?.label ?? f.status, clear: () => this.clearFilter('status') });
    }
    if (f.formStatus) {
      chips.push({ label: 'Form Status', value: o.formStatuses.find((s) => s.key === f.formStatus)?.label ?? f.formStatus, clear: () => this.clearFilter('formStatus') });
    }
    if (f.result) {
      chips.push({ label: 'Result', value: this.resultOptions.find((r) => r.value === f.result)?.label ?? f.result, clear: () => this.clearFilter('result') });
    }
    return chips;
  }

  private clearFilter(key: keyof XvifcFilterDraft): void {
    const empty = EMPTY_FILTERS();
    (this.draft as unknown as Record<string, unknown>)[key] = empty[key];
    if (key === 'stateId') {
      this.draft.ulbId = [];
      this.ulbs.set([]);
    }
    this.applyFilters();
  }

  /** Short name of a document (BS, BSS, IE, IES, CF) shown beside the ULB name */
  docShort(docId: string): string {
    return DOC_SHORT[docId] ?? docId;
  }

  /** "Digitize All Filtered" needs a year and a document type in the applied filters, so it can never run on everything */
  hasYearAndDocType(): boolean {
    return !!this.filters.yearId && !!this.filters.docType;
  }

  /** A stable colour per state: the hue comes from the state code, so a state looks the same on every row and visit */
  stateStyle(code: string | null | undefined): Record<string, string> {
    if (!code) return {};
    let hash = 0;
    for (const ch of code) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const hue = (hash * 137) % 360;
    return {
      color: `hsl(${hue}, 65%, 28%)`,
      background: `hsl(${hue}, 70%, 92%)`,
      'border-color': `hsl(${hue}, 55%, 45%)`,
    };
  }

  formatSize(kb: number | null | undefined): string {
    if (kb == null) return '';
    return kb < 1024 ? `${Math.round(kb)} KB` : `${(kb / 1024).toFixed(1)} MB`;
  }

  sectionLabel(key: string): string {
    return this.options().sectionTypes.find((s) => s.key === key)?.label ?? (key === 'audited' ? 'Audited' : 'Provisional');
  }

  // ---------------------------------------------------------------------------
  // Row selection
  // ---------------------------------------------------------------------------

  /** Files with a PDF that are not already queued or processing can be selected; digitized ones are re-run. */
  isSelectable(row: XvifcDigitizationRow): boolean {
    const status = row.digitization?.status;
    return !!row.pdfUrl && status !== 'queued' && status !== 'processing';
  }

  disabledReason(row: XvifcDigitizationRow): string {
    if (!row.pdfUrl) return 'No PDF uploaded';
    const status = row.digitization?.status;
    return status === 'queued' || status === 'processing' ? `Already ${status}` : '';
  }

  allPageSelected(): boolean {
    const selectable = this.rows().filter((r) => this.isSelectable(r));
    return selectable.length > 0 && selectable.every((r) => this.selection.isSelected(r.key));
  }

  somePageSelected(): boolean {
    return this.rows().some((r) => this.selection.isSelected(r.key)) && !this.allPageSelected();
  }

  toggleAllOnPage(): void {
    const selectable = this.rows().filter((r) => this.isSelectable(r));
    if (this.allPageSelected()) this.selection.deselect(...selectable.map((r) => r.key));
    else this.selection.select(...selectable.map((r) => r.key));
  }

  private clearSelection(): void {
    this.selection.clear();
    this.knownRows.clear();
  }

  private selectedRows(): XvifcDigitizationRow[] {
    return this.selection.selected.map((key) => this.knownRows.get(key)).filter((r): r is XvifcDigitizationRow => !!r);
  }

  // ---------------------------------------------------------------------------
  // Loading
  // ---------------------------------------------------------------------------

  onPage(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.load$.next({ silent: false });
    this.loadOverall();
  }

  private listenForLoads(): void {
    this.load$
      .pipe(
        switchMap(({ silent }) =>
          this.api.list({ ...this.buildFilterQuery(), page: this.pageIndex + 1, limit: this.pageSize }).pipe(
            catchError((err: HttpErrorResponse) => {
              this.loading.set(false);
              // A failed background refresh keeps the last data and stays quiet
              if (!silent) this.notify(this.errorMessage(err, 'Could not load the 16th FC AFS digitization list'));
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        for (const row of res.data) this.knownRows.set(row.key, row);
        this.rows.set(res.data);
        this.totalCount.set(res.totalCount);
        this.metrics.set(res.metrics);
        this.loading.set(false);
      });
  }

  private loadOverall(): void {
    this.api
      .getOverallMetrics()
      .pipe(
        // The cards are secondary: a failure leaves the last numbers and does not interrupt the page
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((overall) => this.overall.set(overall));
  }

  /** Manual "refresh metrics" button next to the Overall heading */
  refreshMetrics(): void {
    if (this.refreshingMetrics()) return;
    this.refreshingMetrics.set(true);
    this.api
      .getOverallMetrics()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overall) => {
          this.overall.set(overall);
          this.refreshingMetrics.set(false);
        },
        error: () => {
          this.refreshingMetrics.set(false);
          this.snackBar.open('Could not refresh the metrics. Please try again.', 'Close', { duration: 4000 });
        },
      });
    this.load$.next({ silent: true });
  }

  lastUpdated(): string | null {
    return this.overall()?.updatedAt ?? null;
  }

  overallValue(key: keyof XvifcDigitizationMetrics): number | string {
    const o = this.overall();
    if (!o) return '–';
    // "Queued" includes files being processed
    return (key === 'queued' ? o.queued + o.processing : o[key]).toLocaleString('en-IN');
  }

  metricValue(key: keyof XvifcDigitizationMetrics): number | string {
    const m = this.metrics();
    if (!m) return '–';
    return (key === 'queued' ? m.queued + m.processing : m[key]).toLocaleString('en-IN');
  }

  // ---------------------------------------------------------------------------
  // Digitize / redigitize
  // ---------------------------------------------------------------------------

  /** "Digitize Selected": confirms, then queues the selected files that are not digitized yet */
  queueSelected(): void {
    const rows = this.selectedRows();
    if (!rows.length || this.queueing()) return;
    this.confirmThen(
      {
        title: `Digitize ${rows.length} selected file(s)?`,
        message: 'Already digitized files are skipped. OCR and Gemini are charged for each file.',
        confirmLabel: 'Digitize',
      },
      () => this.enqueueRows(rows, { redigitize: false }),
    );
  }

  /** "Redigitize Selected": asks for engine / validations, then re-runs the selected files */
  redigitizeSelected(): void {
    const rows = this.selectedRows();
    if (!rows.length || this.queueing()) return;
    this.askRunOptions(
      {
        title: `Re-digitize ${rows.length} selected file(s)?`,
        message:
          'Already digitized files are processed again and their previous result is replaced. OCR and Gemini are charged for each file.',
        confirmLabel: 'Redigitize',
      },
      (options) => this.enqueueRows(rows, { redigitize: true, ...options }),
    );
  }

  queueAllMatching(): void {
    const total = this.totalCount();
    if (!total || this.queueing() || !this.hasYearAndDocType()) return;
    this.confirmThen(
      {
        title: `Digitize all ${total} filtered file(s)?`,
        message: 'Files with no PDF, or already queued or digitized, are skipped.',
        confirmLabel: 'Digitize',
      },
      () => this.run(this.api.enqueueByFilter(this.buildFilterQuery())),
    );
  }

  canDigitize(row: XvifcDigitizationRow): boolean {
    const status = row.digitization?.status;
    return !!row.pdfUrl && (status === 'not-digitized' || !status);
  }

  /** A digitized or failed file can be re-digitized (queued / processing ones are already running) */
  canRedigitize(row: XvifcDigitizationRow): boolean {
    const status = row.digitization?.status;
    return !!row.pdfUrl && (status === 'digitized' || status === 'failed');
  }

  /** "Digitize" in the row menu */
  digitize(row: XvifcDigitizationRow): void {
    if (!this.canDigitize(row) || this.queueing()) return;
    this.confirmThen(
      {
        title: `Digitize ${row.ulbName} - ${row.docTypeLabel}?`,
        message: 'OCR and Gemini are charged for this file.',
        confirmLabel: 'Digitize',
      },
      () => this.enqueueRows([row], { redigitize: false }),
    );
  }

  /** "Redigitize" in the row menu */
  redigitize(row: XvifcDigitizationRow): void {
    if (!this.canRedigitize(row) || this.queueing()) return;
    this.askRunOptions(
      {
        title: `Re-digitize ${row.ulbName} - ${row.docTypeLabel}?`,
        message: 'The PDF is processed again (OCR and Gemini are charged again) and the previous result is replaced.',
        confirmLabel: 'Redigitize',
      },
      (options) => this.enqueueRows([row], { redigitize: true, ...options }),
    );
  }

  private enqueueRows(rows: XvifcDigitizationRow[], extra: Partial<XvifcRunOptions> & { redigitize: boolean }): void {
    this.run(
      this.api.enqueue({
        items: rows.map((r) => ({ ulb: r.ulb, yearId: r.yearId, sectionType: r.sectionType, docType: r.docType })),
        ...extra,
      }),
    );
  }

  private run(request$: ReturnType<XvifcAfsDigitizationService['enqueue']>): void {
    this.queueing.set(true);
    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (res: XvifcEnqueueSummary) => {
        this.queueing.set(false);
        this.clearSelection();
        this.showResult({ summary: res });
        this.reload();
      },
      error: (err: HttpErrorResponse) => {
        this.queueing.set(false);
        this.showResult({ error: this.errorMessage(err, 'Could not queue files') });
      },
    });
  }

  /** A modal, not a toast: it stays until the user closes it (no backdrop or Escape dismissal). */
  private showResult(data: DigitizationV3ResultDialogData): void {
    this.dialog.open(AfsDigitizationV3ResultDialogComponent, {
      width: '520px',
      maxWidth: '95vw',
      disableClose: true,
      data,
    });
  }

  /** Opens the engine / validations modal and runs `action` with the choice; nothing happens on cancel. */
  private askRunOptions(data: XvifcRedigitizeDialogData, action: (options: XvifcRunOptions) => void): void {
    this.dialog
      .open(XvifcAfsDigitizationRedigitizeDialogComponent, { width: '480px', maxWidth: '95vw', data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((options?: XvifcRunOptions) => {
        if (options) action(options);
      });
  }

  /** Opens the confirm modal and runs `action` only if the user confirms. */
  private confirmThen(data: DigitizationV3ConfirmDialogData, action: () => void): void {
    this.dialog
      .open(AfsDigitizationV3ConfirmDialogComponent, { width: '460px', maxWidth: '95vw', data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed === true) action();
      });
  }

  // ---------------------------------------------------------------------------
  // Display helpers
  // ---------------------------------------------------------------------------

  statusClass(info?: XvifcDigitizationInfo): string {
    return 'status-' + (info?.status ?? 'not-digitized');
  }

  /** PASS -> green, PARTIAL -> amber, FAIL -> red, UNVERIFIED -> grey */
  assessClass(value: string | null | undefined): string {
    switch (value) {
      case 'PASS':
        return 'assess-pass';
      case 'PARTIAL':
        return 'assess-partial';
      case 'FAIL':
        return 'assess-fail';
      default:
        return 'assess-na';
    }
  }

  formatScore(score: number | null | undefined): string {
    return score == null ? '–' : `${Number(score.toFixed(1))}%`;
  }

  /** Red below 75, amber below 95, green from 95 (same bands as FAIL / PARTIAL / PASS) */
  scoreClass(score: number | null | undefined): string {
    if (score == null) return 'text-muted';
    return score >= 95 ? 'score-good' : score >= 75 ? 'score-mid' : 'score-bad';
  }

  assessLabel(value: string): string {
    return value === 'NOT_APPLICABLE' ? 'N/A' : value;
  }

  /** 850 -> "850 ms", 12_300 -> "12.3 s", 125_000 -> "2m 5s", 3_900_000 -> "1h 5m" */
  formatElapsed(ms: number | null | undefined): string {
    if (ms == null || ms < 0) return '–';
    if (ms < 1000) return `${Math.round(ms)} ms`;
    const totalSec = ms / 1000;
    if (totalSec < 60) return `${totalSec.toFixed(1)} s`;
    const totalMin = Math.floor(totalSec / 60);
    if (totalMin < 60) return `${totalMin}m ${Math.round(totalSec % 60)}s`;
    return `${Math.floor(totalMin / 60)}h ${totalMin % 60}m`;
  }

  private buildFilterQuery(): XvifcFilterQuery {
    const f = this.filters;
    const query: XvifcFilterQuery = {};
    if (f.yearId) query.yearId = f.yearId;
    if (f.docType) query.docType = f.docType;
    if (f.sectionType) query.sectionType = f.sectionType;
    if (f.stateId.length) query.stateId = f.stateId;
    if (f.ulbId.length) query.ulbId = f.ulbId;
    if (f.formStatus) query.formStatus = f.formStatus;
    if (f.status) query.status = f.status;
    if (f.result) query.result = f.result;
    return query;
  }

  private errorMessage(err: HttpErrorResponse, fallback: string): string {
    const message = err.error?.message;
    return Array.isArray(message) ? message.join(', ') : (message ?? fallback);
  }

  private notify(message: string): void {
    this.snackBar.open(message, 'Close', { duration: 6000 });
  }
}
