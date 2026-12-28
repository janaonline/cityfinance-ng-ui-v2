import { HttpClient, HttpContext, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { saveAs } from 'file-saver';
import { Observable, firstValueFrom, map } from 'rxjs';
import { SUPPRESS_ERROR_TOAST } from '../../core/security/custom-http.interceptor';
import { environment } from '../../../environments/environment';

const FALLBACK_FILE_NAME = 'Property_Tax_Collection.xlsx';

/** Report filters. Empty lists mean "all" (all states in scope, all ULBs, 2017-18 to 2026-27). */
export interface PropertyTaxReportFilters {
  states: string[];
  cities: string[];
  years: string[];
}

/** Years, and the states/ULBs that have Property Tax data, within what the user may see. */
export interface PropertyTaxFilterOptions {
  years: string[];
  states: { name: string; cities: string[] }[];
}

/** ₹ crore per selected year; null = N/A. */
export type YearValues = (number | null)[];

export interface PropertyTaxSummary {
  years: string[];
  states: { name: string; ulbCount: number; values: YearValues }[];
  total: { ulbCount: number; values: YearValues };
}

export interface PropertyTaxUlbRow {
  /** The ULB's id: unique, unlike name or LGD code. */
  id: string;
  lgdCode: string;
  name: string;
  values: YearValues;
  /** Sources the values came from, in priority order; empty when the ULB has no value. */
  sources: string[];
}

export interface PropertyTaxUlbPage {
  state: string;
  years: string[];
  total: number;
  offset: number;
  /** Year the ULBs are ranked by (latest selected year with data for the state); null when none has data. */
  sortYear: string | null;
  rows: PropertyTaxUlbRow[];
}

/** File name from a `Content-Disposition: attachment; filename="…"` header. */
export function fileNameFromDisposition(header: string | null): string {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header ?? '');
  return match ? decodeURIComponent(match[1].trim()) : FALLBACK_FILE_NAME;
}

/** The API's `property-tax/report` endpoints (MoHUA and State users; a State user only gets their state). */
@Injectable({ providedIn: 'root' })
export class PropertyTaxReportService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}property-tax/report`;
  /** The Report page shows every error inline (with Retry), so the global error toast would repeat it. */
  private readonly inlineErrors = () => ({ context: new HttpContext().set(SUPPRESS_ERROR_TOAST, true) });

  getFilterOptions(): Observable<PropertyTaxFilterOptions> {
    return this.http
      .get<{ data: PropertyTaxFilterOptions }>(`${this.baseUrl}/filter-options`, this.inlineErrors())
      .pipe(map((response) => ({ years: response.data?.years ?? [], states: response.data?.states ?? [] })));
  }

  getSummary(filters: PropertyTaxReportFilters): Observable<PropertyTaxSummary> {
    return this.http
      .post<{ data: PropertyTaxSummary }>(`${this.baseUrl}/summary`, body(filters), this.inlineErrors())
      .pipe(map((response) => response.data));
  }

  /** One page of a state's ULBs, highest collection first in the state's ranking year (`sortYear`). */
  getUlbs(
    filters: PropertyTaxReportFilters,
    state: string,
    offset: number,
    limit: number,
  ): Observable<PropertyTaxUlbPage> {
    return this.http
      .post<{ data: PropertyTaxUlbPage }>(
        `${this.baseUrl}/ulbs`,
        { ...body(filters), state, offset, limit },
        this.inlineErrors(),
      )
      .pipe(map((response) => response.data));
  }

  /** Builds the Excel for the filters and saves it. */
  async download(filters: PropertyTaxReportFilters): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(
      this.http.post(`${this.baseUrl}/download`, body(filters), {
        ...this.inlineErrors(),
        observe: 'response',
        responseType: 'blob',
      }),
    );
    if (!response.body) throw new Error('The report came back empty.');
    saveAs(response.body, fileNameFromDisposition(response.headers.get('Content-Disposition')));
  }
}

function body(filters: PropertyTaxReportFilters): PropertyTaxReportFilters {
  return { states: [...filters.states], cities: [...filters.cities], years: [...filters.years] };
}
