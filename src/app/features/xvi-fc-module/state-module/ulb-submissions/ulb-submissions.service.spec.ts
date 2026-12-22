import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../../../../environments/environment';
import { UlbSubmissionsService } from './ulb-submissions.service';
import { ReviewFormId, UlbSubmissionsListResponse, UlbSubmissionsQuery } from './ulb-submissions.models';

const BASE_URL = environment.api.url2;

const baseQuery: UlbSubmissionsQuery = {
  designYearId: 'year-1',
  form: 'SERVICE_LEVEL_BENCHMARKS',
  search: '',
  status: null,
  page: 1,
  pageSize: 20,
  sortField: 'ulbName',
  sortDirection: 'asc',
};

describe('UlbSubmissionsService', () => {
  let service: UlbSubmissionsService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(UlbSubmissionsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('list() routes SERVICE_LEVEL_BENCHMARKS to the SLB state/ulb-submissions endpoint', () => {
    let result: unknown;
    service.list(baseQuery).subscribe((value) => (result = value));

    const req = httpMock.expectOne(
      (r) => r.url === `${BASE_URL}xvi-fc/ulb/slb/state/ulb-submissions`,
    );
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('designYearId')).toBe('year-1');
    req.flush({
      success: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 20,
        rows: [
          {
            ulbId: 'ulb-1',
            ulbCode: 'ULB1',
            censusCode: '900001',
            ulbName: 'Test ULB',
            formStatus: 2,
            lastUpdatedAt: null,
            slbFormId: 'slb-1',
          },
        ],
        counts: { 1: 5, 2: 1 },
      },
    });

    expect(result).toEqual({
      total: 1,
      page: 1,
      pageSize: 20,
      rows: [
        {
          ulbId: 'ulb-1',
          ulbCode: 'ULB1',
          censusCode: '900001',
          ulbName: 'Test ULB',
          formStatus: 'IN_PROGRESS',
          formStatusId: 2,
          lastUpdatedAt: null,
          enteredReviewAt: null,
          recordId: 'slb-1',
          adcName: null,
          canReview: undefined,
        },
      ],
      counts: { NOT_STARTED: 5, IN_PROGRESS: 1 },
      statusLabels: {},
    });
  });

  it('list() passes the owning ADC name and the per-row canReview flag through for every form', () => {
    const cases: Array<{ form: ReviewFormId; urlPart: string; idKey: string }> = [
      { form: 'AUDITED_STATEMENTS', urlPart: 'xvi-fc/annual-account/state/ulb-submissions', idKey: 'annualAccountId' },
      { form: 'PFMS_BANK_ACCOUNT', urlPart: 'xvi-fc/bank-account/state/ulb-submissions', idKey: 'bankAccountId' },
      { form: 'DUR', urlPart: 'xvi-fc/dur/state/ulb-submissions', idKey: 'durId' },
      { form: 'SERVICE_LEVEL_BENCHMARKS', urlPart: 'xvi-fc/ulb/slb/state/ulb-submissions', idKey: 'slbFormId' },
    ];

    cases.forEach(({ form, urlPart, idKey }) => {
      let result: { rows: ReadonlyArray<{ adcName?: string | null; canReview?: boolean }> } | undefined;
      service.list({ ...baseQuery, form }).subscribe((value) => (result = value));

      httpMock.expectOne((r) => r.url === `${BASE_URL}${urlPart}`).flush({
        success: true,
        data: {
          total: 1,
          page: 1,
          pageSize: 20,
          rows: [
            {
              ulbId: 'ulb-1',
              ulbCode: 'ULB1',
              censusCode: '900001',
              ulbName: 'ADC ULB',
              formStatus: form === 'AUDITED_STATEMENTS' ? 'UNDER_REVIEW_BY_STATE' : 3,
              formStatusId: 3,
              lastUpdatedAt: null,
              enteredReviewAt: null,
              [idKey]: 'rec-1',
              adcName: 'ADC One',
              canReview: false,
            },
          ],
          counts: {},
        },
      });

      expect(result?.rows[0].adcName).withContext(form).toBe('ADC One');
      expect(result?.rows[0].canReview).withContext(form).toBeFalse();
    });
  });

  it("list() carries SLB's configured labels: the row's own and the overrides keyed by status", () => {
    let result: UlbSubmissionsListResponse | undefined;
    service.list(baseQuery).subscribe((value) => (result = value));

    httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/ulb/slb/state/ulb-submissions`).flush({
      success: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 20,
        rows: [
          {
            ulbId: 'ulb-1',
            ulbCode: 'ULB1',
            censusCode: '900001',
            ulbName: 'Khowai',
            formStatus: 4,
            formStatusLabel: 'Returned',
            lastUpdatedAt: null,
            slbFormId: 'slb-1',
          },
        ],
        counts: { 4: 1 },
        statusLabels: { 4: 'Returned' },
      },
    });

    expect(result?.rows[0].formStatusLabel).toBe('Returned');
    expect(result?.statusLabels).toEqual({ RETURNED_BY_STATE: 'Returned' });
  });

  it('list() maps a numeric formStatus of 12 (EXEMPTED_ACKNOWLEDGED) to EXEMPTED for SLB', () => {
    let result: unknown;
    service.list(baseQuery).subscribe((value) => (result = value));

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/ulb/slb/state/ulb-submissions`);
    req.flush({
      success: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 20,
        rows: [
          {
            ulbId: 'ulb-1',
            ulbCode: 'ULB1',
            censusCode: '900001',
            ulbName: 'Exempt ULB',
            formStatus: 12,
            lastUpdatedAt: null,
            slbFormId: null,
          },
        ],
        counts: { 1: 5, 12: 1 },
      },
    });

    const rows = (result as { rows: Array<{ formStatus: string }> }).rows;
    expect(rows[0].formStatus).toBe('EXEMPTED');
    expect((result as { counts: Record<string, number> }).counts).toEqual({ NOT_STARTED: 5, EXEMPTED: 1 });
  });

  it('list() sends the search and mapped numeric status filters for SLB', () => {
    service
      .list({ ...baseQuery, search: 'Adib', status: ['UNDER_REVIEW_BY_STATE', 'RETURNED_BY_STATE'] })
      .subscribe();

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/ulb/slb/state/ulb-submissions`);
    expect(req.request.params.get('search')).toBe('Adib');
    expect(req.request.params.get('status')).toBe('3,4');
    req.flush({ success: true, data: { total: 0, page: 1, pageSize: 20, rows: [], counts: {} } });
  });

  it("list() maps PMU's return (14) and approval (15) on PFMS, both ways", () => {
    let result: unknown;
    service
      .list({ ...baseQuery, form: 'PFMS_BANK_ACCOUNT', status: ['RETURNED_BY_PMU', 'UNDER_REVIEW_BY_SO'] })
      .subscribe((value) => (result = value));

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/bank-account/state/ulb-submissions`);
    expect(req.request.params.get('status')).toBe('14,15');
    req.flush({
      success: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 20,
        rows: [{ ulbId: 'u1', ulbCode: 'U1', censusCode: '1', ulbName: 'Agra', formStatus: 14, lastUpdatedAt: null }],
        counts: { 14: 1, 15: 2 },
      },
    });

    const typed = result as { rows: Array<{ formStatus: string }>; counts: Record<string, number> };
    expect(typed.rows[0].formStatus).toBe('RETURNED_BY_PMU');
    expect(typed.counts).toEqual({ RETURNED_BY_PMU: 1, UNDER_REVIEW_BY_SO: 2 });
  });

  it('list() splits the EXEMPTED bucket into numeric status and exemptionStatus filters', () => {
    const status = ['EXEMPTED', 'EXEMPTION_PENDING', 'EXEMPTION_REJECTED', 'EXEMPTION_APPROVED'] as const;
    service.list({ ...baseQuery, form: 'DUR', status }).subscribe();

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/dur/state/ulb-submissions`);
    expect(req.request.params.get('status')).toBe('12');
    expect(req.request.params.get('exemptionStatus')).toBe('PENDING,REJECTED,APPROVED');
    req.flush({ success: true, data: { total: 0, page: 1, pageSize: 20, rows: [], counts: {} } });
  });

  it("list() sends only exemptionStatus for PFMS's EXEMPTED bucket, which has no numeric status", () => {
    service.list({ ...baseQuery, form: 'PFMS_BANK_ACCOUNT', status: ['EXEMPTION_PENDING', 'EXEMPTION_APPROVED'] }).subscribe();

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/bank-account/state/ulb-submissions`);
    expect(req.request.params.has('status')).toBeFalse();
    expect(req.request.params.get('exemptionStatus')).toBe('PENDING,APPROVED');
    req.flush({ success: true, data: { total: 0, page: 1, pageSize: 20, rows: [], counts: {} } });
  });

  it("list() shows a row's exemption in place of its status and merges the exemption counts", () => {
    let result: UlbSubmissionsListResponse | undefined;
    service.list(baseQuery).subscribe((value) => (result = value));

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/ulb/slb/state/ulb-submissions`);
    req.flush({
      success: true,
      data: {
        total: 1,
        page: 1,
        pageSize: 20,
        rows: [
          {
            ulbId: 'ulb-1',
            ulbCode: 'ULB1',
            censusCode: '900001',
            ulbName: 'Test ULB',
            formStatus: 2,
            formStatusLabel: 'In Progress',
            lastUpdatedAt: null,
            slbFormId: 'slb-1',
            exemptionStatus: 'PENDING',
          },
        ],
        counts: { 1: 5, 2: 0 },
        exemptionCounts: { PENDING: 1, APPROVED: 0, REJECTED: 0 },
      },
    });

    expect(result?.rows[0].formStatus).toBe('EXEMPTION_PENDING');
    expect(result?.rows[0].formStatusId).toBe(2);
    expect(result?.rows[0].formStatusLabel).toBeUndefined();
    expect(result?.counts['EXEMPTION_PENDING']).toBe(1);
    expect(result?.counts['NOT_STARTED']).toBe(5);
  });

  it('list() still routes PFMS_BANK_ACCOUNT to the bank-account endpoint', () => {
    service.list({ ...baseQuery, form: 'PFMS_BANK_ACCOUNT' }).subscribe();

    const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/bank-account/state/ulb-submissions`);
    expect(req.request.method).toBe('GET');
    req.flush({ success: true, data: { total: 0, page: 1, pageSize: 20, rows: [], counts: {} } });
  });

  describe('exportAllForms()', () => {
    it('requests the combined state/ulb-submissions/export endpoint with just the design year', () => {
      let result: unknown;
      service.exportAllForms('year-1').subscribe((value) => (result = value));

      const req = httpMock.expectOne((r) => r.url === `${BASE_URL}xvi-fc/state/ulb-submissions/export`);
      expect(req.request.method).toBe('GET');
      expect(req.request.responseType).toBe('blob');
      expect(req.request.params.get('designYearId')).toBe('year-1');

      req.flush(new Blob(['xlsx']), {
        headers: {
          'Content-Disposition': 'attachment; filename="andhra_pradesh_all_ulb_submissions_01_01_2026.xlsx"',
        },
      });
      expect(result).toEqual({
        blob: jasmine.any(Blob),
        fileName: 'andhra_pradesh_all_ulb_submissions_01_01_2026.xlsx',
      });
    });
  });
});
