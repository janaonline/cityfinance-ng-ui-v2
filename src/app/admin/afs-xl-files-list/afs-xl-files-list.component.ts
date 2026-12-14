import { CommonModule, formatDate } from '@angular/common';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { finalize } from 'rxjs';
import { UtilityService } from '../../core/services/utility.service';
import { MaterialModule } from '../../material.module';
import { AFS_DATA_YEARS } from '../afs-dashboard/afs-filter/afs-filter.component';
import { AfsService } from '../afs-dashboard/afs.service';
import {
  AfsDigitizationV3Service,
  AfsXlFileRow,
  AfsXlFileSlot,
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
  imports: [CommonModule, ReactiveFormsModule, MaterialModule, MatTableModule, MatPaginatorModule],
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

  readonly statuses: Option[] = [
    { value: 'not-digitized', label: 'Not digitized' },
    { value: 'queued', label: 'Queued' },
    { value: 'digitized', label: 'Digitized' },
    { value: 'failed', label: 'Failed' },
  ];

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
    errorType: new FormControl<string[]>([], { nonNullable: true }),
    digitizedFrom: new FormControl(''),
    digitizedTo: new FormControl(''),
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
    this.applyFilters();
  }

  onPageChange(event: PageEvent): void {
    this.pageIndex = event.pageIndex;
    this.pageSize = event.pageSize;
    this.loadFiles();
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

  private loadFiles(): void {
    const f = this.filterForm.getRawValue();
    const list = (v: string[] | null) => (v?.length ? v : undefined);
    const text = (v: string | null) => v?.trim() || undefined;
    const num = (v: number | null) => (v === null || (v as unknown) === '' ? undefined : Number(v));

    this.loading.set(true);
    this.digitizationService
      .listFiles({
        yearId: list(f.yearId),
        docType: list(f.docType),
        auditType: f.auditType || undefined,
        digitizationStatus: f.digitizationStatus || undefined,
        errorType: list(f.errorType) as DigitizationV3ErrorType[] | undefined,
        digitizedFrom: f.digitizedFrom ? new Date(`${f.digitizedFrom}T00:00:00`).toISOString() : undefined,
        digitizedTo: f.digitizedTo ? new Date(`${f.digitizedTo}T23:59:59.999`).toISOString() : undefined,
        jobId: text(f.jobId),
        batchId: text(f.batchId),
        filename: text(f.filename),
        accuracyMin: num(f.accuracyMin),
        accuracyMax: num(f.accuracyMax),
        confidenceMin: num(f.confidenceMin),
        confidenceMax: num(f.confidenceMax),
        arithmeticAssessment: list(f.arithmeticAssessment),
        overallAssessment: list(f.overallAssessment),
        page: this.pageIndex + 1,
        limit: this.pageSize,
      })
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
