import { HttpErrorResponse } from '@angular/common/http';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { UtilityService } from '../../../../core/services/utility.service';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { MohuaUlbFormsService } from '../../mohua-module/ulb-detail/mohua-ulb-forms.service';
import { UlbFormsData } from '../../mohua-module/ulb-detail/ulb-detail.models';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PmuUlbReview, PmuUlbReviewForm } from '../pmu-ulb-forms.models';
import { PmuUlbFormsService } from '../pmu-ulb-forms.service';
import { UlbFormReviewComponent } from './ulb-form-review.component';

const empty = { data: null, failed: false };
const contents = (): UlbFormsData => ({
  audited: {
    data: {
      annualAccountId: 'aa1',
      ulbName: 'Agra',
      ulbCode: null,
      data: {
        form_status: 'APPROVED_BY_STATE',
        form_status_id: 8,
        stateDecision: null,
        mohuaDecision: null,
        documents: [
          { docId: 'bs', processingStatus: 'PASSED', currentUpload: null },
          { docId: 'ar', processingStatus: 'PASSED', currentUpload: null },
        ],
      },
    },
    failed: false,
  },
  unaudited: empty,
  auditedConfig: {
    data: {
      type: 'audited',
      description: '',
      confirmLabel: '',
      documentYearId: 'y',
      documentYear: '2024-25',
      actionGates: [],
      documents: [
        { id: 'bs', title: 'Balance Sheet', subtitle: '', required: true, allowedFileTypes: [], maxFileSize: 5 },
        { id: 'ar', title: "Auditor's Report", subtitle: '', required: true, allowedFileTypes: [], maxFileSize: 5 },
      ],
    },
    failed: false,
  },
  provisionalConfig: empty,
  bank: empty,
  bankConfig: empty,
  slb: empty,
  dur: empty,
  statuses: empty,
});

const aaForm = (overrides: Partial<PmuUlbReviewForm> = {}): PmuUlbReviewForm => ({
  formId: 30,
  label: 'Audited Annual Accounts',
  reviewOn: true,
  id: 'f30',
  status: FORM_STATUS.APPROVED_BY_STATE,
  statusLabel: 'Pending PMU Review',
  stateDecision: null,
  pmuDecision: null,
  pickableDocIds: ['bs', 'ar'],
  permissions: { canApprove: true, canReturn: true, canUndo: false },
  blockedReasons: { approve: null, return: null, undo: 'Nothing to undo.' },
  ...overrides,
});

const review = (form: PmuUlbReviewForm): PmuUlbReview => ({
  ulbId: 'u1',
  ulbName: 'Agra',
  ulbCode: 'UP001',
  censusCode: null,
  sbCode: 'SB-12',
  stateId: 's1',
  forms: [form],
});

