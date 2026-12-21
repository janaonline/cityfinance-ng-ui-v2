import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { FORM_STATUS } from '../common/constants/form-status.constants';
import {
  pmuUlbCode,
  pmuUlbLetterLabel,
  pmuUlbLetterStage,
  pmuUlbStatusBadgeClass,
  pmuUlbStatusOption,
} from './pmu-ulb-forms.models';
import { PmuUlbFormsService } from './pmu-ulb-forms.service';

const API = `${environment.api.url2}xvi-fc/pmu/ulb-forms/`;

describe('PmuUlbFormsService', () => {
  let service: PmuUlbFormsService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(PmuUlbFormsService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('sends the worklist filters as query params, statuses comma-separated', () => {
    service
      .getWorklist('y1', { formId: 30, stateId: 's1', status: [5, 7], search: 'Agra', sortBy: 'ulbName', page: 2 })
      .subscribe();

    const req = httpMock.expectOne((r) => r.url === `${API}worklist/y1`);
    expect(req.request.params.get('formId')).toBe('30');
    expect(req.request.params.get('stateId')).toBe('s1');
    expect(req.request.params.get('status')).toBe('5,7');
    expect(req.request.params.get('search')).toBe('Agra');
    expect(req.request.params.get('sortBy')).toBe('ulbName');
    expect(req.request.params.get('page')).toBe('2');
    expect(req.request.params.has('limit')).toBeFalse();
    req.flush({ success: true, message: '', data: { rows: [] } });
  });

  it('posts an action with the status the page showed', () => {
    service
      .act('return', 30, 'f1', { expectedStatus: 8, remark: 'Unsigned balance sheet', docIds: ['bs'] })
      .subscribe();

    const req = httpMock.expectOne(`${API}30/f1/return`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ expectedStatus: 8, remark: 'Unsigned balance sheet', docIds: ['bs'] });
    req.flush({
      success: true,
      message: '',
      data: { currentFormStatus: 14, currentFormStatusLabel: 'Returned by PMU' },
    });
  });

  it('throws the whole response when the API says success: false', () => {
    let error: unknown;
    service.getForms('y1').subscribe({ error: (e) => (error = e) });

    httpMock.expectOne(`${API}forms/y1`).flush({ success: false, message: 'Nope' });
    expect(error).toEqual(jasmine.objectContaining({ success: false, message: 'Nope' }));
  });
});

describe('PMU ULB form helpers', () => {
  it('colours pending as a warning, returns as danger and approvals as success', () => {
    expect(pmuUlbStatusBadgeClass(FORM_STATUS.APPROVED_BY_STATE)).toContain('warning');
    expect(pmuUlbStatusBadgeClass(FORM_STATUS.RETURNED_BY_PMU)).toContain('danger');
    expect(pmuUlbStatusBadgeClass(FORM_STATUS.RETURNED_BY_SO)).toContain('danger');
    expect(pmuUlbStatusBadgeClass(FORM_STATUS.UNDER_REVIEW_BY_SO)).toContain('success');
  });

  it('describes the claim letter holding the ULB, and where it is', () => {
    const letter = { id: 'l1', stateId: 's1', installment: 1, batchNumber: 2, status: 1, submitted: false };
    expect(pmuUlbLetterLabel(null)).toBe('—');
    expect(pmuUlbLetterLabel(letter)).toBe('Inst. 1 · Letter 2');
    expect(pmuUlbLetterStage(letter).label).toBe('Draft');
    const stage = (status: number) => pmuUlbLetterStage({ ...letter, status, submitted: true }).label;
    expect(stage(FORM_STATUS.UNDER_REVIEW_BY_SO)).toBe('Under SO review');
    expect(stage(FORM_STATUS.UNDER_REVIEW_BY_MOHUA)).toBe('Approved by SO');
    expect(stage(FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA)).toBe('Acknowledged');
  });

  it('shows the census code, else the SB code', () => {
    expect(pmuUlbCode({ censusCode: '802912', sbCode: 'SB-1' })).toBe('802912');
    expect(pmuUlbCode({ censusCode: '', sbCode: 'SB-1' })).toBe('SB-1');
    expect(pmuUlbCode({ censusCode: null, sbCode: null })).toBeNull();
  });

  it('gives every tracked status a meaning and a next step', () => {
    expect(pmuUlbStatusOption(FORM_STATUS.UNDER_REVIEW_BY_SO)?.info).toContain('claim letter can now be generated');
    expect(pmuUlbStatusOption(FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA)?.label).toBe('Claim Approved by SO');
    expect(pmuUlbStatusOption(FORM_STATUS.RETURNED_BY_SO)?.summaryKey).toBe('soReturned');
    expect(pmuUlbStatusOption(FORM_STATUS.IN_PROGRESS)).toBeNull();
  });
});
