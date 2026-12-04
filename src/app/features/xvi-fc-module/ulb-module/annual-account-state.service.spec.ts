import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AnnualAccountStateService } from './annual-account-state.service';

describe('AnnualAccountStateService.loadFormStatus', () => {
  it('keeps the latest request when an older one answers late (e.g. after a year switch)', async () => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    const service = TestBed.inject(AnnualAccountStateService);
    const http = TestBed.inject(HttpTestingController);

    const older = service.loadFormStatus('ulb1', 'yearA');
    const latest = service.loadFormStatus('ulb1', 'yearB');
    const [olderReq, latestReq] = http.match((r) => r.url.includes('xvi-fc/form-status/ulb1/'));

    latestReq.flush({ success: true, data: { annualAccountId: 'B' } });
    await latest;
    olderReq.flush({ success: true, data: { annualAccountId: 'A' } });
    await older;

    expect(service.formStatus()?.annualAccountId).toBe('B');
    http.verify();
  });
});
