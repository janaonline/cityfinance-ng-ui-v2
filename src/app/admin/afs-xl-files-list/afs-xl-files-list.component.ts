import { CommonModule, formatDate } from '@angular/common';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { saveAs } from 'file-saver';
import { finalize } from 'rxjs';
import { UtilityService } from '../../core/services/utility.service';
import { MaterialModule } from '../../material.module';
import { AFS_DATA_YEARS } from '../afs-dashboard/afs-filter/afs-filter.component';
import { AfsService } from '../afs-dashboard/afs.service';
import {
  AfsDigitizationV3Service,
  AfsXlFileRow,
  AfsXlFileSlot,
  AfsXlFilesQuery,
  DigitizationV3ErrorType,
} from '../afs-digitization-v3/afs-digitization-v3.service';

interface Option {
  value: string;
  label: string;
}

interface SlotView {
  status: string;
  pages: string;
  jobId: string;
  batchId: string;
  error: string;
  digitizedAt: string;
  accuracy: string;
  confidence: string;
  arithmetic: string;
  overall: string;
}

interface AfsXlFilesListRow {
  ulbName: string;
  ulbCode: string;
  stateName: string;
  yearLabel: string;
  docTypeLabel: string;
  auditType: string;
  ulbFile: SlotView | null;
  afsFile: SlotView | null;
}

@Component({
  standalone: true,
  selector: 'app-afs-xl-files-list',
  imports: [
    CommonModule,
    ReactiveFormsModule,
    MaterialModule,
    MatTableModule,
    MatPaginatorModule,
    MatDatepickerModule,
    MatNativeDateModule,
  ],
  templateUrl: './afs-xl-files-list.component.html',
  styleUrl: './afs-xl-files-list.component.scss',
})
export class AfsXlFilesListComponent implements OnInit {
  private readonly afsService = inject(AfsService);
  private readonly digitizationService = inject(AfsDigitizationV3Service);
  private readonly utilityService = inject(UtilityService);

  @ViewChild(MatPaginator) paginator?: MatPaginator;

  readonly displayedColumns = ['ulb', 'year', 'docType', 'auditType', 'ulbFile', 'afsFile'];

  readonly auditTypes: Option[] = [
    { value: 'audited', label: 'Audited' },
    { value: 'unAudited', label: 'Unaudited' },
  ];

  readonly flows: Option[] = [
    { value: 'new', label: 'New (v3)' },
    { value: 'old', label: 'Old' },
  ];

  readonly statuses: Option[] = [
    { value: 'not-digitized', label: 'Not digitized' },
    { value: 'queued', label: 'Queued' },
    { value: 'digitized', label: 'Digitized' },
    { value: 'failed', label: 'Failed' },
  ];

  /** Sentinel value of the "All" option in the multi-selects; never sent to the API */
  readonly ALL = '__all__';
  private readonly previousSelection: Record<string, string[]> = {};

  years: Option[] = [];
  docTypes: Option[] = [];

  readonly errorTypes: Option[] = [
    { value: 'exhausted', label: 'Exhausted' },
    { value: 'no_table', label: 'No table' },
    { value: 'recitation', label: 'Recitation' },
    { value: 'invalid_json', label: 'Invalid JSON' },
    { value: 'illegal_character', label: 'Illegal character' },
    { value: 'other', label: 'Other' },
  ];

  readonly arithmeticOptions: Option[] = ['PASS', 'FAIL', 'NOT_APPLICABLE', 'SKIPPED'].map((v) => ({
    value: v,
    label: v.replace('_', ' '),
  }));

  readonly overallOptions: Option[] = ['PASS', 'PARTIAL', 'FAIL', 'UNVERIFIED'].map((v) => ({ value: v, label: v }));

