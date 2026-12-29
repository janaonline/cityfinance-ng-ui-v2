import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { UtilityService } from '../../../../core/services/utility.service';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { PmuFormReviewData, PmuRow, PmuRowsQuery } from '../pmu-review.models';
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
      expect(fixture.componentInstance.colSpan()).toBe(3 + 5); // ULB name + census code + status, plus the 5 elected-body columns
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
      expect(fixture.componentInstance.colSpan()).toBe(3 + 5);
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

describe('PmuRowReviewDetailComponent — row search, filters and sorting', () => {
  let getRows: jasmine.Spy;

  const createFor = (form: 'ELECTED_BODY' | 'FC_UNSPENT', extra: Partial<PmuFormReviewData> = {}) => {
    getRows = jasmine.createSpy('getRows').and.returnValue(of({ rows: rows(true), page: 1, limit: 25, total: 1 }));
    TestBed.configureTestingModule({
      imports: [PmuRowReviewDetailComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: XvifcModuleService, useValue: { yearId: () => 'year-1' } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        { provide: PmuRowReviewService, useValue: { getReview: () => of(review(true, extra)), getRows } },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { form }, paramMap: convertToParamMap({ stateId: 'state-1' }), queryParams: {} },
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

  const lastQuery = () => getRows.calls.mostRecent().args[3] as PmuRowsQuery;

  it('offers FC Unspent an Eligibility filter and sends eligibility=false for Not Eligible', () => {
    const fixture = createFor('FC_UNSPENT');
    expect(fixture.componentInstance.rowFilters().map((f) => f.label)).toEqual(['Eligibility', 'Review Status']);

    fixture.componentInstance.onFiltersChanged({ search: '', filters: { eligibility: 'false' } });

    expect(lastQuery()).toEqual(
      jasmine.objectContaining({ page: 1, eligibility: false, electedBodyStatus: undefined }),
    );
  });

  it('offers Elected Body the statuses the review sends, and filters on the one picked', () => {
    const statuses = ['Constituted', 'Not Constituted', '6th Schedule'];
    const fixture = createFor('ELECTED_BODY', { electedBodyStatusOptions: statuses });
    const [filter] = fixture.componentInstance.rowFilters();
    expect(filter.label).toBe('Elected Body Status');
    expect(filter.options.map((o) => o.value)).toEqual(statuses);

    fixture.componentInstance.onFiltersChanged({ search: 'kek', filters: { electedBodyStatus: 'Not Constituted' } });

    expect(lastQuery()).toEqual(
      jasmine.objectContaining({
        page: 1,
        search: 'kek',
        electedBodyStatus: 'Not Constituted',
        eligibility: undefined,
      }),
    );
  });

  it('sorts on the server by the clicked column; reset drops the filters and the sort', () => {
    const fixture = createFor('ELECTED_BODY');
    fixture.componentInstance.onSortChange({ active: 'dateOfExpiry', direction: 'desc' });
    expect(lastQuery()).toEqual(jasmine.objectContaining({ page: 1, sortBy: 'dateOfExpiry', sortDir: 'desc' }));

    fixture.componentInstance.onFiltersChanged({ search: 'x', filters: { electedBodyStatus: 'Constituted' } });
    fixture.componentInstance.onFiltersReset();

    expect(fixture.componentInstance.sort()).toBeNull();
    expect(lastQuery()).toEqual(
      jasmine.objectContaining({
        search: undefined,
        electedBodyStatus: undefined,
        sortBy: undefined,
        sortDir: undefined,
      }),
    );
  });

  it('makes every Elected Body column sortable except Elected Body Term and Remarks', () => {
    const host: HTMLElement = createFor('ELECTED_BODY').nativeElement;
    const label = (th: Element) => (th.textContent ?? '').replace(/\s+/g, ' ').trim();
    const sortable = Array.from(host.querySelectorAll('th[mat-sort-header]')).map(label);
    const plain = Array.from(host.querySelectorAll('th:not([mat-sort-header])')).map(label);

    expect(sortable).toEqual([
      'ULB Name',
      'Census Code',
      'Elected Body Status',
      'Date on which the elected body is in place',
      'Date of Expiry',
      'Status',
    ]);
    expect(plain).toEqual(['Elected Body Term', 'Remarks']);
  });

  it('makes the FC Unspent amounts and Eligibility sortable', () => {
    const host: HTMLElement = createFor('FC_UNSPENT').nativeElement;
    const keys = Array.from(host.querySelectorAll('th[mat-sort-header]')).map((th) =>
      th.getAttribute('mat-sort-header'),
    );
    expect(keys).toEqual([
      'ulbName',
      'censusCode',
      'unspentAmount',
      'previousFcUnspentBalance',
      'eligibility',
      'rowStatus',
    ]);
  });

  it('shows the filter bar and the "Showing" line', () => {
    const host: HTMLElement = createFor('ELECTED_BODY').nativeElement;
    expect(host.querySelector('app-pmu-rows-filter-bar')).not.toBeNull();
    expect(host.textContent).toContain('Showing 1–1 of 1 rows');
  });
});

describe('PmuRowReviewDetailComponent — Elected Body term expiry', () => {
  const expiry = {
    today: '2026-12-22',
    cutoff: '2026-12-29',
    defaultCutoff: '2026-12-29',
    flagWithin: '1w',
    filterWindows: ['1w', '1m'],
    blocksEnded: true,
    flaggedCount: 3,
    flaggedPendingCount: 2,
  };
  let getRows: jasmine.Spy;
  let returnRows: jasmine.Spy;
  let approveRows: jasmine.Spy;
  let approveForm: jasmine.Spy;
  let dialogResult: string | undefined;

  const createFor = (form: 'ELECTED_BODY' | 'FC_UNSPENT', extra: Partial<PmuFormReviewData> = {}) => {
    const flaggedRow: PmuRow = {
      ...rows(true)[0],
      dateOfExpiry: '2026-12-26',
      expiry: { state: 'FLAGGED', expiresOn: '2026-12-26', daysLeft: 4 },
    };
    getRows = jasmine
      .createSpy('getRows')
      .and.returnValue(
        of({ rows: [flaggedRow], page: 1, limit: 25, total: 1, expiry: form === 'ELECTED_BODY' ? expiry : null }),
      );
    returnRows = jasmine
      .createSpy('returnRows')
      .and.returnValue(
        of({ updatedRowCount: 2, currentFormStatus: 13, currentFormStatusLabel: 'Under Review by PMU' }),
      );
    approveRows = jasmine
      .createSpy('approveRows')
      .and.returnValue(of({ updatedRowCount: 8, currentFormStatus: 14, currentFormStatusLabel: 'Returned by PMU' }));
    approveForm = jasmine.createSpy('approveForm').and.returnValue(of({}));
    dialogResult = 'Elected body term ends before 29 Dec 2026. Update with the latest election details.';
    TestBed.configureTestingModule({
      imports: [PmuRowReviewDetailComponent, HttpClientTestingModule],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: XvifcModuleService, useValue: { yearId: () => 'year-1' } },
        { provide: UtilityService, useValue: { triggerSnackbar: () => undefined } },
        {
          provide: PmuRowReviewService,
          useValue: { getReview: () => of(review(true, extra)), getRows, returnRows, approveRows, approveForm },
        },
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { data: { form }, paramMap: convertToParamMap({ stateId: 'state-1' }), queryParams: {} },
            paramMap: of(convertToParamMap({ stateId: 'state-1' })),
            parent: null,
          },
        },
      ],
    });
    TestBed.overrideProvider(MatDialog, { useValue: { open: () => ({ afterClosed: () => of(dialogResult) }) } });
    const fixture = TestBed.createComponent(PmuRowReviewDetailComponent);
    fixture.detectChanges();
    return fixture;
  };

  const el = (fixture: ComponentFixture<PmuRowReviewDetailComponent>) => fixture.nativeElement as HTMLElement;
  const lastQuery = () => getRows.calls.mostRecent().args[3] as PmuRowsQuery;

  it('shows the cutoff line, the chip on the date, and "Return 2 rows" for the pending flagged rows', () => {
    const fixture = createFor('ELECTED_BODY');
    expect(el(fixture).querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain(
      '3 rows have a term ending before 29 Dec 2026 (1 week from today).',
    );
    expect(el(fixture).querySelector('[data-cy="term-expiry-chip"]')?.textContent?.trim()).toBe('Ends in 4 days');
    expect(el(fixture).querySelector('[data-cy="pmu-return-flagged"]')?.textContent?.trim()).toBe('Return 2 rows');
  });

  it('sends the picked cutoff and "only these" for Elected Body, never for FC Unspent', () => {
    const fixture = createFor('ELECTED_BODY');
    fixture.componentInstance.onCutoffChange('2027-01-22');
    fixture.componentInstance.onFlaggedOnlyChange(true);
    expect(lastQuery()).toEqual(jasmine.objectContaining({ page: 1, expiryBefore: '2027-01-22', flaggedOnly: true }));

    TestBed.resetTestingModule();
    const unspent = createFor('FC_UNSPENT');
    unspent.componentInstance.onCutoffChange('2027-01-22');
    expect(lastQuery().expiryBefore).toBeUndefined();
    expect(lastQuery().flaggedOnly).toBeUndefined();
    expect(el(unspent).querySelector('[data-cy="term-expiry-cutoff"]')).toBeNull();
  });

  it('returns only the flagged pending rows at the cutoff in use, with the remark from the dialog', () => {
    const fixture = createFor('ELECTED_BODY');
    (el(fixture).querySelector('[data-cy="pmu-return-flagged"]') as HTMLButtonElement).click();
    expect(returnRows).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ value: 'ELECTED_BODY' }),
      'state-1',
      'year-1',
      { expiryBefore: '2026-12-29' },
      'Elected body term ends before 29 Dec 2026. Update with the latest election details.',
    );
  });

  it('holds "Return N rows" while the rows for a new cutoff load, and after that load fails, with a retry', () => {
    const fixture = createFor('ELECTED_BODY');
    const button = () => el(fixture).querySelector('[data-cy="pmu-return-flagged"]') as HTMLButtonElement;
    const pending = new Subject<never>();
    getRows.and.returnValue(pending);

    fixture.componentInstance.onCutoffChange('2027-01-22');
    fixture.detectChanges();
    expect(button().disabled).toBeTrue();
    fixture.componentInstance.onReturnFlagged();
    expect(returnRows).not.toHaveBeenCalled();

    pending.error(new Error('boom'));
    fixture.detectChanges();
    expect(button().disabled).toBeTrue();
    expect(el(fixture).querySelector('[data-cy="pmu-rows-error"]')?.textContent).toContain('Unable to load rows.');
    expect(el(fixture).querySelector('[data-cy="term-expiry-chip"]')).toBeNull();

    getRows.and.returnValue(of({ rows: [], page: 1, limit: 25, total: 0, expiry }));
    (el(fixture).querySelector('[data-cy="pmu-rows-error"] button') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(lastQuery()).toEqual(jasmine.objectContaining({ expiryBefore: '2027-01-22' }));
    expect(el(fixture).querySelector('[data-cy="pmu-rows-error"]')).toBeNull();
    expect(button().disabled).toBeFalse();
  });

  it('"Try again" asks for the page that failed, not the page shown before it', () => {
    const fixture = createFor('ELECTED_BODY');
    const flagged = fixture.componentInstance.rows();
    getRows.and.returnValue(of({ rows: flagged, page: 1, limit: 25, total: 100, expiry }));
    fixture.componentInstance.retryRows();
    getRows.and.returnValue(of({ rows: flagged, page: 3, limit: 25, total: 100, expiry }));
    fixture.componentInstance.goToPage(3);
    expect(fixture.componentInstance.page()).toBe(3);

    getRows.and.returnValue(throwError(() => new Error('boom')));
    fixture.componentInstance.onCutoffChange('2027-01-22');
    getRows.and.returnValue(of({ rows: flagged, page: 1, limit: 25, total: 1, expiry }));
    fixture.componentInstance.retryRows();

    expect(lastQuery()).toEqual(jasmine.objectContaining({ page: 1, expiryBefore: '2027-01-22' }));
    expect(fixture.componentInstance.page()).toBe(1);
  });

  it('does nothing when the dialog is cancelled', () => {
    const fixture = createFor('ELECTED_BODY');
    dialogResult = undefined;
    fixture.componentInstance.onReturnFlagged();
    expect(returnRows).not.toHaveBeenCalled();
  });

  it('with rows returned and rows pending, approve becomes "Approve the other N rows" and approves only those', () => {
    const fixture = createFor('ELECTED_BODY', {
      rowSummary: { total: 10, active: 0, updatePending: 8, rejected: 2, needsUpdate: 0 },
    });
    expect(fixture.componentInstance.approveLabel()).toBe('Approve the other 8 rows');

    fixture.componentInstance.onApprove();
    expect(approveRows).toHaveBeenCalledOnceWith(
      jasmine.objectContaining({ value: 'ELECTED_BODY' }),
      'state-1',
      'year-1',
    );
    expect(approveForm).not.toHaveBeenCalled();
  });

  it('keeps the whole-form approve when nothing is returned', () => {
    const fixture = createFor('ELECTED_BODY');
    expect(fixture.componentInstance.approveLabel()).toBe('Approve Form');
    fixture.componentInstance.onApprove();
    expect(approveForm).toHaveBeenCalled();
    expect(approveRows).not.toHaveBeenCalled();
  });
});
