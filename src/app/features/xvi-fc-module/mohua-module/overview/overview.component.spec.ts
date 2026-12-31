import { HttpErrorResponse } from '@angular/common/http';
import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import { fakePlaces } from '../../shared/back-navigation/back-navigation.testing';
import { ClaimLettersStates } from '../claims-submission/claims-submission.models';
import { UlbEligibilityComponent } from '../claims-submission/ulb-eligibility/ulb-eligibility.component';
import { XVIFC_LS_KEYS } from '../../shared/years-selection/years-selection.component';
import { MohuaOverviewService } from './mohua-overview.service';
import { OverviewData } from './overview.models';
import { MohuaOverviewComponent } from './overview.component';
import { OverviewStatesGlanceComponent } from './states-glance/overview-states-glance.component';
import { ClaimsSubmissionService } from '../claims-submission/claims-submission.service';
import { AuthPermissionService } from '../../../../core/auth/auth-permission.service';

const data: OverviewData = {
  year: { id: 'year-1', label: '2026-27' },
  totals: { stateCount: 1, ulbsCovered: 30, allocation: 37272, instalment1: 18636 },
  rows: [
    {
      stateId: 'state-1',
      code: 'AP',
      name: 'Andhra Pradesh',
      status: 'review',
      underReviewSince: null,
      allocation: 1562,
      eligible: null,
      ulbsDone: 3,
      ulbsTotal: 30,
      formsDone: 5,
      forms: [],
    },
  ],
};

