import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, OnInit, ViewChild, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, ValidatorFn, Validators } from '@angular/forms';
import { MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { ActivatedRoute } from '@angular/router';
import {
  catchError,
  debounceTime,
  distinctUntilChanged,
  finalize,
  map,
  of,
  startWith,
  switchMap,
  takeWhile,
  tap,
  timer,
} from 'rxjs';
import { MaterialModule } from '../../../../material.module';
import { IULB } from '../../../../core/models/ulb';
import { CommonService } from '../../../../core/services/common.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { OcrService, SelectOption } from '../../ocr.service';
import { DurExtraction, DurGrantType, DurJobTracker, DurValidationResult } from '../dur-models';

/** Blank-cell placeholders the backend also treats as "no project name" (dur_validation_service._PLACEHOLDER_TEXT). */
const PROJECT_NAME_PLACEHOLDERS = new Set(['', '-', '--', 'x', 'nil', 'na', 'n/a', 'n.a.', 'none', 'null', '0']);

type SectionState = 'filled' | 'empty' | 'any';

export interface ExpenditureRule {
  expenditure: 'positive' | 'zero';
  component: SectionState;
  project: SectionState;
  pass: boolean;
}

/** TS-1479 decision table: row 3 expenditure vs the component and project sections. */
export const EXPENDITURE_RULES: readonly ExpenditureRule[] = [
  { expenditure: 'positive', component: 'filled', project: 'filled', pass: true },
  { expenditure: 'positive', component: 'empty', project: 'any', pass: false },
  { expenditure: 'positive', component: 'any', project: 'empty', pass: false },
  { expenditure: 'zero', component: 'empty', project: 'empty', pass: true },
  { expenditure: 'zero', component: 'filled', project: 'any', pass: false },
  { expenditure: 'zero', component: 'any', project: 'filled', pass: false },
];

interface GeminiPricing {
  inputPerM: number;
  outputPerM: number;
  thinkingPerM: number;
}

interface UsageInfo {
  promptTokens: number | null;
  candidatesTokens: number | null;
  thoughtsTokens: number | null;
  totalTokens: number | null;
  promptDetails: Array<{ modality: string; token_count: number }>;
  estimatedCostUsd: number | null;
  estimatedCostInr: number | null;
  pricing: GeminiPricing | null;
}

const USD_TO_INR = 96.28; // Example conversion rate, should be updated with real-time data in production

@Component({
  standalone: true,
  selector: 'app-dur-validate',
  imports: [CommonModule, ReactiveFormsModule, MaterialModule],
  templateUrl: './dur-validate.component.html',
  styleUrl: './dur-validate.component.scss',
})
export class DurValidateComponent implements OnInit {
  @ViewChild('fileInput') fileInput?: ElementRef<HTMLInputElement>;

  private readonly destroyRef = inject(DestroyRef);
  private readonly fb = inject(FormBuilder);
  private readonly route = inject(ActivatedRoute);
  private readonly ocrService = inject(OcrService);
  private readonly commonService = inject(CommonService);
  private readonly utilityService = inject(UtilityService);

  readonly maxFileSizeMb = 50;
  readonly models = this.ocrService.models;

  readonly financialYears: SelectOption[] = [
    { value: '2027-28', label: '2027-28' },
    { value: '2026-27', label: '2026-27' },
    { value: '2025-26', label: '2025-26' },
    { value: '2024-25', label: '2024-25' },
    { value: '2023-24', label: '2023-24' },
  ];

  readonly grantTypes: Array<{ value: DurGrantType; label: string }> = [
    { value: 'tied', label: 'Tied' },
    { value: 'untied', label: 'Untied' },
  ];

  readonly form = this.fb.group({
    model: this.fb.nonNullable.control('gemini-3.5-flash-lite'),
    financialYear: this.fb.control<string | null>(null),
    grantType: this.fb.control<DurGrantType | null>(null, Validators.required),
    ulb: this.fb.control<IULB | string | null>(null, this.ulbSelectionValidator()),
  });

  selectedFile: File | null = null;
  /** When true the PDF is read from S3 (`s3Path`) instead of a manual upload. */
  useS3 = false;
  readonly s3Path = this.fb.nonNullable.control('');
  readonly isSubmitting = signal(false);
  readonly downloadingJobId = signal<string | null>(null);
  readonly jobs = signal<DurJobTracker[]>([]);
  readonly hasJobs = computed(() => this.jobs().length > 0);
  readonly filteredUlbs = signal<IULB[]>([]);
  readonly ulbSearchInProgress = signal(false);
  readonly selectedUlb = toSignal(
    this.form.controls.ulb.valueChanges.pipe(
      startWith(this.form.controls.ulb.value),
      map((value) => (value && typeof value !== 'string' ? value : undefined)),
    ),
  );

  ngOnInit(): void {
    this.setupUlbAutocomplete();
    const jobId = this.route.snapshot.queryParamMap.get('jobId');
    if (jobId) {
      this.loadJobById(jobId);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    input.value = '';
    if (!file) return;

    if (file.type !== 'application/pdf') {
      this.utilityService.swalPopup('Invalid file', 'Only PDF files are accepted.', 'error');
      return;
    }
    if (file.size / 1024 / 1024 > this.maxFileSizeMb) {
      this.utilityService.swalPopup('File too large', `PDF must be smaller than ${this.maxFileSizeMb} MB.`, 'error');
      return;
    }
    this.selectedFile = file;
  }

  clearFile(): void {
    this.selectedFile = null;
    if (this.fileInput?.nativeElement) {
      this.fileInput.nativeElement.value = '';
    }
  }

  openFilePicker(): void {
    this.fileInput?.nativeElement.click();
  }

  onSourceToggle(useS3: boolean): void {
    this.useS3 = useS3;
    // Only one source is ever sent, so drop whatever the hidden option held.
    if (useS3) {
      this.clearFile();
    } else {
      this.s3Path.reset();
    }
  }

  hasSource(): boolean {
    return this.useS3 ? !!this.s3Path.value.trim() : !!this.selectedFile;
  }

  submit(): void {
    if (!this.hasSource()) {
      const message = this.useS3 ? 'Please enter the S3 path of the DUR PDF.' : 'Please choose a scanned DUR PDF.';
      this.utilityService.swalPopup(this.useS3 ? 'S3 path required' : 'File required', message, 'error');
      return;
    }
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const { model, financialYear, grantType } = this.form.getRawValue();
    const source: File | string = this.useS3 ? this.s3Path.value.trim() : this.selectedFile!;
    const filename = typeof source === 'string' ? source.split('/').pop() || source : source.name;
    this.isSubmitting.set(true);
    this.ocrService
      .submitDurValidationJob(source, this.selectedUlb(), financialYear, model, grantType)
      .pipe(finalize(() => this.isSubmitting.set(false)))
      .subscribe({
        next: (response) => {
          this.addJob({
            jobId: response.job_id,
            filename,
            status: 'queued',
            message: response.message,
            progressStep: null,
            result: null,
            showResult: true,
            showRaw: false,
            rawResult: null,
          });
          this.startPolling(response.job_id);
          this.clearFile();
          this.s3Path.reset();
        },
        error: (err) => {
          this.utilityService.swalPopup('Submission failed', this.parseApiError(err), 'error', true);
        },
      });
  }

  downloadPdf(job: DurJobTracker): void {
    this.downloadingJobId.set(job.jobId);
    this.ocrService
      .downloadDurJobFile(job.jobId)
      .pipe(finalize(() => this.downloadingJobId.set(null)))
      .subscribe({
        next: (blob) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = /\.pdf$/i.test(job.filename) ? job.filename : `${job.filename}.pdf`;
          a.click();
          URL.revokeObjectURL(url);
        },
        error: () => {
          this.utilityService.swalPopup('Download failed', 'Could not download the DUR PDF.', 'error');
        },
      });
  }

  resetJobs(): void {
    this.jobs.set([]);
  }

  toggleResult(jobId: string): void {
    this.patchJob(jobId, (j) => ({ showResult: !j.showResult }));
  }

  toggleRaw(jobId: string): void {
    this.patchJob(jobId, (j) => ({ showRaw: !j.showRaw }));
  }

  getStatusLabel(status: DurJobTracker['status']): string {
    return { queued: 'Queued', processing: 'Processing', completed: 'Completed', failed: 'Failed' }[status];
  }

  getMatchClass(matched: boolean | null): string {
    if (matched === true) return 'text-success';
    if (matched === false) return 'text-danger';
    return 'text-secondary';
  }

  /** Component / activity rows with an amount above 0 — the same "filled" rule the backend check uses. */
  filledComponentRows(extraction: DurExtraction): string {
    const rows = extraction.component_rows ?? [];
    return `${this.countFilledComponents(extraction)} of ${rows.length}`;
  }

  /** Project rows that name a project — the same "filled" rule the backend check uses. */
  filledProjectRows(extraction: DurExtraction): string {
    const rows = extraction.project_rows ?? [];
    return `${this.countFilledProjects(extraction)} of ${rows.length}`;
  }

  readonly expenditureRules = EXPENDITURE_RULES;

  /** True when this document falls into the given row of the decision table (more than one row can match). */
  matchesExpenditureRule(extraction: DurExtraction, rule: ExpenditureRule): boolean {
    if (extraction.is_dur_format !== true) return false; // the backend skips the check
    const positive = (extraction.expenditure_incurred ?? 0) > 0;
    if ((rule.expenditure === 'positive') !== positive) return false;
    const fits = (state: SectionState, filled: boolean) => state === 'any' || (state === 'filled') === filled;
    return (
      fits(rule.component, this.countFilledComponents(extraction) > 0) &&
      fits(rule.project, this.countFilledProjects(extraction) > 0)
    );
  }

  sectionStateLabel(state: SectionState): string {
    return { filled: 'At least one row filled', empty: 'Empty', any: 'Any' }[state];
  }

  private countFilledComponents(extraction: DurExtraction): number {
    return (extraction.component_rows ?? []).filter((r) => (r.amount ?? 0) > 0).length;
  }

  private countFilledProjects(extraction: DurExtraction): number {
    return (extraction.project_rows ?? []).filter(
      (r) => !PROJECT_NAME_PLACEHOLDERS.has((r.project_name ?? '').trim().toLowerCase()),
    ).length;
  }

  getMatchIcon(matched: boolean | null): string {
    if (matched === true) return 'bi-check-circle-fill';
    if (matched === false) return 'bi-x-circle-fill';
    return 'bi-dash-circle';
  }

  /**
   * Turns a `failed_checks` entry from the API (`<code>: <detail>`) into a plain-English sentence.
   * Unrecognised codes are returned unchanged.
   */
  describeFailedCheck(raw: string): string {
    const sep = raw.indexOf(':');
    const code = (sep === -1 ? raw : raw.slice(0, sep)).trim();
    const detail = sep === -1 ? '' : raw.slice(sep + 1).trim();
    const pair = /^expected '(.*)', extracted '(.*)'$/s.exec(detail);
    const expected = pair?.[1] ?? '';
    // The backend sends 'None' when nothing could be read from the document.
    const extracted = pair && pair[2] !== 'None' && pair[2] !== '' ? pair[2] : null;

    switch (code) {
      case 'ulb_name_mismatch': {
        // Seal vs "Name of ULB" mismatches arrive as a ready-made sentence.
        if (!pair && detail) return detail;
        // The expected ULB is sent as "name|slug|keywords"; only the name reads well in a sentence.
        const expectedUlb = expected.split('|')[0].trim();
        return extracted
          ? `The ULB in the document is "${extracted}", but "${expectedUlb}" was expected.`
          : `The ULB name could not be read from the document; "${expectedUlb}" was expected.`;
      }
      case 'financial_year_mismatch':
        return extracted
          ? `The financial year in the document is ${extracted}, but ${expected} was expected.`
          : `The financial year could not be read from the document; ${expected} was expected.`;
      case 'grant_type_mismatch': {
        const withArticle = (type: string) => `${type === 'untied' ? 'an' : 'a'} ${type}`;
        return extracted
          ? `The document is ${withArticle(extracted)} grant DUR, but ${withArticle(expected)} grant DUR was expected.`
          : `The grant type (tied or untied) could not be found in the document; ${expected} was expected.`;
      }
      case 'format_invalid':
        return `The document does not follow the Annexure-VI DUR format. ${detail}`.trim();
      case 'signature_missing':
        return 'No handwritten signature was found on any page of the document.';
      case 'signature_undetermined':
        return 'The signature could not be confidently detected. Please check the scan manually.';
      case 'seal_missing':
        return 'No seal or stamp was found on any page of the document.';
      case 'seal_undetermined':
        return 'The seal could not be confidently detected. Please check the scan manually.';
      case 'expenditure_details_mismatch':
        // The backend detail is already a full sentence naming the wrong section.
        return detail || raw;
      default:
        return raw;
    }
  }

  formatDateTime(d: string | null): string {
    if (!d) return '—';
    const normalized = /[Z+]/.test(d.slice(-6)) ? d : d + 'Z';
    return new Date(normalized).toLocaleString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
      timeZone: 'Asia/Kolkata',
      timeZoneName: 'short',
    } as Intl.DateTimeFormatOptions);
  }

  toJsonString(value: unknown): string {
    return JSON.stringify(value, null, 2);
  }

  getUsageInfo(result: DurValidationResult): UsageInfo | null {
    const meta = result.usage_metadata;
    if (!meta) return null;

    const pricing = this.models.find((m) => m.value === result.model)?.pricing ?? null;
    const prompt = (meta['prompt_token_count'] as number) ?? 0;
    const output = (meta['candidates_token_count'] as number) ?? 0;
    const thoughts = (meta['thoughts_token_count'] as number) ?? 0;
    const estimatedCostUsd = pricing
      ? (prompt * pricing.inputPerM + output * pricing.outputPerM + thoughts * pricing.thinkingPerM) / 1_000_000
      : null;
    const estimatedCostInr = estimatedCostUsd !== null ? estimatedCostUsd * USD_TO_INR : null;

    return {
      promptTokens: (meta['prompt_token_count'] as number) ?? null,
      candidatesTokens: (meta['candidates_token_count'] as number) ?? null,
      thoughtsTokens: (meta['thoughts_token_count'] as number) ?? null,
      totalTokens: (meta['total_token_count'] as number) ?? null,
      promptDetails: (meta['prompt_tokens_details'] as Array<{ modality: string; token_count: number }> | null) ?? [],
      estimatedCostUsd,
      estimatedCostInr,
      pricing,
    };
  }

  onUlbSelected(event: MatAutocompleteSelectedEvent): void {
    this.form.controls.ulb.setValue(event.option.value as IULB);
  }

  displayUlbName(ulb: IULB | string | null): string {
    if (!ulb) return '';
    return typeof ulb === 'string' ? ulb : ulb.name;
  }

  private setupUlbAutocomplete(): void {
    this.form.controls.ulb.valueChanges
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        map((value) => (typeof value === 'string' ? value : (value?.name ?? '')).trim()),
        tap((searchText) => {
          if (!searchText) {
            this.filteredUlbs.set([]);
            this.ulbSearchInProgress.set(false);
          }
        }),
        debounceTime(300),
        distinctUntilChanged(),
        switchMap((searchText) => {
          if (!searchText || searchText.length < 2) return of<IULB[]>([]);
          this.ulbSearchInProgress.set(true);
          return this.commonService.searchUlb({ matchingWord: searchText }, 'ulb').pipe(
            map((response: any) => this.extractUlbs(response).slice(0, 50)),
            catchError(() => of<IULB[]>([])),
            finalize(() => this.ulbSearchInProgress.set(false)),
          );
        }),
      )
      .subscribe((ulbs) => this.filteredUlbs.set(ulbs));
  }

  private ulbSelectionValidator(): ValidatorFn {
    return (control) => {
      const value = control.value;
      if (!value) return null;
      return typeof value === 'object' ? null : { invalidUlb: true };
    };
  }

  private extractUlbs(response: any): IULB[] {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.data)) return response.data;
    if (Array.isArray(response?.ulbs)) return response.ulbs;
    if (Array.isArray(response?.data?.ulbs)) return response.data.ulbs;
    return [];
  }

  private addJob(job: DurJobTracker): void {
    this.jobs.update((jobs) => [job, ...jobs]);
  }

  private patchJob(jobId: string, patcher: (job: DurJobTracker) => Partial<DurJobTracker>): void {
    this.jobs.update((jobs) => jobs.map((j) => (j.jobId === jobId ? { ...j, ...patcher(j) } : j)));
  }

  private updateJob(jobId: string, patch: Partial<DurJobTracker>): void {
    this.jobs.update((jobs) => jobs.map((j) => (j.jobId === jobId ? { ...j, ...patch } : j)));
  }

  private startPolling(jobId: string): void {
    timer(0, 5000)
      .pipe(
        switchMap(() => this.ocrService.getDurJobStatus(jobId)),
        tap((status) => {
          this.updateJob(jobId, {
            status: status.status,
            message: status.message,
            progressStep: status.progress_step,
          });
        }),
        takeWhile((s) => s.status === 'queued' || s.status === 'processing', true),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        complete: () => {
          const job = this.jobs().find((j) => j.jobId === jobId);
          if (job?.status === 'completed') {
            this.fetchResult(jobId);
          }
        },
        error: () => {
          this.updateJob(jobId, {
            status: 'failed',
            message: 'An error occurred while polling job status.',
          });
        },
      });
  }

  private fetchResult(jobId: string): void {
    this.ocrService.getDurJobResult(jobId).subscribe({
      next: (jobResult) => {
        this.updateJob(jobId, { result: jobResult.result, rawResult: jobResult });
      },
      error: () => {
        this.updateJob(jobId, { message: 'Job completed but result could not be fetched.' });
      },
    });
  }

  private parseApiError(err: unknown): string {
    const error = (err as any)?.error;
    const detail = error?.detail;
    if (Array.isArray(detail) && detail.length > 0) {
      return detail.map((e: any) => e.msg ?? JSON.stringify(e)).join('; ');
    }
    if (typeof detail === 'string') return detail;
    return error?.message ?? 'An unexpected error occurred.';
  }

  private loadJobById(jobId: string): void {
    this.ocrService.getDurJobStatus(jobId).subscribe({
      next: (status) => {
        this.addJob({
          jobId: status.job_id,
          filename: status.filename,
          status: status.status,
          message: status.message,
          progressStep: status.progress_step,
          result: null,
          showResult: true,
          showRaw: false,
          rawResult: null,
        });

        if (status.status === 'queued' || status.status === 'processing') {
          this.startPolling(jobId);
        } else if (status.status === 'completed') {
          this.fetchResult(jobId);
        }
      },
      error: () => {
        this.utilityService.swalPopup('Not found', `No job found with ID: ${jobId}`, 'error');
      },
    });
  }
}
