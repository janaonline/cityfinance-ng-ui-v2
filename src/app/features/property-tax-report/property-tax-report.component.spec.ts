import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { DEFAULT_SORT, PropertyTaxReportComponent, sortRows } from './property-tax-report.component';
import { PropertyTaxReportService, PropertyTaxStateUlbs, PropertyTaxSummary } from './property-tax-report.service';

const OPTIONS = {
  years: ['2022-23', '2023-24'],
  states: [
    { name: 'Kerala', cities: ['Kochi', 'Thrissur', 'Ramnagar'] },
    { name: 'Telangana', cities: ['Warangal', 'Ramnagar'] },
  ],
};

const ALL_STATES: PropertyTaxSummary = {
  years: ['2022-23', '2023-24'],
  states: [
    { name: 'Kerala', ulbCount: 2, values: [10.5, 12] },
    { name: 'Telangana', ulbCount: 1, values: [null, 3.25] },
  ],
  total: { ulbCount: 3, values: [10.5, 15.25] },
};

const KERALA: PropertyTaxSummary = {
  years: ALL_STATES.years,
  states: [ALL_STATES.states[0]],
  total: { ulbCount: 2, values: [10.5, 12] },
};

function page(rows: number): PropertyTaxStateUlbs {
  return {
    state: 'Kerala',
    years: ALL_STATES.years,
    total: rows,
    rows: Array.from({ length: rows }, (_, i) => ({
      id: `ulb-${i}`,
      lgdCode: String(i),
      name: `ULB ${i}`,
      values: [i % 3 === 0 ? null : i, 1],
      sources: ['Real-Time API'],
    })),
  };
}

