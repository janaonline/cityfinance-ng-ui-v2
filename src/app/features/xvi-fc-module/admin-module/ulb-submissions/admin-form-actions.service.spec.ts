import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AdminFormActionsService } from './admin-form-actions.service';

describe('AdminFormActionsService', () => {
  let service: AdminFormActionsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AdminFormActionsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists the ULBs with only the filters that are set, statuses comma-joined', () => {
    service
      .listUlbs(32, 'year-1', { stateId: 'st-1', search: '  khowai ', status: [4, 8], page: 2, pageSize: 20 })
      .subscribe();

    const req = http.expectOne((r) => r.url.endsWith('xvi-fc/admin/form-actions/32/year-1/ulbs'));
    expect(req.request.params.get('stateId')).toBe('st-1');
    expect(req.request.params.get('search')).toBe('khowai');
    expect(req.request.params.get('status')).toBe('4,8');
    expect(req.request.params.get('page')).toBe('2');
    req.flush({ success: true, data: { rows: [] } });
  });

  it('leaves out empty filters', () => {
    service.listUlbs(32, 'year-1', { search: '   ', page: 1, pageSize: 20 }).subscribe();

    const req = http.expectOne((r) => r.url.endsWith('/32/year-1/ulbs'));
    expect(req.request.params.has('stateId')).toBeFalse();
    expect(req.request.params.has('search')).toBeFalse();
    expect(req.request.params.has('status')).toBeFalse();
    req.flush({ success: true, data: { rows: [] } });
  });

  it('posts the action with the status the page showed', () => {
    let result: { status: number; statusLabel: string } | undefined;
    service
      .perform(32, 'year-1', 'ulb-1', {
        action: 'RETURN_TO_ULB',
        expectedStatus: 8,
        remark: 'Fix the figure.',
        requestedBy: 'S. Das',
      })
      .subscribe((r) => (result = r));

    const req = http.expectOne((r) => r.url.endsWith('xvi-fc/admin/form-actions/32/year-1/ulb/ulb-1'));
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      action: 'RETURN_TO_ULB',
      expectedStatus: 8,
      remark: 'Fix the figure.',
      requestedBy: 'S. Das',
    });
    req.flush({ success: true, data: { status: 4, statusLabel: 'Returned' } });

    expect(result).toEqual({ status: 4, statusLabel: 'Returned' });
  });
});
