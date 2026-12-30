import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { HttpErrorResponse } from '@angular/common/http';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { fakePlaces } from '../../../shared/back-navigation/back-navigation.testing';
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
  columnOptions: [
    {
      key: 'AUDITED',
      values: [
        { value: 'Yes', count: 2 },
        { value: 'In Progress', count: 1 },
      ],
    },
    { key: 'ELECTED_BODY', values: [{ value: 'Elected', count: 3 }] },
  ],
  batchOptions: {
    batches: [
      { batchNumber: 1, count: 1 },
      { batchNumber: 3, count: 1 },
    ],
    notInLetter: 1,
  },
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
  /** Picks a native select's option as a user does. */
  const pick = (select: HTMLSelectElement, value: string) => {
    select.value = value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  };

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
    const headers = Array.from(host.querySelectorAll('thead tr:first-child th')).map(text);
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

  it("links the ULB to its forms page and hands it this page's URL for its Back link", () => {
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

  it("opens the State's request from the cell text, only in the cells that have one", () => {
    const request = (details: string) => ({
      ground: 'g',
      details,
      document: { name: 'a.pdf', url: 'https://signed/a' },
    });
    service.getUlbEligibility.and.returnValue(
      of(
        page({
          columns: [
            { key: 'AUDITED', label: 'Audited accounts', header: 'Audited', kind: 'yesNo' },
            { key: 'FC_UNSPENT_STATE', label: '14th FC unspent', header: '14th FC unspent', kind: 'amount' },
          ],
          items: [
            row({
              cells: ['Exemption requested', 'Exempted'],
              amounts: [null, 500_000],
              requests: [request('audit due'), request('spent')],
            }),
            row({
              slNo: 2,
              ulbId: 'u2',
              name: 'Etah',
              cells: ['Not Started (exemption returned)', ''],
              amounts: [null, 0],
              requests: [request('rejected one'), null],
            }),
            row({
              slNo: 3,
              ulbId: 'u3',
              name: 'Hapur',
              cells: ['Newly Formed ULB', ''],
              amounts: [null, 0],
              requests: [null, null],
            }),
            // An API without the field.
            row({ slNo: 4, ulbId: 'u4', name: 'Mau', cells: ['Exemption requested', ''], amounts: [null, 0] }),
          ],
        }),
      ),
    );
    const host = create();
    const cells = Array.from(host.querySelectorAll<HTMLElement>('tbody td.ue-cond'));
    const triggers = cells.map((cell) =>
      cell.querySelector<HTMLButtonElement>('[data-cy="exemption-request-trigger"]'),
    );

    expect(cells.map(text)).toEqual([
      'Exemption requested',
      '₹ 5 Lakh (Exempted)',
      'Not Started (exemption returned)',
      'Nil',
      'Newly Formed ULB',
      'Nil',
      'Exemption requested',
      'Nil',
    ]);
    expect(triggers.map((t) => !!t)).toEqual([true, true, true, false, false, false, false, false]);

    triggers[1]!.click();
    fixture.detectChanges();
    const card = document.querySelector('[data-cy="exemption-request-card"]')!;
    expect(card.querySelectorAll('dl').length).toBe(1);
    expect(card.textContent).toContain('spent');
  });

  it('opens why a ULB is automatically exempt from its "Newly Formed ULB" cells only', () => {
    const autoExemption = { constitutedOn: null, gazetteNumber: '462', forms: ['Audited', 'DUR'], document: null };
    const columns = ['Audited', 'Elected body', 'DUR'].map((header) => ({
      key: header,
      label: header,
      header,
      kind: 'yesNo' as const,
    }));
    const cells = ['Newly Formed ULB', 'Exemption requested', 'Newly Formed ULB'];
    const request = { ground: 'g', details: 'd', document: null };
    service.getUlbEligibility.and.returnValue(
      of(
        page({
          columns,
          items: [
            row({
              cells,
              amounts: [null, null, null],
              requests: [null, request, null],
              autoExemptCells: [true, false, true],
              autoExemption,
            }),
            // An API without the fields.
            row({ slNo: 2, ulbId: 'u2', name: 'Etah', cells, amounts: [null, null, null] }),
          ],
        }),
      ),
    );
    const host = create();
    const triggers = Array.from(host.querySelectorAll<HTMLElement>('tbody td.ue-cond')).map((cell) =>
      cell.querySelector<HTMLButtonElement>('[data-cy="exemption-request-trigger"]'),
    );
    expect(triggers.map((t) => t?.textContent?.trim() ?? null)).toEqual([...cells, null, null, null]);

    const titleFrom = (trigger: HTMLButtonElement) => {
      trigger.click();
      fixture.detectChanges();
      const card = document.querySelector('[data-cy="exemption-request-card"]')!;
      const title = card.querySelector('h3')?.textContent?.trim();
      card.querySelector<HTMLButtonElement>('[data-cy="exemption-request-close"]')!.click();
      fixture.detectChanges();
      return title;
    };
    expect(triggers.slice(0, 3).map((t) => titleFrom(t!))).toEqual([
      'Newly Formed ULB',
      'Exemption request from the State',
      'Newly Formed ULB',
    ]);
  });

  it('filters by batch from the filter row under the headers, and goes back to page 1', () => {
    const host = create();
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Filter by batch"]')!;
    expect(Array.from(select.options).map(text)).toEqual(['All', 'Batch 1 (1)', 'Batch 3 (1)', 'Not in a letter (1)']);
    expect(Array.from(host.querySelectorAll('.ue-pill')).some((b) => text(b).startsWith('Batch'))).toBeFalse();

    pick(select, '3');
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { batch: '3', page: null } }));

    query$.next(convertToParamMap({ batch: '3' }));
    fixture.detectChanges();
    expect(select.value).toBe('3');
    expect(select.classList).toContain('ue-filter--on');
  });

  it('lists the Batch choices the API counted over the other filters, not the State-wide counts', () => {
    service.getUlbEligibility.and.returnValue(
      of({ ...page(), batchOptions: { batches: [{ batchNumber: 3, count: 1 }], notInLetter: 0 } }),
    );
    const host = create();
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Filter by batch"]')!;
    expect(Array.from(select.options).map(text)).toEqual(['All', 'Batch 3 (1)', 'Not in a letter (0)']);
  });

  it('keeps a deep-linked batch no ULB is in as a choice, selected, so the filter shows and can be cleared', () => {
    query$.next(convertToParamMap({ batch: '9' }));
    const host = create();
    const select = host.querySelector<HTMLSelectElement>('select[aria-label="Filter by batch"]')!;

    expect(Array.from(select.options).map(text)).toContain('Batch 9 (0)');
    expect(select.value).toBe('9');
    expect(select.classList).toContain('ue-filter--on');
  });

  describe('condition column filters', () => {
    const auditedSelect = (host: HTMLElement) =>
      host.querySelector<HTMLSelectElement>('select[aria-label="Filter by Audited"]')!;

    it("offers each text column's values with their counts; an amount column has none", () => {
      const host = create();
      expect(Array.from(auditedSelect(host).options).map(text)).toEqual(['All', 'Yes (2)', 'In Progress (1)']);
      expect(
        Array.from(host.querySelector('select[aria-label="Filter by Elected body"]')!.querySelectorAll('option')).map(
          text,
        ),
      ).toEqual(['All', 'Elected (3)']);
    });

    it('sends a picked value as KEY:value, read back from the URL, and clears it', () => {
      const host = create();
      pick(auditedSelect(host), 'Yes');
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { cell: ['AUDITED:Yes'], page: null } }),
      );

      query$.next(convertToParamMap({ cell: ['AUDITED:Yes', 'ELECTED_BODY:Elected'] }));
      fixture.detectChanges();
      expect(lastQuery().cell).toEqual(['AUDITED:Yes', 'ELECTED_BODY:Elected']);
      expect(auditedSelect(host).value).toBe('Yes');
      expect(auditedSelect(host).classList).toContain('ue-filter--on');

      pick(auditedSelect(host), '');
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { cell: ['ELECTED_BODY:Elected'], page: null } }),
      );
    });

    it('keeps a linked value the State no longer has, so it shows and can be cleared', () => {
      query$.next(convertToParamMap({ cell: 'AUDITED:Returned' }));
      const host = create();
      expect(Array.from(auditedSelect(host).options).map(text)).toContain('Returned (0)');
      expect(auditedSelect(host).value).toBe('Returned');
    });
  });

  describe('sorting', () => {
    const header = (host: HTMLElement, label: string) =>
      Array.from(host.querySelectorAll<HTMLElement>('thead tr:first-child th')).find((th) => text(th) === label)!;

    it('sorts by a header: ascending, then descending, then back to the default order', () => {
      const host = create();
      expect(header(host, 'ULB').getAttribute('aria-sort')).toBe('none');

      (header(host, 'ULB').querySelector('button') as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { sortBy: 'name', sortOrder: null, page: null } }),
      );

      query$.next(convertToParamMap({ sortBy: 'name' }));
      fixture.detectChanges();
      expect(lastQuery()).toEqual(jasmine.objectContaining({ sortBy: 'name', sortOrder: 'asc' }));
      expect(header(host, 'ULB').getAttribute('aria-sort')).toBe('ascending');
      (header(host, 'ULB').querySelector('button') as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { sortBy: 'name', sortOrder: 'desc', page: null } }),
      );

      query$.next(convertToParamMap({ sortBy: 'name', sortOrder: 'desc' }));
      fixture.detectChanges();
      expect(header(host, 'ULB').getAttribute('aria-sort')).toBe('descending');
      (header(host, 'ULB').querySelector('button') as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { sortBy: null, sortOrder: null, page: null } }),
      );
    });

    it('starts a new column ascending, and offers Clear all filters while sorted', () => {
      query$.next(convertToParamMap({ sortBy: 'name', sortOrder: 'desc' }));
      const host = create();
      expect(host.querySelector('.ue-reset')).not.toBeNull();

      (header(host, 'Tied grant').querySelector('button') as HTMLButtonElement).click();
      expect(navigate).toHaveBeenCalledWith(
        [],
        jasmine.objectContaining({ queryParams: { sortBy: 'tied', sortOrder: null, page: null } }),
      );
    });

    it('ignores a sort the API would reject', () => {
      query$.next(convertToParamMap({ sortBy: 'eligible', sortOrder: 'desc' }));
      create();
      expect(lastQuery().sortBy).toBeUndefined();
      expect(lastQuery().sortOrder).toBeUndefined();
    });
  });

  it("links Back to the State's letters when the page was opened directly", () => {
    const link = create().querySelector('a[data-cy="back-button"]') as HTMLAnchorElement;
    expect(link.textContent?.trim()).toBe(`Back to ${page().stateName} Claim Letters`);
    expect(link.getAttribute('href')).toContain('claims-submission/s1');
  });

  it('is "Claim Eligibility" to the pages opened from it; its filters are in the URL already', () => {
    const places = fakePlaces();
    create();
    expect(places.leave()).toBe('Claim Eligibility');
    expect(places.saved.get('ulb-eligibility')).toBeNull();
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

  it('has no Failed condition filter, and ignores one in an old link', () => {
    const host = create();
    query$.next(convertToParamMap({ condition: 'AUDITED' }));
    fixture.detectChanges();
    expect((lastQuery() as Record<string, unknown>)['condition']).toBeUndefined();
    expect(Array.from(host.querySelectorAll('.ue-pill')).some((b) => text(b).startsWith('Failed'))).toBeFalse();
    expect(host.querySelector('.ue-reset')).toBeNull();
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

    it('offers "Newly Formed ULB" last in the Exemption status filter and asks the API for 12', () => {
      const host = create();
      query$.next(convertToParamMap({ eligibility: 'EXEMPTION', exemptionStatus: '12' }));
      fixture.detectChanges();
      expect(fixture.componentInstance.exemptionStatuses.map((s) => s.label)).toEqual([
        'Requested',
        'Approved',
        'Returned',
        'Newly Formed ULB',
      ]);
      expect(text(pill(host))).toBe('Exemption status: Newly Formed ULB');
      expect(lastQuery()).toEqual(jasmine.objectContaining({ eligibility: 'EXEMPTION', exemptionStatus: 12 }));
    });

    it('shows "Newly Formed ULB" when a ULB relies only on an automatic exemption; a request takes the pill', () => {
      const component = create() && fixture.componentInstance;
      const badge = (eligible: boolean, exemptionStatuses: number[]) =>
        component.badgeLabels[component.eligibilityBadge(row({ eligible, exemptionStatuses }))];
      expect(badge(true, [12])).toBe('Newly Formed ULB');
      expect(badge(true, [5, 12])).toBe('Exemption under review');
      expect(badge(true, [7, 12])).toBe('Exempted');
      expect(badge(false, [12])).toBe('Ineligible');
    });

    it('says why an Ineligible ULB with an automatic exemption is in the tab', () => {
      const component = create() && fixture.componentInstance;
      const note = (exemptionStatuses: number[]) =>
        component.exemptionText(row({ eligible: false, exemptionStatuses }));
      expect(note([12])).toBe('Newly Formed ULB');
      expect(note([6, 12])).toBe('Exemption returned; Newly Formed ULB');
      expect(note([])).toBeNull();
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

  it('debounces the ULB filter, typed in the filter row', fakeAsync(() => {
    const host = create();
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Filter by ULB name"]')!;
    input.value = 'agr';
    input.dispatchEvent(new Event('input'));
    tick(100);
    expect(navigate).not.toHaveBeenCalled();
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { name: 'agr', page: null } }));
  }));

  it('applies the ULB and Code filters each after its own pause, and sends both', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onTextFilter('name', 'agr');
    tick(100);
    cmp.onTextFilter('code', '8020');
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { name: 'agr', page: null } }));
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { code: '8020', page: null } }));

    query$.next(convertToParamMap({ name: 'agr', code: '8020' }));
    expect(lastQuery()).toEqual(jasmine.objectContaining({ name: 'agr', code: '8020' }));
  }));

  it('filters by the same word again after a Reset', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onTextFilter('name', 'agr');
    tick(300);
    query$.next(convertToParamMap({ name: 'agr' }));
    cmp.resetFilters();
    query$.next(convertToParamMap({}));
    navigate.calls.reset();

    cmp.onTextFilter('name', 'agr');
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { name: 'agr', page: null } }));
  }));

  it('drops text still waiting on the debounce when Reset is pressed', fakeAsync(() => {
    query$.next(convertToParamMap({ batch: '1' }));
    create();
    const cmp = fixture.componentInstance;
    cmp.onTextFilter('name', 'agr');
    cmp.onTextFilter('code', '80');
    tick(100);
    cmp.resetFilters();
    query$.next(convertToParamMap({}));
    tick(300);
    const sent = navigate.calls.allArgs().map(([, extras]) => extras?.queryParams ?? {});
    expect(sent.some((q) => q['name'] === 'agr' || q['code'] === '80')).toBeFalse();
    expect(cmp.nameText()).toBe('');
    expect(cmp.codeText()).toBe('');
  }));

  it('does not carry text still waiting on the debounce to a new State', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onTextFilter('name', 'agr');
    tick(100);
    cmp.changeState('s2');
    routeSnapshot.paramMap = convertToParamMap({ stateId: 's2', yearId: 'y1' });
    query$.next(convertToParamMap({}));
    params$.next(convertToParamMap({ stateId: 's2' }));
    tick(300);
    expect(navigate.calls.allArgs().some(([, extras]) => extras?.queryParams?.['name'] === 'agr')).toBeFalse();
  }));

  it('never overwrites what the user is typing when the URL catches up', fakeAsync(() => {
    create();
    const cmp = fixture.componentInstance;
    cmp.onTextFilter('name', 'Agra ');
    tick(300);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { name: 'Agra', page: null } }));
    // More typed while that navigation runs, then the URL lands with the trimmed term.
    cmp.onTextFilter('name', 'Agra N');
    query$.next(convertToParamMap({ name: 'Agra' }));
    expect(cmp.nameText()).toBe('Agra N');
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
    query$.next(convertToParamMap({ cell: 'AUDITED:Yes' }));
    const host = create();
    expect(text(host.querySelector('.cs-error'))).toContain('Bad filter');
    (host.querySelector('.ue-error-reset') as HTMLButtonElement).click();
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: {
          name: null,
          code: null,
          search: null,
          eligibility: null,
          exemptionStatus: null,
          batch: null,
          letterStatus: null,
          condition: null,
          cell: null,
          sortBy: null,
          sortOrder: null,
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

  it('explains an empty ULB filter with the XVI FC cutoff', () => {
    service.getUlbEligibility.and.returnValue(
      of(page({ items: [], pagination: { page: 1, limit: 10, total: 0, totalPages: 1 } })),
    );
    query$.next(convertToParamMap({ name: 'xyz' }));
    const host = create();
    const empty = text(host.querySelector('tbody'));
    expect(empty).toContain('No ULB matches these filters.');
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
      expect(lines.at(-1)).toBe('2 ULBs have an exemption: 1 requested, 1 returned.');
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
        '2 ULBs have an exemption (a ULB can have more than one): 2 requested, 1 returned.',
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
        '1 ULB has an exemption (a ULB can have more than one): 1 requested, 1 approved.',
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

    it('comes back with its filters and page for the same State, and does not name the page', fakeAsync(() => {
      const places = fakePlaces();
      createEmbedded();
      fixture.componentInstance.setFilter('batch', '3');
      fixture.componentInstance.onTextFilter('name', 'agra');
      tick(300);
      fixture.componentInstance.goToPage(2);
      expect(places.leave()).toBeNull();
      fixture.destroy();
      service.getUlbEligibility.calls.reset();

      createEmbedded();
      tick(300);
      expect(service.getUlbEligibility).toHaveBeenCalledOnceWith(
        's2',
        'y1',
        jasmine.objectContaining({ batch: '3', name: 'agra', page: 2 }),
      );
      expect(fixture.componentInstance.nameText()).toBe('agra');

      // Another State starts fresh.
      fixture.componentRef.setInput('hostStateId', 's3');
      fixture.detectChanges();
      tick(600);
      expect(lastQuery()).toEqual(jasmine.objectContaining({ batch: undefined, name: undefined, page: 1 }));
    }));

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
      expect(host.querySelector('[data-cy="back-button"]')).toBeNull();
      expect(text(host.querySelector('h2'))).toContain('Claim eligibility');

      fixture.componentInstance.setFilter('batch', '3');
      fixture.detectChanges();
      const full = host.querySelector('[data-cy="ulb-eligibility-full-page"]') as HTMLAnchorElement;
      expect(full.getAttribute('href')).toContain('claims-submission/s2/ulb-eligibility?batch=3');

      fixture.componentInstance.setCellFilter('AUDITED', 'Yes');
      fixture.componentInstance.sort('tied');
      fixture.componentInstance.sort('tied');
      fixture.detectChanges();
      expect(decodeURIComponent(full.getAttribute('href')!)).toContain(
        'batch=3&cell=AUDITED:Yes&sortBy=tied&sortOrder=desc',
      );
      expect(navigate).not.toHaveBeenCalled();
    });

    it('on a one-State page, shows the State pill disabled and hides its own heading, keeping Open full page', () => {
      fixture = TestBed.createComponent(UlbEligibilityComponent);
      fixture.componentRef.setInput('hostStateId', 's2');
      fixture.componentRef.setInput('canSwitchState', false);
      fixture.componentRef.setInput('showHeading', false);
      fixture.detectChanges();
      const host = fixture.nativeElement as HTMLElement;

      const pill = Array.from(host.querySelectorAll<HTMLButtonElement>('.ue-pill')).find((b) =>
        text(b).startsWith('State:'),
      );
      expect(pill).toBeDefined();
      expect(pill!.disabled).toBeTrue();
      pill!.click();
      fixture.detectChanges();
      expect(document.querySelector('.ue-menu-item')).toBeNull();
      expect(host.querySelector('.ue-embed-title')).toBeNull();
      expect(host.querySelector('[data-cy="ulb-eligibility-full-page"]')).not.toBeNull();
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
