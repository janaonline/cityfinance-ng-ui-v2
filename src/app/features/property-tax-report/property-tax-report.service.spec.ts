import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { PropertyTaxReportService, fileNameFromDisposition } from './property-tax-report.service';

describe('PropertyTaxReportService', () => {
  let service: PropertyTaxReportService;
  let http: HttpTestingController;
  const base = `${environment.api.url2}property-tax/report`;
  const filters = { states: ['Kerala'], cities: [], years: ['2023-24', '2024-25'] };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(PropertyTaxReportService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('unwraps the filter options from the API envelope', async () => {
    const result = firstValueFrom(service.getFilterOptions());
    http.expectOne(`${base}/filter-options`).flush({
      success: true,
      data: { years: ['2024-25'], states: [{ name: 'Kerala', cities: ['Kochi Municipal Corporation'] }] },
    });
    expect(await result).toEqual({
      years: ['2024-25'],
      states: [{ name: 'Kerala', cities: ['Kochi Municipal Corporation'] }],
    });
  });

  it('posts the filters for the state summary', async () => {
    const result = firstValueFrom(service.getSummary(filters));
    const req = http.expectOne(`${base}/summary`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(filters);
    const summary = { years: filters.years, states: [], total: { ulbCount: 0, values: [null, null] } };
    req.flush({ success: true, data: summary });
    expect(await result).toEqual(summary);
  });

  it('asks for one page of a state’s ULBs', () => {
    void firstValueFrom(service.getUlbs(filters, 'Kerala', 25, 25));
    const req = http.expectOne(`${base}/ulbs`);
    expect(req.request.body).toEqual({ ...filters, state: 'Kerala', offset: 25, limit: 25 });
    req.flush({ success: true, data: { state: 'Kerala', years: [], total: 0, offset: 25, sortYear: null, rows: [] } });
  });

  it('downloads the Excel for the filters', async () => {
    const done = service.download(filters);
    const req = http.expectOne(`${base}/download`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual(filters);
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['xlsx']), {
      headers: { 'Content-Disposition': 'attachment; filename="Property_Tax_Collection_2026-12-24.xlsx"' },
    });
    await done;
  });

  it('reads the file name from Content-Disposition, with a fallback', () => {
    expect(fileNameFromDisposition('attachment; filename="Property_Tax_Collection_2026-12-24.xlsx"')).toBe(
      'Property_Tax_Collection_2026-12-24.xlsx',
    );
    expect(fileNameFromDisposition(null)).toBe('Property_Tax_Collection.xlsx');
  });
});
