import { HttpClient, HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { saveAs } from 'file-saver';
import { Observable, firstValueFrom, map } from 'rxjs';
import { environment } from '../../../environments/environment';

const FALLBACK_FILE_NAME = 'Property_Tax_Data.xlsx';

/**
 * What the Data Hub filter bar offers, limited to what the user may see and, like Dalgo's own filters,
 * to states and cities that have Property Tax data.
 */
export interface DataHubFilterOptions {
  years: string[];
  /** `cities[].years` are indexes into `years`: the years that city has data for. */
  states: { name: string; cities: { name: string; years: number[] }[] }[];
  /** Values of the dashboard's "Indicator" and "Revenue/Expenditure" filters (under More filters). */
  indicators: string[];
  headsOfAccount: string[];
}

/** A Data Hub filter bar selection. Empty lists mean "all". */
export interface DataHubFilters {
  states: string[];
  cities: string[];
  /** Financial years; empty means all years (2017-18 to 2026-27). */
  years: string[];
  /** Dashboard-only filters (they don't apply to the Property Tax report). */
  indicators: string[];
  headsOfAccount: string[];
}

/** File name from a `Content-Disposition: attachment; filename="…"` header. */
export function fileNameFromDisposition(header: string | null): string {
  const match = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(header ?? '');
  return match ? decodeURIComponent(match[1].trim()) : FALLBACK_FILE_NAME;
}

/**
 * Data Hub filter options and the Property Tax Excel download.
 *
 * Why the page has its own filter bar: Dalgo's Superset (5.0) cannot tell the host page which filters
 * are selected inside the embedded dashboard. Its permalinks would (the API has a
 * `report/download-from-dashboard` endpoint for that), but the embedded dashboard can only create one
 * once Dalgo sends its session cookie with SameSite=None. Until then this filter bar drives both the
 * dashboard and the download, so the report always matches what is on screen.
 */
@Injectable({ providedIn: 'root' })
export class PropertyTaxReportService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}property-tax/report`;

  getFilterOptions(): Observable<DataHubFilterOptions> {
    return this.http.get<{ data: DataHubFilterOptions }>(`${this.baseUrl}/filter-options`).pipe(
      map((response) => ({
        years: response.data?.years ?? [],
        states: response.data?.states ?? [],
        indicators: response.data?.indicators ?? [],
        headsOfAccount: response.data?.headsOfAccount ?? [],
      })),
    );
  }

  /** The report only takes State / City / Year; the dashboard-only filters don't apply to it. */
  async download(filters: Pick<DataHubFilters, 'states' | 'cities' | 'years'>): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(
      this.http.post(
        `${this.baseUrl}/download`,
        { states: filters.states, cities: filters.cities, years: filters.years },
        { observe: 'response', responseType: 'blob' },
      ),
    );
    if (!response.body) throw new Error('The report came back empty.');
    saveAs(response.body, fileNameFromDisposition(response.headers.get('Content-Disposition')));
  }
}
