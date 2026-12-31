import { ComponentFixture, DeferBlockBehavior, DeferBlockState, fakeAsync, TestBed, tick } from '@angular/core/testing';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { NEVER, of, throwError } from 'rxjs';
import { fakePlaces } from '../../shared/back-navigation/back-navigation.testing';
import { AuthPermissionService } from '../../../../core/auth/auth-permission.service';
import { StateClaimLetters } from '../claims-submission/claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission/claims-submission.service';
import { MohuaStateDetailService } from './mohua-state-detail.service';
import { MohuaStateUlbsService } from './mohua-state-ulbs.service';
import { StateDetailComponent } from './state-detail.component';
import { StateDetailData, StateUlbsPage } from './state-detail.models';

const detail: StateDetailData = {
  year: { id: 'year-1', label: '2026-27' },
  state: { id: 'state-1', code: 'TR', name: 'Tripura', status: 'progress' },
  allocation: 130,
  formsDone: 1,
  forms: [
    {
      key: 'SFC_STATUS',
      label: 'SFC Status',
      statusCode: 5,
      statusLabel: 'Under Review by MoHUA',
      completed: true,
      approved: true,
      canView: true,
    },
    {
      key: 'GTC',
      label: 'Grant Transfer Certificate',
      statusCode: 0,
      statusLabel: 'Not Started',
      completed: false,
      approved: false,
      canView: false,
    },
    {
      key: 'DEVOLUTION',
      label: 'ULB-wise Allocation',
      statusCode: 2,
      statusLabel: 'In Progress',
      completed: false,
      approved: false,
      canView: true,
    },
  ],
  ulbForms: {
    totalUlbs: 21,
    items: [
      { key: 'AUDITED', label: 'Annual Accounts', completed: 0 },
      { key: 'DUR', label: 'DUR', completed: 20 },
    ],
  },
};

const ulbs: StateUlbsPage = {
  items: [
    {
      ulbId: 'ulb-1',
      name: 'Agartala Municipal Corporation',
      censusCode: '800001',
      allocation: 12.5,
      unspentAmount: 3.4,
      electedBody: 'Constituted',
      forms: { audited: false, unaudited: false, pfms: true, slb: false, dur: true },
    },
  ],
  pagination: { page: 1, limit: 15, total: 1, totalPages: 1 },
};

const letter = (id: string, status: number, amount: number, ulbCount: number) => ({
  id,
  number: `CL/TR/2026-27/1-${id}`,
  batchNumber: 1,
  receivedOn: '2026-11-17T00:00:00.000Z',
  ulbCount,
  amount,
  status,
  statusLabel: '',
});

const stateClaims: StateClaimLetters = {
  state: { id: 'state-1', name: 'Tripura' },
  installment: 1,
  summary: {
    claimedUlbs: 5,
    pendingUlbs: 16,
    approvedUlbs: 2,
    underReviewUlbs: 3,
    returnedUlbs: 2,
    amountClaimed: 0,
    balance: 0,
  },
  // Letter 1 (verified) has its signed OM uploaded.
  recommendedToDoe: { oms: 1, states: 1, ulbs: 2, amount: 62_000_000 },
  claimLetters: [letter('3', 15, 93_000_000, 3), letter('2', 16, 62_000_000, 2), letter('1', 5, 62_000_000, 2)],
};

