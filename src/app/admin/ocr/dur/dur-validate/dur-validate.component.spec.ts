import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { ReactiveFormsModule } from '@angular/forms';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

import { environment } from '../../../../../environments/environment';
import { CommonService } from '../../../../core/services/common.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { DurValidateComponent } from './dur-validate.component';

const BASE_URL = environment.api.url3;

function makePdfFile(name = 'dur.pdf', sizeBytes = 1024, type = 'application/pdf'): File {
  return new File([new Uint8Array(sizeBytes)], name, { type });
}

function selectFile(component: DurValidateComponent, file: File | null): void {
  const input = document.createElement('input');
  input.type = 'file';
  if (file) {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(file);
    input.files = dataTransfer.files;
  }
  component.onFileSelected({ target: input } as unknown as Event);
}

describe('DurValidateComponent', () => {
  let component: DurValidateComponent;
  let fixture: ComponentFixture<DurValidateComponent>;
  let httpMock: HttpTestingController;
  let utilitySpy: jasmine.SpyObj<UtilityService>;

  beforeEach(async () => {
    utilitySpy = jasmine.createSpyObj('UtilityService', ['swalPopup']);
    const commonSpy = jasmine.createSpyObj('CommonService', ['searchUlb']);

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ReactiveFormsModule, NoopAnimationsModule, DurValidateComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
        { provide: CommonService, useValue: commonSpy },
        { provide: UtilityService, useValue: utilitySpy },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DurValidateComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  describe('onFileSelected', () => {
    it('rejects a non-PDF file', () => {
      selectFile(component, new File(['x'], 'notes.txt', { type: 'text/plain' }));

      expect(component.selectedFile).toBeNull();
      expect(utilitySpy.swalPopup).toHaveBeenCalledWith('Invalid file', 'Only PDF files are accepted.', 'error');
    });

    it('rejects a PDF larger than the max size', () => {
      const oversized = makePdfFile('big.pdf', (component.maxFileSizeMb + 1) * 1024 * 1024);

      selectFile(component, oversized);

      expect(component.selectedFile).toBeNull();
      expect(utilitySpy.swalPopup).toHaveBeenCalledWith(
        'File too large',
        `PDF must be smaller than ${component.maxFileSizeMb} MB.`,
        'error',
      );
    });

    it('accepts a valid PDF within the size limit', () => {
      const file = makePdfFile();

      selectFile(component, file);

      expect(component.selectedFile).toBe(file);
      expect(utilitySpy.swalPopup).not.toHaveBeenCalled();
    });
  });

  describe('submit', () => {
    it('shows an error and makes no request when no file is selected', () => {
      component.submit();

      expect(utilitySpy.swalPopup).toHaveBeenCalledWith(
        'File required',
        'Please choose a scanned DUR PDF.',
        'error',
      );
      httpMock.expectNone(() => true);
    });

    it('requires a grant type and makes no request when it is not selected', () => {
      selectFile(component, makePdfFile('dur.pdf'));

      component.submit();

      expect(component.form.controls.grantType.hasError('required')).toBeTrue();
      expect(component.form.controls.grantType.touched).toBeTrue();
      httpMock.expectNone(() => true);
    });

    it('describes failed checks in plain English', () => {
      const d = (raw: string) => component.describeFailedCheck(raw);

      expect(
        d("ulb_name_mismatch: expected 'Kochi Municipal Corporation|kochi|Cochin', extracted 'Kolkata Municipal Corporation'"),
      ).toBe('The ULB in the document is "Kolkata Municipal Corporation", but "Kochi Municipal Corporation" was expected.');
      expect(d("ulb_name_mismatch: expected 'Kochi Municipal Corporation', extracted 'None'")).toBe(
        'The ULB name could not be read from the document; "Kochi Municipal Corporation" was expected.',
      );
      expect(d("financial_year_mismatch: expected '2025-26', extracted '2026-27'")).toBe(
        'The financial year in the document is 2026-27, but 2025-26 was expected.',
      );
      expect(d("grant_type_mismatch: expected 'untied', extracted 'tied'")).toBe(
        'The document is a tied grant DUR, but an untied grant DUR was expected.',
      );
      expect(d("grant_type_mismatch: expected 'tied', extracted 'None'")).toBe(
        'The grant type (tied or untied) could not be found in the document; tied was expected.',
      );
      expect(d('format_invalid: missing Section B; no signature line')).toBe(
        'The document does not follow the Annexure-VI DUR format. missing Section B; no signature line',
      );
      expect(d('signature_missing: no handwritten signature detected on any page')).toBe(
        'No handwritten signature was found on any page of the document.',
      );
      expect(d('seal_undetermined: could not confidently detect a seal')).toBe(
        'The seal could not be confidently detected. Please check the scan manually.',
      );
      expect(
        d(
          'expenditure_details_mismatch: Expenditure is reported, but the Activity / Project Details (Section C) section is empty.',
        ),
      ).toBe('Expenditure is reported, but the Activity / Project Details (Section C) section is empty.');
      expect(d('something_new: whatever')).toBe('something_new: whatever');
    });

    it('defaults the model to Gemini 3.5 Flash-Lite', () => {
      expect(component.form.controls.model.value).toBe('gemini-3.5-flash-lite');
    });

    it('offers only Tied and Untied as grant type options', () => {
      expect(component.grantTypes.map((g) => g.value)).toEqual(['tied', 'untied']);
    });

    it('submits the job, polls status, and fetches the result once completed', fakeAsync(() => {
      selectFile(component, makePdfFile('dur.pdf'));
      component.form.patchValue({ grantType: 'untied' });

      component.submit();

      const submitReq = httpMock.expectOne(`${BASE_URL}dur-validation/jobs`);
      expect(submitReq.request.method).toBe('POST');
      expect((submitReq.request.body as FormData).get('grant_type')).toBe('untied');
      submitReq.flush({ job_id: 'job-1', status: 'queued', message: 'DUR validation job has been queued.' });

      expect(component.jobs().length).toBe(1);
      expect(component.jobs()[0].status).toBe('queued');
      expect(component.selectedFile).toBeNull(); // cleared after successful submit

      // First poll fires immediately (timer(0, 5000)).
      tick(0);
      const statusReq1 = httpMock.expectOne(`${BASE_URL}dur-validation/jobs/job-1/status`);
      statusReq1.flush({
        job_id: 'job-1',
        status: 'processing',
        filename: 'dur.pdf',
        model: 'gemini-3.1-pro-preview',
        expected: null,
        progress_step: 'extracting_and_validating',
        error_message: null,
        checks: null,
        created_at: null,
        updated_at: null,
        started_at: null,
        completed_at: null,
        message: 'Job is processing: extracting_and_validating.',
      });
      expect(component.jobs()[0].status).toBe('processing');

      // Next poll tick — job completes.
      tick(5000);
      const statusReq2 = httpMock.expectOne(`${BASE_URL}dur-validation/jobs/job-1/status`);
      statusReq2.flush({
        job_id: 'job-1',
        status: 'completed',
        filename: 'dur.pdf',
        model: 'gemini-3.1-pro-preview',
        expected: null,
        progress_step: 'completed',
        error_message: null,
        checks: { ulb_name_match: null, financial_year_match: null, format_valid: true, signature_present: true, overall_valid: true },
        created_at: null,
        updated_at: null,
        started_at: null,
        completed_at: null,
        message: 'Job completed successfully.',
      });

      const resultReq = httpMock.expectOne(`${BASE_URL}dur-validation/jobs/job-1/result`);
      resultReq.flush({
        job_id: 'job-1',
        status: 'completed',
        filename: 'dur.pdf',
        expected: null,
        progress_step: 'completed',
        error_message: null,
        created_at: null,
        updated_at: null,
        started_at: null,
        completed_at: null,
        message: 'Job completed successfully.',
        result: {
          filename: 'dur.pdf',
          doc_id: 'job-1',
          model: 'gemini-3.1-pro-preview',
          processing_time_seconds: 4.2,
          expected: null,
          extraction: {
            state_name: 'Karnataka',
            ulb_name: 'Karad Municipal Council',
            financial_year: '2026-27',
            grant_financial_year: '2025-26',
            grant_type: 'tied',
            is_dur_format: true,
            format_issues: [],
            signature_present: true,
            seal_present: true,
            extraction_notes: null,
          },
          checks: { ulb_name_match: null, financial_year_match: null, grant_type_match: null, format_valid: true, signature_present: true, seal_present: true, overall_valid: true },
          failed_checks: [],
          usage_metadata: null,
          total_tokens: null,
        },
      });

      expect(component.jobs()[0].status).toBe('completed');
      expect(component.jobs()[0].result?.extraction.ulb_name).toBe('Karad Municipal Council');

      // Polling stops once completed — no further status requests outstanding.
      tick(5000);
      httpMock.expectNone(`${BASE_URL}dur-validation/jobs/job-1/status`);
    }));
  });

  describe('pure display helpers', () => {
    it('getStatusLabel maps each status to a human label', () => {
      expect(component.getStatusLabel('queued')).toBe('Queued');
      expect(component.getStatusLabel('processing')).toBe('Processing');
      expect(component.getStatusLabel('completed')).toBe('Completed');
      expect(component.getStatusLabel('failed')).toBe('Failed');
    });

    it('getMatchClass/getMatchIcon reflect true/false/null', () => {
      expect(component.getMatchClass(true)).toBe('text-success');
      expect(component.getMatchClass(false)).toBe('text-danger');
      expect(component.getMatchClass(null)).toBe('text-secondary');

      expect(component.getMatchIcon(true)).toBe('bi-check-circle-fill');
      expect(component.getMatchIcon(false)).toBe('bi-x-circle-fill');
      expect(component.getMatchIcon(null)).toBe('bi-dash-circle');
    });

    it('counts filled component and project rows with the backend rule', () => {
      const extraction = {
        component_rows: [
          { name: 'Water supply', amount: 25.11 },
          { name: 'Street lighting', amount: 0 },
          { name: 'Parks', amount: null },
        ],
        project_rows: [{ project_name: 'Ward 14 pipeline' }, { project_name: ' - ' }, { project_name: 'NIL' }, { project_name: null }],
      } as any;

      expect(component.filledComponentRows(extraction)).toBe('1 of 3');
      expect(component.filledProjectRows(extraction)).toBe('1 of 4');
      // Results from before TS-1479 have no row lists.
      expect(component.filledComponentRows({} as any)).toBe('0 of 0');
    });

    it('shows the seal-vs-document ULB mismatch sentence as sent', () => {
      expect(
        component.describeFailedCheck("ulb_name_mismatch: Name of ULB is 'LUDHIANA', but the seal reads 'Municipal Council Payal'."),
      ).toBe("Name of ULB is 'LUDHIANA', but the seal reads 'Municipal Council Payal'.");
    });

    it('highlights the decision-table rows the document falls into', () => {
      const matchedRows = (extraction: any) =>
        component.expenditureRules.map((rule, i) => (component.matchesExpenditureRule(extraction, rule) ? i + 1 : 0)).filter(Boolean);
      const filledComponent = [{ name: 'Water', amount: 10 }];
      const filledProject = [{ project_name: 'Ward 14 pipeline' }];

      expect(matchedRows({ is_dur_format: true, expenditure_incurred: 50, component_rows: filledComponent, project_rows: filledProject })).toEqual([1]);
      expect(matchedRows({ is_dur_format: true, expenditure_incurred: 50, component_rows: [], project_rows: [] })).toEqual([2, 3]);
      expect(matchedRows({ is_dur_format: true, expenditure_incurred: 50, component_rows: filledComponent, project_rows: [] })).toEqual([3]);
      expect(matchedRows({ is_dur_format: true, expenditure_incurred: 0, component_rows: [], project_rows: [] })).toEqual([4]);
      expect(matchedRows({ is_dur_format: true, expenditure_incurred: null, component_rows: filledComponent, project_rows: filledProject })).toEqual([5, 6]);
      expect(matchedRows({ is_dur_format: true, expenditure_incurred: null, component_rows: [], project_rows: filledProject })).toEqual([6]);
      // The backend skips the check when the format is not confirmed.
      expect(matchedRows({ is_dur_format: false, expenditure_incurred: 50, component_rows: [], project_rows: [] })).toEqual([]);
    });
  });

  describe('getUsageInfo', () => {
    it('returns null when there is no usage metadata', () => {
      expect(
        component.getUsageInfo({
          filename: 'x.pdf',
          doc_id: '1',
          model: 'gemini-3.1-pro-preview',
          processing_time_seconds: 1,
          expected: null,
          extraction: {} as any,
          checks: { ulb_name_match: null, financial_year_match: null, grant_type_match: null, format_valid: null, signature_present: null, seal_present: null, overall_valid: false },
          failed_checks: [],
          usage_metadata: null,
          total_tokens: null,
        }),
      ).toBeNull();
    });

    it('computes estimated USD/INR cost from token counts and model pricing', () => {
      const usage = component.getUsageInfo({
        filename: 'x.pdf',
        doc_id: '1',
        model: 'gemini-3.1-pro-preview',
        processing_time_seconds: 1,
        expected: null,
        extraction: {} as any,
        checks: { ulb_name_match: null, financial_year_match: null, grant_type_match: null, format_valid: null, signature_present: null, seal_present: null, overall_valid: false },
        failed_checks: [],
        usage_metadata: { prompt_token_count: 1000, candidates_token_count: 500, total_token_count: 1500 },
        total_tokens: 1500,
      });

      expect(usage).not.toBeNull();
      expect(usage!.promptTokens).toBe(1000);
      expect(usage!.candidatesTokens).toBe(500);
      expect(usage!.estimatedCostUsd).not.toBeNull();
      expect(usage!.estimatedCostInr).toBeCloseTo(usage!.estimatedCostUsd! * 96.28, 5);
    });
  });
});
