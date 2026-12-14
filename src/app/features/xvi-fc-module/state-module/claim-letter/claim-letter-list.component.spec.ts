import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { Subject, of, throwError } from 'rxjs';
import { UtilityService } from '../../../../core/services/utility.service';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { ClaimLetterListComponent } from './claim-letter-list.component';
import {
  ClaimLetterBatchSummary,
  ClaimLetterEligibilitySummary,
  ClaimLetterHistoryResult,
} from './claim-letter.models';
import { ClaimLetterService } from './claim-letter.service';

const financialSummary = {
  totalInstallmentAllocation: 0,
  totalAlreadyAcknowledged: 0,
  totalClaimInProgress: 0,
  totalClaimInDraft: 0,
  availableToClaim: 0,
  selectedAllocation: 0,
  currentSelectedClaim: 5,
  remainingIfAcknowledged: 0,
};

const sampleClaim: ClaimLetterBatchSummary = {
  claimLetterId: 'claim-1',
  installment: 1,
  batchNumber: 1,
  resubmissionNumber: 0,
  version: 1,
  currentFormStatus: 2,
  currentFormStatusLabel: 'In Progress',
  assemblyStatus: 'READY',
  ulbCount: 3,
  isAbandoned: false,
  hasSignedFile: false,
  finalClaimLetterStage: null,
  financialSummary,
  revision: 0,
  submittedAt: null,
  resolvedAt: null,
  supersedes: null,
  supersededBy: null,
  createdAt: '2026-07-01T00:00:00.000Z',
  updatedAt: '2026-07-02T10:30:00.000Z',
  permissions: { canView: true, canEdit: true, canFinalSubmit: true },
};

function buildEligibility(overrides: Partial<ClaimLetterEligibilitySummary> = {}): ClaimLetterEligibilitySummary {
  return {
    stateName: 'Test State',
    installment: 1,
    priorFcCycleLabel: '14th FC',
    stateLevelGate: { passed: true, sources: [] },
    expectedUlbCount: 10,
    batchSlotsUsed: 1,
    batchSlotsMax: 3,
    nextBatchNumber: 2,
    financialOverview: {
      totalInstallmentAllocation: 25,
      totalAlreadyAcknowledged: 5,
      totalClaimInProgress: 3,
      totalClaimInDraft: 2,
      availableToClaim: 15,
    },
    ulbLevelCriteria: [],
    ulbReadiness: { eligible: 10, total: 10 },
    remainingUlbCount: 0,
    // Switch on keeps the claim-amount tests below on the editable mode; off is tested on its own.
    claimAmountEditable: true,
    lastLetterNeedsAllUlbs: true,
    ...overrides,
  };
}

