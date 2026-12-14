import { SelectionModel } from '@angular/cdk/collections';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, OnInit, ViewChild, inject, signal } from '@angular/core';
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
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatInputModule } from '@angular/material/input';
import { MatSortModule, Sort } from '@angular/material/sort';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { saveAs } from 'file-saver';
import { EMPTY, Subject, catchError, filter, switchMap } from 'rxjs';
import { FileService } from '../../shared/dynamic-form/components/file/file.service';
import {
  AFS_FILTER_KEY,
  AfsFilterComponent,
  DEFAULT_AUDIT_STATUS,
  DEFAULT_DOC_TYPE,
  DEFAULT_YEAR,
} from '../afs-dashboard/afs-filter/afs-filter.component';
import { environment } from '../../../environments/environment';
import { AfsService, FilterValues } from '../afs-dashboard/afs.service';
import { AfsDigitizationV3LogDialogComponent } from './afs-digitization-v3-log-dialog.component';
import { AfsLogModalComponent } from '../afs-dashboard/afs-log-modal/afs-log-modal.component';
import {
  AfsDigitizationV3ConfirmDialogComponent,
  DigitizationV3ConfirmDialogData,
} from './afs-digitization-v3-confirm-dialog.component';
import {
  AfsDigitizationV3RedigitizeDialogComponent,
  DigitizationV3RedigitizeDialogData,
} from './afs-digitization-v3-redigitize-dialog.component';
import {
  AfsDigitizationV3ResultDialogComponent,
  DigitizationV3ResultDialogData,
} from './afs-digitization-v3-result-dialog.component';
import {
  AfsDigitizationV3Service,
  DigitizationV3Metrics,
  DigitizationV3OverallMetrics,
  DigitizationV3Query,
  DigitizationV3Info,
  DigitizationV3Row,
  DigitizationV3RunOptions,
  DigitizationV3ErrorType,
  DigitizationV3Status,
} from './afs-digitization-v3.service';

import { docTypeShort } from '../ocr/doc-type-short';

/** Same patterns the API uses for the Error filter; anything matching none is 'other' */
const ERROR_TYPE_PATTERNS: [DigitizationV3ErrorType, RegExp][] = [
  ['exhausted', /exhaust/i],
  ['no_table', /no tables?\b/i],
  ['recitation', /recitation/i],
  ['invalid_json', /invalid json/i],
  ['illegal_character', /illegal ?character/i],
];

const DOC_TYPE_LABELS: Record<string, string> = {
  bal_sheet: 'Balance Sheet',
  bal_sheet_schedules: 'Balance Sheet Schedules',
  inc_exp: 'Income & Expenditure',
  inc_exp_schedules: 'Income & Expenditure Schedules',
  cash_flow: 'Cash Flow',
  auditor_report: "Auditor's Report",
  unknown: 'Unidentified',
};

/** Failure categories that mean the file itself is unusable: shown as an invalid file, not a failed one. Add more here. */
const INVALID_FILE_ERROR_TYPES: DigitizationV3ErrorType[] = ['no_table'];

/** How long the presigned S3 upload URL stays valid */
const SIGNED_URL_EXPIRES_IN_SECONDS = 300;

type OverallKey = 'total' | 'digitized' | 'queued' | 'failed' | 'scored' | 'docMatch' | 'docMismatch' | 'confidence' | 'arithmetic' | 'overallScore'
  | 'totalRun' | 'oldDigitized' | 'newDigitized' | 'oldFailed' | 'newFailed';

interface MetricCard {
  key: keyof DigitizationV3Metrics;
  title: string;
  icon: string;
  class: string;
}

