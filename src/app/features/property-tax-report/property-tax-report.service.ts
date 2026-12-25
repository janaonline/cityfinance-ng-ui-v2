import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { saveAs } from 'file-saver';
import { Observable, firstValueFrom, map } from 'rxjs';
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

  getFilterOptions(): Observable<PropertyTaxFilterOptions> {
    return this.http
      .get<{ data: PropertyTaxFilterOptions }>(`${this.baseUrl}/filter-options`)
      .pipe(map((response) => ({ years: response.data?.years ?? [], states: response.data?.states ?? [] })));
  }

  getSummary(filters: PropertyTaxReportFilters): Observable<PropertyTaxSummary> {
    return this.http
      .post<{ data: PropertyTaxSummary }>(`${this.baseUrl}/summary`, body(filters))
      .pipe(map((response) => response.data));
  }

  /** One page of a state's ULBs, highest collection in the latest year first. */
  getUlbs(
    filters: PropertyTaxReportFilters,
    state: string,
    offset: number,
    limit: number,
  ): Observable<PropertyTaxUlbPage> {
    return this.http
      .post<{ data: PropertyTaxUlbPage }>(`${this.baseUrl}/ulbs`, { ...body(filters), state, offset, limit })
      .pipe(map((response) => response.data));
  }

  /** Builds the Excel for the filters and saves it. */
  async download(filters: PropertyTaxReportFilters): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(
      this.http.post(`${this.baseUrl}/download`, body(filters), { observe: 'response', responseType: 'blob' }),
    );
    if (!response.body) throw new Error('The report came back empty.');
    saveAs(response.body, fileNameFromDisposition(response.headers.get('Content-Disposition')));
  }
}

function body(filters: PropertyTaxReportFilters): PropertyTaxReportFilters {
  return { states: [...filters.states], cities: [...filters.cities], years: [...filters.years] };
}
