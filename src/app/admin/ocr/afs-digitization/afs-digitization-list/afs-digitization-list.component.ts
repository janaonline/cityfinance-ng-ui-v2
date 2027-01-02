import { CommonModule, formatDate } from '@angular/common';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { PageEvent, MatPaginator, MatPaginatorModule } from '@angular/material/paginator';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDialog } from '@angular/material/dialog';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { saveAs } from 'file-saver';
import { finalize } from 'rxjs';
import Swal from 'sweetalert2';
import { environment } from '../../../../../environments/environment';
import { MaterialModule } from '../../../../material.module';
import { UtilityService } from '../../../../core/services/utility.service';
import { docTypeShort } from '../../doc-type-short';
import { AfsDigitizationService } from '../afs-digitization.service';
import { RedigitizeDialogComponent } from '../redigitize-dialog/redigitize-dialog.component';
import { DigitizationBulkArithmeticRequest, DigitizationCostBreakdown, DigitizationOcrEngine, DigitizationRedigitizeOptions, DigitizationJobStatusResponse, DigitizationListSummary } from '../afs-digitization-models';

interface DigitizationListRow {
  jobId: string;
  batchId: string;
  filename: string;
  fileSizeLabel: string;
  geminiModel: string;
  ocrEngine: string;
  status: string;
  progressStep: string;
  errorMessage: string;
  confidenceScore: number | null;
  accuracyScore: number | null;
  overallAssessment: string | null;
  arithmeticAssessment: string | null;
  docMatch: 'match' | 'mismatch' | null;
  pageCount: number | null;
  ocrPriceInr: number | null;
  geminiCostInr: number | null;
  costBreakdown: DigitizationCostBreakdown | null;
  totalCostInr: number | null;
  hasExcel: boolean;
  expectedUlbName: string;
  expectedFinancialYear: string;
  expectedDocType: string;
  notes: string;
  detectedDocumentType: string;
  multipleDocumentsDetected: boolean;
  createdAt: string;
  completedAt: string;
  elapsed: string;
  elapsedLabel: string;
}

