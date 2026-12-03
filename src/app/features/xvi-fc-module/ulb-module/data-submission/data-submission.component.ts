import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { PreLoaderComponent } from '../../../../shared/components/pre-loader/pre-loader.component';
import { checkDataSubmissionFile } from './data-submission-file.validator';
import {
  DataSubmissionOverview,
  DataSubmissionYear,
  ExcelErrorReport,
  ExcelUploadResult,
  ReportingPeriod,
  UploadIssue,
} from './data-submission.models';
import { DataSubmissionService } from './data-submission.service';

type RowPhase = 'idle' | 'checking' | 'uploading';
type RowTone = 'success' | 'warning' | 'error';

interface RowState {
  phase: RowPhase;
  fileName?: string;
  tone?: RowTone;
  message?: string;
  /** The browser's own checks, or a preview of the backend's errors (the rest are in the report). */
  issues: UploadIssue[];
  /** Total backend errors, when only a preview is listed. */
  errorCount?: number;
  errorReport?: ExcelErrorReport;
}

/** Backend errors shown on the page before the user downloads the full Excel report. */
const ERROR_PREVIEW_COUNT = 5;

/**
 * ULBs upload one file per year (no quarterly choice), so every file is sent as the full year.
 * The backend still takes a period, and accepts ANNUAL over any period already stored.
 */
const YEAR_UPLOAD_PERIOD: ReportingPeriod = 'ANNUAL';

const IDLE: RowState = { phase: 'idle', issues: [] };
const DAY_MS = 24 * 60 * 60 * 1000;

@Component({
  selector: 'app-data-submission',
  imports: [DatePipe, PreLoaderComponent],
  templateUrl: './data-submission.component.html',
  styleUrl: './data-submission.component.scss',
})
export class DataSubmissionComponent implements OnInit {
  private readonly service = inject(DataSubmissionService);

  protected readonly overview = signal<DataSubmissionOverview | null>(null);
  protected readonly loadError = signal(false);
  protected readonly rows = signal<Record<string, RowState>>({});
  protected readonly templateBusy = signal(false);
  protected readonly templateError = signal<string | null>(null);
  /** Status being re-read after a save, while the page is already showing. */
  private readonly refreshing = signal(false);

  private readonly activeRow = computed(() => Object.values(this.rows()).find((row) => row.phase !== 'idle') ?? null);

  /** One upload at a time: the whole page is blocked until the backend answers (and the status is re-read). */
  protected readonly busy = computed(() => !!this.activeRow() || this.refreshing());

  protected readonly busyMessage = computed(() => {
    const row = this.activeRow();
    if (row?.phase === 'checking')
      return { title: `Checking ${row.fileName}…`, detail: 'Reading the file in your browser.' };
    if (row?.phase === 'uploading') {
      return {
        title: `Uploading and validating ${row.fileName}…`,
        detail: 'This can take up to a minute. Please keep this page open.',
      };
    }
    return { title: 'Updating your upload status…', detail: '' };
  });

  protected readonly uploadedCount = computed(
    () => this.overview()?.years.filter((y) => y.status === 'UPLOADED').length ?? 0,
  );

  protected readonly daysLeft = computed(() => {
    const deadline = this.overview()?.deadline;
    if (!deadline) return null;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.ceil((new Date(`${deadline.slice(0, 10)}T00:00:00`).getTime() - today.getTime()) / DAY_MS);
  });

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.loadError.set(false);
    // First load shows the skeleton; a reload after a save keeps the page and blocks it instead.
    if (this.overview()) this.refreshing.set(true);
    this.service.getOverview().subscribe({
      next: (overview) => {
        this.refreshing.set(false);
        this.overview.set(overview);
      },
      error: () => {
        this.refreshing.set(false);
        this.loadError.set(true);
      },
    });
  }

  protected row(year: DataSubmissionYear): RowState {
    return this.rows()[year.yearCode] ?? IDLE;
  }

  protected downloadTemplate(): void {
    this.templateBusy.set(true);
    this.templateError.set(null);
    this.service.downloadTemplate().subscribe({
      next: () => this.templateBusy.set(false),
      error: () => {
        this.templateBusy.set(false);
        this.templateError.set('The template could not be downloaded. Please try again.');
      },
    });
  }

  protected async onFileSelected(year: DataSubmissionYear, input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Cleared so picking the same file again (after fixing it) still fires a change event.
    input.value = '';
    if (!file) return;

    this.setRow(year.yearCode, { phase: 'checking', fileName: file.name, issues: [] });
    const check = await checkDataSubmissionFile(file, {
      yearCode: year.yearCode,
      ulbCode: this.overview()?.ulbCode ?? null,
    });
    if (!check.ok) {
      this.setRow(year.yearCode, {
        phase: 'idle',
        fileName: file.name,
        tone: 'error',
        message: 'This file was not sent. Fix the following and upload it again:',
        issues: check.issues,
      });
      return;
    }

    this.setRow(year.yearCode, { phase: 'uploading', fileName: file.name, issues: [] });
    this.service.upload(file, YEAR_UPLOAD_PERIOD).subscribe({
      next: (result) => this.applyResult(year, file.name, result),
      error: (error: unknown) =>
        this.setRow(year.yearCode, {
          phase: 'idle',
          fileName: file.name,
          tone: 'error',
          message: serverErrorMessage(error),
          issues: [],
        }),
    });
  }

  protected saveErrorReport(report: ExcelErrorReport): void {
    this.service.saveErrorReport(report);
  }

  private applyResult(year: DataSubmissionYear, fileName: string, result: ExcelUploadResult): void {
    const tone: RowTone =
      result.status === 'SUCCESS' ? 'success' : result.status === 'PARTIALLY_SAVED' ? 'warning' : 'error';
    // A preview of the first rulebook errors; the full list is the Excel report the user downloads on request.
    const issues = result.status === 'SUCCESS' ? [] : result.issues.slice(0, ERROR_PREVIEW_COUNT);
    this.setRow(year.yearCode, {
      phase: 'idle',
      fileName,
      tone,
      message: result.message,
      issues,
      errorCount: Math.max(result.summary?.errorCount ?? 0, result.issues.length),
      errorReport: result.errorReport,
    });

    if (result.status === 'VALIDATION_FAILED') {
      this.overview.update((overview) =>
        overview
          ? {
              ...overview,
              years: overview.years.map((y) =>
                y.yearCode === year.yearCode && y.status !== 'UPLOADED' ? { ...y, status: 'ISSUES_FOUND' } : y,
              ),
            }
          : overview,
      );
    } else {
      this.load();
    }
  }

  private setRow(yearCode: string, state: RowState): void {
    this.rows.update((rows) => ({ ...rows, [yearCode]: state }));
  }
}

function serverErrorMessage(error: unknown): string {
  const message = error instanceof HttpErrorResponse ? (error.error as { message?: unknown } | null)?.message : null;
  if (typeof message === 'string' && message) return message;
  if (Array.isArray(message) && message.length) return message.join(' ');
  return 'The file could not be uploaded. Please check your connection and try again.';
}