describe('ClaimLetterListComponent', () => {
  let fixture: ComponentFixture<ClaimLetterListComponent>;
  let component: ClaimLetterListComponent;
  let claimLetterService: ClaimLetterService;
  let router: Router;

  beforeEach(async () => {
    localStorage.setItem('userData', JSON.stringify({ state: 'state-test-id' }));

    const moduleService = jasmine.createSpyObj<XvifcModuleService>('XvifcModuleService', ['yearId']);
    moduleService.yearId.and.returnValue('year-test-id');

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule, ClaimLetterListComponent],
      providers: [{ provide: XvifcModuleService, useValue: moduleService }],
    }).compileComponents();

    claimLetterService = TestBed.inject(ClaimLetterService);
    router = TestBed.inject(Router);
    spyOn(router, 'navigate');

    spyOn(claimLetterService, 'getEligibilitySummary').and.returnValue(of(buildEligibility()));
    spyOn(claimLetterService, 'listHistory').and.returnValue(
      of({ claims: [sampleClaim], page: 1, limit: 10, total: 1, batchNumbers: [1, 2] }),
    );

    fixture = TestBed.createComponent(ClaimLetterListComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.removeItem('userData');
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('loads eligibility + first history page on init', () => {
    expect(claimLetterService.getEligibilitySummary).toHaveBeenCalledWith('state-test-id', 'year-test-id', 1);
    expect(claimLetterService.listHistory).toHaveBeenCalledWith('state-test-id', 'year-test-id', {
      installment: 1,
      page: 1,
      limit: 10,
    });
    expect(component.eligibility()).toEqual(buildEligibility());
    expect(component.claims()).toEqual([sampleClaim]);
    expect(component.total()).toBe(1);
    expect(component.isLoading()).toBeFalse();
  });

  it('shows a letter built after a return as batch n-R<n>', () => {
    expect(component.batchLabel(sampleClaim)).toBe('1');
    expect(component.batchLabel({ ...sampleClaim, batchNumber: 2, resubmissionNumber: 1 })).toBe('2-R1');
  });

  it('renders the ULB-readiness stat in the banner, without special styling when ULBs are ready', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ ulbReadiness: { eligible: 431, total: 431 } })),
    );
    component.loadAll();
    fixture.detectChanges();

    const stat = fixture.debugElement.query(By.css('[data-cy="claim-letter-ulb-readiness"]'));
    expect(stat.nativeElement.textContent).toContain('431/431');
    expect((stat.nativeElement as HTMLElement).classList).not.toContain('text-danger');
  });

  it('flags the ULB-readiness stat when zero ULBs currently meet every requirement', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ ulbReadiness: { eligible: 0, total: 431 } })),
    );
    component.loadAll();
    fixture.detectChanges();

    const stat = fixture.debugElement.query(By.css('[data-cy="claim-letter-ulb-readiness"]'));
    expect(stat.nativeElement.textContent).toContain('0/431');
    expect((stat.nativeElement as HTMLElement).classList).toContain('text-danger');
  });

  it('shows the final-batch warning once exactly one slot remains and ULBs are still unclaimed', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 2, batchSlotsMax: 3, expectedUlbCount: 33, remainingUlbCount: 5 })),
    );
    component.loadAll();
    fixture.detectChanges();

    expect(component.showFinalBatchWarning()).toBeTrue();
    const banner = fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'));
    expect(banner).not.toBeNull();
    expect(banner.nativeElement.textContent).toContain('28');
    expect(banner.nativeElement.textContent).toContain('33');
    expect(banner.nativeElement.textContent).toContain('5');
    expect((banner.nativeElement.textContent as string).replace(/\s+/g, ' ')).toContain(
      '28 of 33 eligible ULBs have been included in claim letters submitted so far. 5 ULBs are yet to be included in a claim letter. You may include these ULBs in subsequent claim letters.',
    );
  });

  it('does not offer subsequent claim letters once every place is used', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 3, batchSlotsMax: 3, expectedUlbCount: 33, remainingUlbCount: 5 })),
    );
    component.loadAll();
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'));
    const text = (banner.nativeElement.textContent as string).replace(/\s+/g, ' ');
    expect(text).toContain('5 ULBs are yet to be included in a claim letter.');
    expect(text).not.toContain('subsequent claim letters');
  });

  it('words the final-batch warning as a cost, not a block, with the last-letter rule switched off', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({ batchSlotsUsed: 2, batchSlotsMax: 3, remainingUlbCount: 5, lastLetterNeedsAllUlbs: false }),
      ),
    );
    component.loadAll();
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'));
    const text = (banner.nativeElement.textContent as string).replace(/\s+/g, ' ');
    expect(text).toContain('5 ULBs are yet to be included in a claim letter.');
    expect(text).not.toContain('no place for this installment');
    expect(text).not.toContain('3 claim letters');
  });

  it('words the switched-off warning for a single ULB', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({ batchSlotsUsed: 2, batchSlotsMax: 3, remainingUlbCount: 1, lastLetterNeedsAllUlbs: false }),
      ),
    );
    component.loadAll();
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'));
    expect((banner.nativeElement.textContent as string).replace(/\s+/g, ' ')).toContain(
      '1 ULB is yet to be included in a claim letter. You may include this ULB in subsequent claim letters.',
    );
  });

  it('keeps the rule-on wording when the summary does not carry the switch (ADR 0010: on unless false)', () => {
    const summary: Partial<ClaimLetterEligibilitySummary> = buildEligibility({
      batchSlotsUsed: 2,
      batchSlotsMax: 3,
      remainingUlbCount: 5,
    });
    delete summary.lastLetterNeedsAllUlbs;
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(of(summary));
    component.loadAll();
    fixture.detectChanges();

    const banner = fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'));
    expect((banner.nativeElement.textContent as string).replace(/\s+/g, ' ')).toContain(
      '5 ULBs are yet to be included in a claim letter.',
    );
  });

  it('keeps the final-batch warning once every place is taken, even over a lowered cap', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 4, batchSlotsMax: 3, remainingUlbCount: 8 })),
    );
    component.loadAll();
    fixture.detectChanges();

    expect(component.showFinalBatchWarning()).toBeTrue();
    expect(fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'))).not.toBeNull();
  });

  it('hides the final-batch warning when more than one slot remains, even with ULBs unclaimed', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 1, batchSlotsMax: 3, remainingUlbCount: 5 })),
    );
    component.loadAll();
    fixture.detectChanges();

    expect(component.showFinalBatchWarning()).toBeFalse();
    expect(fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'))).toBeNull();
  });

  it('hides the final-batch warning once exactly one slot remains but nothing is left unclaimed', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 2, batchSlotsMax: 3, remainingUlbCount: 0 })),
    );
    component.loadAll();
    fixture.detectChanges();

    expect(component.showFinalBatchWarning()).toBeFalse();
    expect(fixture.debugElement.query(By.css('[data-cy="claim-letter-final-batch-warning"]'))).toBeNull();
  });

  it('stateName reflects the eligibility summary, for the page-header eyebrow', () => {
    expect(component.stateName()).toBe('Test State');
  });

  it('stateName is empty before eligibility has loaded', () => {
    component.eligibility.set(null);
    expect(component.stateName()).toBe('');
  });

  it('enables New Claim when the gate passes and slots remain, with no disabled-reason alert', () => {
    expect(component.canCreateNewClaim()).toBeTrue();
    expect(component.newClaimDisabledReason()).toBeNull();
    expect(fixture.debugElement.query(By.css('[data-cy="claim-letter-new-disabled-reason"]'))).toBeNull();
  });

  it('disables New Claim and exposes the failing source when the gate fails', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({
          stateLevelGate: {
            passed: false,
            sources: [{ formType: 'DEVOLUTION_FORMULA', result: 'FAILED', reasonCode: 'FORM_STATUS_3_NOT_ACCEPTED' }],
          },
        }),
      ),
    );

    component.loadAll();
    fixture.detectChanges();

    expect(component.canCreateNewClaim()).toBeFalse();
    // The eligibility-checklist component (tested separately) derives tick/cross rendering from
    // this signal directly — the list component itself no longer filters failed sources.
    expect(component.eligibility()?.stateLevelGate.sources.length).toBe(1);
    expect(component.eligibility()?.stateLevelGate.sources[0].result).toBe('FAILED');

    expect(component.newClaimDisabledReason()).toBe(
      'Your state has not yet met all eligibility conditions - see the checklist below.',
    );
    const alert = fixture.debugElement.query(By.css('[data-cy="claim-letter-new-disabled-reason"]'));
    expect(alert.nativeElement.textContent).toContain('Your state has not yet met all eligibility conditions');
  });

  it('disables New Claim and marks Not Eligible when ulbReadiness has 0 eligible ULBs, even though the state gate passes', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({
          stateLevelGate: { passed: true, sources: [] },
          ulbReadiness: { eligible: 0, total: 431 },
        }),
      ),
    );

    component.loadAll();
    fixture.detectChanges();

    expect(component.ulbReadinessBlocked()).toBeTrue();
    expect(component.isEligible()).toBeFalse();
    expect(component.canCreateNewClaim()).toBeFalse();
    const badge = fixture.debugElement.query(By.css('.badge'));
    expect(badge.nativeElement.textContent).toContain('Not Eligible');

    expect(component.newClaimDisabledReason()).toBe(
      'No ULBs currently meet every eligibility criterion, so there is nothing to include in a new claim yet.',
    );
  });

  it('does NOT disable New Claim when ulbReadiness has some (not zero) eligible ULBs', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({
          stateLevelGate: { passed: true, sources: [] },
          ulbReadiness: { eligible: 1, total: 431 },
        }),
      ),
    );

    component.loadAll();
    fixture.detectChanges();

    expect(component.ulbReadinessBlocked()).toBeFalse();
    expect(component.isEligible()).toBeTrue();
    expect(component.canCreateNewClaim()).toBeTrue();
    const badge = fixture.debugElement.query(By.css('.badge'));
    expect(badge.nativeElement.textContent).toContain('Eligible');
    expect(badge.nativeElement.textContent).not.toContain('Not Eligible');
  });

  it('checklistItems is empty before eligibility has loaded', () => {
    component.eligibility.set(null);
    expect(component.checklistItems()).toEqual([]);
  });

  it('checklistItems merges stateLevelGate.sources with ulbLevelCriteria into one unified list', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(
        buildEligibility({
          stateLevelGate: {
            passed: true,
            sources: [{ formType: 'SFC', result: 'PASSED', reasonCode: 'OK' }],
          },
          ulbLevelCriteria: [
            {
              displayLabel: 'Service Level Benchmarks (SLB)',
              displayDescription: 'SLB status must be submitted by the ULB.',
              tally: { eligible: 5, ineligible: 2, exempted: 0, total: 7 },
            },
          ],
        }),
      ),
    );

    component.loadAll();

    expect(component.checklistItems()).toEqual([
      { formType: 'SFC', result: 'PASSED', reasonCode: 'OK' },
      {
        formType: 'Service Level Benchmarks (SLB)',
        reasonCode: 'ULB_LEVEL_ONLY',
        displayLabel: 'Service Level Benchmarks (SLB)',
        displayDescription: 'SLB status must be submitted by the ULB.',
        ulbBreakdown: { eligible: 5, ineligible: 2, exempted: 0, total: 7 },
      },
    ]);
  });

  it('derives 4 tiles from financialOverview, with the balance emphasized first and acknowledged counted under review', () => {
    expect(component.summaryTiles()).toEqual([
      { label: 'Balance Available for Claim', value: 15, emphasized: true },
      { label: 'Total Allocation for 1st Installment', value: 25 },
      { label: 'Claims Under Review by MoHUA', value: 8 }, // acknowledged 5 + under review 3
      { label: 'Claims in Draft', value: 2 },
    ]);
  });

  it('shows each tile as a share of the total installment allocation', () => {
    const percents = fixture.debugElement
      .queryAll(By.css('.summary-tile-percent'))
      .map((el) => (el.nativeElement.textContent as string).trim());
    // 15, 25, 8 and 2 of 25
    expect(percents).toEqual(['(60%)', '(100%)', '(32%)', '(8%)']);
  });

  it('has no summary tiles before eligibility has loaded', () => {
    component.eligibility.set(null);
    expect(component.summaryTiles()).toEqual([]);
  });

  it('disables New Claim when batch slots are full', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 3, batchSlotsMax: 3 })),
    );

    component.loadAll();

    expect(component.canCreateNewClaim()).toBeFalse();
    expect(component.newClaimDisabledReason()).toBe(
      'All claim letters for this installment are in use. A letter that is discarded or returned frees its place.',
    );
  });

  it('keeps New Claim enabled while other letters are drafts or under review, up to the cap', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ batchSlotsUsed: 2, batchSlotsMax: 3 })),
    );

    component.loadAll();

    expect(component.canCreateNewClaim()).toBeTrue();
    expect(component.newClaimDisabledReason()).toBeNull();
  });

  it('newClaimDisabledReason is null before eligibility has loaded', () => {
    component.eligibility.set(null);
    expect(component.newClaimDisabledReason()).toBeNull();
  });

  it('createNewClaim navigates to claim-letter/new when eligible', () => {
    component.createNewClaim();
    expect(router.navigate).toHaveBeenCalledWith(['/xvifc', 'year-test-id', 'claim-letter', 'new']);
  });

  it('createNewClaim does nothing when not eligible', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ stateLevelGate: { passed: false, sources: [] } })),
    );

    component.loadAll();
    component.createNewClaim();

    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('shows Last activity and no Version column in the history table', () => {
    const host = fixture.nativeElement as HTMLElement;
    const headers = Array.from(host.querySelectorAll('thead th')).map((th) => th.textContent?.trim());

    expect(headers).toContain('Last activity');
    expect(headers).not.toContain('Version');
    // Date only, same format as Submitted.
    expect(host.querySelector('[data-cy="claim-letter-last-activity"]')?.textContent?.trim()).toBe('Jul 2, 2026');
  });

  it('viewClaim navigates to claim-letter/:id', () => {
    component.viewClaim('claim-1');
    expect(router.navigate).toHaveBeenCalledWith(['/xvifc', 'year-test-id', 'claim-letter', 'claim-1']);
  });

  it('sets loadError and shows a snackbar when the initial load fails', () => {
    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(throwError(() => new Error('boom')));
    const utilityService = TestBed.inject(UtilityService);
    spyOn(utilityService, 'triggerSnackbar');

    component.loadAll();

    expect(component.loadError()).toBeTrue();
    expect(component.isLoading()).toBeFalse();
    expect(utilityService.triggerSnackbar).toHaveBeenCalled();
  });

  it('goToPage loads the requested page without refetching eligibility', () => {
    (claimLetterService.listHistory as jasmine.Spy).calls.reset();
    (claimLetterService.getEligibilitySummary as jasmine.Spy).calls.reset();
    (claimLetterService.listHistory as jasmine.Spy).and.returnValue(
      of({ claims: [sampleClaim], page: 2, limit: 10, total: 15, batchNumbers: [1, 2] }),
    );
    component.total.set(15);

    component.goToPage(2);

    expect(claimLetterService.listHistory).toHaveBeenCalledWith('state-test-id', 'year-test-id', {
      installment: 1,
      page: 2,
      limit: 10,
    });
    expect(claimLetterService.getEligibilitySummary).not.toHaveBeenCalled();
    expect(component.page()).toBe(2);
  });

  it('instructions stay collapsed by default and toggle on demand', () => {
    expect(component.showInstructions()).toBeFalse();

    component.toggleInstructions();
    expect(component.showInstructions()).toBeTrue();

    component.toggleInstructions();
    expect(component.showInstructions()).toBeFalse();
  });

  it('instructions follow the claim-amount switch: the ±10% rule only while it is on', () => {
    const instructionsText = (): string =>
      (fixture.nativeElement as HTMLElement).querySelector('[data-cy="claim-letter-instructions"]')?.textContent ?? '';
    component.toggleInstructions();
    fixture.detectChanges();
    expect(instructionsText()).toContain('±10%');

    (claimLetterService.getEligibilitySummary as jasmine.Spy).and.returnValue(
      of(buildEligibility({ claimAmountEditable: false })),
    );
    component.loadAll();
    fixture.detectChanges();

    expect(instructionsText()).not.toContain('±10%');
    expect(instructionsText()).toContain('every loaded eligible ULB is added and claimed at its full');
  });

  it('goToPage ignores out-of-range page numbers', () => {
    (claimLetterService.listHistory as jasmine.Spy).calls.reset();

    component.goToPage(0);
    component.goToPage(999);

    expect(claimLetterService.listHistory).not.toHaveBeenCalled();
  });

  describe('history filters and sort', () => {
    const history = (): jasmine.Spy => claimLetterService.listHistory as jasmine.Spy;
    const text = (selector: string): string =>
      (fixture.nativeElement as HTMLElement).querySelector(selector)?.textContent?.trim() ?? '';

    beforeEach(() => history().calls.reset());

    it('reloads page 1 with the picked status and batch, and reset drops both', () => {
      component.page.set(2);

      component.filterForm.controls.status.setValue('RETURNED');
      expect(history()).toHaveBeenCalledWith('state-test-id', 'year-test-id', {
        installment: 1,
        page: 1,
        limit: 10,
        status: 'RETURNED',
      });

      component.filterForm.controls.batchNumber.setValue(2);
      expect(history().calls.mostRecent().args[2]).toEqual({
        installment: 1,
        page: 1,
        limit: 10,
        status: 'RETURNED',
        batchNumber: 2,
      });

      component.resetFilters();
      expect(history().calls.mostRecent().args[2]).toEqual({ installment: 1, page: 1, limit: 10 });
      expect(component.hasActiveFilters()).toBeFalse();
    });

    it('offers only the batches the State has used, never one per place (the cap is not shown)', () => {
      // The summary still carries the cap (3); the filter must not reveal it.
      expect(component.eligibility()?.batchSlotsMax).toBe(3);
      expect(component.batchOptions()).toEqual([1, 2]);
    });

    it('sends a header sort, and Last activity, newest first, sends none (the default)', () => {
      component.onSort({ active: 'claimedTotal', direction: 'asc' });
      expect(history().calls.mostRecent().args[2]).toEqual({
        installment: 1,
        page: 1,
        limit: 10,
        sortBy: 'claimedTotal',
        sortOrder: 'asc',
      });

      component.onSort({ active: 'updatedAt', direction: 'desc' });
      expect(history().calls.mostRecent().args[2]).toEqual({ installment: 1, page: 1, limit: 10 });
      expect(component.sortActive()).toBe('updatedAt');
      expect(component.sortDirection()).toBe('desc');
    });

    it('flips a header between ascending and descending and never clears it, so its arrow stays', () => {
      const header = (): HTMLElement =>
        (fixture.nativeElement as HTMLElement).querySelector('th[mat-sort-header="batchNumber"]')!;
      const orders: unknown[] = [];

      for (let click = 0; click < 3; click++) {
        header().click();
        fixture.detectChanges();
        orders.push(history().calls.mostRecent().args[2].sortOrder);
      }

      expect(orders).toEqual(['asc', 'desc', 'asc']);
      expect(header().getAttribute('aria-sort')).toBe('ascending');
    });

    it('drops an older response that arrives after a newer request', () => {
      const older = new Subject<ClaimLetterHistoryResult>();
      const newer = new Subject<ClaimLetterHistoryResult>();
      history().and.returnValues(older.asObservable(), newer.asObservable());
      const returned = { ...sampleClaim, claimLetterId: 'returned' };
      const discarded = { ...sampleClaim, claimLetterId: 'discarded' };

      component.filterForm.controls.status.setValue('RETURNED');
      component.filterForm.controls.status.setValue('DISCARDED');
      newer.next({ claims: [discarded], page: 1, limit: 10, total: 1, batchNumbers: [1] });
      older.next({ claims: [returned], page: 1, limit: 10, total: 1, batchNumbers: [1] });

      expect(component.claims()).toEqual([discarded]);
    });

    it('puts a failed filter back to what the rows show, and picking it again retries', () => {
      const utilityService = TestBed.inject(UtilityService);
      spyOn(utilityService, 'triggerSnackbar');
      history().and.returnValue(throwError(() => new Error('boom')));

      component.filterForm.controls.status.setValue('RETURNED');

      expect(utilityService.triggerSnackbar).toHaveBeenCalled();
      expect(component.filterForm.controls.status.value).toBeNull();
      expect(component.hasActiveFilters()).toBeFalse();
      expect(component.claims()).toEqual([sampleClaim]);
      expect(component.isHistoryLoading()).toBeFalse();
      // Putting the filter back sent nothing.
      expect(history()).toHaveBeenCalledTimes(1);

      history().and.returnValue(of({ claims: [], page: 1, limit: 10, total: 0, batchNumbers: [] }));
      component.filterForm.controls.status.setValue('RETURNED');

      expect(history()).toHaveBeenCalledTimes(2);
      expect(history().calls.mostRecent().args[2].status).toBe('RETURNED');
    });

    it('puts a failed sort back to the last one that loaded', () => {
      spyOn(TestBed.inject(UtilityService), 'triggerSnackbar');
      component.onSort({ active: 'claimedTotal', direction: 'asc' });
      history().and.returnValue(throwError(() => new Error('boom')));

      component.onSort({ active: 'batchNumber', direction: 'asc' });

      expect(component.sortActive()).toBe('claimedTotal');
      expect(component.sortDirection()).toBe('asc');
    });

    it('says no letter matches when a filter leaves none, and keeps the filter panel', () => {
      history().and.returnValue(of({ claims: [], page: 1, limit: 10, total: 0, batchNumbers: [] }));

      component.filterForm.controls.status.setValue('DISCARDED');
      fixture.detectChanges();

      expect(text('[data-cy="claim-letter-empty-state"]')).toBe('No claim letters match these filters.');
      expect(text('[data-cy="claim-letter-history-filters"]')).toContain('Filter by');
    });

    it('hides the filter panel for a State with no letters', () => {
      history().and.returnValue(of({ claims: [], page: 1, limit: 10, total: 0, batchNumbers: [] }));

      component.loadAll();
      fixture.detectChanges();

      expect(
        (fixture.nativeElement as HTMLElement).querySelector('[data-cy="claim-letter-history-filters"]'),
      ).toBeNull();
      expect(text('[data-cy="claim-letter-empty-state"]')).toContain('No claim letters yet.');
    });

    it('shows which letters the page holds', () => {
      component.total.set(23);
      component.page.set(2);
      fixture.detectChanges();

      expect(text('[data-cy="claim-letter-history-range"]')).toBe('Showing 11-20 of 23');
    });
  });
});
