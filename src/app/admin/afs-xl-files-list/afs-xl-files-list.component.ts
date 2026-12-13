import { CommonModule, formatDate } from '@angular/common';
import { Component, OnInit, ViewChild, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { MatPaginator, MatPaginatorModule, PageEvent } from '@angular/material/paginator';
import { MatTableDataSource, MatTableModule } from '@angular/material/table';
import { finalize } from 'rxjs';
import { UtilityService } from '../../core/services/utility.service';
import { MaterialModule } from '../../material.module';
import { AFS_DATA_YEARS } from '../afs-dashboard/afs-filter/afs-filter.component';
import { AfsService } from '../afs-dashboard/afs.service';
import { AfsDigitizationV3Service, AfsXlFileRow, AfsXlFileSlot } from '../afs-digitization-v3/afs-digitization-v3.service';

interface Option {
  value: string;
  label: string;
}

interface SlotView {
  status: string;
  pages: string;
  assessment: string;
  createdAt: string;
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
  private readonly fb = inject(FormBuilder);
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

  readonly filterForm = this.fb.nonNullable.group({
    yearId: [[] as string[]],
    docType: [[] as string[]],
    auditType: [''],
    digitizationStatus: [''],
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
    this.filterForm.reset({ yearId: [], docType: [], auditType: '', digitizationStatus: '' });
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
    const { yearId, docType, auditType, digitizationStatus } = this.filterForm.getRawValue();

    this.loading.set(true);
    this.digitizationService
      .listFiles({
        yearId: yearId.length ? yearId : undefined,
        docType: docType.length ? docType : undefined,
        auditType: auditType || undefined,
        digitizationStatus: digitizationStatus || undefined,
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
    return {
      status: slot.digitizationStatus || 'not-digitized',
      pages: typeof slot.noOfPages === 'number' ? String(slot.noOfPages) : '-',
      assessment: slot.overallAssessment || '-',
      createdAt: this.formatDate(slot.createdAt),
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