  // Explicit controls: fb.group would read the array defaults as [value, validators] tuples
  readonly filterForm = new FormGroup({
    yearId: new FormControl<string[]>([], { nonNullable: true }),
    docType: new FormControl<string[]>([], { nonNullable: true }),
    auditType: new FormControl(''),
    digitizationStatus: new FormControl(''),
    digitizationFlow: new FormControl(''),
    errorType: new FormControl<string[]>([], { nonNullable: true }),
    digitizedFrom: new FormControl<Date | null>(null),
    digitizedTo: new FormControl<Date | null>(null),
    jobId: new FormControl(''),
    batchId: new FormControl(''),
    filename: new FormControl(''),
    accuracyMin: new FormControl<number | null>(null),
    accuracyMax: new FormControl<number | null>(null),
    confidenceMin: new FormControl<number | null>(null),
    confidenceMax: new FormControl<number | null>(null),
    arithmeticAssessment: new FormControl<string[]>([], { nonNullable: true }),
    overallAssessment: new FormControl<string[]>([], { nonNullable: true }),
  });

  readonly dataSource = new MatTableDataSource<AfsXlFilesListRow>([]);
  readonly loading = signal(false);
  readonly exporting = signal(false);

  pageSize = 10;
  pageIndex = 0;
  totalItems = 0;

  ngOnInit(): void {
    this.loadOptions();
    this.loadFiles();
  }

  applyFilters(): void {
    this.pageIndex = 0;
    this.paginator?.firstPage();
    this.loadFiles();
  }

  resetFilters(): void {
    this.filterForm.reset();
    Object.keys(this.previousSelection).forEach((k) => delete this.previousSelection[k]);
    this.applyFilters();
  }

  onPageChange(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.loadFiles();
  }

  /** "All" ticks / unticks every option; ticking every option by hand ticks "All" too. */
  onMultiChange(name: keyof typeof this.filterForm.controls, options: Option[], value: string[]): void {
    const previous = this.previousSelection[name] ?? [];
    const every = options.map((o) => o.value);
    let next: string[];
    if (value.includes(this.ALL) && !previous.includes(this.ALL)) {
      next = [this.ALL, ...every];
    } else if (!value.includes(this.ALL) && previous.includes(this.ALL)) {
      next = [];
    } else {
      const real = value.filter((v) => v !== this.ALL);
      next = every.length && real.length === every.length ? [this.ALL, ...every] : real;
    }
    this.previousSelection[name] = next;
    this.filterForm.get(name)?.setValue(next as never, { emitEvent: false });
  }

  triggerText(name: keyof typeof this.filterForm.controls, options: Option[]): string {
    const value = (this.filterForm.get(name)?.value ?? []) as string[];
    if (value.includes(this.ALL)) return 'All';
    return options
      .filter((o) => value.includes(o.value))
      .map((o) => o.label)
      .join(', ');
  }

  private loadOptions(): void {
    this.afsService.getFilters().subscribe({
      next: (res) => {
        const data = res.data ?? {};
        this.years = ((data.years ?? []) as { _id: string; year: string }[])
          .filter((y) => AFS_DATA_YEARS.includes(y.year))
          .map((y) => ({ value: y._id, label: y.year }));
        this.docTypes = ((data.documentTypes ?? []) as { key: string; name: string }[]).map((d) => ({
          value: d.key,
          label: d.name,
        }));
      },
      error: () =>
        this.utilityService.swalPopup('Unable to load filters', 'Year and document type lists failed to load.', 'error'),
    });
  }

