import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, OnInit, ViewChild, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { MatTableModule } from '@angular/material/table';
import { MatTooltipModule } from '@angular/material/tooltip';
import { EMPTY, Subject, catchError, switchMap, takeWhile, timer } from 'rxjs';
import {
  AFS_FILTER_KEY,
  AfsFilterComponent,
  DEFAULT_AUDIT_STATUS,
  DEFAULT_YEAR,
} from '../afs-dashboard/afs-filter/afs-filter.component';
import { FilterValues } from '../afs-dashboard/afs.service';
import {
  AfsStandardizationService,
  FASTAPI_DOC_TYPE,
  STANDARDIZATION_JOB_DONE,
  StandardizationDoc,
  StandardizationJob,
  StandardizationFileKind,
  StandardizationRow,
  StandardizationStatus,
} from './afs-standardization.service';

@Component({
  standalone: true,
  selector: 'app-afs-standardization',
  imports: [
    CommonModule,
    MatButtonModule,
    MatCardModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatTableModule,
    MatTooltipModule,
    AfsFilterComponent,
  ],
  templateUrl: './afs-standardization.component.html',
  styleUrl: './afs-standardization.component.scss',
})
export class AfsStandardizationComponent implements OnInit {
  private readonly api = inject(AfsStandardizationService);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);

  readonly displayedColumns = ['city', 'year', 'documents', 'status', 'actions'];

  // Document type is not part of this page: each row covers all four statements
  filters: FilterValues = {
    docType: '',
    yearId: DEFAULT_YEAR,
    auditType: DEFAULT_AUDIT_STATUS,
    populationCategory: '',
    stateId: [],
    ulbId: [],
  };

  rows = signal<StandardizationRow[]>([]);
  totalCount = signal(0);
  loading = signal(false);
  showSideBar = signal(false);

  /** Standardization jobs started on this page, by ULB id; `starting` covers the moment before a job id exists */
  jobs = signal<Record<string, StandardizationJob | 'starting'>>({});

  pageIndex = 0;
  pageSize = 25;

  /** The shared sidebar filter: its option lists turn the ids in `filters` into names */
  @ViewChild(AfsFilterComponent) private sidebarFilter?: AfsFilterComponent;

  /** One list request at a time: a newer request cancels the one still in flight */
  private readonly load$ = new Subject<void>();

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

  toggleSideBar(open: boolean = !this.showSideBar()): void {
    this.showSideBar.set(open);
  }

  onFiltersChanged(filters: FilterValues): void {
    this.filters = { ...filters };
    this.pageIndex = 0;
    this.showSideBar.set(false);
    this.reload();
  }

  onPage(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.reload();
  }

  reload(): void {
    this.loading.set(true);
    this.load$.next();
  }

  private listenForLoads(): void {
    this.load$
      .pipe(
        switchMap(() => {
          const f = this.filters;
          return this.api
            .list({
              yearId: f.yearId,
              auditType: f.auditType,
              stateId: f.stateId?.length ? f.stateId : undefined,
              ulbId: f.ulbId?.length ? f.ulbId : undefined,
              populationCategory: f.populationCategory || undefined,
              page: this.pageIndex + 1,
              limit: this.pageSize,
            })
            .pipe(
              catchError((err: HttpErrorResponse) => {
                this.loading.set(false);
                const message = err.error?.message;
                this.snackBar.open(
                  (Array.isArray(message) ? message.join(', ') : message) ?? 'Could not load the standardization list',
                  'Close',
                  { duration: 6000 },
                );
                return EMPTY;
              }),
            );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        this.rows.set(page.rows);
        this.totalCount.set(page.totalCount);
        this.loading.set(false);
      });
  }

  /** Chips for the filters currently applied, shown above the table */
  activeFilters(): { label: string; value: string }[] {
    const f = this.filters;
    const opts = this.sidebarFilter?.filters;
    const chips: { label: string; value: string }[] = [];

    if (f.yearId) chips.push({ label: 'Year', value: opts?.years?.find((y) => y._id === f.yearId)?.year ?? '…' });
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
    return chips;
  }

  /** Every row is for the applied year; its label comes from the sidebar's year options */
  yearLabel(): string {
    return this.sidebarFilter?.filters?.years?.find((y) => y._id === this.filters.yearId)?.year ?? '…';
  }

  /**
   * Colour of a statement chip. A digitized statement is graded: green only when the digitization passed; old-flow
   * files are their own colour; a partial result with the arithmetic check passed is a warning,
   * any other partial is told apart from it; a failed one is red.
   */
  docStatusClass(doc: StandardizationDoc): string {
    if (doc.status !== 'digitized') return 'status-' + doc.status;
    if (doc.isLegacy) return 'status-legacy';
    const overall = doc.overallAssessment;
    if (overall === 'PASS') return 'status-digitized';
    if (overall === 'FAIL') return 'status-failed';
    if (overall === 'PARTIAL') {
      return doc.arithmeticAssessment === 'PASS' ? 'status-partial-warning' : 'status-partial';
    }
    return 'status-unverified';
  }

  docTooltip(doc: StandardizationDoc): string {
    if (doc.status !== 'digitized') {
      const state = doc.status === 'missing' ? 'not uploaded' : doc.status.replace('-', ' ');
      return `${doc.label}: ${state}`;
    }
    if (doc.isLegacy) return `${doc.label}: digitized by the old flow`;
    const result = (doc.overallAssessment ?? 'not assessed').toLowerCase();
    const arithmetic = doc.arithmeticAssessment ? `, arithmetic ${doc.arithmeticAssessment.toLowerCase().replace('_', ' ')}` : '';
    return `${doc.label}: digitized, ${result}${arithmetic}`;
  }

  /**
   * Opens one file of a statement. The list carries no links: the API makes one when the file is asked for, so the tab
   * is opened first (inside the click, which keeps the pop-up blocker quiet) and pointed at the link once it arrives.
   */
  openFile(row: StandardizationRow, doc: StandardizationDoc, kind: StandardizationFileKind): void {
    if (!row.id) return;
    const tab = window.open('', '_blank');
    this.api
      .fileUrl(row, doc.key, kind)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (url) => {
          if (tab) tab.location.href = url;
          else window.location.assign(url);
        },
        error: (err: HttpErrorResponse) => {
          tab?.close();
          const message = err.error?.message;
          this.snackBar.open(
            (Array.isArray(message) ? message.join(', ') : message) ?? 'Could not open the file',
            'Close',
            { duration: 6000 },
          );
        },
      });
  }

  /** Opens the standardized Excel of a row, fetched through its ref (same tab-first approach as `openFile`) */
  openStandardizedExcel(row: StandardizationRow): void {
    const tab = window.open('', '_blank');
    this.api
      .standardizedExcelUrl(row.ulb, this.filters.yearId, row.auditType)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (url) => {
          if (tab) tab.location.href = url;
          else window.location.assign(url);
        },
        error: (err: HttpErrorResponse) => {
          tab?.close();
          const message = err.error?.message;
          this.snackBar.open(
            (Array.isArray(message) ? message.join(', ') : message) ?? 'Could not open the Excel',
            'Close',
            { duration: 6000 },
          );
        },
      });
  }

  /** Queues the standardization of a row's ULB for the applied year, then follows the job until it stops */
  standardize(row: StandardizationRow): void {
    if (!row.eligible || this.isRunning(row)) return;
    // The job of each statement (BS, BSS, IE, IES); two can be the same job when the ULB uploaded one PDF for both
    const statementJobs: Record<string, string> = {};
    for (const d of row.docs) if (d.jobId) statementJobs[FASTAPI_DOC_TYPE[d.key]] = d.jobId;
    if (Object.keys(statementJobs).length !== row.docs.length) {
      this.snackBar.open('A statement has no digitization job id yet', 'Close', { duration: 6000 });
      return;
    }
    this.jobs.update((jobs) => ({ ...jobs, [row.ulb]: 'starting' }));
    this.api
      .start(row.ulb, this.filters.yearId, row.auditType, statementJobs, row.id)
      .pipe(
        switchMap((jobId) =>
          timer(0, 3000).pipe(
            switchMap(() => this.api.job(jobId)),
            // Keep the emission that ends the job, so its result is shown
            takeWhile((job) => !STANDARDIZATION_JOB_DONE.includes(job.status), true),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (job) => this.jobs.update((jobs) => ({ ...jobs, [row.ulb]: job })),
        error: (err: HttpErrorResponse) => {
          this.jobs.update(({ [row.ulb]: _dropped, ...rest }) => rest);
          const message = err.error?.message;
          this.snackBar.open(
            (Array.isArray(message) ? message.join(', ') : message) ?? 'Could not standardize this city',
            'Close',
            { duration: 6000 },
          );
        },
      });
  }

  /** The row's job once it exists (not while it is only starting) */
  jobOf(row: StandardizationRow): StandardizationJob | null {
    const job = this.jobs()[row.ulb];
    return job && job !== 'starting' ? job : null;
  }

  isRunning(row: StandardizationRow): boolean {
    const job = this.jobs()[row.ulb];
    return job === 'starting' || (!!job && !STANDARDIZATION_JOB_DONE.includes(job.status));
  }

  /** One line on how a finished job went: the chart used and how many amount rows got a code */
  jobSummary(job: StandardizationJob): string {
    if (job.status === 'failed') return job.error ?? 'Failed';
    const rows = Object.values(job.statements);
    const total = rows.reduce((sum, s) => sum + s.rows, 0);
    const matched = rows.reduce((sum, s) => sum + s.matched, 0);
    const chart = job.manualSource === 'SMAM' ? `${job.manualCode} (${job.stateName})` : `${job.manualCode} (no state manual)`;
    const missing = job.missingStatements.length ? `; missing ${job.missingStatements.length} statement(s)` : '';
    const shared = Object.keys(job.sharedStatements ?? {}).length ? '; some statements share one PDF' : '';
    return `${chart}: ${matched} of ${total} rows coded${missing}${shared}`;
  }

  /** What is holding a row back, for the tooltip on a disabled action */
  blockedReason(row: StandardizationRow): string {
    const missing = row.docs.filter((d) => d.status !== 'digitized').map((d) => d.short);
    return missing.length ? `Waiting for digitization of ${missing.join(', ')}` : '';
  }

  overallLabel(status: StandardizationStatus): string {
    return status === 'eligible' ? 'Ready' : 'Not eligible';
  }
}
