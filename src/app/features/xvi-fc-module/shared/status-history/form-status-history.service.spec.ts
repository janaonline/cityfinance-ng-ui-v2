import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../../environments/environment';
import { FormStatusHistoryService } from './form-status-history.service';
import { StatusHistoryPage } from './status-history.models';

const API = `${environment.api.url2}xvi-fc/form-history/`;
const PAGE: StatusHistoryPage = { entries: [], hasMore: true, nextCursor: 'c2' };

describe('FormStatusHistoryService', () => {
  let service: FormStatusHistoryService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(FormStatusHistoryService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('reads a State form page, with the installment and cursor only when given', () => {
    let page: StatusHistoryPage | undefined;
    service.getHistory('GTC', 's1', 'y1', 2, 'c1').subscribe((p) => (page = p));
    const req = http.expectOne((r) => r.url === `${API}GTC/s1/y1`);
    expect(req.request.params.get('installment')).toBe('2');
    expect(req.request.params.get('cursor')).toBe('c1');
    req.flush({ success: true, message: 'ok', data: PAGE });
    expect(page).toEqual(PAGE);

    service.getHistory('SFC_STATUS', 's1', 'y1').subscribe();
    const plain = http.expectOne((r) => r.url === `${API}SFC_STATUS/s1/y1`);
    expect(plain.request.params.keys()).toEqual([]);
    plain.flush({ success: true, message: 'ok', data: PAGE });
  });

  it('reads a ULB form page by form id and record id', () => {
    let page: StatusHistoryPage | undefined;
    service.getUlbFormHistory(30, 'r1', 'c1').subscribe((p) => (page = p));
    const req = http.expectOne((r) => r.url === `${API}ulb/30/r1`);
    expect(req.request.params.get('cursor')).toBe('c1');
    req.flush({ success: true, message: 'ok', data: PAGE });
    expect(page).toEqual(PAGE);
  });

  it('returns an empty page when there is no data, and fails when the API says so', () => {
    let page: StatusHistoryPage | undefined;
    let failed = false;
    service.getUlbFormHistory(36, 'r1').subscribe((p) => (page = p));
    http.expectOne(`${API}ulb/36/r1`).flush({ success: true, message: 'ok' });
    expect(page).toEqual({ entries: [], hasMore: false, nextCursor: null });

    service.getUlbFormHistory(36, 'r1').subscribe({ error: () => (failed = true) });
    http.expectOne(`${API}ulb/36/r1`).flush({ success: false, message: 'no' });
    expect(failed).toBeTrue();
  });
});
