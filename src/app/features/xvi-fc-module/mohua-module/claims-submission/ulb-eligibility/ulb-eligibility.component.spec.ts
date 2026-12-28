import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Navigation, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { ClaimLettersStates, UlbEligibility, UlbEligibilityRow } from '../claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission.service';
import { UlbEligibilityComponent } from './ulb-eligibility.component';

const row = (overrides: Partial<UlbEligibilityRow>): UlbEligibilityRow => ({
  slNo: 1,
  ulbId: 'u1',
  name: 'Agra',
  censusCode: '802001',
  sbCode: null,
  tied: 1_000_000,
  untied: 1_000_000,
  cells: ['Yes', 'Elected'],
  eligible: true,
  failedConditions: [],
  exemptionStatuses: [],
  batch: null,
  ...overrides,
});

const page = (overrides: Partial<UlbEligibility> = {}): UlbEligibility => ({
  asOn: '2026-11-23T05:12:00.000Z',
  stateName: 'Uttar Pradesh',
  designYearLabel: '2026-27',
  installment: 1,
  stateGate: { passed: true, failedConditions: [] },
  noneStarted: false,
  columns: [
    { key: 'AUDITED', label: 'Audited accounts', header: 'Audited', kind: 'yesNo' },
    { key: 'ELECTED_BODY', label: 'Elected body', header: 'Elected body', kind: 'value' },
  ],
  conditions: [
    { key: 'AUDITED', label: 'Audited accounts' },
    { key: 'NO_ALLOCATION', label: 'No ULB-wise allocation' },
  ],
  counts: {
    total: 3,
    eligible: 1,
    ineligible: 2,
    buckets: { eligible: 1, exemption: 0, ineligible: 2 },
    exemptionStatuses: [],
    inLetter: 2,
    notInLetter: 1,
    eligibleNotInLetter: 0,
    batches: [
      { batchNumber: 1, count: 1 },
      { batchNumber: 3, count: 1 },
    ],
    letterStatuses: [
      { status: 2, count: 1 },
      { status: 15, count: 1 },
    ],
  },
  totals: { tied: 2_500_000, untied: 2_500_000 },
  items: [
    row({
      batch: { claimLetterId: 'c1', batchNumber: 1, status: 15, statusLabel: 'Under Review by SO', linkable: true },
    }),
    row({
      slNo: 2,
      ulbId: 'u2',
      name: 'Etah',
      cells: ['In Progress', 'Elected'],
      eligible: false,
      failedConditions: ['AUDITED'],
      batch: { claimLetterId: 'c3', batchNumber: 3, status: 2, statusLabel: 'Draft', linkable: false },
    }),
    row({
      slNo: 3,
      ulbId: 'u3',
      name: 'Hapur',
      // No census code: the Code column shows the SB code.
      censusCode: null,
      sbCode: 'SB20',
      tied: null,
      untied: null,
      eligible: false,
      failedConditions: ['NO_ALLOCATION'],
    }),
  ],
  pagination: { page: 1, limit: 10, total: 3, totalPages: 1 },
  ...overrides,
});