  /** The current filters as the API body (no paging). */
  private buildQuery(): AfsXlFilesQuery {
    const f = this.filterForm.getRawValue();
    const list = (v: string[] | null) => {
      if (!v?.length) return undefined;
      // "All" means no filter, so every value is accepted
      if (v.includes(this.ALL)) return undefined;
      return v;
    };
    const text = (v: string | null) => v?.trim() || undefined;
    const num = (v: number | null) => (v === null || (v as unknown) === '' ? undefined : Number(v));

    return {
        // "All" years = the years the dropdown lists, not every year in the collection
        yearId: f.yearId.includes(this.ALL) ? this.years.map((y) => y.value) : list(f.yearId),
        docType: list(f.docType),
        auditType: f.auditType || undefined,
        digitizationStatus: f.digitizationStatus || undefined,
        digitizationFlow: (f.digitizationFlow || undefined) as 'old' | 'new' | undefined,
        errorType: list(f.errorType) as DigitizationV3ErrorType[] | undefined,
        digitizedFrom: f.digitizedFrom ? this.startOfDay(f.digitizedFrom) : undefined,
        digitizedTo: f.digitizedTo ? this.endOfDay(f.digitizedTo) : undefined,
        jobId: text(f.jobId),
        batchId: text(f.batchId),
        filename: text(f.filename),
        accuracyMin: num(f.accuracyMin),
        accuracyMax: num(f.accuracyMax),
        confidenceMin: num(f.confidenceMin),
        confidenceMax: num(f.confidenceMax),
        arithmeticAssessment: list(f.arithmeticAssessment),
        overallAssessment: list(f.overallAssessment),
    };
  }

  /** Downloads every record matching the filters (all pages) as Excel. */
  exportToExcel(): void {
    this.exporting.set(true);
    this.digitizationService
      .downloadFilesDump(this.buildQuery())
      .pipe(finalize(() => this.exporting.set(false)))
      .subscribe({
        next: ({ blob, fileName }) =>
          saveAs(blob, fileName ?? `afs_xl_files_${new Date().toISOString().slice(0, 10).replace(/-/g, '')}.xlsx`),
        error: () =>
          this.utilityService.swalPopup('Download failed', 'Unable to export the AFS files. Please try again.', 'error'),
      });
  }

  private loadFiles(): void {
    this.loading.set(true);
    this.digitizationService
      .listFiles({ ...this.buildQuery(), page: this.pageIndex + 1, limit: this.pageSize })
      .pipe(finalize(() => this.loading.set(false)))
      .subscribe({
        next: (res) => {
          this.dataSource.data = (res.data ?? []).map((row) => this.mapRow(row));
          this.totalItems = res.totalCount ?? 0;
        },
        error: (error) => {
          this.dataSource.data = [];
          this.totalItems = 0;
          this.utilityService.swalPopup(
            'Unable to fetch AFS files',
            error?.error?.message || 'Please try again.',
            'error',
          );
        },
      });
  }

  private mapRow(row: AfsXlFileRow): AfsXlFilesListRow {
    return {
      ulbName: row.ulbName || '-',
      ulbCode: row.ulbCode || '-',
      stateName: row.stateName || '-',
      yearLabel: row.yearLabel || '-',
      docTypeLabel: row.docTypeLabel || row.docType,
      auditType: row.auditType,
      ulbFile: this.mapSlot(row.ulbFile),
      afsFile: this.mapSlot(row.afsFile),
    };
  }

  /** A slot with no PDF and no status was never uploaded: show it as empty. */
  private mapSlot(slot: AfsXlFileSlot | null): SlotView | null {
    if (!slot || (!slot.pdfUrl && !slot.digitizationStatus)) {
      return null;
    }
    const score = (v?: number) => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : '-');
    return {
      status: slot.digitizationStatus || 'not-digitized',
      pages: typeof slot.noOfPages === 'number' ? String(slot.noOfPages) : '-',
      jobId: slot.jobId || '-',
      batchId: slot.batchId || '-',
      // Only a failed file's message is an error; on a digitized one it is just a warning
      error: slot.digitizationStatus === 'failed' ? slot.error || '' : '',
      digitizedAt: this.formatDate(slot.digitizedAt),
      accuracy: score(slot.accuracyScore),
      confidence: score(slot.ocrConfidenceScore),
      arithmetic: slot.arithmeticAssessment || '-',
      overall: slot.overallAssessment || '-',
    };
  }

  private startOfDay(d: Date): string {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
  }

  private endOfDay(d: Date): string {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999).toISOString();
  }

  private formatDate(value?: string): string {
    if (!value) {
      return '-';
    }
    try {
      return formatDate(value, 'dd/MM/yyyy, hh:mm a', 'en-IN');
    } catch {
      return value;
    }
  }
}