describe('UlbFormReviewComponent', () => {
  let fixture: ComponentFixture<UlbFormReviewComponent>;
  let component: UlbFormReviewComponent;
  let act: jasmine.Spy;
  let getUlbReview: jasmine.Spy;
  let snackbar: jasmine.Spy;

  const setup = async (form: PmuUlbReviewForm, data: UlbFormsData = contents()) => {
    act = jasmine.createSpy('act').and.returnValue(of({ currentFormStatus: 15, currentFormStatusLabel: '' }));
    getUlbReview = jasmine.createSpy('getUlbReview').and.returnValue(of(review(form)));
    snackbar = jasmine.createSpy('triggerSnackbar');

    await TestBed.configureTestingModule({
      imports: [UlbFormReviewComponent],
      providers: [
        provideNoopAnimations(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              paramMap: convertToParamMap({ ulbId: 'u1' }),
              queryParamMap: convertToParamMap({ form: '30' }),
            },
          },
        },
        { provide: PmuUlbFormsService, useValue: { getUlbReview, act } },
        { provide: MohuaUlbFormsService, useValue: { load: () => of(data) } },
        { provide: XvifcModuleService, useValue: { yearId: signal('year-1') } },
        { provide: ConfirmDialogService, useValue: { confirm: () => of(true) } },
        { provide: UtilityService, useValue: { triggerSnackbar: snackbar } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(UlbFormReviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  };

  it('opens the tab the worklist asked for and shows the decision bar on a pending form', async () => {
    await setup(aaForm());

    expect(component.activeTab()).toBe('auditedData');
    expect(component.showDecisionBar()).toBeTrue();
    expect(component.docRows().map((r) => r.title)).toEqual(['Balance Sheet', "Auditor's Report"]);
  });

  it('shows the census code, else the SB code, as the ULB code', async () => {
    await setup(aaForm({}));

    expect(component.ulbCode()).toBe('SB-12');
  });

  it('approves with the status and the State approval time the page showed', async () => {
    const decidedAt = '2026-12-10T06:30:00.000Z';
    await setup(aaForm({ stateDecision: { status: 'APPROVED', note: null, decidedAt, decidedBy: { name: 'S' } } }));

    await component.approve();

    expect(act).toHaveBeenCalledOnceWith('approve', 30, 'f30', {
      expectedStatus: FORM_STATUS.APPROVED_BY_STATE,
      expectedStateDecidedAt: decidedAt,
    });
  });

  it("never offers a decision on a form whose content didn't load, and offers a retry", async () => {
    await setup(aaForm(), { ...contents(), audited: { data: null, failed: true } });

    expect(component.contentFailed()).toBeTrue();
    expect(component.showDecisionBar()).toBeFalse();
    const page: HTMLElement = fixture.nativeElement;
    expect(page.textContent).toContain('Could not load this form.');
    expect(page.textContent).not.toContain("hasn't submitted this form yet");
    expect(Array.from(page.querySelectorAll('button')).some((b) => b.textContent?.includes('Try again'))).toBeTrue();
  });

  it('needs a remark and at least one picked document to return AFS', async () => {
    await setup(aaForm());
    component.startReturn();
    component.remarkDraft.set('Balance sheet is unsigned');
    expect(component.canSubmitReturn()).toBeFalse();

    component.togglePick('bs');
    expect(component.canSubmitReturn()).toBeTrue();

    await component.submitReturn();
    expect(act).toHaveBeenCalledOnceWith('return', 30, 'f30', {
      expectedStatus: FORM_STATUS.APPROVED_BY_STATE,
      expectedStateDecidedAt: null,
      remark: 'Balance sheet is unsigned',
      docIds: ['bs'],
    });
    expect(component.returning()).toBeFalse();
  });

  it('shows why nothing can be decided when review is off', async () => {
    const off = 'PMU review is not switched on for this form yet.';
    await setup(
      aaForm({
        reviewOn: false,
        permissions: { canApprove: false, canReturn: false, canUndo: false },
        blockedReasons: { approve: off, return: off, undo: off },
      }),
    );

    expect(component.showDecisionBar()).toBeFalse();
    expect(component.pendingNote()).toBe(off);
  });

  it('shows the PMU decision with undo once PMU has acted', async () => {
    await setup(
      aaForm({
        status: FORM_STATUS.RETURNED_BY_PMU,
        pmuDecision: {
          status: 'RETURNED',
          note: 'Unsigned',
          decidedAt: null,
          decidedBy: { name: null },
          docIds: ['bs'],
        },
        permissions: { canApprove: false, canReturn: false, canUndo: true },
      }),
    );

    expect(component.pmuDecision()?.status).toBe('RETURNED');
    expect(component.nextStep()).toBe('The ULB corrects it, then the State reviews it again');
    expect(fixture.nativeElement.querySelector('.approval-banner-next')?.textContent).toContain('Next:');
    await component.undo();
    expect(act).toHaveBeenCalledOnceWith('undo', 30, 'f30', { expectedStatus: FORM_STATUS.RETURNED_BY_PMU });
  });

  it('reloads after a 409, so the page shows what the form is now', async () => {
    await setup(aaForm());
    act.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 409, error: { message: 'This form changed.' } })),
    );

    await component.approve();

    expect(snackbar).toHaveBeenCalledWith('This form changed.', 'snackbar-danger', { persistent: false });
    expect(getUlbReview).toHaveBeenCalledTimes(2);
  });
});