describe('UlbEligibilityComponent', () => {
  let fixture: ComponentFixture<UlbEligibilityComponent>;
  let service: jasmine.SpyObj<ClaimsSubmissionService>;
  let query$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let params$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  /** Mutable, so a test can move it to a new State the way the router does. */
  let routeSnapshot: { paramMap: ReturnType<typeof convertToParamMap>; queryParamMap: unknown; parent: null };
  let navigate: jasmine.Spy;

  const create = (): HTMLElement => {
    fixture = TestBed.createComponent(UlbEligibilityComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  };
  const text = (el: Element | null | undefined) => el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const lastQuery = () => service.getUlbEligibility.calls.mostRecent().args[2];

  beforeEach(async () => {
    service = jasmine.createSpyObj<ClaimsSubmissionService>('ClaimsSubmissionService', [
      'getUlbEligibility',
      'getStates',
    ]);
    service.getUlbEligibility.and.returnValue(of(page()));
    service.getStates.and.returnValue(
      of({ states: [{ stateId: 's1', name: 'Uttar Pradesh' }] } as unknown as ClaimLettersStates),
    );
    query$ = new BehaviorSubject(convertToParamMap({}));
    params$ = new BehaviorSubject(convertToParamMap({ stateId: 's1' }));
    routeSnapshot = {
      paramMap: convertToParamMap({ stateId: 's1', yearId: 'y1' }),
      queryParamMap: convertToParamMap({}),
      parent: null,
    };
    await TestBed.configureTestingModule({
      imports: [UlbEligibilityComponent],
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: ClaimsSubmissionService, useValue: service },
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: params$,
            queryParamMap: query$,
            snapshot: routeSnapshot,
            parent: null,
          },
        },
      ],
    }).compileComponents();
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
  });

  it('loads the State for the URL year, 10 rows a page', () => {
    create();
    expect(service.getUlbEligibility).toHaveBeenCalledWith(
      's1',
      'y1',
      jasmine.objectContaining({ page: 1, limit: 10 }),
    );
    expect(lastQuery().refresh).toBeFalse();
  });

  it("shows the letter's condition columns, amounts, eligibility and batch", () => {
    const host = create();
    expect(text(host.querySelector('h1'))).toContain('Claim Eligibility');
    expect(text(host.querySelector('.cs-year'))).toBe('2026-27 · 1st installment');
    const headers = Array.from(host.querySelectorAll('thead th')).map(text);
    expect(headers).toEqual([
      'S.No',
      'ULB',
      'Code',
      'Eligibility',
      'Batch',
      'Audited',
      'Elected body',
      'Tied grant',
      'Untied grant',
    ]);

    const rows = host.querySelectorAll('tbody tr');
    expect(text(rows[0])).toContain('Agra');
    expect(text(rows[0])).toContain('₹ 10 Lakh');
    expect(rows[0].querySelector('.ue-batch-cell a')?.textContent).toContain('Batch 1');
    // The letter's status is an icon; its label is the tooltip and the accessible name.
    expect(rows[0].querySelector('.ue-status')?.getAttribute('aria-label')).toBe('Under Review by MoHUA');
    expect(rows[0].querySelector('.ue-status--review')).not.toBeNull();

    // A draft is plain text, and a ULB in a letter that is now ineligible is flagged.
    expect(rows[1].querySelector('.ue-batch-cell a')).toBeNull();
    expect(text(rows[1].querySelector('.ue-batch-cell'))).toContain('Batch 3');
    expect(rows[1].querySelector('.ue-status')?.getAttribute('aria-label')).toBe('Draft');
    expect(rows[1].querySelector('.ue-warn')).not.toBeNull();
    expect(rows[1].querySelector('.ue-cell--failed')?.textContent).toContain('In Progress');

    expect(text(rows[0].querySelector('.ue-code'))).toBe('802001');
    expect(text(rows[2].querySelector('.ue-code'))).toBe('SB20');
    expect(text(rows[2])).toContain('No ULB-wise allocation');
    expect(text(host.querySelector('tfoot'))).toContain('Total (3 ULBs)');
  });

  it("links the ULB to its forms page and hands it this page's URL for its breadcrumb", () => {
    const host = create();
    const link = host.querySelector('.ue-name a') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toContain('review-state-submissions/s1/ulb/u1');
    expect(link.getAttribute('href')).not.toContain('claimLetter');

    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    link.click();
    expect(navigateByUrl.calls.mostRecent().args[1]).toEqual(
      jasmine.objectContaining({ state: { ulbEligibilityUrl: jasmine.any(String) } }),
    );
  });

  it("hands the claim letter page this page's URL from the Batch link too", () => {
    const host = create();
    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    (host.querySelector('.ue-batch-cell a') as HTMLAnchorElement).click();
    expect(navigateByUrl.calls.mostRecent().args[1]).toEqual(
      jasmine.objectContaining({ state: { ulbEligibilityUrl: jasmine.any(String) } }),
    );
  });

  it('shows the 14th FC unspent amount in the page units, like Tied and Untied', () => {
    service.getUlbEligibility.and.returnValue(
      of(
        page({
          columns: [{ key: 'FC_UNSPENT_STATE', label: '14th FC unspent', header: '14th FC unspent', kind: 'amount' }],
          items: [
            row({ cells: [''], amounts: [1_212_000] }),
            row({ slNo: 2, ulbId: 'u2', name: 'Etah', cells: ['Exempted'], amounts: [500_000] }),
            row({ slNo: 3, ulbId: 'u3', name: 'Hapur', cells: [''], amounts: [0] }),
          ],
        }),
      ),
    );
    const host = create();
    const cells = Array.from(host.querySelectorAll('tbody td.ue-cond')).map(text);
    expect(cells).toEqual(['₹ 12.12 Lakh', '₹ 5 Lakh (Exempted)', 'Nil']);
  });

  it('tints an Elected Body term ending soon, keeps an ended one red, and gives the date on hover', () => {
    service.getUlbEligibility.and.returnValue(
      of(
        page({
          items: [
            row({
              cells: ['Yes', 'Constituted'],
              flags: [null, 'FLAGGED'],
              details: [null, 'Elected body term ends in 4 days (26 Dec 2026)'],
            }),
            row({
              slNo: 2,
              ulbId: 'u2',
              name: 'Etah',
              cells: ['Yes', 'Expired'],
              eligible: false,
              failedConditions: ['ELECTED_BODY'],
              flags: [null, 'ENDED'],
              details: [null, 'Elected body term ended on 20 Dec 2026'],
            }),
          ],
        }),
      ),
    );
    const host = create();
    const [soon, ended] = Array.from(host.querySelectorAll('tbody tr')).map((r) => r.querySelectorAll('td.ue-cond')[1]);
    expect(soon.classList).toContain('ue-cell--term-soon');
    expect(soon.classList).not.toContain('ue-cell--failed');
    expect(text(soon)).toContain('Elected body term ends in 4 days (26 Dec 2026)');
    expect(ended.classList).toContain('ue-cell--failed');
    expect(ended.classList).not.toContain('ue-cell--term-soon');
    expect(
      fixture.componentInstance.cellTooltip(row({ details: [null, 'Elected body term ended on 20 Dec 2026'] }), 1),
    ).toBe('Elected body term ended on 20 Dec 2026');
    expect(fixture.componentInstance.cellTooltip(row({}), 1)).toBe('');
  });

  it('picks a filter from its menu, shows it on the pill and goes back to page 1', () => {
    const host = create();
    const batchPill = Array.from(host.querySelectorAll<HTMLButtonElement>('.ue-pill')).find((b) =>
      text(b).startsWith('Batch:'),
    )!;
    expect(text(batchPill)).toBe('Batch: All');
    batchPill.click();
    fixture.detectChanges();

    const option = Array.from(document.querySelectorAll<HTMLButtonElement>('.mat-mdc-menu-item')).find((b) =>
      text(b).startsWith('Batch 3'),
    )!;
    option.click();
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { batch: '3', page: null } }));

    query$.next(convertToParamMap({ batch: '3' }));
    fixture.detectChanges();
    expect(text(batchPill)).toBe('Batch: Batch 3');
    expect(batchPill.classList).toContain('ue-pill--on');
  });

  it("goes Back to the State's letters when the page was opened directly", () => {
    const host = create();
    const back = spyOn(TestBed.inject(Location), 'back');
    const link = host.querySelector('a.cs-back') as HTMLAnchorElement;
    expect(link.getAttribute('href')).toContain('claims-submission/s1');
    spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    link.click();
    expect(back).not.toHaveBeenCalled();
  });

  it('goes Back in history when the user came from another page of the app', () => {
    spyOn(TestBed.inject(Router), 'getCurrentNavigation').and.returnValue({
      previousNavigation: {},
    } as unknown as Navigation);
    const host = create();
    const back = spyOn(TestBed.inject(Location), 'back');
    const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    expect(host.querySelector('a.cs-back')).toBeNull();
    (host.querySelector('button.cs-back') as HTMLButtonElement).click();
    expect(back).toHaveBeenCalled();
    expect(navigateByUrl).not.toHaveBeenCalled();
  });

  it('sends a filter change to the URL and goes back to page 1', () => {
    create();
    fixture.componentInstance.setFilter('batch', '3');
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({ queryParams: { batch: '3', page: null }, queryParamsHandling: 'merge' }),
    );
  });

  it('requests again with the filters in the URL', () => {
    create();
    query$.next(convertToParamMap({ batch: 'NONE', eligibility: 'INELIGIBLE', page: '2' }));
    expect(lastQuery()).toEqual(jasmine.objectContaining({ batch: 'NONE', eligibility: 'INELIGIBLE', page: 2 }));
  });

  it('has no Letter status filter, and ignores one in an old link', () => {
    const host = create();
    query$.next(convertToParamMap({ letterStatus: '2' }));
    fixture.detectChanges();
    expect(lastQuery().letterStatus).toBeUndefined();
    expect(Array.from(host.querySelectorAll('.ue-pill')).some((b) => text(b).startsWith('Letter status'))).toBeFalse();
    expect(host.querySelector('.ue-reset')).toBeNull();
  });

  it('names the Failed condition pill alone until a condition is picked', () => {
    const host = create();
    const pill = () =>
      Array.from(host.querySelectorAll('.ue-pill')).find((b) => text(b).startsWith('Failed condition'))!;
    expect(text(pill())).toBe('Failed condition');

    query$.next(convertToParamMap({ condition: 'AUDITED' }));
    fixture.detectChanges();
    expect(text(pill())).toBe('Failed condition: Audited accounts');
  });

  describe('exemption bucket', () => {
    const pill = (host: HTMLElement) =>
      Array.from(host.querySelectorAll('.ue-pill')).find((b) => text(b).startsWith('Exemption status:'));

    it('splits the toggle into four buckets that add up to All', () => {
      service.getUlbEligibility.and.returnValue(
        of(page({ counts: { ...page().counts, buckets: { eligible: 1, exemption: 1, ineligible: 1 } } })),
      );
      const toggles = Array.from(create().querySelectorAll('mat-button-toggle')).map(text);
      expect(toggles).toEqual(['All 3', 'Eligible 1', 'Exemption 1', 'Ineligible 1']);
    });

    it('shows the Exemption status filter only in the Exemption tab, read from the URL', () => {
      const host = create();
      expect(pill(host)).toBeUndefined();

      query$.next(convertToParamMap({ eligibility: 'EXEMPTION', exemptionStatus: '6' }));
      fixture.detectChanges();
      expect(text(pill(host))).toBe('Exemption status: Returned');
      expect(lastQuery()).toEqual(jasmine.objectContaining({ eligibility: 'EXEMPTION', exemptionStatus: 6 }));

      // Outside the Exemption tab the status is ignored.
      query$.next(convertToParamMap({ eligibility: 'ELIGIBLE', exemptionStatus: '6' }));
      expect(lastQuery().exemptionStatus).toBeUndefined();
    });

    it('drops the exemption status when another bucket is picked', () => {
      create();
      fixture.componentInstance.setFilter('eligibility', 'ELIGIBLE');
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { eligibility: 'ELIGIBLE', exemptionStatus: null, page: null } }),
      );
    });

    it("notes a ULB's exemption requests under its eligibility", () => {
      service.getUlbEligibility.and.returnValue(
        of(page({ items: [row({ eligible: false, exemptionStatuses: [6, 7] })] })),
      );
      expect(text(create().querySelector('tbody tr'))).toContain('Exemption approved, returned');
    });

    it('shows "Exemption under review" while MoHUA has a request, "Exempted" once approved', () => {
      service.getUlbEligibility.and.returnValue(
        of(
          page({
            items: [
              row({ exemptionStatuses: [5] }),
              row({ slNo: 2, ulbId: 'u2', exemptionStatuses: [7] }),
              row({ slNo: 3, ulbId: 'u3', exemptionStatuses: [5, 7] }),
              row({ slNo: 4, ulbId: 'u4' }),
              row({ slNo: 5, ulbId: 'u5', eligible: false, exemptionStatuses: [6] }),
            ],
          }),
        ),
      );
      const rows = Array.from(create().querySelectorAll('tbody tr'));
      const badges = rows.map((r) => r.querySelector('.cs-badge')!);
      expect(badges.map(text)).toEqual([
        'Exemption under review',
        'Exempted',
        'Exemption under review',
        'Eligible',
        'Ineligible',
      ]);
      expect(badges[0].classList).toContain('cs-badge--review');
      expect(badges[0].querySelector('.bi-hourglass-split')).not.toBeNull();
      expect(badges[1].classList).toContain('cs-badge--info');
      expect(badges[1].querySelector('.bi-shield-check')).not.toBeNull();
      // No line under an exemption pill; an Ineligible ULB in the bucket still says why it is there.
      expect(text(rows[0])).not.toContain('Exemption requested');
      expect(text(rows[1])).not.toContain('Exemption approved');
      expect(text(rows[2])).not.toContain('Exemption approved');
      expect(text(rows[4])).toContain('Exemption returned');
    });
  });

  it('lists the States A to Z', () => {
    service.getStates.and.returnValue(
      of({
        states: [
          { stateId: 's9', name: 'Tripura' },
          { stateId: 's2', name: 'Andhra Pradesh' },
          { stateId: 's1', name: 'Uttar Pradesh' },
        ],
      } as unknown as ClaimLettersStates),
    );
    create();
    expect(fixture.componentInstance.stateOptions().map((s) => s.name)).toEqual([
      'Andhra Pradesh',
      'Tripura',
      'Uttar Pradesh',
    ]);
  });

  it('debounces the search', fakeAsync(() => {
    create();
    fixture.componentInstance.onSearch('agr');
    tick(100);
    expect(navigate).not.toHaveBeenCalled();
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { search: 'agr', page: null } }));
  }));

  it('searches the same word again after a Reset', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onSearch('agr');
    tick(300);
    query$.next(convertToParamMap({ search: 'agr' }));
    cmp.resetFilters();
    query$.next(convertToParamMap({}));
    navigate.calls.reset();

    cmp.onSearch('agr');
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { search: 'agr', page: null } }));
  }));

  it('drops a search still waiting on the debounce when Reset is pressed', fakeAsync(() => {
    query$.next(convertToParamMap({ batch: '1' }));
    create();
    const cmp = fixture.componentInstance;
    cmp.onSearch('agr');
    tick(100);
    cmp.resetFilters();
    query$.next(convertToParamMap({}));
    tick(300);
    expect(navigate.calls.allArgs().some(([, extras]) => extras?.queryParams?.['search'] === 'agr')).toBeFalse();
    expect(cmp.searchText()).toBe('');
  }));

  it('does not carry a search still waiting on the debounce to a new State', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onSearch('agr');
    tick(100);
    cmp.changeState('s2');
    routeSnapshot.paramMap = convertToParamMap({ stateId: 's2', yearId: 'y1' });
    query$.next(convertToParamMap({}));
    params$.next(convertToParamMap({ stateId: 's2' }));
    tick(300);
    expect(navigate.calls.allArgs().some(([, extras]) => extras?.queryParams?.['search'] === 'agr')).toBeFalse();
  }));

  it('never overwrites what the user is typing when the URL catches up', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onSearch('Agra ');
    tick(300);
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({ queryParams: { search: 'Agra', page: null } }),
    );
    // More typed while that navigation runs, then the URL lands with the trimmed term.
    cmp.onSearch('Agra N');
    query$.next(convertToParamMap({ search: 'Agra' }));
    expect(cmp.searchText()).toBe('Agra N');
    tick(300);
  }));

  it('drops a batch the API would reject', () => {
    query$.next(convertToParamMap({ batch: 'abc' }));
    create();
    expect(lastQuery().batch).toBeUndefined();
    query$.next(convertToParamMap({ batch: '11' }));
    expect(lastQuery().batch).toBeUndefined();
    query$.next(convertToParamMap({ batch: '10' }));
    expect(lastQuery().batch).toBe('10');
  });

  it('offers Reset filters when a filtered first load fails', () => {
    service.getUlbEligibility.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { message: 'Bad filter' } })),
    );
    query$.next(convertToParamMap({ condition: 'AUDITED' }));
    const host = create();
    expect(text(host.querySelector('.cs-error'))).toContain('Bad filter');
    (host.querySelector('.ue-error-reset') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: {
          search: null,
          eligibility: null,
          exemptionStatus: null,
          batch: null,
          letterStatus: null,
          condition: null,
          page: null,
        },
      }),
    );
  });

  it('drops the rows when a filter change fails, since they belong to the old filters', () => {
    const host = create();
    expect(host.querySelectorAll('tbody tr').length).toBe(3);

    service.getUlbEligibility.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'Server down' } })),
    );
    query$.next(convertToParamMap({ batch: '3' }));
    fixture.detectChanges();

    expect(host.querySelector('tbody')).toBeNull();
    expect(text(host.querySelector('.cs-error'))).toContain('Server down');
    expect(host.querySelector('.ue-error-reset')).not.toBeNull();
  });

  it('keeps the rows when a Refresh of the same filters fails', () => {
    const host = create();
    service.getUlbEligibility.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 500, error: { message: 'Server down' } })),
    );
    fixture.componentInstance.refresh();
    fixture.detectChanges();

    expect(host.querySelectorAll('tbody tr').length).toBe(3);
    expect(text(host.querySelector('.alert-danger'))).toContain('Server down');
  });

  it('sends one request, for the new State, when the State changes with filters on', () => {
    query$.next(convertToParamMap({ batch: '1' }));
    create();
    service.getUlbEligibility.calls.reset();
    // The router moves the snapshot first, then emits the query params, then the State id.
    routeSnapshot.paramMap = convertToParamMap({ stateId: 's2', yearId: 'y1' });
    query$.next(convertToParamMap({}));
    params$.next(convertToParamMap({ stateId: 's2' }));
    expect(service.getUlbEligibility).toHaveBeenCalledTimes(1);
    expect(service.getUlbEligibility.calls.mostRecent().args[0]).toBe('s2');
  });

  it("never shows the old State's rows under the new State, while loading or after a failure", () => {
    const host = create();
    expect(host.querySelectorAll('tbody tr').length).toBeGreaterThan(0);

    const next$ = new Subject<UlbEligibility>();
    service.getUlbEligibility.and.returnValue(next$);
    routeSnapshot.paramMap = convertToParamMap({ stateId: 's2', yearId: 'y1' });
    query$.next(convertToParamMap({}));
    params$.next(convertToParamMap({ stateId: 's2' }));
    fixture.detectChanges();
    expect(host.querySelectorAll('tbody tr').length).toBe(0);
    expect(host.querySelector('app-mohua-page-loader')).not.toBeNull();

    next$.error(new HttpErrorResponse({ status: 500 }));
    fixture.detectChanges();
    expect(host.querySelector('.cs-error')).not.toBeNull();
    expect(host.querySelectorAll('tbody tr').length).toBe(0);
  });

  it('rebuilds the check on Refresh', () => {
    create();
    fixture.componentInstance.refresh();
    expect(lastQuery().refresh).toBeTrue();
  });

  it('explains an empty search with the XVI FC cutoff', () => {
    service.getUlbEligibility.and.returnValue(
      of(page({ items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } })),
    );
    query$.next(convertToParamMap({ search: 'xyz' }));
    const host = create();
    const empty = text(host.querySelector('tbody'));
    expect(empty).toContain("No ULB matches 'xyz'.");
    expect(empty).toContain('formed after 31 March 2027');
    expect(host.querySelector('tfoot')).toBeNull();
  });

  describe('summary', () => {
    const summary = (host: HTMLElement) => [
      text(host.querySelector('.ue-summary__lead')),
      ...Array.from(host.querySelectorAll('.ue-summary__list li')).map(text),
    ];
    const withCounts = (counts: Partial<UlbEligibility['counts']>) =>
      service.getUlbEligibility.and.returnValue(of(page({ counts: { ...page().counts, ...counts } })));

    it('says how many are eligible, which batches hold ULBs, and whether eligible ULBs are left', () => {
      expect(summary(create())).toEqual([
        '1 of 3 ULBs is eligible; 2 are ineligible.',
        '2 ULBs are in claim letters: Batch 1 (1 ULB), Batch 3 (1 ULB).',
        'Every eligible ULB is in a claim letter.',
      ]);
    });

    it('reads well when every ULB is eligible and none is in a letter', () => {
      withCounts({ total: 20, eligible: 20, ineligible: 0, inLetter: 0, eligibleNotInLetter: 20, batches: [] });
      expect(summary(create())).toEqual([
        'All 20 ULBs are eligible.',
        'No ULB is in a claim letter yet.',
        '20 eligible ULBs are not in any claim letter yet.',
      ]);
    });

    it('drops the eligible bullet when no ULB is eligible', () => {
      withCounts({ total: 5, eligible: 0, ineligible: 5, inLetter: 0, eligibleNotInLetter: 0, batches: [] });
      expect(summary(create())).toEqual(['None of the 5 ULBs is eligible yet.', 'No ULB is in a claim letter yet.']);
    });

    it('counts the exemption requests by status, keeping the lead on claimable ULBs', () => {
      withCounts({
        buckets: { eligible: 0, exemption: 2, ineligible: 1 },
        exemptionStatuses: [
          { status: 5, count: 1 },
          { status: 6, count: 1 },
        ],
      });
      const lines = summary(create());
      expect(lines[0]).toBe('1 of 3 ULBs is eligible; 2 are ineligible.');
      expect(lines.at(-1)).toBe('2 ULBs have an exemption request: 1 requested, 1 returned.');
    });

    it('adds the more-than-one note only when the status numbers add up to more than the ULBs', () => {
      withCounts({
        buckets: { eligible: 0, exemption: 2, ineligible: 1 },
        exemptionStatuses: [
          { status: 5, count: 2 },
          { status: 6, count: 1 },
        ],
      });
      expect(summary(create()).at(-1)).toBe(
        '2 ULBs have an exemption request (a ULB can have more than one): 2 requested, 1 returned.',
      );
    });

    it('adds the note for one ULB with requests in two statuses', () => {
      withCounts({
        buckets: { eligible: 0, exemption: 1, ineligible: 2 },
        exemptionStatuses: [
          { status: 5, count: 1 },
          { status: 7, count: 1 },
        ],
      });
      expect(summary(create()).at(-1)).toBe(
        '1 ULB has an exemption request (a ULB can have more than one): 1 requested, 1 approved.',
      );
    });

    it('uses the singular for one ULB', () => {
      withCounts({ inLetter: 1, eligibleNotInLetter: 1, batches: [{ batchNumber: 2, count: 1 }] });
      expect(summary(create()).slice(1)).toEqual([
        '1 ULB is in claim letters: Batch 2 (1 ULB).',
        '1 eligible ULB is not in any claim letter yet.',
      ]);
    });
  });

  it('shows the State banner and the none-started note', () => {
    service.getUlbEligibility.and.returnValue(
      of(
        page({
          noneStarted: true,
          stateGate: { passed: false, failedConditions: [{ label: 'SFC Status', statusLabel: 'Returned by PMU' }] },
        }),
      ),
    );
    const host = create();
    expect(text(host.querySelector('.alert-warning'))).toContain('SFC Status (Returned by PMU)');
    expect(text(host.querySelector('.alert-info'))).toContain('No ULB in this State has started its forms yet.');
  });

  describe('embedded in the Overview', () => {
    const createEmbedded = (stateId = 's2'): HTMLElement => {
      fixture = TestBed.createComponent(UlbEligibilityComponent);
      fixture.componentRef.setInput('hostStateId', stateId);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    };

    it("loads the State the host gives, not the route's, and ignores the host URL's query params", () => {
      routeSnapshot.queryParamMap = convertToParamMap({ batch: '3' });
      query$.next(convertToParamMap({ batch: '3' }));
      createEmbedded();

      expect(service.getUlbEligibility).toHaveBeenCalledOnceWith(
        's2',
        'y1',
        jasmine.objectContaining({ page: 1, limit: 10 }),
      );
      expect(lastQuery().batch).toBeUndefined();
    });

    it('keeps filters and paging here, never in the URL', () => {
      createEmbedded();
      const component = fixture.componentInstance;

      component.setFilter('batch', '3');
      expect(lastQuery()).toEqual(jasmine.objectContaining({ batch: '3', page: 1 }));
      component.goToPage(2);
      expect(lastQuery()).toEqual(jasmine.objectContaining({ batch: '3', page: 2 }));
      component.resetFilters();
      expect(lastQuery().batch).toBeUndefined();
      expect(navigate).not.toHaveBeenCalled();
    });

    it('hands a State picked in its menu to the host instead of navigating', () => {
      createEmbedded();
      const picked: string[] = [];
      fixture.componentInstance.stateChange.subscribe((id) => picked.push(id));

      fixture.componentInstance.changeState('s3');
      fixture.componentInstance.changeState('s2');

      expect(picked).toEqual(['s3']);
      expect(navigate).not.toHaveBeenCalled();
    });

    it('starts a new State from the host with no filters, once the switch delay has passed', fakeAsync(() => {
      createEmbedded();
      fixture.componentInstance.setFilter('batch', '3');

      fixture.componentRef.setInput('hostStateId', 's3');
      fixture.detectChanges();
      tick(300);

      expect(service.getUlbEligibility.calls.mostRecent().args[0]).toBe('s3');
      expect(lastQuery().batch).toBeUndefined();
      expect(fixture.componentInstance.filters().batch).toBeNull();
    }));

    it('loads only the State the user stops on, showing the progress bar while it waits', fakeAsync(() => {
      const host = createEmbedded();
      service.getUlbEligibility.calls.reset();

      fixture.componentRef.setInput('hostStateId', 's3');
      fixture.detectChanges();
      tick(200);
      fixture.componentRef.setInput('hostStateId', 's4');
      fixture.detectChanges();
      expect(host.querySelector('.ue-progress mat-progress-bar')).not.toBeNull();
      tick(299);
      expect(service.getUlbEligibility).not.toHaveBeenCalled();

      tick(1);
      expect(service.getUlbEligibility).toHaveBeenCalledOnceWith('s4', 'y1', jasmine.any(Object));
    }));

    it('requests nothing when the user goes back to the shown State within the delay', fakeAsync(() => {
      const host = createEmbedded();
      service.getUlbEligibility.calls.reset();

      fixture.componentRef.setInput('hostStateId', 's3');
      fixture.detectChanges();
      fixture.componentRef.setInput('hostStateId', 's2');
      fixture.detectChanges();
      tick(300);
      fixture.detectChanges();

      expect(service.getUlbEligibility).not.toHaveBeenCalled();
      expect(fixture.componentInstance.switchingState()).toBeFalse();
      expect(host.querySelector('.ue-progress mat-progress-bar')).toBeNull();
    }));

    it('hands the shown State back to the host when picked during a switch, and ticks the pick', fakeAsync(() => {
      createEmbedded('s2');
      const picked: string[] = [];
      fixture.componentInstance.stateChange.subscribe((id) => picked.push(id));

      // Picked B (s3) in the menu: the host now holds it, and the table still shows s2 while it waits.
      fixture.componentRef.setInput('hostStateId', 's3');
      fixture.detectChanges();
      expect(fixture.componentInstance.stateId()).toBe('s2');
      expect(fixture.componentInstance.pickedStateId()).toBe('s3');

      fixture.componentInstance.changeState('s2');
      fixture.componentInstance.changeState('s3');

      expect(picked).toEqual(['s2']);
      tick(300);
    }));

    it("uses the host's States list A to Z and fetches none of its own", () => {
      fixture = TestBed.createComponent(UlbEligibilityComponent);
      fixture.componentRef.setInput('hostStateId', 's2');
      fixture.componentRef.setInput('hostStates', [
        { stateId: 's9', name: 'Tripura' },
        { stateId: 's2', name: 'Andhra Pradesh' },
      ]);
      fixture.detectChanges();

      expect(service.getStates).not.toHaveBeenCalled();
      expect(fixture.componentInstance.stateOptions().map((s) => s.name)).toEqual(['Andhra Pradesh', 'Tripura']);
    });

    it('has a section heading and Open full page, with the filters, instead of Back', () => {
      const host = createEmbedded();
      expect(host.querySelector('h1')).toBeNull();
      expect(host.querySelector('.cs-back')).toBeNull();
      expect(text(host.querySelector('h2'))).toContain('Claim eligibility');

      fixture.componentInstance.setFilter('batch', '3');
      fixture.detectChanges();
      const full = host.querySelector('[data-cy="ulb-eligibility-full-page"]') as HTMLAnchorElement;
      expect(full.getAttribute('href')).toContain('claims-submission/s2/ulb-eligibility?batch=3');
    });

    it("gives the ULB page no return URL, since the host's URL has no filters", () => {
      const host = createEmbedded();
      const navigateByUrl = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
      (host.querySelector('.ue-name a') as HTMLAnchorElement).click();
      expect(navigateByUrl.calls.mostRecent().args[1]).toEqual(
        jasmine.objectContaining({ state: { ulbEligibilityUrl: null } }),
      );
    });
  });
});