@Component({
  standalone: true,
  selector: 'app-afs-digitization-list',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    RouterLink,
    MaterialModule,
    MatTableModule,
    MatPaginatorModule,
    MatDatepickerModule,
    MatNativeDateModule,
  ],
  templateUrl: './afs-digitization-list.component.html',
  styleUrl: './afs-digitization-list.component.scss',
})
export class AfsDigitizationListComponent implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly digitizationService = inject(AfsDigitizationService);
  private readonly utilityService = inject(UtilityService);
  private readonly dialog = inject(MatDialog);

  @ViewChild(MatPaginator) paginator?: MatPaginator;

  readonly displayedColumns: string[] = ['jobAndFile', 'status', 'scores', 'cost', 'expected', 'dates', 'action'];

  private readonly scoreThreshold = 80;

  readonly statusOptions = [
    { value: '', label: 'All' },
    { value: 'queued', label: 'Queued' },
    { value: 'processing', label: 'Processing' },
    { value: 'completed', label: 'Completed' },
    { value: 'failed', label: 'Failed' },
  ];

  readonly sourceOptions = [
    { value: '', label: 'All' },
    { value: '15thfc', label: '15th FC' },
    { value: '16thfc', label: '16th FC' },
    { value: 'ocr', label: 'OCR tool' },
    { value: 'backfill', label: 'Backfill' },
  ];

  readonly ocrEngineOptions = [
    { value: '', label: 'All' },
    { value: 'textract', label: 'Textract' },
    { value: 'sarvam', label: 'Sarvam' },
    { value: 'gemini', label: 'Gemini' },
  ];

  readonly assessmentOptions = [
    { value: '', label: 'All' },
    { value: 'PASS', label: 'Pass' },
    { value: 'PARTIAL', label: 'Partial' },
    { value: 'FAIL', label: 'Fail' },
  ];
  readonly arithmeticOptions = [
    { value: '', label: 'All' },
    { value: 'PASS', label: 'Pass' },
    { value: 'FAIL', label: 'Fail' },
    { value: 'NOT_APPLICABLE', label: 'Not applicable' },
    { value: 'SKIPPED', label: 'Skipped (doc mismatch)' },
  ];
  readonly docMatchOptions = [
    { value: '', label: 'All' },
    { value: 'match', label: 'Match' },
    { value: 'mismatch', label: 'Mismatch' },
  ];
  readonly errorTypeOptions = [
    { value: 'exhausted', label: 'Exhausted' },
    { value: 'no_table', label: 'No table' },
    { value: 'recitation', label: 'Recitation' },
    { value: 'invalid_json', label: 'Invalid JSON' },
    { value: 'illegal_character', label: 'Illegal character' },
    { value: 'other', label: 'Others' },
  ];
  readonly scoreThresholdOptions = [
    { value: '', label: 'All' },
    { value: 'gte', label: `≥ ${this.scoreThreshold}%` },
    { value: 'lt', label: `< ${this.scoreThreshold}%` },
  ];

  readonly docTypeOptions = this.digitizationService.documentTypes;
  readonly financialYearOptions = this.digitizationService.financialYears;

  readonly filterForm = this.fb.nonNullable.group({
    status: [''],
    source: [''],
    ocrEngine: [''],
    filename: [''],
    ulbName: [''],
    batchId: [''],
    jobId: [''],
    financialYear: [''],
    docType: [''],
    overall: [''],
    arithmetic: [''],
    docMatch: [''],
    errorType: this.fb.nonNullable.control<string[]>([]),
    accuracy: [''],
    confidence: [''],
    dateFrom: this.fb.control<Date | null>(null),
    dateTo: this.fb.control<Date | null>(null),
  });

  readonly sortOrder = signal<'asc' | 'desc'>('desc');
  readonly dataSource = new MatTableDataSource<DigitizationListRow>([]);
  readonly loading = signal(false);
  readonly exporting = signal(false);
  readonly copiedKey = signal<string | null>(null);
  readonly downloadingJobId = signal<string | null>(null);
  readonly downloadingPdfJobId = signal<string | null>(null);
  readonly revalidatingJobId = signal<string | null>(null);
  readonly regeneratingJobId = signal<string | null>(null);
  readonly redigitizingJobId = signal<string | null>(null);
  readonly bulkRerunning = signal(false);

  pageSize = 10;
  pageIndex = 0;
  totalItems = 0;
  totalCostInr = 0;
  totalCostBreakdown: DigitizationCostBreakdown | null = null;
  summary: DigitizationListSummary | null = null;

  readonly costSteps: { key: keyof DigitizationCostBreakdown; label: string }[] = [
    { key: 'ocr', label: 'OCR' },
    { key: 'cross_check', label: 'Confidence' },
    { key: 'arithmetic', label: 'Accuracy' },
    { key: 'classification', label: 'Doc class' },
  ];

  ngOnInit(): void {
    this.loadJobs();
  }

  applyFilters(): void {
    this.pageIndex = 0;
    this.paginator?.firstPage();
    this.loadJobs();
  }

  resetFilters(): void {
    this.filterForm.reset({
      status: '',
      source: '',
      ocrEngine: '',
      filename: '',
      ulbName: '',
      batchId: '',
      jobId: '',
      financialYear: '',
      docType: '',
      overall: '',
      arithmetic: '',
      docMatch: '',
      errorType: [],
      accuracy: '',
      confidence: '',
      dateFrom: null,
      dateTo: null,
    });
    this.pageIndex = 0;
    this.paginator?.firstPage();
    this.loadJobs();
  }

  onPageChange(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.loadJobs();
  }

  refresh(): void {
    this.loadJobs();
  }

  toggleSortOrder(): void {
    this.sortOrder.set(this.sortOrder() === 'desc' ? 'asc' : 'desc');
    this.pageIndex = 0;
    this.paginator?.firstPage();
    this.loadJobs();
  }

  getStatusClass(status: string): string {
    switch (status) {
      case 'completed':
        return 'bg-success-subtle text-success-emphasis';
      case 'failed':
        return 'bg-danger-subtle text-danger-emphasis';
      case 'processing':
        return 'bg-warning-subtle text-warning-emphasis';
      default:
        return 'bg-secondary-subtle text-secondary-emphasis';
    }
  }

  getScoreClass(score: number | null): string {
    if (score === null) return 'text-secondary';
    if (score >= 90) return 'text-success';
    if (score >= 70) return 'text-warning';
    return 'text-danger';
  }

  getAssessmentClass(assessment: string | null): string {
    switch (assessment?.toUpperCase()) {
      case 'PASS':
        return 'bg-success-subtle text-success-emphasis';
      case 'PARTIAL':
        return 'bg-warning-subtle text-warning-emphasis';
      case 'FAIL':
        return 'bg-danger-subtle text-danger-emphasis';
      default:
        return 'bg-secondary-subtle text-secondary-emphasis';
    }
  }

  exportToExcel(): void {
    if (this.exporting()) return;
    this.exporting.set(true);

    this.digitizationService
      .dumpDigitizationJobs(this.buildFilterParams())
      .pipe(finalize(() => this.exporting.set(false)))
      .subscribe({
        next: (blob) => {
          const timestamp = formatDate(new Date(), 'yyyyMMdd_HHmmss', 'en-IN', 'Asia/Kolkata');
          saveAs(blob, `afs_digitization_jobs_${timestamp}.xlsx`);
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Export failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  copyValue(label: string, value: string): void {
    if (!value || value === '—') return;

    navigator.clipboard
      .writeText(value)
      .then(() => {
        const key = `${label}:${value}`;
        this.copiedKey.set(key);
        window.setTimeout(() => {
          if (this.copiedKey() === key) this.copiedKey.set(null);
        }, 1500);
      })
      .catch(() => {
        this.utilityService.swalPopup(
          'Copy failed',
          `Unable to copy ${label.toLowerCase()}. Please try again.`,
          'error',
        );
      });
  }

  isCopied(label: string, value: string): boolean {
    return this.copiedKey() === `${label}:${value}`;
  }

  getJobLink(jobId: string): string {
    const base = environment.ui.urlV2.replace(/\/+$/, '');
    return `${base}/ocr/afs-digitization/upload?jobId=${jobId}`;
  }

  downloadExcel(row: DigitizationListRow): void {
    if (!row.hasExcel) return;
    this.downloadingJobId.set(row.jobId);
    this.digitizationService
      .downloadDigitizationExcel(row.jobId)
      .pipe(finalize(() => this.downloadingJobId.set(null)))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `${row.filename.replace(/\.pdf$/i, '')}_digitized.xlsx`;
          a.click();
          URL.revokeObjectURL(url);
        },
        error: () => {
          this.utilityService.swalPopup('Download failed', 'Could not download the Excel file.', 'error');
        },
      });
  }

  getPdfViewUrl(jobId: string): string {
    return this.digitizationService.getDigitizationFileViewUrl(jobId, 'pdf');
  }

  downloadPdf(row: DigitizationListRow): void {
    this.downloadingPdfJobId.set(row.jobId);
    this.digitizationService
      .downloadDigitizationPdf(row.jobId)
      .pipe(finalize(() => this.downloadingPdfJobId.set(null)))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = row.filename !== '—' ? row.filename : `${row.jobId}.pdf`;
          a.click();
          URL.revokeObjectURL(url);
        },
        error: () => {
          this.utilityService.swalPopup('Download failed', 'Could not download the source PDF.', 'error');
        },
      });
  }

  revalidateJob(row: DigitizationListRow): void {
    if (this.revalidatingJobId()) return;
    this.revalidatingJobId.set(row.jobId);
    this.digitizationService
      .revalidateDigitizationJob(row.jobId)
      .pipe(finalize(() => this.revalidatingJobId.set(null)))
      .subscribe({
        next: () => {
          this.utilityService.swalPopup(
            'Revalidation queued',
            'Gemini validation is re-running for this job; the Textract extraction is reused unchanged.',
            'success',
          );
          this.loadJobs();
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Revalidate failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  /** Bulk rerun needs at least one narrowing filter, so it can never target every job by accident. */
  private buildBulkArithmeticRequest(): DigitizationBulkArithmeticRequest | null {
    const f = this.filterForm.getRawValue();
    const request: DigitizationBulkArithmeticRequest = {
      batch_id: f.batchId.trim() || undefined,
      ulb_name: f.ulbName.trim() || undefined,
      financial_year: f.financialYear.trim() || undefined,
      doc_type: f.docType || undefined,
    };
    return request.batch_id || request.ulb_name || request.financial_year || request.doc_type ? request : null;
  }

  get canBulkRerunArithmetic(): boolean {
    return this.buildBulkArithmeticRequest() !== null;
  }

  /** Re-run arithmetic for the filtered jobs: preview the eligible jobs first, then confirm. */
  bulkRerunFailedArithmetic(): void {
    if (this.bulkRerunning()) return;
    const request = this.buildBulkArithmeticRequest();
    if (!request) {
      this.utilityService.swalPopup(
        'Add a filter first',
        'Filter by batch ID, ULB name, financial year or document type to choose which jobs to re-run.',
        'info',
        true,
      );
      return;
    }

    this.bulkRerunning.set(true);
    this.digitizationService.bulkRevalidateDigitizationArithmetic({ ...request, dry_run: true }).subscribe({
      next: (preview) => {
        if (!preview.job_ids.length) {
          this.bulkRerunning.set(false);
          this.utilityService.swalPopup(
            'Nothing to re-run',
            'No completed jobs with a failed arithmetic check that have not already been re-run match these filters.',
            'info',
            true,
          );
          return;
        }
        const more = preview.total_matching - preview.job_ids.length;
        Swal.fire({
          title: `Re-run arithmetic for ${preview.job_ids.length} job(s)?`,
          text:
            'Only jobs with a failed arithmetic check that have not been re-run before are included; each gets one retry.' +
            (more > 0 ? ` ${more} more match but exceed the per-request limit; run again afterwards.` : ''),
          icon: 'question',
          showCancelButton: true,
          confirmButtonText: 'Re-run',
        }).then((choice) => {
          if (choice.isConfirmed) this.submitBulkRerun(request);
          else this.bulkRerunning.set(false);
        });
      },
      error: (err) => {
        this.bulkRerunning.set(false);
        this.utilityService.swalPopup(
          'Bulk rerun failed',
          err?.error?.detail || err?.error?.message || 'Please try again.',
          'error',
        );
      },
    });
  }

  private submitBulkRerun(request: DigitizationBulkArithmeticRequest): void {
    this.digitizationService
      .bulkRevalidateDigitizationArithmetic(request)
      .pipe(finalize(() => this.bulkRerunning.set(false)))
      .subscribe({
        next: (response) => {
          this.utilityService.swalPopup('Arithmetic rerun queued', response.message, 'success');
          this.loadJobs();
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Bulk rerun failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  redigitizeJob(row: DigitizationListRow): void {
    if (this.redigitizingJobId()) return;
    this.dialog
      .open(RedigitizeDialogComponent, {
        width: '480px',
        data: {
          filename: row.filename,
          defaults: { ocr_engine: row.ocrEngine as DigitizationOcrEngine },
        },
      })
      .afterClosed()
      .subscribe((options?: DigitizationRedigitizeOptions) => {
        if (options) this.submitRedigitize(row, options);
      });
  }

  private submitRedigitize(row: DigitizationListRow, options: DigitizationRedigitizeOptions): void {
    this.redigitizingJobId.set(row.jobId);
    this.digitizationService
      .redigitizeDigitizationJob(row.jobId, options)
      .pipe(finalize(() => this.redigitizingJobId.set(null)))
      .subscribe({
        next: () => {
          this.utilityService.swalPopup(
            'Redigitization queued',
            'The previous result was saved to the job history. A new Excel version will be added when the re-run finishes.',
            'success',
          );
          this.loadJobs();
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Redigitize failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  readonly deletingJobId = signal<string | null>(null);
  readonly bulkDeleting = signal(false);

  /** True once at least one filter is set; the API refuses a bulk delete with none. */
  get hasActiveFilter(): boolean {
    const { sort_order, ...filters } = this.buildFilterParams();
    return Object.values(filters).some((v) => v !== undefined && v !== '');
  }

  /** Soft-deletes every job matching the filters (queued / processing ones are skipped by the API). */
  bulkDeleteFiltered(): void {
    if (this.bulkDeleting() || !this.hasActiveFilter) return;
    const message = `Delete all jobs matching the current filters (${this.totalItems} shown)? Queued and processing jobs are skipped. They will be hidden from the list and metrics.`;
    if (!window.confirm(message)) return;
    this.bulkDeleting.set(true);
    this.digitizationService
      .bulkDeleteDigitizationJobs(this.buildFilterParams())
      .pipe(finalize(() => this.bulkDeleting.set(false)))
      .subscribe({
        next: ({ deleted }) => {
          this.utilityService.swalPopup('Jobs deleted', `${deleted} job(s) deleted.`, 'success');
          this.pageIndex = 0;
          this.loadJobs();
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Delete failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  deleteJob(row: DigitizationListRow): void {
    if (this.deletingJobId()) return;
    if (!window.confirm(`Delete job for "${row.filename}"? It will be hidden from the list and metrics.`)) return;
    this.deletingJobId.set(row.jobId);
    this.digitizationService
      .deleteDigitizationJob(row.jobId)
      .pipe(finalize(() => this.deletingJobId.set(null)))
      .subscribe({
        next: () => this.loadJobs(),
        error: (err) => {
          this.utilityService.swalPopup(
            'Delete failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  regenerateExcel(row: DigitizationListRow): void {
    if (this.regeneratingJobId()) return;
    this.regeneratingJobId.set(row.jobId);
    this.digitizationService
      .regenerateDigitizationExcel(row.jobId)
      .pipe(finalize(() => this.regeneratingJobId.set(null)))
      .subscribe({
        next: () => {
          this.utilityService.swalPopup(
            'Excel regenerated',
            'The workbook has been rebuilt from the stored extraction and re-uploaded.',
            'success',
          );
          this.loadJobs();
        },
        error: (err) => {
          this.utilityService.swalPopup(
            'Regenerate failed',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  private buildFilterParams() {
    const f = this.filterForm.getRawValue();
    const scoreBounds = (op: string, key: 'accuracy' | 'confidence') =>
      op === 'gte'
        ? { [`${key}_min`]: this.scoreThreshold }
        : op === 'lt'
          ? { [`${key}_max`]: this.scoreThreshold }
          : {};
    return {
      status: f.status || undefined,
      source: f.source || undefined,
      ocr_engine: (f.ocrEngine || undefined) as DigitizationOcrEngine | undefined,
      filename: f.filename.trim() || undefined,
      ulb_name: f.ulbName.trim() || undefined,
      batch_id: f.batchId.trim() || undefined,
      job_id: f.jobId.trim() || undefined,
      financial_year: f.financialYear.trim() || undefined,
      doc_type: f.docType || undefined,
      overall_assessment: f.overall || undefined,
      arithmetic_assessment: f.arithmetic || undefined,
      doc_match: f.docMatch || undefined,
      error_type: f.errorType.length ? f.errorType : undefined,
      ...scoreBounds(f.accuracy, 'accuracy'),
      ...scoreBounds(f.confidence, 'confidence'),
      sort_order: this.sortOrder(),
      date_from: f.dateFrom ? this.toStartOfDay(f.dateFrom) : undefined,
      date_to: f.dateTo ? this.toEndOfDay(f.dateTo) : undefined,
    };
  }

  private loadJobs(): void {
    this.loading.set(true);

    this.digitizationService
      .listDigitizationJobs({
        ...this.buildFilterParams(),
        skip: this.pageIndex * this.pageSize,
        limit: this.pageSize,
      })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (response) => {
          this.dataSource.data = (response.jobs ?? []).map((j) => this.mapRow(j));
          this.totalItems = response.total ?? this.dataSource.data.length;
          this.totalCostInr = response.total_cost_inr ?? 0;
          this.totalCostBreakdown = response.total_cost_breakdown_inr ?? null;
          this.summary = response.summary ?? null;
        },
        error: (err) => {
          this.dataSource.data = [];
          this.totalItems = 0;
          this.totalCostInr = 0;
          this.totalCostBreakdown = null;
          this.summary = null;
          this.utilityService.swalPopup(
            'Failed to load jobs',
            err?.error?.detail || err?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  private mapRow(job: DigitizationJobStatusResponse): DigitizationListRow {
    return {
      jobId: job.job_id || '—',
      batchId: job.batch_id || '—',
      filename: job.filename || '—',
      fileSizeLabel: this.formatFileSize(job.file_size_bytes),
      geminiModel: job.gemini_model || '—',
      ocrEngine: job.ocr_engine || 'textract',
      status: job.status || '—',
      progressStep: job.progress_step || '—',
      errorMessage: job.error_message || '—',
      confidenceScore: job.confidence_score,
      accuracyScore: job.accuracy_score,
      overallAssessment: job.overall_assessment ?? null,
      arithmeticAssessment: job.arithmetic_assessment ?? null,
      docMatch: job.doc_match ?? null,
      pageCount: job.page_count,
      ocrPriceInr: job.ocr_price_inr,
      geminiCostInr: job.gemini_cost_inr ?? null,
      costBreakdown: job.cost_breakdown_inr ?? null,
      totalCostInr: job.total_cost_inr ?? null,
      hasExcel: !!job.excel_s3_key,
      expectedUlbName: job.expected?.ulb_name || '—',
      expectedFinancialYear: job.expected?.financial_year || '—',
      expectedDocType: docTypeShort(job.expected?.doc_type),
      notes: job.notes || '',
      detectedDocumentType: docTypeShort(job.detected_document_type),
      multipleDocumentsDetected: job.multiple_documents_detected === true,
      createdAt: this.formatDate(job.created_at),
      completedAt: this.formatDate(job.completed_at),
      elapsed: this.formatElapsed(job),
      elapsedLabel: job.status === 'completed' || job.status === 'failed' ? 'Took' : 'Running',
    };
  }

  private formatFileSize(bytes: number | null): string {
    return bytes === null ? '—' : `${(bytes / 1024).toFixed(1)} KB`;
  }

  /** Duration of the latest run: started_at (reset on reruns) to completed_at, or to now if still running. */
  private formatElapsed(job: DigitizationJobStatusResponse): string {
    const start = this.parseUtc(job.started_at ?? job.created_at);
    if (start === null) return '—';
    const running = job.status === 'queued' || job.status === 'processing';
    const end = running ? Date.now() : this.parseUtc(job.completed_at);
    if (end === null || end < start) return '—';
    const total = Math.round((end - start) / 1000);
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s}s`;
    return `${s}s`;
  }

  private parseUtc(value?: string | null): number | null {
    if (!value) return null;
    const ms = Date.parse(/[Z+]/.test(value.slice(-6)) ? value : value + 'Z');
    return Number.isNaN(ms) ? null : ms;
  }

  private formatDate(value?: string | null): string {
    if (!value) return '—';
    try {
      const normalized = /[Z+]/.test(value.slice(-6)) ? value : value + 'Z';
      return formatDate(normalized, 'dd/MM/yyyy, hh:mm:ss a', 'en-IN', 'Asia/Kolkata');
    } catch {
      return value;
    }
  }

  private toStartOfDay(date: Date): string {
    const d = new Date(date);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }

  private toEndOfDay(date: Date): string {
    const d = new Date(date);
    d.setHours(23, 59, 59, 999);
    return d.toISOString();
  }
}