describe('MohuaOverviewComponent', () => {
  let service: { getOverview: jasmine.Spy };
  let claimsService: { getStates: jasmine.Spy; getUlbEligibility: jasmine.Spy };

  const create = (params: Record<string, string>, extraProviders: unknown[] = []) => {
    const paramMap = convertToParamMap(params);
    TestBed.configureTestingModule({
      deferBlockBehavior: DeferBlockBehavior.Manual,
      imports: [MohuaOverviewComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: MohuaOverviewService, useValue: service },
        { provide: ClaimsSubmissionService, useValue: claimsService },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap, parent: null }, paramMap: of(paramMap), parent: null },
        },
        ...(extraProviders as never[]),
      ],
    });
    const fixture = TestBed.createComponent(MohuaOverviewComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    localStorage.removeItem(XVIFC_LS_KEYS.selectedYearId);
    service = { getOverview: jasmine.createSpy('getOverview').and.returnValue(of(data)) };
    // Claim figures failing to load leaves the claim spots on "Coming soon"; the overview itself still shows.
    claimsService = {
      getStates: jasmine.createSpy('getStates').and.returnValue(throwError(() => new Error('403'))),
      getUlbEligibility: jasmine.createSpy('getUlbEligibility').and.returnValue(NEVER),
    };
  });

  const as = (role: 'MOHUA' | 'PMU' | 'DOE') => ({
    provide: AuthPermissionService,
    useValue: { isMohuaUser: () => role === 'MOHUA', isPmuUser: () => role === 'PMU', isDoeUser: () => role === 'DOE' },
  });

  it('names the Programme Management Unit for a PMU user, who shares this dashboard', () => {
    const fixture = create({ yearId: 'year-1' }, [as('PMU')]);

    expect(fixture.componentInstance.organisationName).toBe('Programme Management Unit');
  });

  it('loads the overview for the year in the route and shows it', () => {
    const fixture = create({ yearId: 'year-1' });

    expect(service.getOverview).toHaveBeenCalledOnceWith('year-1');
    expect(fixture.componentInstance.loading()).toBeFalse();
    expect(fixture.componentInstance.error()).toBeNull();
    expect(fixture.componentInstance.rows().length).toBe(1);
    expect(fixture.nativeElement.querySelector('.ov-message')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-ov-briefing')).not.toBeNull();
  });

  it('comes back with the State, stage filter, view and search as they were left', () => {
    const fixture = create({ yearId: 'year-1' });
    const places = fakePlaces();
    const again = () => {
      const next = TestBed.createComponent(MohuaOverviewComponent);
      next.detectChanges();
      return next;
    };
    const glanceOf = (from: typeof fixture) =>
      from.debugElement.query(By.directive(OverviewStatesGlanceComponent))
        .componentInstance as OverviewStatesGlanceComponent;
    fixture.destroy();

    const left = again();
    left.componentInstance.stateFilter.set('review');
    left.componentInstance.pickState('state-1');
    left.detectChanges();
    glanceOf(left).view.set('list');
    glanceOf(left).search.set('and');
    left.detectChanges();
    expect(places.leave()).toBe('Overview');
    left.destroy();

    const back = again();
    expect(back.componentInstance.stateFilter()).toBe('review');
    expect(back.componentInstance.selectedCode()).toBe('AP');
    // The stage filter brings the track view up only when it is picked, not when it is restored.
    expect(glanceOf(back).view()).toBe('list');
    expect(glanceOf(back).search()).toBe('and');

    back.componentInstance.stateFilter.set('progress');
    back.detectChanges();
    expect(glanceOf(back).view()).toBe('track');
  });

  it('falls back to the year stored by the year picker when the route has none', () => {
    localStorage.setItem(XVIFC_LS_KEYS.selectedYearId, 'stored-year');

    create({});

    expect(service.getOverview).toHaveBeenCalledOnceWith('stored-year');
    localStorage.removeItem(XVIFC_LS_KEYS.selectedYearId);
  });

  it('asks for a year instead of calling the API when there is none', () => {
    const fixture = create({});

    expect(service.getOverview).not.toHaveBeenCalled();
    expect(fixture.componentInstance.error()).toBe('Select a financial year to view the overview.');
    expect(fixture.nativeElement.querySelector('.ov-message')?.textContent).toContain('Select a financial year');
  });

  it("shows the API's message when the request fails, and Try again loads it again", () => {
    service.getOverview.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 404, error: { message: 'Year not found' } })),
    );
    const fixture = create({ yearId: 'year-1' });

    expect(fixture.componentInstance.error()).toBe('Year not found');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Year not found');

    service.getOverview.and.returnValue(of(data));
    fixture.componentInstance.load();
    fixture.detectChanges();

    expect(service.getOverview).toHaveBeenCalledTimes(2);
    expect(fixture.componentInstance.error()).toBeNull();
    expect(fixture.componentInstance.rows().length).toBe(1);
  });

  it('clears the earlier claim figures on Try again, so Recommended to DoE shows "--" until the new ones load', () => {
    const recommendedToDoe = { oms: 1, states: 1, ulbs: 34, amount: 10_056_000_000 };
    claimsService.getStates.and.returnValue(of({ states: [], overview: { recommendedToDoe } }));
    service.getOverview.and.returnValue(throwError(() => new Error('network')));
    const fixture = create({ yearId: 'year-1' });
    expect(fixture.componentInstance.claims()?.overview.recommendedToDoe).toEqual(recommendedToDoe);

    service.getOverview.and.returnValue(of(data));
    claimsService.getStates.and.returnValue(NEVER);
    fixture.componentInstance.load();
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('[data-cy="overview-recommended-to-doe"] b') as HTMLElement;
    expect(fixture.componentInstance.claims()).toBeNull();
    expect(card.textContent?.trim()).toBe('--');
  });

  it('uses a generic message for a failure that is not an HTTP error', () => {
    service.getOverview.and.returnValue(throwError(() => new Error('network')));

    const fixture = create({ yearId: 'year-1' });

    expect(fixture.componentInstance.error()).toBe('Could not load the overview. Please try again.');
  });

  describe('claim eligibility under States at a glance', () => {
    const twoStates: OverviewData = {
      ...data,
      rows: [data.rows[0], { ...data.rows[0], stateId: 'state-2', code: 'TN', name: 'Tamil Nadu', status: 'progress' }],
    };

    it('waits for the viewport, then shows the State selected in States at a glance', async () => {
      const fixture = create({ yearId: 'year-1' }, [as('MOHUA')]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.ov-eligibility-placeholder')).not.toBeNull();
      expect(claimsService.getUlbEligibility).not.toHaveBeenCalled();

      const [block] = await fixture.getDeferBlocks();
      await block.render(DeferBlockState.Complete);

      // Andhra Pradesh is the glance's default (the only State under review).
      expect(claimsService.getUlbEligibility).toHaveBeenCalledOnceWith('state-1', 'year-1', jasmine.any(Object));
    });

    it('shows it to PMU too', async () => {
      const fixture = create({ yearId: 'year-1' }, [as('PMU')]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.ov-eligibility-placeholder')).not.toBeNull();
      expect((await fixture.getDeferBlocks()).length).toBe(1);
    });

    it('has none for DoE, which has no claims pages', async () => {
      const fixture = create({ yearId: 'year-1' }, [as('DOE')]);
      fixture.detectChanges();

      expect(fixture.nativeElement.querySelector('.ov-eligibility-placeholder')).toBeNull();
      expect((await fixture.getDeferBlocks()).length).toBe(0);
    });

    it("selects the bubble of a State picked in the section's menu, and the section follows", async () => {
      service.getOverview.and.returnValue(of(twoStates));
      const fixture = create({ yearId: 'year-1' }, [as('MOHUA')]);
      fixture.detectChanges();
      const [block] = await fixture.getDeferBlocks();
      await block.render(DeferBlockState.Complete);

      const section = fixture.debugElement.query(By.directive(UlbEligibilityComponent))
        .componentInstance as UlbEligibilityComponent;
      section.stateChange.emit('state-2');
      fixture.detectChanges();
      // The section waits a moment before loading a newly selected State.
      await fixture.whenStable();

      expect(fixture.componentInstance.selectedCode()).toBe('TN');
      expect(fixture.componentInstance.eligibilityStateId()).toBe('state-2');
      expect(claimsService.getUlbEligibility.calls.mostRecent().args[0]).toBe('state-2');
    });

    it('hands the section its own States list, so the list is fetched once', async () => {
      const fixture = create({ yearId: 'year-1' }, [as('MOHUA')]);
      const states = [{ stateId: 's9', name: 'Tripura' }];
      fixture.componentInstance.claims.set({ states } as unknown as ClaimLettersStates);
      fixture.detectChanges();
      const [block] = await fixture.getDeferBlocks();
      await block.render(DeferBlockState.Complete);

      const section = fixture.debugElement.query(By.directive(UlbEligibilityComponent))
        .componentInstance as UlbEligibilityComponent;
      expect(section.hostStates()).toEqual(states);
      expect(claimsService.getStates).toHaveBeenCalledTimes(1);
    });
  });
});
