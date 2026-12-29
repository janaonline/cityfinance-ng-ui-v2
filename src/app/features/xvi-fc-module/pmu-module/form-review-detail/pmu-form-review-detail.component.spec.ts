import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Observable, of, throwError } from 'rxjs';
import { UtilityService } from '../../../../core/services/utility.service';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PmuFormReviewService } from '../pmu-form-review.service';
import { PmuDevolutionRow, PmuDevolutionRowsQuery, PmuFormReviewData } from '../pmu-review.models';
import { PmuFormReviewDetailComponent } from './pmu-form-review-detail.component';

const review = (canAct: boolean, canUndo = false): PmuFormReviewData => ({
  formId: 'form-1',
  stateId: 'state-1',
  stateName: 'Rajasthan',
  yearId: 'year-1',
  currentFormStatus: 13,
  currentFormStatusLabel: 'Under Review by PMU',
  rejectionRemarks: null,
  questions: [],
  permissions: { canView: true, canApproveForm: canAct, canRejectForm: canAct, canUndo },
  actors: [],
});

/** Renders the screen the way each route does: PMU's own route has no `viewOnly`; MoHUA's route sets it. */
describe('PmuFormReviewDetailComponent — PMU review vs MoHUA view-only', () => {
  const create = (options: { viewOnly: boolean; canAct: boolean; canUndo?: boolean }) => {
    const data: Record<string, unknown> = { form: 'SFC_STATUS', ...(options.viewOnly ? { viewOnly: true } : {}) };
    TestBed.configureTestingModule({
      imports: [PmuFormReviewDetailComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: XvifcModuleService, useValue: { yearId: () => 'year-1' } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        { provide: PmuFormReviewService, useValue: { getReview: () => of(review(options.canAct, options.canUndo)) } },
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
    const fixture = TestBed.createComponent(PmuFormReviewDetailComponent);
    fixture.detectChanges();
    return fixture;
  };

  /** The approve / reject buttons the review-acknowledgment strip renders (it renders nothing without permission). */
  const buttons = (fixture: ReturnType<typeof create>) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('app-review-acknowledgment button')).map(
      (button) => (button.textContent ?? '').trim(),
    );

  /** The Back link's text and address when the page before is not known. */
  const backLink = (fixture: ReturnType<typeof create>) => {
    const link = (fixture.nativeElement as HTMLElement).querySelector('a[data-cy="back-button"]');
    return [link?.textContent?.trim(), link?.getAttribute('href')];
  };

  const text = (fixture: ReturnType<typeof create>) => (fixture.nativeElement as HTMLElement).textContent ?? '';

  it("PMU's own route keeps the approve and reject controls, the wording and goes back to the PMU worklist", () => {
    const fixture = create({ viewOnly: false, canAct: true });

    expect(fixture.componentInstance.viewOnly).toBeFalse();
    expect(text(fixture)).toContain('then approve or reject');
    expect(buttons(fixture)).toEqual(['Return', 'Approve']);
    expect(backLink(fixture)).toEqual([
      'Back to Review State Submissions',
      jasmine.stringMatching(/^\/xvifc\/year-1\/review-state-submissions\?.*form=/),
    ]);
  });

  const undoButton = (fixture: ReturnType<typeof create>) =>
    (fixture.nativeElement as HTMLElement).querySelector('[data-cy="pmu-form-review-undo"]');

  it('shows an Undo button only when the backend says the decision can be undone', () => {
    expect(undoButton(create({ viewOnly: false, canAct: true, canUndo: false }))).toBeNull();
  });

  it('labels the Undo button for the decision being undone (status 13 in this fixture reads as an approval)', () => {
    const fixture = create({ viewOnly: false, canAct: true, canUndo: true });
    expect(undoButton(fixture)?.textContent).toContain('Undo approval');
  });

  it("never shows Undo on MoHUA's read-only route, even if the flag were set", () => {
    expect(undoButton(create({ viewOnly: true, canAct: false, canUndo: true }))).toBeNull();
  });

  it("MoHUA's route is read-only: no approve or reject controls, its own wording and links back to the state", () => {
    const fixture = create({ viewOnly: true, canAct: false });

    expect(fixture.componentInstance.viewOnly).toBeTrue();
    expect(text(fixture)).toContain("Viewing the state's submitted SFC Status form");
    expect(buttons(fixture)).toEqual([]);
    expect(backLink(fixture)).toEqual(['Back to Rajasthan', '/xvifc/year-1/review-state-submissions/state-1']);
  });
});

describe('PmuFormReviewDetailComponent — ULB-wise Allocation rows search and sorting', () => {
  let getRows: jasmine.Spy;
  const row: PmuDevolutionRow = {
    rowNumber: 1,
    censusCode: '800123',
    ulbName: 'Kekri Municipality',
    totalGrantAllocation: 1000,
    installment1Amount: 500,
    installment2Amount: 500,
    devolutionFormula: 'Population',
  };
  const result = (rows: PmuDevolutionRow[], total = rows.length) => of({ rows, page: 1, limit: 25, total });

  const create = (firstRows: PmuDevolutionRow[], firstLoad: Observable<unknown> = result(firstRows)) => {
    getRows = jasmine.createSpy('getRows').and.returnValue(firstLoad);
    TestBed.configureTestingModule({
      imports: [PmuFormReviewDetailComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: XvifcModuleService, useValue: { yearId: () => 'year-1' } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        { provide: PmuFormReviewService, useValue: { getReview: () => of(review(true)), getRows } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: {
              data: { form: 'DEVOLUTION_FORMULA' },
              paramMap: convertToParamMap({ stateId: 'state-1', installment: '1' }),
              queryParams: {},
            },
            paramMap: of(convertToParamMap({ stateId: 'state-1', installment: '1' })),
            parent: null,
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(PmuFormReviewDetailComponent);
    fixture.detectChanges();
    return fixture;
  };

  const lastQuery = () => getRows.calls.mostRecent().args[4] as PmuDevolutionRowsQuery;
  const host = (fixture: ReturnType<typeof create>): HTMLElement => fixture.nativeElement;

  it('searches and sorts on the server, and reset goes back to the original order', () => {
    const fixture = create([row]);
    fixture.componentInstance.onFiltersChanged({ search: 'kekri', filters: {} });
    expect(lastQuery()).toEqual(jasmine.objectContaining({ page: 1, search: 'kekri' }));

    fixture.componentInstance.onSortChange({ active: 'totalGrantAllocation', direction: 'desc' });
    expect(lastQuery()).toEqual(
      jasmine.objectContaining({ search: 'kekri', sortBy: 'totalGrantAllocation', sortDir: 'desc' }),
    );

    fixture.componentInstance.onFiltersReset();
    expect(lastQuery()).toEqual(jasmine.objectContaining({ search: undefined, sortBy: undefined, sortDir: undefined }));
  });

  it('keeps the search bar and table when a search matches nothing', () => {
    const fixture = create([row]);
    getRows.and.returnValue(result([]));
    fixture.componentInstance.onFiltersChanged({ search: 'zzz', filters: {} });
    fixture.detectChanges();

    expect(host(fixture).querySelector('app-pmu-rows-filter-bar')).not.toBeNull();
    expect(host(fixture).querySelector('[data-cy="pmu-df-no-match"]')?.textContent).toContain(
      'No rows match your search.',
    );
    expect(host(fixture).textContent).not.toContain('No ULB-wise allocation rows found');
  });

  it('shows a failed search as an error with a retry, not the old rows', () => {
    const fixture = create([row]);
    getRows.and.returnValue(throwError(() => new Error('boom')));
    fixture.componentInstance.onFiltersChanged({ search: 'zzz', filters: {} });
    fixture.detectChanges();

    expect(host(fixture).querySelector('[data-cy="pmu-df-rows-error"]')?.textContent).toContain('Unable to load rows.');
    expect(host(fixture).textContent).not.toContain('Kekri Municipality');

    getRows.and.returnValue(result([row]));
    (host(fixture).querySelector('[data-cy="pmu-df-rows-error"] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(lastQuery()).toEqual(jasmine.objectContaining({ search: 'zzz' }));
    expect(host(fixture).querySelector('[data-cy="pmu-df-rows-error"]')).toBeNull();
    expect(host(fixture).textContent).toContain('Kekri Municipality');
  });

  it('"Try again" after a failed search asks for page 1 of the search, not the page shown before it', () => {
    const fixture = create([row], result([row], 100));
    getRows.and.returnValue(of({ rows: [row], page: 3, limit: 25, total: 100 }));
    fixture.componentInstance.goToPage(3);
    expect(fixture.componentInstance.page()).toBe(3);

    getRows.and.returnValue(throwError(() => new Error('boom')));
    fixture.componentInstance.onFiltersChanged({ search: 'kekri', filters: {} });
    getRows.and.returnValue(result([row]));
    fixture.componentInstance.retryRows();
    fixture.detectChanges();

    expect(lastQuery()).toEqual(jasmine.objectContaining({ page: 1, search: 'kekri' }));
    expect(host(fixture).querySelector('[data-cy="pmu-df-no-match"]')).toBeNull();
    expect(host(fixture).textContent).toContain('Kekri Municipality');
  });

  it('says a failed first load failed, not that the submission has no rows', () => {
    const fixture = create(
      [],
      throwError(() => new Error('boom')),
    );

    expect(host(fixture).querySelector('[data-cy="pmu-df-rows-error"]')?.textContent).toContain(
      'Unable to load the ULB-wise allocation rows.',
    );
    expect(host(fixture).textContent).not.toContain('No ULB-wise allocation rows found');

    getRows.and.returnValue(result([row]));
    (host(fixture).querySelector('[data-cy="pmu-df-rows-error"] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(host(fixture).textContent).toContain('Kekri Municipality');
  });

  it('says the submission has no rows, with no search bar, when there are none at all', () => {
    const fixture = create([]);
    expect(host(fixture).textContent).toContain('No ULB-wise allocation rows found for this submission.');
    expect(host(fixture).querySelector('app-pmu-rows-filter-bar')).toBeNull();
  });

  it('sorts every column but the formula, and shows the "Showing" line', () => {
    const fixture = create([row]);
    const keys = Array.from(host(fixture).querySelectorAll('th[mat-sort-header]')).map((th) =>
      th.getAttribute('mat-sort-header'),
    );
    expect(keys).toEqual([
      'rowNumber',
      'censusCode',
      'ulbName',
      'installment1Amount',
      'installment2Amount',
      'totalGrantAllocation',
    ]);
    expect(host(fixture).textContent).toContain('Showing 1–1 of 1 rows');
  });
});
