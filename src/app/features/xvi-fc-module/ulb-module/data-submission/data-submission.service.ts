import { HttpClient, HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { saveAs } from 'file-saver';
import { map, Observable } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import {
  DataSubmissionOverview,
  DataSubmissionYear,
  ReportingPeriod,
  ReportingPeriodOption,
  ExcelErrorReport,
  ExcelUploadResult,
  UploadStatusResponse,
} from './data-submission.models';

const EXCEL_API = `${environment.api.url2}data-collection/excel`;
const FALLBACK_TEMPLATE_NAME = 'ULB_Financial_Data_Template.xlsx';

@Injectable({ providedIn: 'root' })
export class DataSubmissionService {
  private readonly http = inject(HttpClient);

  /** This ULB's periods with their submission status, from GET data-collection/excel/status. */
  getOverview(): Observable<DataSubmissionOverview> {
    return this.http
      .get<{ data: UploadStatusResponse }>(`${EXCEL_API}/status`)
      .pipe(map((response) => toOverview(response.data)));
  }

  /** Downloads the approved template from the backend (which serves the version its parser reads). */
  downloadTemplate(): Observable<void> {
    return this.http.get(`${EXCEL_API}/template`, { responseType: 'blob', observe: 'response' }).pipe(
      map((response: HttpResponse<Blob>) => {
        if (!response.body) throw new Error('Empty template response');
        saveAs(response.body, fileNameFromDisposition(response.headers.get('Content-Disposition')));
      }),
    );
  }

  /**
   * Sends the filled template. The backend stores it in S3 for audit, then validates every row
   * against the rulebook; VALIDATION_FAILED saves nothing and comes with an error report.
   */
  upload(file: File, period: ReportingPeriod): Observable<ExcelUploadResult> {
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('period', period);
    return this.http
      .post<{ data: ExcelUploadResult }>(`${EXCEL_API}/upload`, body)
      .pipe(map((response) => response.data));
  }

  saveErrorReport(report: ExcelErrorReport): void {
    const bytes = Uint8Array.from(atob(report.base64), (char) => char.charCodeAt(0));
    saveAs(new Blob([bytes], { type: report.mimeType }), report.fileName);
  }
}

export function toOverview(status: UploadStatusResponse): DataSubmissionOverview {
  const ulb = status.ulbs[0];
  const cells = new Map((ulb?.years ?? []).map((cell) => [cell.yearCode, cell]));
  const periodLabels = new Map((status.periods ?? []).map((option) => [option.value, option.label]));
  const toOption = (value: ReportingPeriod): ReportingPeriodOption => ({
    value,
    label: periodLabels.get(value) ?? value,
  });

  // The backend decides which years are open: `openYears` when it sends one, else every year.
  const years: DataSubmissionYear[] = [...(status.openYears?.length ? status.openYears : status.years)]
    .sort()
    .map((yearCode) => {
      const cell = cells.get(yearCode);
      const submitted = cell?.status === 'SUBMITTED';
      return {
        yearCode,
        label: `FY ${yearCode.replace('-', '–')}`,
        status: submitted ? 'UPLOADED' : 'NOT_UPLOADED',
        periodLabel: submitted
          ? (cell?.periodLabel ?? (cell?.period ? (periodLabels.get(cell.period) ?? null) : null))
          : null,
        allowedPeriods: (cell?.allowedPeriods ?? (status.periods ?? []).map((option) => option.value)).map(toOption),
        uploadedAt: cell?.lastUpdatedAt,
        uploadedBy: cell?.lastUpdatedBy ?? null,
      };
    });

  return {
    ulbName: ulb?.ulbName ?? '',
    ulbCode: ulb?.ulbCode ?? null,
    deadline: status.deadline ?? null,
    years,
  };
}

function fileNameFromDisposition(disposition: string | null): string {
  const match = disposition ? /filename="?([^";]+)"?/i.exec(disposition) : null;
  return match?.[1]?.trim() || FALLBACK_TEMPLATE_NAME;
}
