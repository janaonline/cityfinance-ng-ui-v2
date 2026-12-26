import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { UtilityService } from '../../../../core/services/utility.service';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PmuFormReviewData, PmuRow } from '../pmu-review.models';
import { PmuRowReviewService } from '../pmu-row-review.service';
import { PmuRowReviewDetailComponent } from './pmu-row-review-detail.component';

const review = (canAct: boolean, extra: Partial<PmuFormReviewData> = {}): PmuFormReviewData => ({
  formId: 'form-1',
  stateId: 'state-1',
  stateName: 'Rajasthan',
  yearId: 'year-1',
  currentFormStatus: 13,
  currentFormStatusLabel: 'Under Review by PMU',
  rejectionRemarks: null,
  questions: [],
  rowSummary: { total: 1, active: 1, updatePending: 0, rejected: 0, needsUpdate: 0 },
  permissions: { canView: true, canApproveForm: canAct, canRejectForm: canAct, canReviewRows: canAct },
  actors: [],
  ...extra,
});

const rows = (canAct: boolean): PmuRow[] => [
  {
    _id: 'row-1',
    rowNumber: 1,
    ulbId: 'ulb-1',
    censusCode: '800123',
    ulbName: 'Kekri Municipality',
    rowStatus: 13,
    rejectionRemark: null,
    electedBodyStatus: 'Constituted',
    permissions: { canApprove: canAct, canReject: canAct },
  },
];

/** Renders the screen the way each route does: PMU's own route has no `viewOnly`; MoHUA's route sets it. */
describe('PmuRowReviewDetailComponent — PMU review vs MoHUA view-only', () => {
  const create = (options: { viewOnly: boolean; canAct: boolean; extra?: Partial<PmuFormReviewData> }) => {
    const data: Record<string, unknown> = { form: 'ELECTED_BODY', ...(options.viewOnly ? { viewOnly: true } : {}) };
    TestBed.configureTestingModule({
      imports: [PmuRowReviewDetailComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: XvifcModuleService, useValue: { yearId: () => 'year-1' } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        {
          provide: PmuRowReviewService,
          useValue: {
            getReview: () => of(review(options.canAct, options.extra)),
            getRows: () => of({ rows: rows(options.canAct), page: 1, limit: 25, total: 1 }),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data, paramMap: convertToParamMap({ stateId: 'state-1' }), queryParams: {} },
            paramMap: of(convertToParamMap({ stateId: 'state-1' })),
            parent: null,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PmuRowReviewDetailComponent);
    fixture.detectChanges();
    return fixture;
  };

  /** The Back link's text and address when the page before is not known. */
  const backLink = (fixture: ReturnType<typeof create>) => {
    const link = (fixture.nativeElement as HTMLElement).querySelector('a[data-cy="back-button"]');
    return [link?.textContent?.trim(), link?.getAttribute('href')];
  };

  const text = (fixture: ReturnType<typeof create>) => (fixture.nativeElement as HTMLElement).textContent ?? '';

  describe('Elected Body status summary cards', () => {
    const cards = (fixture: ReturnType<typeof create>) =>
      (fixture.nativeElement as HTMLElement).querySelectorAll('[data-testid="status-summary-card"]');

    it('shows the Eligible / Ineligible / 6th Schedule cards, without the State banner, when the API sends them', () => {
      const fixture = create({
        viewOnly: false,
        canAct: true,
        extra: { statusSummary: { totalUlbCount: 20, constitutedCount: 16, notConstitutedCount: 2, exemptCount: 2 } },
      });

      expect(cards(fixture).length).toBe(3);
      expect(text(fixture)).toContain('Eligible - elected body constituted');
      expect(text(fixture)).not.toContain('Elected Body Status submitted');
    });

    it('shows no cards when there is no statusSummary (e.g. FC Unspent)', () => {
      const fixture = create({ viewOnly: false, canAct: true });
      expect(cards(fixture).length).toBe(0);
    });
  });

  describe("PMU's own route (no viewOnly) is unchanged", () => {
    it('keeps the form-level approve and reject controls, with no row selection controls', () => {
      const fixture = create({ viewOnly: false, canAct: true });

      expect(fixture.componentInstance.viewOnly).toBeFalse();
      expect(text(fixture)).toContain('Approve Form');
      expect(text(fixture)).toContain('Return Form');
      expect(text(fixture)).not.toContain('Approve Selected');
      expect(text(fixture)).not.toContain('Reject Selected');
      expect(fixture.nativeElement.querySelectorAll('input[type="checkbox"]').length).toBe(0);
      expect(fixture.componentInstance.colSpan()).toBe(3 + 4); // ULB name + census code + status, plus the 4 elected-body columns
    });

    it('keeps the "then approve or reject" wording and goes back to the PMU worklist', () => {
      const fixture = create({ viewOnly: false, canAct: true });

      expect(text(fixture)).toContain('then approve or reject');
      expect(backLink(fixture)).toEqual([
        'Back to Review State Submissions',
        jasmine.stringMatching(/^\/xvifc\/year-1\/review-state-submissions\?.*form=/),
      ]);
    });
  });

  describe("MoHUA's route (viewOnly) is read-only", () => {
    it('hides every approve and reject control', () => {
      const fixture = create({ viewOnly: true, canAct: false });

      expect(fixture.componentInstance.viewOnly).toBeTrue();
      expect(text(fixture)).not.toContain('Approve Form');
      expect(text(fixture)).not.toContain('Return Form');
      expect(fixture.nativeElement.querySelectorAll('input[type="checkbox"]').length).toBe(0);
      expect(fixture.componentInstance.colSpan()).toBe(3 + 4);
    });

    it('still shows the form and its rows', () => {
      const fixture = create({ viewOnly: true, canAct: false });

      expect(text(fixture)).toContain('Viewing the state');
      expect(text(fixture)).toContain('Kekri Municipality');
      expect(text(fixture)).toContain('800123');
    });

    it('links back to the state, not to the PMU worklist', () => {
      const fixture = create({ viewOnly: true, canAct: false });

      expect(backLink(fixture)).toEqual(['Back to Rajasthan', '/xvifc/year-1/review-state-submissions/state-1']);
    });
  });
});
