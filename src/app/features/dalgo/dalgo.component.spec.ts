import { ComponentFixture, TestBed, discardPeriodicTasks, fakeAsync, flush, tick } from '@angular/core/testing';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { of, throwError } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { buildNativeFilters } from './dalgo-filters.util';
import {
  CITY_FILTER_ID,
  DASHBOARD_REGISTRY,
  DashboardType,
  PROPERTY_TAX_TAB_ID,
  STATE_FILTER_ID,
  YEAR_FILTER_ID,
  INDICATOR_FILTER_ID,
  HEAD_OF_ACCOUNT_FILTER_ID,
} from './dalgo.config';
import { ACTIVE_TAB_POLL_MS, DalgoComponent, NO_FILTERS } from './dalgo.component';
import { DataHubFilterOptions, PropertyTaxReportService } from './property-tax-report.service';
import { SupersetEmbedHandle, SupersetEmbedService } from './superset-embed.service';

describe('DalgoComponent', () => {
  let fixture: ComponentFixture<DalgoComponent>;
  let component: DalgoComponent;
  let embedService: jasmine.SpyObj<SupersetEmbedService>;
  let embedded: jasmine.SpyObj<SupersetEmbedHandle>;
  let reportService: jasmine.SpyObj<PropertyTaxReportService>;
  let activeTabs: string[];
  const dashboardId = DASHBOARD_REGISTRY[DashboardType.RT_MUNICIPAL_FINANCE].id;
  const hidden = { expanded: false, visible: false };

  // Rajam has data in 2024-25 only, Adoni in both years, Kochi in 2023-24 only.
  const options: DataHubFilterOptions = {
    years: ['2023-24', '2024-25'],
    states: [
      {
        name: 'Andhra Pradesh',
        cities: [
          { name: 'Adoni Municipality', years: [0, 1] },
          { name: 'Rajam Municipality', years: [1] },
        ],
      },
      { name: 'Kerala', cities: [{ name: 'Kochi Municipal Corporation', years: [0] }] },
    ],
    indicators: ['Tax revenue', 'Establishment expenses'],
    headsOfAccount: ['Revenue', 'Expenditure'],
  };

  async function create(user: unknown, embed?: () => Promise<SupersetEmbedHandle>): Promise<void> {
    activeTabs = ['TAB-4aGONLDeezhWQ7L3UUl3f'];
    embedded = jasmine.createSpyObj<SupersetEmbedHandle>('SupersetEmbedHandle', [
      'unmount',
      'getActiveTabs',
      'getDashboardPermalink',
    ]);
    embedded.getActiveTabs.and.callFake(() => Promise.resolve(activeTabs));
    embedService = jasmine.createSpyObj<SupersetEmbedService>('SupersetEmbedService', ['embed']);
    embedService.embed.and.callFake(embed ?? (() => Promise.resolve(embedded)));
    reportService = jasmine.createSpyObj<PropertyTaxReportService>('PropertyTaxReportService', [
      'getFilterOptions',
      'download',
    ]);
    reportService.getFilterOptions.and.returnValue(of(options));
    reportService.download.and.resolveTo();

    await TestBed.configureTestingModule({
      imports: [DalgoComponent, NoopAnimationsModule],
      providers: [
        {
          provide: AuthService,
          useValue: { waitForAuthReady: () => of({}), getCurrentUserSnapshot: () => user },
        },
        { provide: SupersetEmbedService, useValue: embedService },
        { provide: PropertyTaxReportService, useValue: reportService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(DalgoComponent);
    component = fixture.componentInstance;
  }

  /** Runs init (auth wait, embed, first tab check) inside fakeAsync. */
  function init(): void {
    fixture.detectChanges();
    flush();
    fixture.detectChanges();
  }

  const el = (selector: string): HTMLElement | null => fixture.nativeElement.querySelector(selector);
  const labels = (): string[] =>
    [...fixture.nativeElement.querySelectorAll('.dh-bar__filters > .dh-filter .dh-filter__label')].map((l) =>
      (l as HTMLElement).textContent!.trim(),
    );

  it('shows an error and embeds nothing when the state name is missing for a State user', fakeAsync(async () => {
    await create({ role: 'STATE', name: 'Fc state' });
    init();

    expect(component.status()).toBe('error');
    expect(fixture.nativeElement.textContent).toContain('state could not be determined');
    expect(embedService.embed).not.toHaveBeenCalled();
    expect(el('.dh-bar')).toBeNull();
  }));

  it('shows an error for an unsupported role', fakeAsync(async () => {
    await create({ role: 'ADMIN', name: 'Admin' });
    init();

    expect(component.status()).toBe('error');
    expect(embedService.embed).not.toHaveBeenCalled();
  }));

  it('blocks a State user from a state without data', fakeAsync(async () => {
    await create({ role: 'STATE', name: 'Fc state', stateName: 'Maharashtra' });
    init();

    expect(component.status()).toBe('error');
    expect(fixture.nativeElement.textContent).toContain('not available for your state yet');
    expect(embedService.embed).not.toHaveBeenCalled();
  }));

  it("MoHUA: hides Dalgo's filter bar and shows the Data Hub filter bar with a State picker", fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    expect(embedService.embed).toHaveBeenCalledOnceWith({
      dashboardId,
      mountPoint: jasmine.any(HTMLElement),
      filters: hidden,
      nativeFilters: '',
      initialTab: undefined,
    });
    expect(component.status()).toBe('ready');
    expect(el('.dh-bar')).not.toBeNull();
    expect(labels()).toEqual(['State', 'Year', 'City']);
    expect(el('.dh-more')).not.toBeNull();
    expect(component.stateOptions()).toEqual(['Andhra Pradesh', 'Kerala']);
    discardPeriodicTasks();
  }));

  it('State: pre-applies the state and shows City and Year only', fakeAsync(async () => {
    await create({ role: 'STATE', name: 'Fc state', stateName: 'Telangana' });
    init();

    expect(embedService.embed).toHaveBeenCalledOnceWith({
      dashboardId,
      mountPoint: jasmine.any(HTMLElement),
      filters: hidden,
      nativeFilters: buildNativeFilters([{ id: STATE_FILTER_ID, column: 'state', value: 'Telangana' }]),
      initialTab: undefined,
    });
    expect(labels()).toEqual(['Year', 'City']);
    // A State user's city list is all of their (single) state's cities, no state pick needed.
    expect(component.cityOptions()).toEqual([
      'Adoni Municipality',
      'Kochi Municipal Corporation',
      'Rajam Municipality',
    ]);
    discardPeriodicTasks();
  }));

  it('ULB: pre-applies the state and the ULB name, with no filter bar and no download', fakeAsync(async () => {
    await create({ role: 'ULB', name: 'Greater Hyderabad Municipal Corporation', stateName: 'Telangana' });
    activeTabs = [PROPERTY_TAX_TAB_ID];
    init();
    tick(ACTIVE_TAB_POLL_MS);
    fixture.detectChanges();

    expect(embedService.embed).toHaveBeenCalledOnceWith({
      dashboardId,
      mountPoint: jasmine.any(HTMLElement),
      filters: hidden,
      nativeFilters: buildNativeFilters([
        { id: STATE_FILTER_ID, column: 'state', value: 'Telangana' },
        { id: CITY_FILTER_ID, column: 'ulb', value: 'Greater Hyderabad Municipal Corporation' },
      ]),
      initialTab: undefined,
    });
    expect(el('.dh-bar')).toBeNull();
    expect(reportService.getFilterOptions).not.toHaveBeenCalled();
    expect(embedded.getActiveTabs).not.toHaveBeenCalled();
  }));

  it('shows Download Report only while the Property Tax tab is open', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    expect(el('.dh-btn--download')).toBeNull();

    activeTabs = [PROPERTY_TAX_TAB_ID];
    tick(ACTIVE_TAB_POLL_MS);
    fixture.detectChanges();
    expect(el('.dh-btn--download')).not.toBeNull();

    activeTabs = ['TAB-ip5SHWsSQP-PqfvO2-nOx'];
    tick(ACTIVE_TAB_POLL_MS);
    fixture.detectChanges();
    expect(el('.dh-btn--download')).toBeNull();
    discardPeriodicTasks();
  }));

  it('Apply re-embeds the dashboard with the picked filters and keeps the open tab', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    activeTabs = [PROPERTY_TAX_TAB_ID];
    tick(ACTIVE_TAB_POLL_MS);

    component.onStatesChange(['Andhra Pradesh']);
    component.onYearChange(['2024-25']);
    component.selectedCities.set(['Rajam Municipality']);
    component.selectedIndicators.set(['Tax revenue']);
    component.selectedHeads.set(['Revenue']);
    expect(component.hasPendingChanges()).toBeTrue();
    void component.applyFilters();
    flush();

    expect(embedded.unmount).toHaveBeenCalledTimes(1);
    expect(embedService.embed).toHaveBeenCalledTimes(2);
    expect(embedService.embed.calls.mostRecent().args[0]).toEqual({
      dashboardId,
      mountPoint: jasmine.any(HTMLElement),
      filters: hidden,
      nativeFilters: buildNativeFilters([
        { id: STATE_FILTER_ID, column: 'state', value: ['Andhra Pradesh'] },
        { id: CITY_FILTER_ID, column: 'ulb', value: ['Rajam Municipality'] },
        { id: YEAR_FILTER_ID, column: 'year', value: ['2024-25'] },
        { id: INDICATOR_FILTER_ID, column: 'filterlineitemname', value: ['Tax revenue'] },
        { id: HEAD_OF_ACCOUNT_FILTER_ID, column: 'headOfAccount', value: ['Revenue'] },
      ]),
      initialTab: PROPERTY_TAX_TAB_ID,
    });
    expect(component.appliedFilters()).toEqual({
      states: ['Andhra Pradesh'],
      cities: ['Rajam Municipality'],
      years: ['2024-25'],
      indicators: ['Tax revenue'],
      headsOfAccount: ['Revenue'],
    });
    expect(component.hasPendingChanges()).toBeFalse();
    expect(component.moreFiltersCount()).toBe(2);
    discardPeriodicTasks();
  }));

  it('drops picked cities that no longer belong to a picked state', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    component.onStatesChange(['Andhra Pradesh', 'Kerala']);
    component.selectedCities.set(['Rajam Municipality', 'Kochi Municipal Corporation']);
    component.onStatesChange(['Kerala']);

    expect(component.selectedCities()).toEqual(['Kochi Municipal Corporation']);
    discardPeriodicTasks();
  }));

  it('narrows Year by State and City by State and Year, like Dalgo', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    expect(component.yearOptions()).toEqual(['2023-24', '2024-25']);
    expect(component.cityOptions().length).toBe(3);

    component.onStatesChange(['Kerala']);
    expect(component.yearOptions()).toEqual(['2023-24']);
    expect(component.cityOptions()).toEqual(['Kochi Municipal Corporation']);

    component.onStatesChange(['Andhra Pradesh']);
    component.onYearChange(['2024-25']);
    expect(component.cityOptions()).toEqual(['Adoni Municipality', 'Rajam Municipality']);
    component.onYearChange(['2023-24']);
    expect(component.cityOptions()).toEqual(['Adoni Municipality']);
    discardPeriodicTasks();
  }));

  it('picks several years, kept in calendar order, and lists cities with data in any of them', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    component.onStatesChange(['Andhra Pradesh', 'Kerala']);
    component.onYearChange(['2024-25', '2023-24']);

    expect(component.selectedYears()).toEqual(['2023-24', '2024-25']);
    expect(component.cityOptions()).toEqual([
      'Adoni Municipality',
      'Kochi Municipal Corporation',
      'Rajam Municipality',
    ]);
    void component.applyFilters();
    flush();
    expect(embedService.embed.calls.mostRecent().args[0].nativeFilters).toBe(
      buildNativeFilters([
        { id: STATE_FILTER_ID, column: 'state', value: ['Andhra Pradesh', 'Kerala'] },
        { id: YEAR_FILTER_ID, column: 'year', value: ['2023-24', '2024-25'] },
      ]),
    );
    discardPeriodicTasks();
  }));

  it('drops a picked year the newly picked states have no data for', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    component.onYearChange(['2024-25']);
    component.onStatesChange(['Kerala']);

    expect(component.selectedYears()).toEqual([]);
    discardPeriodicTasks();
  }));

  it('Clear all resets every filter and re-embeds the unfiltered dashboard', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    component.onStatesChange(['Kerala']);
    component.selectedHeads.set(['Revenue']);
    void component.applyFilters();
    flush();

    void component.clearFilters();
    flush();

    expect(component.appliedFilters()).toEqual(NO_FILTERS);
    expect(component.selectedStates()).toEqual([]);
    expect(component.selectedHeads()).toEqual([]);
    expect(embedService.embed.calls.mostRecent().args[0].nativeFilters).toBe('');
    discardPeriodicTasks();
  }));

  it('downloads the report for the applied filters, not unapplied picks', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    component.onStatesChange(['Kerala']);
    void component.applyFilters();
    flush();
    component.onYearChange(['2023-24']); // picked but not applied

    void component.downloadPropertyTaxReport();
    flush();

    expect(reportService.download).toHaveBeenCalledOnceWith({ ...NO_FILTERS, states: ['Kerala'] });
    expect(component.downloading()).toBeFalse();
    expect(component.downloadError()).toBe('');
    discardPeriodicTasks();
  }));

  it('ignores Apply until the first embed has finished', fakeAsync(async () => {
    let resolveFirst!: (h: SupersetEmbedHandle) => void;
    await create({ role: 'MoHUA', name: 'MoHUA' }, () => new Promise((r) => (resolveFirst = r)));
    fixture.detectChanges();
    tick();

    component.onStatesChange(['Kerala']);
    void component.applyFilters();
    tick();
    expect(embedService.embed).toHaveBeenCalledTimes(1);

    resolveFirst(embedded);
    flush();
    expect(component.status()).toBe('ready');
    discardPeriodicTasks();
  }));

  it('shows an error (not a blank dashboard) when re-embedding after Apply fails', fakeAsync(async () => {
    spyOn(console, 'error');
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    embedService.embed.and.rejectWith(new Error('guest token 500'));

    component.onStatesChange(['Kerala']);
    void component.applyFilters();
    flush();

    expect(component.status()).toBe('error');
    expect(component.errorMessage()).toContain('could not be loaded with these filters');
    expect(component.applying()).toBeFalse();
    discardPeriodicTasks();
  }));

  it("MoHUA falls back to Dalgo's own filter bar when the filter options can't load", fakeAsync(async () => {
    spyOn(console, 'error');
    await create({ role: 'MoHUA', name: 'MoHUA' });
    reportService.getFilterOptions.and.returnValue(throwError(() => new Error('500')));
    init();
    fixture.detectChanges();

    expect(component.hasFilterBar()).toBeFalse();
    expect(el('.dh-bar')).toBeNull();
    expect(embedService.embed.calls.mostRecent().args[0].filters).toEqual({ expanded: true, visible: true });
    discardPeriodicTasks();
  }));

  it('State users just lose the filter bar when the filter options cannot load', fakeAsync(async () => {
    spyOn(console, 'error');
    await create({ role: 'STATE', name: 'Fc state', stateName: 'Telangana' });
    reportService.getFilterOptions.and.returnValue(throwError(() => new Error('500')));
    init();

    expect(component.hasFilterBar()).toBeFalse();
    expect(embedService.embed).toHaveBeenCalledTimes(1);
    expect(embedService.embed.calls.mostRecent().args[0].filters).toEqual(hidden);
    discardPeriodicTasks();
  }));

  it('counts picked More filters on the chip before Apply', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();

    component.selectedIndicators.set(['Tax revenue']);
    expect(component.moreFiltersCount()).toBe(1);
    component.selectedHeads.set(['Revenue']);
    expect(component.moreFiltersCount()).toBe(2);
    discardPeriodicTasks();
  }));

  it('shows a message when the download fails', fakeAsync(async () => {
    spyOn(console, 'error');
    await create({ role: 'MoHUA', name: 'MoHUA' });
    reportService.download.and.rejectWith(new Error('500'));
    init();

    void component.downloadPropertyTaxReport();
    flush();

    expect(component.downloadError()).toContain('could not be downloaded');
    expect(component.downloading()).toBeFalse();
    discardPeriodicTasks();
  }));

  it('shows an error when the dashboard cannot be embedded', fakeAsync(async () => {
    spyOn(console, 'error');
    await create({ role: 'MoHUA', name: 'MoHUA' }, () => Promise.reject(new Error("Couldn't connect to Superset")));
    init();

    expect(component.status()).toBe('error');
    expect(fixture.nativeElement.textContent).toContain('could not be loaded');
  }));

  it('unmounts the dashboard and stops watching tabs when destroyed', fakeAsync(async () => {
    await create({ role: 'MoHUA', name: 'MoHUA' });
    init();
    const calls = embedded.getActiveTabs.calls.count();

    fixture.destroy();
    tick(ACTIVE_TAB_POLL_MS * 3);

    expect(embedded.unmount).toHaveBeenCalledTimes(1);
    expect(embedded.getActiveTabs.calls.count()).toBe(calls);
  }));
});