describe('StateDetailComponent', () => {
  let detailService: { getDetail: jasmine.Spy };
  let claimsService: { getStateClaimLetters: jasmine.Spy; getUlbEligibility: jasmine.Spy };
  let isMohuaUser: boolean;
  let isPmuUser: boolean;
  let ulbsService: { getUlbs: jasmine.Spy; getAllUlbs: jasmine.Spy };
  let navigate: jasmine.Spy;
  let fake: ReturnType<typeof fakePlaces>;

  const create = (query: Record<string, string> = {}, places?: Map<string, unknown>) => {
    const paramMap = convertToParamMap({ stateId: 'state-1', yearId: 'year-1' });
    const queryParamMap = convertToParamMap(query);
    TestBed.configureTestingModule({
      imports: [StateDetailComponent],
      // Claim Eligibility waits for the viewport; tests render it on purpose.
      deferBlockBehavior: DeferBlockBehavior.Manual,
      providers: [
        provideRouter([]),
        provideNoopAnimations(),
        { provide: MohuaStateDetailService, useValue: detailService },
        { provide: MohuaStateUlbsService, useValue: ulbsService },
        { provide: ClaimsSubmissionService, useValue: claimsService },
        { provide: AuthPermissionService, useValue: { isMohuaUser: () => isMohuaUser, isPmuUser: () => isPmuUser } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap, queryParamMap, parent: null }, paramMap: of(paramMap), parent: null },
        },
      ],
    });
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    fake = fakePlaces();
    places?.forEach((place, key) => fake.saved.set(key, place));
    const fixture = TestBed.createComponent(StateDetailComponent);
    fixture.detectChanges();
    return fixture;
  };

  /** MoHUA and PMU start on Claim Eligibility, so the ULB table needs the toggle first. */
  const openProgress = (fixture: ComponentFixture<StateDetailComponent>) => {
    fixture.componentInstance.selectUlbView('progress');
    fixture.detectChanges();
    return fixture;
  };

  const viewButtons = (host: HTMLElement) =>
    Array.from(host.querySelectorAll<HTMLButtonElement>('[data-cy="state-detail-ulb-view"] button'));

  const ulbHeading = (host: HTMLElement) => host.querySelector('#sd-h-ulb')?.textContent?.trim();

  beforeEach(() => {
    detailService = { getDetail: jasmine.createSpy('getDetail').and.returnValue(of(detail)) };
    ulbsService = {
      getUlbs: jasmine.createSpy('getUlbs').and.returnValue(of(ulbs)),
      getAllUlbs: jasmine.createSpy('getAllUlbs').and.returnValue(of(ulbs.items)),
    };
    claimsService = {
      getStateClaimLetters: jasmine.createSpy('getStateClaimLetters').and.returnValue(of(stateClaims)),
      getUlbEligibility: jasmine.createSpy('getUlbEligibility').and.returnValue(NEVER),
    };
    isMohuaUser = true;
    isPmuUser = false;
  });

  it('loads the state for the ids in the route, and for MoHUA and PMU opens on Claim Eligibility without the ULB list', () => {
    let fixture = create();
    let host = fixture.nativeElement as HTMLElement;

    expect(detailService.getDetail).toHaveBeenCalledOnceWith('state-1', 'year-1');
    expect(fixture.componentInstance.stateName()).toBe('Tripura');
    expect(fixture.componentInstance.ulbView()).toBe('eligibility');
    expect(ulbHeading(host)).toBe('Claim Eligibility');
    expect(viewButtons(host).map((b) => b.textContent?.trim())).toEqual(['Claim Eligibility', 'ULB-wise Progress']);
    expect(viewButtons(host)[0].closest('mat-button-toggle')?.classList).toContain('mat-button-toggle-checked');
    expect(host.querySelector('.sd-table')).toBeNull();
    expect(ulbsService.getUlbs).not.toHaveBeenCalled();

    TestBed.resetTestingModule();
    isMohuaUser = false;
    isPmuUser = true;
    fixture = create();
    host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.ulbView()).toBe('eligibility');
    expect(viewButtons(host).length).toBe(2);
    expect(ulbsService.getUlbs).not.toHaveBeenCalled();
  });

  it('loads the first page of ULBs the first time ULB-wise Progress opens, and not again on switching back', () => {
    const fixture = create();
    const host = fixture.nativeElement as HTMLElement;

    viewButtons(host)[1].click();
    fixture.detectChanges();
    expect(ulbHeading(host)).toBe('ULB-wise Progress');
    expect(ulbsService.getUlbs).toHaveBeenCalledOnceWith('state-1', 'year-1', {
      page: 1,
      limit: 15,
      search: '',
      sortBy: 'ulbName',
      sortDir: 'asc',
    });
    expect(fixture.componentInstance.ulbs().length).toBe(1);
    expect(fixture.componentInstance.ulbTotal()).toBe(1);
    expect(host.querySelectorAll('.sd-table tbody tr').length).toBe(1);

    viewButtons(host)[0].click();
    fixture.detectChanges();
    expect(host.querySelector('.sd-table')).toBeNull();
    viewButtons(host)[1].click();
    fixture.detectChanges();
    expect(ulbsService.getUlbs).toHaveBeenCalledTimes(1);
    expect(host.querySelectorAll('.sd-table tbody tr').length).toBe(1);
  });

  it('gives DoE ULB-wise Progress at once, with no toggle and no Claim Eligibility', () => {
    isMohuaUser = false;
    const fixture = create();
    const host = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.ulbView()).toBe('progress');
    expect(host.querySelector('[data-cy="state-detail-ulb-view"]')).toBeNull();
    expect(ulbHeading(host)).toBe('ULB-wise Progress');
    expect(ulbsService.getUlbs).toHaveBeenCalledTimes(1);
    expect(host.querySelector('.sd-eligibility')).toBeNull();
    expect(navigate).not.toHaveBeenCalled();
  });

  it("comes back to the page, search and sort of ULB-wise Progress, under the State's name", () => {
    const left = openProgress(create()).componentInstance;
    left.onSort({ active: 'allocation', direction: 'desc' });
    left.searchTerm.set('aga');
    ulbsService.getUlbs.and.returnValue(of({ ...ulbs, pagination: { ...ulbs.pagination, page: 3 } }));
    left.onPage({ pageIndex: 2, pageSize: 15, length: 60 });
    expect(fake.leave()).toBe('Tripura');
    const saved = fake.saved;
    TestBed.resetTestingModule();
    ulbsService.getUlbs.calls.reset();

    const fixture = create({ ulbView: 'progress' }, saved);
    expect(ulbsService.getUlbs).toHaveBeenCalledOnceWith('state-1', 'year-1', {
      page: 3,
      limit: 15,
      search: 'aga',
      sortBy: 'allocation',
      sortDir: 'desc',
    });
    expect(fixture.nativeElement.querySelector('input[type="search"]').value).toBe('aga');
  });

  it('links Back to the Overview when opened directly, with no breadcrumb', () => {
    const host = create().nativeElement as HTMLElement;
    const link = host.querySelector('a[data-cy="back-button"]');
    expect(link?.textContent?.trim()).toBe('Back to Overview');
    expect(link?.getAttribute('href')).toBe('/overview');
    expect(host.querySelector('nav[aria-label="Breadcrumb"]')).toBeNull();
  });

  it('keeps the view in the URL, replacing the entry, so Back from a ULB returns to it', () => {
    const fixture = create();
    const host = fixture.nativeElement as HTMLElement;

    viewButtons(host)[1].click();
    expect(navigate).toHaveBeenCalledWith(
      [],
      jasmine.objectContaining({
        queryParams: { ulbView: 'progress' },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      }),
    );
    viewButtons(host)[0].click();
    expect(navigate.calls.mostRecent().args[1]).toEqual(jasmine.objectContaining({ queryParams: { ulbView: null } }));
  });

  it('opens on ULB-wise Progress when the URL says so, loading the ULBs once and writing nothing', () => {
    const fixture = create({ ulbView: 'progress' });
    const host = fixture.nativeElement as HTMLElement;

    expect(fixture.componentInstance.ulbView()).toBe('progress');
    expect(ulbHeading(host)).toBe('ULB-wise Progress');
    expect(ulbsService.getUlbs).toHaveBeenCalledTimes(1);
    expect(host.querySelector<HTMLElement>('.sd-eligibility')?.hidden).toBeTrue();
    expect(claimsService.getUlbEligibility).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('keeps Claim Eligibility alive while ULB-wise Progress shows, so its filters survive with no reload', async () => {
    const fixture = create();
    const host = fixture.nativeElement as HTMLElement;
    const [block] = await fixture.getDeferBlocks();
    await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
    const embedded = host.querySelector('app-mohua-ulb-eligibility');

    viewButtons(host)[1].click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('.sd-eligibility')?.hidden).toBeTrue();
    expect(host.querySelector('app-mohua-ulb-eligibility')).toBe(embedded);

    viewButtons(host)[0].click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLElement>('.sd-eligibility')?.hidden).toBeFalse();
    expect(host.querySelector('app-mohua-ulb-eligibility')).toBe(embedded);
    expect(claimsService.getUlbEligibility).toHaveBeenCalledTimes(1);
  });

  it("waits for the viewport, then shows this State's Claim Eligibility with no State picker or heading of its own", async () => {
    const fixture = create();
    const host = fixture.nativeElement as HTMLElement;

    expect(host.querySelector('.sd-eligibility__placeholder')).not.toBeNull();
    expect(claimsService.getUlbEligibility).not.toHaveBeenCalled();

    const [block] = await fixture.getDeferBlocks();
    await block.render(DeferBlockState.Complete);
    fixture.detectChanges();

    expect(host.querySelector('.sd-eligibility__placeholder')).toBeNull();
    expect(host.querySelector('app-mohua-ulb-eligibility')).not.toBeNull();
    expect(claimsService.getUlbEligibility.calls.mostRecent().args[0]).toBe('state-1');
    expect(host.querySelector('.ue-embed-title')).toBeNull();
    expect(host.querySelector('.ue-embed-head--bare')).not.toBeNull();
  });

  it("shows each ULB's unspent balance beside its allocation", () => {
    const fixture = openProgress(create());
    const el: HTMLElement = fixture.nativeElement;

    const headers = Array.from(el.querySelectorAll('.sd-table th')).map((th) => th.textContent?.trim());
    expect(headers.indexOf('Unspent balance')).toBe(headers.indexOf('Allocation') + 1);

    const cells = Array.from(el.querySelectorAll('.sd-table tbody tr:first-child td')).map((td) =>
      td.textContent?.trim(),
    );
    expect(cells).toContain('₹12.5 cr'); // allocation
    expect(cells).toContain('₹3.4 cr'); // unspent balance
  });

  it("adds up the claim letters by stage, and Recommended to DoE from the State's signed OMs", () => {
    const fixture = create();
    const stats = fixture.componentInstance.stats();

    expect(claimsService.getStateClaimLetters).toHaveBeenCalledOnceWith('state-1', 'year-1');
    expect(stats.map((stat) => [stat.label, stat.value, stat.note])).toEqual([
      ['Annual Allocation', '₹130 cr', ''],
      ['Eligible Amount', '--', ''],
      ['Under Review by MoHUA', '₹9.3 cr', '1 letter · 3 ULBs'],
      ['Returned by MoHUA', '₹6.2 cr', '1 letter · 2 ULBs'],
      // The letter stays Approved after its signed OM is uploaded.
      ['Approved by MoHUA', '₹6.2 cr', '1 letter · 2 ULBs'],
      ['Recommended to DoE', '₹6.2 cr', '1 OM · 2 ULBs'],
    ]);
  });

  it('shows Recommended to DoE as ₹1,005.6 cr with its OMs and ULBs, and ₹0 cr before any signed OM', () => {
    claimsService.getStateClaimLetters.and.returnValue(
      of({ ...stateClaims, recommendedToDoe: { oms: 1, states: 1, ulbs: 34, amount: 10_056_000_000 } }),
    );
    let recommended = create()
      .componentInstance.stats()
      .find((stat) => stat.label === 'Recommended to DoE');
    expect([recommended?.value, recommended?.note]).toEqual(['₹1,005.6 cr', '1 OM · 34 ULBs']);

    TestBed.resetTestingModule();
    claimsService.getStateClaimLetters.and.returnValue(
      of({ ...stateClaims, recommendedToDoe: { oms: 0, states: 0, ulbs: 0, amount: 0 } }),
    );
    recommended = create()
      .componentInstance.stats()
      .find((stat) => stat.label === 'Recommended to DoE');
    expect([recommended?.value, recommended?.note]).toEqual(['₹0 cr', 'No signed OM yet']);
  });

  it('shows "--", not "Coming soon", for Recommended to DoE when the API has no figure yet', () => {
    // An API released before TS-1623 sends no figure.
    claimsService.getStateClaimLetters.and.returnValue(of({ ...stateClaims, recommendedToDoe: undefined }));

    const recommended = create()
      .componentInstance.stats()
      .find((stat) => stat.label === 'Recommended to DoE');

    expect([recommended?.value, recommended?.note]).toEqual(['--', '']);
  });

  it('lists the claim letters with View links for MoHUA and PMU (PMU read-only), and without them for DoE', () => {
    let host = create().nativeElement as HTMLElement;
    expect(host.querySelectorAll('.sd-claim').length).toBe(3);
    expect(host.querySelector('.sd-claim a')?.getAttribute('aria-label')).toBe('View claim letter CL/TR/2026-27/1-3');

    TestBed.resetTestingModule();
    isMohuaUser = false;
    isPmuUser = true;
    host = create().nativeElement as HTMLElement;
    expect(host.querySelector('.sd-claim a')).not.toBeNull();

    TestBed.resetTestingModule();
    isPmuUser = false; // DoE
    host = create().nativeElement as HTMLElement;
    expect(host.querySelectorAll('.sd-claim').length).toBe(3);
    expect(host.querySelector('.sd-claim a')).toBeNull();
  });

  it('links to Claim Eligibility beside "See all claims" for MoHUA and PMU, even before the first letter, and not for DoE', () => {
    const actions = (host: HTMLElement) =>
      Array.from(host.querySelectorAll('.sd-claims__actions a')).map((a) => a.textContent?.trim());
    let host = create().nativeElement as HTMLElement;
    expect(actions(host)).toEqual(['Claim eligibility', 'See all claims']);
    expect(host.querySelector('[data-cy="state-detail-eligibility-link"]')?.getAttribute('href')).toBe(
      '/claims-submission/state-1/ulb-eligibility',
    );

    TestBed.resetTestingModule();
    claimsService.getStateClaimLetters.and.returnValue(of({ ...stateClaims, claimLetters: [] }));
    isMohuaUser = false;
    isPmuUser = true;
    host = create().nativeElement as HTMLElement;
    expect(actions(host)).toEqual(['Claim eligibility']);

    TestBed.resetTestingModule();
    isPmuUser = false; // DoE
    host = create().nativeElement as HTMLElement;
    expect(host.querySelector('[data-cy="state-detail-eligibility-link"]')).toBeNull();
  });

  it('shows the real allocation, "--" for eligible and Recommended to DoE, and "Coming soon" for the letter figures when claims fail to load', () => {
    claimsService.getStateClaimLetters.and.returnValue(throwError(() => new Error('boom')));
    const stats = create().componentInstance.stats();

    expect(stats.map((stat) => [stat.label, stat.value])).toEqual([
      ['Annual Allocation', '₹130 cr'],
      ['Eligible Amount', '--'],
      ['Under Review by MoHUA', 'Coming soon'],
      ['Returned by MoHUA', 'Coming soon'],
      ['Approved by MoHUA', 'Coming soon'],
      ['Recommended to DoE', '--'],
    ]);
  });

  it('clears the earlier claim figures on Try again, so Recommended to DoE shows "--" until the new ones load', () => {
    detailService.getDetail.and.returnValue(throwError(() => new Error('network')));
    const fixture = create();
    expect(fixture.componentInstance.claims()).toBe(stateClaims);

    detailService.getDetail.and.returnValue(of(detail));
    claimsService.getStateClaimLetters.and.returnValue(NEVER);
    fixture.componentInstance.load();
    fixture.detectChanges();

    const recommended = fixture.componentInstance.stats().find((stat) => stat.label === 'Recommended to DoE');
    expect(fixture.componentInstance.claims()).toBeNull();
    expect([recommended?.value, recommended?.note]).toEqual(['--', '']);
  });

  it('links a state form to its read-only screen only when the API says MoHUA can open it', () => {
    const fixture = create();
    const conditions = fixture.componentInstance.conditions();

    expect(conditions[0].viewLink).toEqual(['review-state-submissions', 'state-1', 'sfc-status']);
    expect(conditions[1].viewLink).toBeNull();
    expect(conditions[2].viewLink).toEqual(['review-state-submissions', 'state-1', 'devolution-formula', '1']);
    expect(fixture.nativeElement.querySelectorAll('.sd-cond .sd-cond__pdf').length).toBe(2);
  });

  it('shows the status of a form that is not submitted instead of a tick', () => {
    const text: string = create().nativeElement.querySelector('.sd-cond')?.textContent ?? '';

    expect(text).toContain('Not Started');
    expect(text).toContain('In Progress');
  });

  it('ticks a form only once PMU approved it; one still with PMU (13) shows "Under Review by PMU" instead', () => {
    detailService.getDetail.and.returnValue(
      of({
        ...detail,
        forms: [
          { ...detail.forms[0], statusCode: 15, statusLabel: 'Under Review by MoHUA', completed: true, approved: true },
          { ...detail.forms[1], statusCode: 13, statusLabel: 'Under Review by PMU', completed: true, approved: false },
        ],
      }),
    );
    const items = Array.from(create().nativeElement.querySelectorAll('.sd-cond__item')) as HTMLElement[];

    expect(items[0].querySelector('.sd-cond__stamp')).not.toBeNull();
    expect(items[1].querySelector('.sd-cond__stamp')).toBeNull();
    expect(items[1].textContent).toContain('Under Review by PMU');
  });

  it('sorts and pages through the API, always from page 1 after a sort', () => {
    const fixture = openProgress(create());
    ulbsService.getUlbs.calls.reset();

    fixture.componentInstance.onPage({ pageIndex: 2, pageSize: 15, length: 50 });
    expect(ulbsService.getUlbs.calls.mostRecent().args[2]).toEqual(jasmine.objectContaining({ page: 3 }));

    fixture.componentInstance.onSort({ active: 'allocation', direction: 'desc' });
    expect(ulbsService.getUlbs.calls.mostRecent().args[2]).toEqual(
      jasmine.objectContaining({ page: 1, sortBy: 'allocation', sortDir: 'desc' }),
    );

    fixture.componentInstance.onSort({ active: 'allocation', direction: '' });
    expect(ulbsService.getUlbs.calls.mostRecent().args[2]).toEqual(
      jasmine.objectContaining({ sortBy: 'ulbName', sortDir: 'asc' }),
    );
  });

  it('waits for a pause in typing before searching', fakeAsync(() => {
    const fixture = openProgress(create());
    ulbsService.getUlbs.calls.reset();

    const type = (value: string) => fixture.componentInstance.onSearch({ target: { value } } as unknown as Event);
    type('chi');
    tick(100);
    type('chirala');
    tick(299);
    expect(ulbsService.getUlbs).not.toHaveBeenCalled();

    tick(1);
    expect(ulbsService.getUlbs).toHaveBeenCalledTimes(1);
    expect(ulbsService.getUlbs.calls.mostRecent().args[2]).toEqual(
      jasmine.objectContaining({ search: 'chirala', page: 1 }),
    );
  }));
  it('offers the State report download in the page header', () => {
    const fixture = create();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '.sd-head [data-cy="state-detail-download-report"]',
    );

    expect(button?.textContent).toContain('Download State report');
    expect(button?.disabled).toBeFalse();
  });

  it('asks for every ULB of the State for the report, and says so when they cannot be loaded', () => {
    ulbsService.getAllUlbs.and.returnValue(throwError(() => new Error('offline')));
    const fixture = create();
    const snackBar = fixture.debugElement.injector.get(MatSnackBar);
    spyOn(snackBar, 'open');

    fixture.componentInstance.downloadReport();

    expect(ulbsService.getAllUlbs).toHaveBeenCalledOnceWith('state-1', 'year-1');
    expect(snackBar.open).toHaveBeenCalledWith('Could not prepare the State report. Please try again.', 'Dismiss', {
      duration: 4000,
    });
    expect(fixture.componentInstance.preparingReport()).toBeFalse();
  });
});
