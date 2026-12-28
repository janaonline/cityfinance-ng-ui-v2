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
      data: {
        years: ['2024-25'],
        states: [{ name: 'Kerala', cities: [{ name: 'Kochi Municipal Corporation', years: [0] }] }],
        indicators: ['Tax revenue'],
        headsOfAccount: ['Revenue', 'Expenditure'],
      },
    });

    expect(await result).toEqual({
      years: ['2024-25'],
      states: [{ name: 'Kerala', cities: [{ name: 'Kochi Municipal Corporation', years: [0] }] }],
      indicators: ['Tax revenue'],
      headsOfAccount: ['Revenue', 'Expenditure'],
    });
  });

  it('posts the applied filters, including every picked year', async () => {
    const done = service.download({ states: ['Kerala'], cities: [], years: ['2023-24', '2024-25'] });
    const req = http.expectOne(`${base}/download`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ states: ['Kerala'], cities: [], years: ['2023-24', '2024-25'] });
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['xlsx']), {
      headers: { 'Content-Disposition': 'attachment; filename="Property_Tax_Data_2026-12-10.xlsx"' },
    });
    await done;
  });

  it('sends no years for "All years"', () => {
    void service.download({ states: [], cities: [], years: [] }).catch(() => undefined);
    const req = http.expectOne(`${base}/download`);
    expect(req.request.body.years).toEqual([]);
    req.flush(new Blob(['xlsx']));
  });

  it('reads the file name from Content-Disposition, with a fallback', () => {
    expect(fileNameFromDisposition('attachment; filename="Property_Tax_Data_2026-12-10.xlsx"')).toBe(
      'Property_Tax_Data_2026-12-10.xlsx',
    );
    expect(fileNameFromDisposition(null)).toBe('Property_Tax_Data.xlsx');
  });
});
