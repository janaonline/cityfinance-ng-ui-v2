import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import { fakePlaces } from '../../shared/back-navigation/back-navigation.testing';
import { FormStatusHistoryService } from '../../shared/status-history/form-status-history.service';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PMU_FORM_OPTIONS } from '../pmu-review.config';
import { PmuWorklistService } from '../pmu-worklist.service';
import { ReviewStateSubmissionsComponent } from './review-state-submissions.component';

describe('ReviewStateSubmissionsComponent (PMU): coming back from a review', () => {
  let worklist: { getWorklist: jasmine.Spy };
  let places: ReturnType<typeof fakePlaces>;
  const gtc = PMU_FORM_OPTIONS.find((o) => o.value === 'GTC')!;

  const create = (): ComponentFixture<ReviewStateSubmissionsComponent> => {
    const fixture = TestBed.createComponent(ReviewStateSubmissionsComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    worklist = {
      getWorklist: jasmine
        .createSpy('getWorklist')
        .and.callFake((_path: string, _year: string, query: { page: number; limit: number }) =>
          of({ rows: [], summary: null, page: query.page, limit: query.limit, total: 60 }),
        ),
    };
    TestBed.configureTestingModule({
      imports: [ReviewStateSubmissionsComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: PmuWorklistService, useValue: worklist },
        { provide: StateService, useValue: { getStates: () => of({ data: [{ _id: 's1', name: 'Kerala' }] }) } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        { provide: XvifcModuleService, useValue: { yearId: () => 'y1' } },
        { provide: FormStatusHistoryService, useValue: {} },
        // What the browser's Back returns to: the list's address never had the filters.
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      ],
    });
    places = fakePlaces();
  });

  it('loads the page, size and sort it was left on, with its filters, once', () => {
    const left = create();
    left.componentInstance.filterForm.patchValue({ form: 'GTC', status: 7 });
    left.detectChanges();
    left.componentInstance.onWorklistSortChange({ active: 'stateName', direction: 'asc' });
    left.componentInstance.onWorklistPageChange({ pageIndex: 2, pageSize: 10, length: 60 });
    expect(places.leave()).toBe('Review State Submissions');
    left.destroy();
    worklist.getWorklist.calls.reset();

    const page = create().componentInstance;
    expect(worklist.getWorklist).toHaveBeenCalledOnceWith(
      gtc.basePath,
      'y1',
      jasmine.objectContaining({ status: 7, sortBy: 'stateName', sortDir: 'asc', page: 3, limit: 10 }),
    );
    // The table's header arrow follows the restored sort.
    expect(page.defaultSort).toEqual({ active: 'stateName', direction: 'asc' });
  });

  it('shows the page the API answers with when the saved one no longer exists', () => {
    const left = create();
    left.componentInstance.onWorklistPageChange({ pageIndex: 1, pageSize: 20, length: 21 });
    places.leave();
    left.destroy();
    worklist.getWorklist.and.returnValue(of({ rows: [], summary: null, page: 1, limit: 20, total: 20 }));

    const page = create().componentInstance.serverPage();
    expect([page.pageIndex, page.total]).toEqual([0, 20]);
  });

  it('goes to page 1 when a filter changes after coming back', () => {
    const left = create();
    left.componentInstance.onWorklistPageChange({ pageIndex: 1, pageSize: 20, length: 60 });
    places.leave();
    left.destroy();

    const fixture = create();
    expect(worklist.getWorklist.calls.mostRecent().args[2].page).toBe(2);
    fixture.componentInstance.filterForm.patchValue({ form: 'GTC' });
    fixture.detectChanges();
    expect(worklist.getWorklist.calls.mostRecent().args[2].page).toBe(1);
  });

  it('comes back to the State it was narrowed to', () => {
    const left = create();
    left.componentInstance.filterForm.patchValue({ state: 'Kerala' });
    left.detectChanges();
    places.leave();
    left.destroy();

    create();
    expect(worklist.getWorklist.calls.mostRecent().args[2]).toEqual(
      jasmine.objectContaining({ stateId: 's1', page: 1 }),
    );
  });
});