describe('PropertyTaxReportComponent', () => {
  let fixture: ComponentFixture<PropertyTaxReportComponent>;
  let component: PropertyTaxReportComponent;
  let reports: jasmine.SpyObj<PropertyTaxReportService>;
  let currentUser: Record<string, unknown> | null;

  async function create(): Promise<void> {
    fixture = TestBed.createComponent(PropertyTaxReportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  const text = () => (fixture.nativeElement as HTMLElement).textContent ?? '';

  beforeEach(() => {
    currentUser = { role: 'MOHUA' };
    reports = jasmine.createSpyObj<PropertyTaxReportService>('PropertyTaxReportService', [
      'getFilterOptions',
      'getSummary',
      'getUlbs',
      'download',
    ]);
    reports.getFilterOptions.and.returnValue(of(OPTIONS));
    reports.getSummary.and.callFake((filters) => of(filters.states.length === 1 ? KERALA : ALL_STATES));
    reports.getUlbs.and.returnValue(of(page(30)));
    reports.download.and.resolveTo();

    TestBed.configureTestingModule({
      imports: [PropertyTaxReportComponent],
      providers: [
        { provide: PropertyTaxReportService, useValue: reports },
        {
          provide: AuthService,
          useValue: {
            waitForAuthReady: () => of({ isAuthenticated: true }),
            getCurrentUserSnapshot: () => currentUser,
          },
        },
      ],
    });
  });

  it('shows a loading message from the first moment, before the filter options arrive', () => {
    const pending = new Subject<typeof OPTIONS>();
    reports.getFilterOptions.and.returnValue(pending);
    fixture = TestBed.createComponent(PropertyTaxReportComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    expect(component.loading()).toBeTrue();
    expect(text()).toContain('Loading the report…');
    expect((fixture.nativeElement as HTMLElement).querySelector('.ptr-spinner')).not.toBeNull();
  });

  it('shows an "Updating the report…" loader over the table while a filtered run loads', async () => {
    await create();
    const pending = new Subject<PropertyTaxSummary>();
    reports.getSummary.and.returnValue(pending);
    component.setStates(['Kerala']);
    const running = component.run();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.ptr-updating')?.textContent).toContain('Updating the report…');
    expect(root.querySelector('.ptr-table')).not.toBeNull(); // the old figures stay underneath
    pending.next(KERALA);
    pending.complete();
    await running;
    fixture.detectChanges();
    expect(root.querySelector('.ptr-updating')).toBeNull();
  });

  it('shows a spinner and a note on Download Report while the Excel is prepared', async () => {
    await create();
    let finish!: () => void;
    reports.download.and.returnValue(new Promise<void>((resolve) => (finish = resolve)));
    const downloading = component.download();
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const button = root.querySelector<HTMLButtonElement>('.ptr-btn--download')!;
    expect(button.disabled).toBeTrue();
    expect(button.querySelector('.ptr-spinner')).not.toBeNull();
    expect(button.textContent).toContain('Preparing report…');
    expect(root.querySelector('.ptr-download-status')?.textContent).toContain('Building the Excel');
    finish();
    await downloading;
    fixture.detectChanges();
    expect(button.querySelector('.ptr-spinner')).toBeNull();
    expect(button.textContent!.trim()).toBe('Download Report');
    expect(root.querySelector('.ptr-download-status')).toBeNull();
  });

  it('shows every state with an All India total for MoHUA', async () => {
    await create();
    expect(reports.getSummary).toHaveBeenCalledWith({ states: [], cities: [], years: [] });
    expect(text()).toContain('Property tax collection, State-wise');
    expect(text()).not.toContain('Financial year'); // no Year filter on this page
    expect(text()).toContain('Kerala');
    expect(text()).toContain('All India total');
    // The ULB count is behind an info icon (tooltip), not on the row itself.
    expect(text()).not.toContain('2 ULBs');
    const info = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('.ptr-count-info'));
    expect(info.map((el) => el.getAttribute('aria-label'))).toEqual([
      '2 ULBs in Kerala',
      '1 ULB in Telangana',
      '3 ULBs in All India total',
    ]);
    expect(text()).toContain('15.25');
    expect(text()).toContain('N/A');
    expect(component.cityDisabled()).toBeTrue();
    expect(reports.getUlbs).not.toHaveBeenCalled();
  });

  it('loads every ULB of a state at once, A to Z, with no Source column', async () => {
    await create();
    await component.toggleState('Kerala');
    fixture.detectChanges();
    expect(reports.getUlbs).toHaveBeenCalledOnceWith(jasmine.anything(), 'Kerala');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('tr.ptr-row--ulb').length).toBe(30);
    const kerala = component.sortedUlbs()['Kerala']!;
    expect(kerala.slice(0, 3).map((r) => r.name)).toEqual(['ULB 0', 'ULB 1', 'ULB 2']);
    // ULB 10 after ULB 9, not after ULB 1.
    expect(component.sortedUlbs()['Kerala']![10].name).toBe('ULB 10');
    expect(root.querySelector('thead')!.textContent).not.toContain('Source');
    expect(root.querySelector('table')!.textContent).not.toContain('Real-Time API');
    expect(root.querySelector('table')!.textContent).not.toContain('Load');

    await component.toggleState('Kerala');
    expect(component.isExpanded('Kerala')).toBeFalse();
    expect(reports.getUlbs).toHaveBeenCalledTimes(1);
  });

  it('sorts by a column heading, and reverses on a second click', async () => {
    await create();
    await component.toggleState('Kerala');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const headings = () => Array.from(root.querySelectorAll<HTMLElement>('thead th'));
    expect(component.sort()).toEqual(DEFAULT_SORT);
    expect(headings().map((th) => th.getAttribute('aria-sort'))).toEqual(['ascending', 'none', 'none']);

    headings()[1].querySelector('button')!.click(); // 2022-23: highest first
    fixture.detectChanges();
    expect(component.sort()).toEqual({ key: 0, dir: 'desc' });
    expect(headings()[1].getAttribute('aria-sort')).toBe('descending');
    expect(component.sortedStates().map((s) => s.name)).toEqual(['Kerala', 'Telangana']); // N/A last
    const desc = component.sortedUlbs()['Kerala']!;
    expect(desc[0].name).toBe('ULB 29');
    expect(desc[desc.length - 1].values[0]).toBeNull();

    headings()[1].querySelector('button')!.click(); // lowest first, N/A still last
    fixture.detectChanges();
    const asc = component.sortedUlbs()['Kerala']!;
    expect(asc[0].name).toBe('ULB 1');
    expect(asc[asc.length - 1].values[0]).toBeNull();
    expect(component.sortedStates().map((s) => s.name)).toEqual(['Kerala', 'Telangana']);

    component.sortBy('name');
    component.sortBy('name'); // Z to A
    expect(component.sortedStates().map((s) => s.name)).toEqual(['Telangana', 'Kerala']);
    expect(component.sortIcon('name')).toBe('▼');
    expect(component.sortIcon(1)).toBe('↕');
  });

  it('keeps equal figures A to Z whichever way a year is sorted', () => {
    const rows = [
      { name: 'b', values: [1] },
      { name: 'A', values: [1] },
      { name: 'c', values: [null] },
      { name: 'd', values: [2] },
    ];
    expect(sortRows(rows, { key: 0, dir: 'desc' }).map((r) => r.name)).toEqual(['d', 'A', 'b', 'c']);
    expect(sortRows(rows, { key: 0, dir: 'asc' }).map((r) => r.name)).toEqual(['A', 'b', 'd', 'c']);
    expect(sortRows(rows, { key: 'name', dir: 'desc' }).map((r) => r.name)).toEqual(['d', 'c', 'b', 'A']);
  });

  it('shows the Property tax collection note with the data disclaimer, and no "How to read" text', async () => {
    await create();
    const info = (fixture.nativeElement as HTMLElement).querySelector('.ptr-info')!.textContent!;
    expect(info).toContain('Property tax collection = Property Tax + Water Tax + Sewerage Tax');
    expect(info).toContain('Disclaimer: Not all ULBs have data available.');
    expect(info).not.toContain('How to read');
  });

  it('lists a city name once when it exists in two picked states', async () => {
    await create();
    component.setStates(['Kerala', 'Telangana']);
    expect(component.cityOptions()).toEqual(['Kochi', 'Thrissur', 'Ramnagar', 'Warangal']);
  });

  it('ends a long ULB list with a Back to top button that scrolls back to the state row', async () => {
    await create();
    await component.toggleState('Kerala');
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const wrap = root.querySelector<HTMLElement>('.ptr-table-wrap')!;
    const scrollTo = spyOn(wrap, 'scrollTo');
    const top = root.querySelector<HTMLButtonElement>('.ptr-foot__btn')!;
    expect(top.getAttribute('aria-label')).toBe('Back to the top of Kerala');
    top.click();
    expect(scrollTo).toHaveBeenCalled();
    expect(document.activeElement?.textContent).toContain('Kerala');
  });

  it('has no footer row under a short ULB list', async () => {
    reports.getUlbs.and.returnValue(of(page(3)));
    await create();
    await component.toggleState('Kerala');
    fixture.detectChanges();
    expect(component.showFooter('Kerala')).toBeFalse();
    expect((fixture.nativeElement as HTMLElement).querySelector('.ptr-row--foot')).toBeNull();
  });

  it('applies the picked state and expands it straight away', async () => {
    await create();
    component.setStates(['Kerala']);
    expect(component.cityOptions()).toEqual(['Kochi', 'Thrissur', 'Ramnagar']);
    await component.run();
    fixture.detectChanges();
    expect(reports.getSummary).toHaveBeenCalledWith({ states: ['Kerala'], cities: [], years: [] });
    expect(component.title()).toBe('Kerala: property tax collection by ULB');
    expect(component.isExpanded('Kerala')).toBeTrue();
    expect(component.showTotal()).toBeFalse();
  });

  it('drops picked cities that leave the picked states', async () => {
    await create();
    component.setStates(['Kerala', 'Telangana']);
    component.draftCities.set(['Kochi', 'Warangal']);
    component.setStates(['Telangana']);
    expect(component.draftCities()).toEqual(['Warangal']);
  });

  it('pins a State user to their own state', async () => {
    currentUser = { role: 'STATE', stateName: 'Kerala' };
    reports.getSummary.and.returnValue(of(KERALA));
    await create();
    expect(component.isMohua()).toBeFalse();
    expect(component.ownState()).toBe('Kerala');
    expect(component.cityDisabled()).toBeFalse();
    // Their one state is always open, with no expand/collapse control.
    fixture.detectChanges();
    expect(component.isExpanded('Kerala')).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).querySelector('button.ptr-drill')).toBeNull();
    await component.toggleState('Kerala');
    expect(component.isExpanded('Kerala')).toBeTrue();
    expect(component.ulbs()['Kerala'].rows.length).toBe(30);
    expect(text()).not.toContain('click a State');
    component.draftStates.set(['Telangana']);
    await component.run();
    expect(reports.getSummary).toHaveBeenCalledWith({ states: [], cities: [], years: [] });
  });

  it('blocks State users outside the Data Hub states and ULB users', async () => {
    currentUser = { role: 'STATE', stateName: 'Goa' };
    await create();
    expect(text()).toContain('not available for your state');
    expect(reports.getFilterOptions).not.toHaveBeenCalled();

    currentUser = { role: 'ULB', stateName: 'Kerala' };
    await create();
    expect(text()).toContain('does not have access');
  });

  it('downloads with the applied filters and explains rate limiting', async () => {
    await create();
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.ptr-btn--download')!;
    expect(button.textContent!.trim()).toBe('Download Report');
    expect(button.classList).toContain('ptr-btn--primary'); // same colour as Run report
    await component.download();
    expect(reports.download).toHaveBeenCalledWith({ states: [], cities: [], years: [] });

    reports.download.and.rejectWith({ status: 429 });
    await component.download();
    expect(component.downloadError()).toContain('Too many downloads');
    expect(component.downloading()).toBeFalse();
  });

  it('shows an error with a retry when the summary fails', async () => {
    reports.getSummary.and.returnValue(throwError(() => new Error('boom')));
    await create();
    expect(component.error()).toContain('could not be loaded');
    expect(text()).toContain('Retry');
  });

  it('shows "Loading ULBs" while a state\u2019s ULBs load', async () => {
    await create();
    const pending = new Subject<PropertyTaxStateUlbs>();
    reports.getUlbs.and.returnValue(pending);
    const opening = component.toggleState('Kerala');
    fixture.detectChanges();
    const foot = (fixture.nativeElement as HTMLElement).querySelector('.ptr-foot')!.textContent!.replace(/\s+/g, ' ');
    expect(foot).toContain('Loading ULBs in Kerala');
    pending.next(page(30));
    pending.complete();
    await opening;
  });

  it('names the number of picked states in the breadcrumb and title', async () => {
    await create();
    component.setStates(['Kerala', 'Telangana']);
    await component.run();
    fixture.detectChanges();
    expect(component.title()).toBe('Property tax collection, 2 states');
    expect((fixture.nativeElement as HTMLElement).querySelector('.ptr-crumbs')!.textContent).toContain('2 states');
  });

  it('formats amounts in Indian style with two decimals', async () => {
    await create();
    expect(component.formatAmount(123456.789)).toBe('1,23,456.79');
    expect(component.formatAmount(null)).toBe('N/A');
    expect(component.formatAmount(0.004)).toBe('<0.01'); // a real amount, not zero
    expect(component.formatAmount(0)).toBe('0.00');
    expect(component.ulbCount(1)).toBe('1 ULB');
    expect(component.ulbCount(2)).toBe('2 ULBs');
  });

  it('shows a blocking message when the filter options cannot be loaded', async () => {
    reports.getFilterOptions.and.returnValue(throwError(() => new Error('down')));
    await create();
    expect(component.loading()).toBeFalse();
    expect(component.blockedMessage()).toContain('could not be loaded');
    expect(reports.getSummary).not.toHaveBeenCalled();
  });

  it('Reset clears the State and City filters and reloads every state', async () => {
    await create();
    component.setStates(['Kerala']);
    component.draftCities.set(['Kochi']);
    await component.run();
    await component.reset();
    expect(component.draftStates()).toEqual([]);
    expect(component.draftCities()).toEqual([]);
    expect(reports.getSummary).toHaveBeenCalledWith({ states: [], cities: [], years: [] });
    expect(component.summary()).toEqual(ALL_STATES);
  });

  it('breadcrumb India goes back to every state for MoHUA, and does nothing for a State user', async () => {
    await create();
    component.setStates(['Kerala']);
    await component.run();
    await component.showAllStates();
    expect(component.applied().states).toEqual([]);

    currentUser = { role: 'STATE', stateName: 'Kerala' };
    reports.getSummary.and.returnValue(of(KERALA));
    await create();
    reports.getSummary.calls.reset();
    await component.showAllStates();
    expect(reports.getSummary).not.toHaveBeenCalled();
  });

  it('breadcrumb state drops the City filter but keeps the state', async () => {
    await create();
    component.setStates(['Kerala']);
    component.draftCities.set(['Kochi']);
    await component.run();
    expect(component.title()).toBe('Kochi: property tax collection');
    await component.backToState();
    expect(component.applied()).toEqual({ states: ['Kerala'], cities: [], years: [] });
    expect(component.title()).toBe('Kerala: property tax collection by ULB');
  });

  it('collapses an open state for MoHUA without reloading its ULBs', async () => {
    await create();
    await component.toggleState('Kerala');
    expect(component.isExpanded('Kerala')).toBeTrue();
    await component.toggleState('Kerala');
    expect(component.isExpanded('Kerala')).toBeFalse();
    await component.toggleState('Kerala');
    expect(reports.getUlbs).toHaveBeenCalledTimes(1); // the loaded list is kept
  });

  it('shows an inline error with Retry when a state\u2019s ULBs fail', async () => {
    await create();
    reports.getUlbs.and.returnValue(throwError(() => new Error('boom')));
    await component.toggleState('Kerala');
    fixture.detectChanges();
    expect(component.ulbs()['Kerala'].error).toContain('could not be loaded');
    expect(component.showFooter('Kerala')).toBeTrue();
    expect((fixture.nativeElement as HTMLElement).querySelector('.ptr-foot')!.textContent).toContain('Retry');

    reports.getUlbs.and.returnValue(of(page(30)));
    await component.loadUlbs('Kerala');
    expect(component.ulbs()['Kerala'].error).toBe('');
    expect(component.ulbs()['Kerala'].rows.length).toBe(30);
    expect(component.showFooter('Nowhere')).toBeFalse();
  });

  it('does not ask for a state\u2019s ULBs twice while they load', async () => {
    await create();
    const pending = new Subject<PropertyTaxStateUlbs>();
    reports.getUlbs.and.returnValue(pending);
    const first = component.toggleState('Kerala');
    await component.loadUlbs('Kerala');
    expect(reports.getUlbs).toHaveBeenCalledTimes(1);
    pending.next(page(30));
    pending.complete();
    await first;
  });

  it('ignores ULB lists and summaries that arrive after the filters changed', async () => {
    await create();
    const ulbs = new Subject<PropertyTaxStateUlbs>();
    reports.getUlbs.and.returnValue(ulbs);
    const opening = component.toggleState('Kerala');
    const slowSummary = new Subject<PropertyTaxSummary>();
    reports.getSummary.and.returnValue(slowSummary);
    const oldRun = component.run();
    reports.getSummary.and.returnValue(of(KERALA));
    component.setStates(['Kerala']);
    reports.getUlbs.and.returnValue(of(page(3)));
    await component.run();

    ulbs.next(page(30));
    ulbs.complete();
    await opening;
    slowSummary.next(ALL_STATES);
    slowSummary.complete();
    await oldRun;

    expect(component.summary()).toEqual(KERALA);
    expect(component.ulbs()['Kerala'].rows.length).toBe(3);
    expect(component.loading()).toBeFalse();
  });

  it('keeps a failed ULB list quiet when the filters changed meanwhile', async () => {
    await create();
    const ulbs = new Subject<PropertyTaxStateUlbs>();
    reports.getUlbs.and.returnValue(ulbs);
    const opening = component.toggleState('Kerala');
    await component.run();
    ulbs.error(new Error('late'));
    await opening;
    expect(component.ulbs()['Kerala']).toBeUndefined();
  });

  it('explains a failed download that is not rate limiting, and ignores a second click meanwhile', async () => {
    await create();
    let finish!: () => void;
    reports.download.and.returnValue(new Promise<void>((resolve) => (finish = resolve)));
    const first = component.download();
    await component.download();
    expect(reports.download).toHaveBeenCalledTimes(1);
    finish();
    await first;

    reports.download.and.rejectWith(new Error('network'));
    await component.download();
    expect(component.downloadError()).toBe('The report could not be downloaded. Please try again.');
  });

  it('labels one year, no years, and the total row', async () => {
    reports.getSummary.and.returnValue(of({ ...ALL_STATES, years: ['2024-25'] }));
    await create();
    expect(component.yearRange()).toBe('2024-25');
    expect(component.totalLabel()).toBe('All India total');
    expect(component.showTotal()).toBeTrue();

    component.summary.set(null);
    expect(component.yearRange()).toBe('');
    expect(component.showTotal()).toBeFalse();
    expect(component.stateOptions()).toEqual(['Kerala', 'Telangana']);
    component.options.set(null);
    expect(component.stateOptions()).toEqual([]);
  });

  it('Back to top does nothing when the state row is not on screen', async () => {
    await create();
    expect(() => component.scrollToState('Nowhere')).not.toThrow();
  });

  it('treats a State user without a usable state name as having none', async () => {
    currentUser = { role: 'STATE', stateName: 42 };
    await create();
    expect(component.ownState()).toBe('');
    expect(text()).toContain('not available for your state');
  });
});