@Component({
  standalone: true,
  selector: 'app-afs-digitization-v3',
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatMenuModule,
    MatNativeDateModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSortModule,
    MatTableModule,
    MatTooltipModule,
    AfsFilterComponent,
  ],
  templateUrl: './afs-digitization-v3.component.html',
  styleUrl: './afs-digitization-v3.component.scss',
})
export class AfsDigitizationV3Component implements OnInit {
  private readonly api = inject(AfsDigitizationV3Service);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);
  private readonly fileService = inject(FileService);
  private readonly afsService = inject(AfsService);

  readonly displayedColumns = ['select', 'city', 'status', 'digitizedAt', 'scores', 'contents', 'flags', 'actions'];

  readonly cards: MetricCard[] = [
    { key: 'total', title: 'ULBs', icon: 'bi bi-buildings', class: 'text-info' },
    { key: 'withPdf', title: 'With PDF', icon: 'bi bi-file-earmark-pdf', class: 'text-info' },
    { key: 'digitized', title: 'Digitized', icon: 'bi bi-check-circle', class: 'text-success' },
    { key: 'queued', title: 'Queued', icon: 'bi bi-hourglass-split', class: 'text-warning' },
    { key: 'failed', title: 'Failed', icon: 'bi bi-x-circle', class: 'text-danger' },
    { key: 'invalid', title: 'Invalid file', icon: 'bi bi-file-earmark-x', class: 'text-secondary' },
    { key: 'notDigitized', title: 'Remaining', icon: 'bi bi-hourglass-top', class: 'text-secondary' },
    { key: 'consolidated', title: 'Consolidated', icon: 'bi bi-files', class: 'text-primary' },
    { key: 'mismatch', title: 'Mismatch', icon: 'bi bi-exclamation-triangle', class: 'text-danger' },
  ];

  /** Overall cards: every year, audit type and doc type, whatever the filters say */
  readonly overallCards: { key: OverallKey; title: string; icon: string; class: string }[] = [
    { key: 'total', title: 'Total files', icon: 'bi bi-collection', class: 'text-info' },
    { key: 'totalRun', title: 'Total run', icon: 'bi bi-play-circle', class: 'text-info' },
    { key: 'digitized', title: 'Job Digitized', icon: 'bi bi-check-circle', class: 'text-success' },
    { key: 'queued', title: 'Job Queued', icon: 'bi bi-hourglass-split', class: 'text-warning' },
    { key: 'failed', title: 'Job Failed', icon: 'bi bi-x-circle', class: 'text-danger' },
  ];

  /** Score cards, shown in their own row under the counts (same snapshot-based values) */
  readonly overallScoreCards: { key: OverallKey; title: string; icon: string; class: string }[] = [
    { key: 'confidence', title: 'Confidence', icon: 'bi bi-speedometer2', class: 'text-primary' },
    { key: 'docMatch', title: 'Doc match', icon: 'bi bi-patch-check', class: 'text-success' },
    { key: 'arithmetic', title: 'Accuracy', icon: 'bi bi-calculator', class: 'text-primary' },
    { key: 'overallScore', title: 'Overall', icon: 'bi bi-clipboard-check', class: 'text-primary' },
  ];

  readonly statusOptions: { value: DigitizationV3Status | ''; label: string }[] = [
    { value: '', label: 'All' },
    { value: 'not-digitized', label: 'Not digitized' },
    { value: 'queued', label: 'Queued' },
    { value: 'processing', label: 'Processing' },
    { value: 'digitized', label: 'Digitized' },
    { value: 'failed', label: 'Failed' },
  ];

  readonly errorTypeOptions: { value: DigitizationV3ErrorType; label: string }[] = [
    { value: 'exhausted', label: 'Exhausted' },
    { value: 'no_table', label: 'No table' },
    { value: 'recitation', label: 'Recitation' },
    { value: 'invalid_json', label: 'Invalid JSON' },
    { value: 'illegal_character', label: 'Illegal character' },
    { value: 'other', label: 'Others' },
  ];

  // Filters coming from the shared AFS filter sidebar
  filters: FilterValues = {
    docType: DEFAULT_DOC_TYPE,
    yearId: DEFAULT_YEAR,
    auditType: DEFAULT_AUDIT_STATUS,
    populationCategory: '',
    stateId: [],
    ulbId: [],
  };

  // Filters specific to this page
  digitizationV3Status: DigitizationV3Status | '' = '';
  /** Applied error filter; the dropdown edits `errorTypeDraft`, which is copied here when Apply Filter is pressed */
  errorTypeFilter: DigitizationV3ErrorType[] = [];
  errorTypeDraft: DigitizationV3ErrorType[] = [];
  contentFilter: '' | 'consolidated' | 'single' = '';
  mismatchFilter: '' | 'mismatch' | 'match' = '';
  /** '' = all files, 'unique' = originals only, 'duplicate' = copies of an earlier slot only */
  duplicateFilter: '' | 'unique' | 'duplicate' = '';
  /** ULB active flag: 'active' (default), 'inactive' or 'all' */
  /** '' = all, 'with' = has an uploaded PDF, 'without' = no PDF */
  pdfFilter: '' | 'with' | 'without' = '';
  ulbStatusFilter: 'active' | 'inactive' | 'all' = 'active';

  rows = signal<DigitizationV3Row[]>([]);
  metrics = signal<DigitizationV3Metrics | null>(null);
  overall = signal<DigitizationV3OverallMetrics | null>(null);
  refreshingMetrics = signal(false);
  totalCount = signal(0);
  loading = signal(false);
  queueing = signal(false);
  downloading = signal(false);
  downloadingAll = signal(false);
  showSideBar = signal(false);

  pageIndex = 0;
  pageSize = 25;
  /** The shared sidebar filter: its option lists turn the ids in `filters` into names */
  @ViewChild(AfsFilterComponent) private sidebarFilter?: AfsFilterComponent;

  /** Chips for the filters currently applied, shown above the metrics. `clear` is set for the ones this page owns. */
  activeFilters(): { label: string; value: string; clear?: () => void }[] {
    const f = this.filters;
    const opts = this.sidebarFilter?.filters;
    const chips: { label: string; value: string; clear?: () => void }[] = [];

    const year = opts?.years?.find((y) => y._id === f.yearId)?.year;
    if (f.yearId) chips.push({ label: 'Year', value: year ?? '…' });
    if (f.docType) chips.push({ label: 'Document', value: opts?.documentTypes?.find((d) => d.key === f.docType)?.name ?? this.docLabel(f.docType) });
    if (f.auditType) chips.push({ label: 'Audit', value: opts?.auditTypes?.find((a) => a.key === f.auditType)?.name ?? f.auditType });
    if (f.populationCategory) chips.push({ label: 'Population', value: f.populationCategory });

    if (f.stateId?.length) {
      const names = f.stateId.map((id) => this.sidebarFilter?.states.find((s) => s._id === id)?.name).filter(Boolean) as string[];
      chips.push({ label: 'State', value: f.stateId.length <= 3 && names.length === f.stateId.length ? names.join(', ') : `${f.stateId.length} selected` });
    }
    if (f.ulbId?.length) {
      const names = f.ulbId.map((id) => this.sidebarFilter?.cities.find((c) => c._id === id)?.name).filter(Boolean) as string[];
      chips.push({ label: 'City', value: f.ulbId.length <= 3 && names.length === f.ulbId.length ? names.join(', ') : `${f.ulbId.length} selected` });
    }

    const status = this.digitizationV3Status || f.digitizationStatus;
    if (status) {
      const label = this.statusOptions.find((o) => o.value === status)?.label ?? status;
      chips.push({ label: 'Job Status', value: label, clear: this.digitizationV3Status ? () => this.clearPageFilter('status') : undefined });
    }
    if (this.errorTypeFilter.length) {
      const labels = this.errorTypeFilter.map((v) => this.errorTypeOptions.find((o) => o.value === v)?.label ?? v);
      chips.push({ label: 'Error', value: labels.join(', '), clear: () => this.clearPageFilter('error') });
    }
    if (this.contentFilter) {
      chips.push({ label: 'Contents', value: this.contentFilter === 'consolidated' ? 'Consolidated' : 'Single type', clear: () => this.clearPageFilter('content') });
    }
    if (this.pdfFilter) {
      chips.push({ label: 'PDF', value: this.pdfFilter === 'with' ? 'With PDF' : 'Without PDF', clear: () => this.clearPageFilter('pdf') });
    }
    if (this.ulbStatusFilter !== 'active') {
      chips.push({ label: 'ULB', value: this.ulbStatusFilter === 'inactive' ? 'Inactive' : 'All (active + inactive)', clear: () => this.clearPageFilter('ulbStatus') });
    }
    if (this.duplicateFilter) {
      chips.push({ label: 'Duplicates', value: this.duplicateFilter === 'unique' ? 'Unique' : 'Duplicate', clear: () => this.clearPageFilter('duplicate') });
    }
    if (this.mismatchFilter) {
      chips.push({ label: 'Uploaded type', value: this.mismatchFilter === 'mismatch' ? 'Mismatch' : 'Matches', clear: () => this.clearPageFilter('mismatch') });
    }
    if (this.digitizedFrom || this.digitizedTo) {
      const fmt = (d: Date | null) => (d ? d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : '…');
      chips.push({ label: 'Digitized', value: `${fmt(this.digitizedFrom)} – ${fmt(this.digitizedTo)}`, clear: () => this.clearDigitizedRange() });
    }
    return chips;
  }

  private clearPageFilter(which: 'status' | 'error' | 'content' | 'mismatch' | 'duplicate' | 'ulbStatus' | 'pdf'): void {
    if (which === 'status') this.digitizationV3Status = '';
    else if (which === 'error') this.errorTypeFilter = this.errorTypeDraft = [];
    else if (which === 'content') this.contentFilter = '';
    else if (which === 'duplicate') this.duplicateFilter = '';
    else if (which === 'pdf') this.pdfFilter = '';
    else if (which === 'ulbStatus') this.ulbStatusFilter = 'active';
    else this.mismatchFilter = '';
    this.onPageFilterChanged();
  }

  /** Digitized date range from the picker; null = no limit on that side */
  digitizedFrom: Date | null = null;
  digitizedTo: Date | null = null;
  readonly today = new Date();

  /** Fires on every start / end pick; the list only reloads once the range is complete (or fully cleared). */
  onDigitizedRangeChange(): void {
    if (this.digitizedFrom && !this.digitizedTo) return;
    this.onPageFilterChanged();
  }

  clearDigitizedRange(): void {
    this.digitizedFrom = null;
    this.digitizedTo = null;
    this.onPageFilterChanged();
  }
  sortBy: 'digitizedAt' | 'pages' | '' = '';
  sortDir: 'asc' | 'desc' | '' = '';

  onSort(sort: Sort): void {
    this.sortBy = sort.direction ? (sort.active as 'digitizedAt' | 'pages') : '';
    this.sortDir = sort.direction;
    this.pageIndex = 0;
    this.reload();
  }

  /** Selected ULB ids. Kept across pages, cleared when the filters change. */
  readonly selection = new SelectionModel<string>(true, []);

  ngOnInit(): void {
    this.listenForLoads();

    // The filter sidebar re-emits the saved filters on init, which loads the list. Only load here when
    // there is nothing saved, otherwise the list is requested twice.
    let hasSavedFilters = false;
    try {
      hasSavedFilters = !!localStorage.getItem(AFS_FILTER_KEY);
    } catch {
      // storage unavailable: the sidebar cannot restore anything either
    }
    if (!hasSavedFilters) this.reload();
  }

  toggleSideBar(open: boolean = !this.showSideBar()) {
    this.showSideBar.set(open);
  }

  onFiltersChanged(filters: FilterValues): void {
    this.filters = { ...filters };
    this.errorTypeFilter = [...this.errorTypeDraft];
    this.pageIndex = 0;
    this.selection.clear();
    this.showSideBar.set(false);
    this.reload();
  }

  onPageFilterChanged(): void {
    this.pageIndex = 0;
    this.selection.clear();
    this.reload();
  }

  // ---------------------------------------------------------------------------
  // Row selection
  // ---------------------------------------------------------------------------

  /** Files with a PDF that are not already queued or processing can be selected; digitized ones are re-run. */
  isSelectable(row: DigitizationV3Row): boolean {
    const status = row.digitization?.status;
    return !!row.pdfUrl && status !== 'queued' && status !== 'processing';
  }

  disabledReason(row: DigitizationV3Row): string {
    if (!row.pdfUrl) return 'No PDF uploaded';
    const status = row.digitization?.status;
    return status === 'queued' || status === 'processing' ? `Already ${status}` : '';
  }

  allPageSelected(): boolean {
    const selectable = this.rows().filter((r) => this.isSelectable(r));
    return selectable.length > 0 && selectable.every((r) => this.selection.isSelected(r.ulb));
  }

  somePageSelected(): boolean {
    return this.rows().some((r) => this.selection.isSelected(r.ulb)) && !this.allPageSelected();
  }

  toggleAllOnPage(): void {
    const selectable = this.rows().filter((r) => this.isSelectable(r));
    if (this.allPageSelected()) this.selection.deselect(...selectable.map((r) => r.ulb));
    else this.selection.select(...selectable.map((r) => r.ulb));
  }

  queueSelected(): void {
    const ulbIds = this.selection.selected;
    if (!ulbIds.length || this.queueing()) return;

    this.askRunOptions(
      {
        title: `Digitize ${ulbIds.length} selected file(s)?`,
        message:
          'Already digitized files are processed again and their previous result is replaced. OCR and Gemini are charged for each file.',
        confirmLabel: 'Digitize',
      },
      (options) =>
        this.enqueue({
          ...this.buildQuery({ paged: false, pageFilters: false }),
          ulbId: ulbIds,
          redigitize: true,
          ...options,
        }),
    );
  }

  onPage(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.load$.next();
    this.loadOverall();
  }

  /** The overall cards do not depend on the filters, but are refreshed with every list load so they track the queue. */
  private loadOverall(): void {
    this.api
      .getOverallMetrics()
      .pipe(
        // The cards are secondary: a failure leaves the last numbers (or dashes) and does not interrupt the page
        catchError(() => EMPTY),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((overall) => this.overall.set(overall));
  }

  /** When the score cards were last recounted (they are a snapshot; the counts move live). */
  lastUpdated(): string | null {
    const o = this.overall();
    return o?.scores?.computedAt ?? o?.updatedAt ?? null;
  }

  /** Recounts the score snapshot on the server now, instead of waiting for the automatic refresh. */
  refreshMetrics(): void {
    if (this.refreshingMetrics()) return;
    this.refreshingMetrics.set(true);
    this.api
      .refreshOverallMetrics()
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
  }

  overallValue(key: OverallKey): number | string {
    const o = this.overall();
    if (!o) return '–';
    // The score cards come from a snapshot the API has not computed yet: show a dash, not a misleading 0
    if (key === 'scored' || key === 'docMatch' || key === 'docMismatch' || key === 'confidence' || key === 'arithmetic' || key === 'overallScore') {
      const s = o.scores;
      if (!s) return '–';
      const value = {
        scored: s.withOverall,
        docMatch: s.matches,
        docMismatch: s.mismatches,
        confidence: s.withAccuracy,
        arithmetic: s.withArithmetic,
        overallScore: s.withOverall,
      }[key];
      return value.toLocaleString('en-IN');
    }
    if (key === 'totalRun' || key === 'oldDigitized' || key === 'newDigitized' || key === 'oldFailed' || key === 'newFailed') {
      return o.runs ? o.runs[key].toLocaleString('en-IN') : '–';
    }
    // Digitized = old flow + v3 once the run split is known; until then, v3 alone
    if (key === 'digitized' && o.runs) return (o.runs.oldDigitized + o.runs.newDigitized).toLocaleString('en-IN');
    if (key === 'failed' && o.runs) return (o.runs.oldFailed + o.runs.newFailed).toLocaleString('en-IN');
    // Same as the per-selection cards: "Queued" includes files being processed
    return (key === 'queued' ? o.queued + o.processing : o[key]).toLocaleString('en-IN');
  }

  /**
   * The numbers a card shows side by side (big value over a small label), or none for a single-value card.
   * Digitized, Failed and Total run split into total / new (v3) / old; the score cards split their count; Doc match splits into match / mismatch.
   */
  overallParts(key: OverallKey): { value: string; label: string; class?: string }[] {
    const o = this.overall();
    if (!o) return [];
    const n = (value: number) => value.toLocaleString('en-IN');
    const runs = o.runs;
    if (runs && (key === 'digitized' || key === 'failed' || key === 'totalRun')) {
      const [added, old] =
        key === 'digitized'
          ? [runs.newDigitized, runs.oldDigitized]
          : key === 'failed'
            ? [runs.newFailed, runs.oldFailed]
            : [runs.newDigitized + runs.newFailed, runs.oldDigitized + runs.oldFailed];
      return [
        { value: n(added + old), label: 'Total' },
        { value: n(added), label: 'New' },
        { value: n(old), label: 'Old' },
      ];
    }
    const sc = o.scores;
    if (sc && key === 'confidence') {
      return [
        { value: n(sc.confidenceHigh), label: '≥ 80', class: 'text-success' },
        { value: n(sc.confidenceLow), label: '< 80', class: 'text-danger' },
      ];
    }
    if (sc && key === 'docMatch') {
      return [
        { value: n(sc.matches), label: 'Match', class: 'text-success' },
        { value: n(sc.mismatches), label: 'Mismatch', class: 'text-danger' },
      ];
    }
    if (sc && key === 'arithmetic') {
      return [
        { value: n(sc.arithmeticPass), label: 'Pass', class: 'text-success' },
        { value: n(sc.arithmeticFail), label: 'Fail', class: 'text-danger' },
        { value: n(sc.arithmeticSkipped ?? 0), label: 'Skipped', class: 'text-secondary' },
      ];
    }
    if (sc && key === 'overallScore') {
      return [
        { value: n(sc.overallPass), label: 'Pass', class: 'text-success' },
        { value: n(sc.overallPartial), label: 'Partial', class: 'text-warning' },
        { value: n(sc.overallFail), label: 'Fail', class: 'text-danger' },
      ];
    }
    return [];
  }

  overallHint(key: OverallKey): string {
    const o = this.overall();
    if (key === 'total' && o?.totalPages != null) return `${o.totalPages.toLocaleString('en-IN')} pages`;
    if (o?.runs && key === 'totalRun') return 'Digitized + failed, old flow and v3 together';
    if (o?.runs && (key === 'oldDigitized' || key === 'oldFailed')) return 'Run through the old flow, before v3 went live';
    if (o?.runs && (key === 'newDigitized' || key === 'newFailed')) return 'Run through v3';
    const sc = o?.scores;
    if (sc && key === 'confidence') return 'Digitized files with a confidence (Gemini) score, split at 80';
    if (sc && key === 'arithmetic') {
      const ran = sc.arithmeticPass + sc.arithmeticFail;
      const skipped = sc.arithmeticSkipped ?? 0;
      const n = (value: number) => value.toLocaleString('en-IN');
      return (
        `Accuracy check ran on ${n(ran)} of ${n(sc.matches)} files whose document matched (pass + fail). ` +
        `${n(skipped)} skipped because the uploaded document type isn't in the file.`
      );
    }
    if (sc && key === 'overallScore') return 'Digitized files with an overall result: pass, partial or fail';
    const s = o?.scores;
    if (s && (key === 'scored' || key === 'docMatch' || key === 'docMismatch')) {
      const of = `of ${s.digitized.toLocaleString('en-IN')} digitized files`;
      const when = s.computedAt ? ` (as of ${new Date(s.computedAt).toLocaleString('en-IN')})` : '';
      if (key === 'scored') return `${s.withOverall.toLocaleString('en-IN')} ${of} have scores${when}`;
      return `Whether the uploaded document type is found in the file, ${of}${when}`;
    }
    return '';
  }

  /** One list request at a time: a newer request cancels the one still in flight, so old responses never win. */
  private readonly load$ = new Subject<void>();

  private listenForLoads(): void {
    this.load$
      .pipe(
        switchMap(() =>
          this.api.list(this.buildQuery({ paged: true, pageFilters: true })).pipe(
            catchError((err: HttpErrorResponse) => {
              this.loading.set(false);
              this.notify(this.errorMessage(err, 'Could not load the AFS digitization list'));
              return EMPTY;
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((res) => {
        this.rows.set(res.data);
        this.totalCount.set(res.totalCount);
        this.metrics.set(res.metrics);
        this.loading.set(false);
      });
  }

  queueAllMatching(): void {
    const total = this.totalCount();
    if (!total || this.queueing()) return;

    this.confirmThen(
      {
        title: `Digitize all ${total} filtered file(s)?`,
        message: 'Files with no PDF, or already queued or digitized, are skipped.',
        confirmLabel: 'Digitize',
      },
      () => this.enqueue(this.buildQuery({ paged: false, pageFilters: true })),
    );
  }

  /** "Download Dump": an Excel of every row matching the current filters (all pages, in the table's order). */
  downloadDump(): void {
    if (!this.totalCount() || this.downloading()) return;
    this.downloading.set(true);
    this.api
      .downloadDump(this.buildQuery({ paged: false, pageFilters: true }))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ blob, fileName }) => {
          this.downloading.set(false);
          saveAs(blob, fileName ?? `afs_dump_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.xlsx`);
        },
        error: async (err: HttpErrorResponse) => {
          this.downloading.set(false);
          this.notify(await this.blobErrorMessage(err, 'Could not download the dump'));
        },
      });
  }

  /** "Download All": every year, audit type and document in one Excel, whatever the filters say. */
  downloadDumpAll(): void {
    if (this.downloadingAll()) return;
    this.downloadingAll.set(true);
    this.api
      .downloadDumpAll()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ blob, fileName }) => {
          this.downloadingAll.set(false);
          saveAs(blob, fileName ?? `afs_dump_all_years_docs_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.xlsx`);
        },
        error: async (err: HttpErrorResponse) => {
          this.downloadingAll.set(false);
          this.notify(await this.blobErrorMessage(err, 'Could not download the full dump'));
        },
      });
  }

  /** A blob request's error body is a Blob too: read the API's JSON message out of it */
  private async blobErrorMessage(err: HttpErrorResponse, fallback: string): Promise<string> {
    if (err.error instanceof Blob) {
      try {
        const message = JSON.parse(await err.error.text())?.message;
        return Array.isArray(message) ? message.join(', ') : (message ?? fallback);
      } catch {
        return fallback;
      }
    }
    return this.errorMessage(err, fallback);
  }

  private enqueue(query: DigitizationV3Query, which: 'ulb' | 'afs' = 'ulb'): void {
    this.queueing.set(true);
    (which === 'afs' ? this.api.enqueueAfs(query) : this.api.enqueueByFilter(query))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => {
          this.queueing.set(false);
          this.selection.clear();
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

  // ---------------------------------------------------------------------------
  // AFS PDF upload (same flow as the AFS dashboard: presigned S3 PUT, then save on afs_xl_files)
  // ---------------------------------------------------------------------------

  /** ULB ids with an upload in flight */
  readonly uploading = signal<ReadonlySet<string>>(new Set());

  isUploading(row: DigitizationV3Row): boolean {
    return this.uploading().has(row.ulb);
  }

  private setUploading(ulb: string, on: boolean): void {
    this.uploading.update((current) => {
      const next = new Set(current);
      if (on) next.add(ulb);
      else next.delete(ulb);
      return next;
    });
  }

  @ViewChild('afsFileInput') private afsFileInput?: ElementRef<HTMLInputElement>;
  /** The row whose menu opened the file picker */
  private uploadTarget: DigitizationV3Row | null = null;

  /** "Upload AFS PDF" in the row menu */
  pickAfsPdf(row: DigitizationV3Row): void {
    this.uploadTarget = row;
    this.afsFileInput?.nativeElement.click();
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const row = this.uploadTarget;
    // Reset so picking the same file again still fires `change`
    input.value = '';
    this.uploadTarget = null;
    if (!file || !row) return;

    if (file.type !== 'application/pdf') {
      this.notify('Please upload a valid PDF file.');
      return;
    }
    if (this.isUploading(row)) return;

    const folder = `afs/uploads/${row.ulbCode}/${this.filters.docType}`;
    this.setUploading(row.ulb, true);

    this.fileService
      .getSignedUrls([
        { fileName: file.name, folder, mimeType: file.type, fileSize: file.size, expiresIn: SIGNED_URL_EXPIRES_IN_SECONDS },
      ])
      .pipe(
        switchMap(([signed]) => {
          const { url, path } = signed ?? {};
          if (!url || !path) throw new Error('No upload URL was returned');
          return this.fileService.newUploadFileToS3(file, url).pipe(
            filter((event) => event.type === HttpEventType.Response),
            switchMap(() =>
              this.afsService.uploadAfsFile({
                pdfUrl: path,
                ulb: row.ulb,
                year: this.filters.yearId,
                auditType: this.filters.auditType,
                docType: this.filters.docType,
                uploadedBy: 'AFS',
              }),
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: () => {
          this.setUploading(row.ulb, false);
          this.notify(`Uploaded ${file.name} for ${row.ulbName}`);
          // The list carries the signed link and page count of the new PDF
          this.reload();
        },
        error: (err: HttpErrorResponse | Error) => {
          this.setUploading(row.ulb, false);
          this.notify(err instanceof HttpErrorResponse ? this.errorMessage(err, 'Could not upload the PDF') : err.message);
        },
      });
  }

  /** The AFS upload can be digitized unless it is already queued, processing or digitized */
  canDigitizeAfs(row: DigitizationV3Row): boolean {
    if (!row.afsPdfUrl) return false;
    const status = row.afsDigitization?.status;
    return status !== 'queued' && status !== 'processing' && status !== 'digitized';
  }

  /** "Digitize" in the AFS half's menu: queues the uploaded PDF of this row only */
  digitizeAfs(row: DigitizationV3Row): void {
    if (!this.canDigitizeAfs(row) || this.queueing()) return;
    this.enqueue({ ...this.buildQuery({ paged: false, pageFilters: false }), ulbId: [row.ulb] }, 'afs');
  }

  /** A digitized or failed file can be re-digitized (queued / processing ones are already running) */
  canRedigitize(row: DigitizationV3Row, which: 'ulb' | 'afs'): boolean {
    const status = this.infoOf(row, which)?.status;
    return status === 'digitized' || status === 'failed';
  }

  /** "Redigitize" in the row menus: queues this row's already-digitized file again */
  redigitize(row: DigitizationV3Row, which: 'ulb' | 'afs'): void {
    if (!this.canRedigitize(row, which) || this.queueing()) return;
    this.askRunOptions(
      {
        title: `Re-digitize ${row.ulbName}?`,
        message: 'The PDF is processed again (OCR and Gemini are charged again) and the previous result is replaced.',
        confirmLabel: 'Redigitize',
      },
      (options) =>
        this.enqueue(
          { ...this.buildQuery({ paged: false, pageFilters: false }), ulbId: [row.ulb], redigitize: true, ...options },
          which,
        ),
    );
  }

  /** Opens the engine / validations modal and runs `action` with the choice; nothing happens on cancel. */
  private askRunOptions(data: DigitizationV3RedigitizeDialogData, action: (options: DigitizationV3RunOptions) => void): void {
    this.dialog
      .open(AfsDigitizationV3RedigitizeDialogComponent, { width: '480px', maxWidth: '95vw', data })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((options?: DigitizationV3RunOptions) => {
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

  /** The digitization info of one half of the row: the ULB's PDF, or the uploaded AFS PDF */
  private infoOf(row: DigitizationV3Row, which: 'ulb' | 'afs'): DigitizationV3Info | null | undefined {
    return which === 'afs' ? row.afsDigitization : row.digitization;
  }

  /** The existing OCR digitization page for the job saved on the file; null until a job exists. */
  jobUrl(row: DigitizationV3Row, which: 'ulb' | 'afs' = 'ulb'): string | null {
    const afsDigitizationJobId = this.infoOf(row, which)?.jobId;
    if (!afsDigitizationJobId) return null;
    const base = environment.ui.urlV2.replace(/\/+$/, '');
    return `${base}/ocr/afs-digitization/upload?jobId=${encodeURIComponent(afsDigitizationJobId)}`;
  }

  /** "View log" in the row's three-dot menu: FastAPI's log for the job saved on the file. */
  viewLog(row: DigitizationV3Row, which: 'ulb' | 'afs' = 'ulb'): void {
    const info = this.infoOf(row, which);
    const afsDigitizationJobId = info?.jobId;
    if (!info || !afsDigitizationJobId) return;
    // Old-flow jobs have no FastAPI job: their id is the old request id, so use the afs-dashboard request log
    if (info.isLegacy) {
      this.dialog.open(AfsLogModalComponent, { data: { requestId: afsDigitizationJobId }, panelClass: 'col-8' });
      return;
    }
    this.dialog.open(AfsDigitizationV3LogDialogComponent, {
      width: '640px',
      maxWidth: '95vw',
      data: { ulbName: row.ulbName, afsDigitizationJobId },
    });
  }

  /** The error category of a failed file ('' when it has none) */
  private errorTypeOf(info?: { status?: string; error?: string }): DigitizationV3ErrorType | '' {
    if (info?.status !== 'failed' || !info.error) return '';
    const hit = ERROR_TYPE_PATTERNS.find(([, pattern]) => pattern.test(info.error as string));
    return hit ? hit[0] : 'other';
  }

  /** A failed file whose error says the file itself is unusable */
  isInvalidFile(info?: { status?: string; error?: string }): boolean {
    const type = this.errorTypeOf(info);
    return !!type && INVALID_FILE_ERROR_TYPES.includes(type);
  }

  /** Status text and badge class: an invalid file shows as "invalid file", not "failed" */
  statusText(info?: { status?: string; error?: string }, fallback = 'not-digitized'): string {
    return this.isInvalidFile(info) ? 'invalid file' : (info?.status ?? fallback);
  }

  statusClass(info?: { status?: string; error?: string }, fallback = 'not-digitized'): string {
    return this.isInvalidFile(info) ? 'status-invalid' : 'status-' + (info?.status ?? fallback);
  }

  /** Short name of why a file failed, shown after its status; same categories as the Error filter */
  errorLabel(info?: { status?: string; error?: string }): string {
    if (info?.status !== 'failed' || !info.error) return '';
    const hit = ERROR_TYPE_PATTERNS.find(([, pattern]) => pattern.test(info.error as string));
    const type = hit ? hit[0] : 'other';
    return this.errorTypeOptions.find((o) => o.value === type)?.label ?? 'Others';
  }

  docLabel(key: string): string {
    return docTypeShort(key, DOC_TYPE_LABELS[key] ?? key);
  }

  formatBytes(bytes: number | null | undefined): string {
    if (bytes == null) return '';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  /** 96.4 → "96.4%"; a missing score → "–" */
  formatScore(score: number | null | undefined): string {
    return score == null ? '–' : `${Number(score.toFixed(1))}%`;
  }

  /** Red below 75, amber below 95, green from 95 (same bands as FAIL / PARTIAL / PASS) */
  scoreClass(score: number | null | undefined): string {
    if (score == null) return 'text-muted';
    return score >= 95 ? 'score-good' : score >= 75 ? 'score-mid' : 'score-bad';
  }

  /** PASS → green, PARTIAL → amber, FAIL → red, anything else (NOT_APPLICABLE, SKIPPED, UNVERIFIED) → grey */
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

  /** NOT_APPLICABLE → "N/A", SKIPPED → "Skipped"; the rest show as they are (PASS, PARTIAL, FAIL, UNVERIFIED) */
  assessLabel(value: string | null | undefined): string {
    if (!value) return '–';
    if (value === 'NOT_APPLICABLE') return 'N/A';
    return value === 'SKIPPED' ? 'Skipped' : value;
  }

  /** 850 → "850 ms", 12_300 → "12.3 s", 125_000 → "2m 5s", 3_900_000 → "1h 5m" */
  formatElapsed(ms: number | null | undefined): string {
    if (ms == null || ms < 0) return '–';
    if (ms < 1000) return `${Math.round(ms)} ms`;
    const totalSec = ms / 1000;
    if (totalSec < 60) return `${totalSec.toFixed(1)} s`;
    const totalMin = Math.floor(totalSec / 60);
    if (totalMin < 60) return `${totalMin}m ${Math.round(totalSec % 60)}s`;
    return `${Math.floor(totalMin / 60)}h ${totalMin % 60}m`;
  }

  pageRange(start: number, end: number): string {
    return start === end ? `p${start}` : `p${start}–${end}`;
  }

  segmentsSummary(segments?: { docType: string; startPage: number; endPage: number }[]): string {
    return (segments ?? []).map((s) => `${this.docLabel(s.docType)} · ${this.pageRange(s.startPage, s.endPage)}`).join('\n');
  }

  metricValue(key: keyof DigitizationV3Metrics): number | string {
    const m = this.metrics();
    if (!m) return '–';
    // The "Queued" card includes files currently being processed
    if (key === 'queued') return m.queued + m.processing;
    // "Remaining" counts only files that have a PDF but are not yet digitized, queued, processing or failed
    if (key === 'notDigitized') return Math.max(0, m.withPdf - m.digitized - m.queued - m.processing - m.failed - m.invalid);
    return m[key];
  }

  private buildQuery(opts: { paged: boolean; pageFilters: boolean }): DigitizationV3Query {
    const f = this.filters;
    const query: DigitizationV3Query = {
      yearId: f.yearId,
      docType: f.docType,
      auditType: f.auditType,
    };
    if (f.stateId?.length) query.stateId = f.stateId;
    if (f.ulbId?.length) query.ulbId = f.ulbId;
    if (f.populationCategory) query.populationCategory = f.populationCategory;

    if (opts.pageFilters) {
      // The shared sidebar's "Digitization Status" (same values as v3 minus 'processing') applies unless the page's own Status is set
      const sidebarStatus = f.digitizationStatus as DigitizationV3Status | '' | undefined;
      const status = this.digitizationV3Status || sidebarStatus;
      if (status) query.digitizationV3Status = status;
      if (this.errorTypeFilter.length) query.errorType = this.errorTypeFilter;
      if (this.contentFilter) query.isConsolidated = this.contentFilter === 'consolidated';
      if (this.mismatchFilter) query.isMismatch = this.mismatchFilter === 'mismatch';
      if (this.duplicateFilter) query.duplicate = this.duplicateFilter;
      if (this.pdfFilter) query.hasPdf = this.pdfFilter === 'with';
      if (this.ulbStatusFilter !== 'active') query.ulbStatus = this.ulbStatusFilter;
    }
    if (opts.pageFilters) {
      // Whole local days: from 00:00:00.000 of the first day to 23:59:59.999 of the last
      if (this.digitizedFrom) {
        const from = new Date(this.digitizedFrom);
        from.setHours(0, 0, 0, 0);
        query.digitizedFrom = from.toISOString();
      }
      if (this.digitizedTo) {
        const to = new Date(this.digitizedTo);
        to.setHours(23, 59, 59, 999);
        query.digitizedTo = to.toISOString();
      }
    }
    if (opts.pageFilters && this.sortBy && this.sortDir) {
      query.sortColumn = this.sortBy;
      query.sortDirection = this.sortDir;
    }
    if (opts.paged) {
      query.page = this.pageIndex + 1;
      query.limit = this.pageSize;
    }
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
