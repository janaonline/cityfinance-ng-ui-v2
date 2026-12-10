import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { AfterViewInit, Component, ElementRef, OnDestroy, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { DalgoSelectComponent } from './dalgo-select/dalgo-select.component';
import { buildNativeFilters } from './dalgo-filters.util';
import {
  AppliedFilter,
  DASHBOARD_REGISTRY,
  DalgoRole,
  DashboardType,
  PROPERTY_TAX_DOWNLOAD_ROLES,
  resolveDashboardFilters,
} from './dalgo.config';
import { DataHubFilterOptions, DataHubFilters, PropertyTaxReportService } from './property-tax-report.service';
import { SupersetEmbedHandle, SupersetEmbedService } from './superset-embed.service';

type DalgoStatus = 'loading' | 'ready' | 'error';

/** How often the open dashboard tab is checked (the SDK has no tab-change event). */
export const ACTIVE_TAB_POLL_MS = 1000;

export const NO_FILTERS: DataHubFilters = { states: [], cities: [], years: [], indicators: [], headsOfAccount: [] };

/**
 * Data Hub: the Dalgo "Real-Time Municipal Finance" dashboard, embedded.
 *
 * For MoHUA and State users the page draws its own filter bar, a copy of Dalgo's (same filters, look,
 * cascading and Apply / Clear All), and Dalgo's own bar is hidden. It has to be ours because Dalgo's
 * Superset cannot tell the page which filters are picked inside it, and the Property Tax download must
 * use exactly the filters on screen (see PropertyTaxReportService). Applying filters re-embeds the
 * dashboard with them and reopens the same tab.
 */
@Component({
  selector: 'app-dalgo',
  imports: [DalgoSelectComponent, CdkOverlayOrigin, CdkConnectedOverlay],
  templateUrl: './dalgo.component.html',
  styleUrl: './dalgo.component.scss',
})
export class DalgoComponent implements AfterViewInit, OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly supersetEmbed = inject(SupersetEmbedService);
  private readonly propertyTaxReport = inject(PropertyTaxReportService);

  private readonly mountPoint = viewChild.required<ElementRef<HTMLElement>>('mountPoint');
  private readonly dashboard = DASHBOARD_REGISTRY[DashboardType.RT_MUNICIPAL_FINANCE];

  private embedded: SupersetEmbedHandle | null = null;
  private destroyed = false;
  private tabPoll: ReturnType<typeof setInterval> | null = null;
  /** Filters fixed by the user's profile (e.g. a State user's own state), applied on every embed. */
  private profileFilters: AppliedFilter[] = [];
  /** Deepest open tab, so a re-embed with new filters reopens it. */
  private activeTab: string | null = null;

  readonly status = signal<DalgoStatus>('loading');
  readonly errorMessage = signal('');
  readonly role = signal<DalgoRole | null>(null);

  /** Set when the filter options can't be loaded: the bar is then dropped (see loadFilterOptions). */
  readonly filterOptionsFailed = signal(false);
  /** MoHUA and State users get the Data Hub filter bar (and the download); ULB users don't. */
  readonly hasFilterBar = computed(() => {
    const role = this.role();
    return !!role && PROPERTY_TAX_DOWNLOAD_ROLES.includes(role) && !this.filterOptionsFailed();
  });
  /**
   * Show Dalgo's own filter bar instead: MoHUA always had it, so when our bar can't load MoHUA falls
   * back to it rather than losing filtering altogether.
   */
  private readonly useDalgoFilterBar = computed(() => this.role() === 'MOHUA' && this.filterOptionsFailed());
  /** Whether the dashboard on screen was embedded with Dalgo's own filter bar. */
  private embeddedWithDalgoBar = false;
  /** A State user's state is fixed, so only MoHUA picks states. */
  readonly canPickState = computed(() => this.role() === 'MOHUA');

  readonly filterOptions = signal<DataHubFilterOptions | null>(null);
  readonly selectedStates = signal<string[]>([]);
  readonly selectedCities = signal<string[]>([]);
  readonly selectedYears = signal<string[]>([]);
  readonly selectedIndicators = signal<string[]>([]);
  readonly selectedHeads = signal<string[]>([]);
  /** What the dashboard (and so the download) currently shows. */
  readonly appliedFilters = signal<DataHubFilters>(NO_FILTERS);
  readonly applying = signal(false);
  readonly moreFiltersOpen = signal(false);

  readonly morePositions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 6 },
    { originX: 'end', originY: 'bottom', overlayX: 'end', overlayY: 'top', offsetY: 6 },
  ];

  /** States the State filter narrows to (all of them for a State user, whose state is fixed). */
  private readonly scopedStates = computed(() => {
    const states = this.filterOptions()?.states ?? [];
    const picked = this.selectedStates();
    return this.canPickState() && picked.length ? states.filter((s) => picked.includes(s.name)) : states;
  });

  readonly stateOptions = computed(() => this.filterOptions()?.states.map((s) => s.name) ?? []);
  /** Like Dalgo's Year filter, narrowed by State: years that some city of the picked states has data for. */
  readonly yearOptions = computed(() => {
    const years = this.filterOptions()?.years ?? [];
    const withData = new Set(this.scopedStates().flatMap((s) => s.cities.flatMap((c) => c.years)));
    return years.filter((_, index) => withData.has(index));
  });
  /** Like Dalgo's City filter, narrowed by State and Year: cities with data in any picked year. */
  readonly cityOptions = computed(() => {
    const years = this.filterOptions()?.years ?? [];
    const picked = new Set(this.selectedYears().map((y) => years.indexOf(y)));
    const names = this.scopedStates().flatMap((s) =>
      s.cities.filter((c) => !picked.size || c.years.some((i) => picked.has(i))).map((c) => c.name),
    );
    return [...new Set(names)].sort((a, b) => a.localeCompare(b));
  });
  readonly indicatorOptions = computed(() => this.filterOptions()?.indicators ?? []);
  readonly headOptions = computed(() => this.filterOptions()?.headsOfAccount ?? []);

  /** Count on the "More filters" chip: Indicator / Revenue-Expenditure filters picked (applied or not). */
  readonly moreFiltersCount = computed(
    () => (this.selectedIndicators().length ? 1 : 0) + (this.selectedHeads().length ? 1 : 0),
  );
  readonly hasPendingChanges = computed(() => !sameFilters(this.draftFilters(), this.appliedFilters()));
  readonly hasAnyFilter = computed(
    () => !sameFilters(this.draftFilters(), NO_FILTERS) || !sameFilters(this.appliedFilters(), NO_FILTERS),
  );

  /** True while the Property Tax tab is open for a role that can download its report. */
  readonly showPropertyTaxDownload = signal(false);
  readonly downloading = signal(false);
  readonly downloadError = signal('');

  ngAfterViewInit(): void {
    void this.initialize();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.stopTabPoll();
    this.embedded?.unmount();
    this.embedded = null;
  }

  onStatesChange(states: string[]): void {
    this.selectedStates.set(states);
    this.pruneChildSelections();
  }

  onYearChange(years: string[]): void {
    // Kept in calendar order, as Dalgo lists them.
    const order = this.filterOptions()?.years ?? [];
    this.selectedYears.set([...years].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    this.pruneChildSelections();
  }

  /** Re-embeds the dashboard with the picked filters, staying on the open tab. */
  async applyFilters(): Promise<void> {
    // Before the first embed finishes, a second one would replace its iframe and leave it hanging.
    if (this.applying() || this.status() !== 'ready') return;
    this.applying.set(true);
    this.moreFiltersOpen.set(false);
    this.appliedFilters.set(this.draftFilters());
    try {
      await this.embedDashboard();
    } catch (error) {
      console.error('Failed to re-embed the dashboard with new filters:', error);
      this.fail('The dashboard could not be loaded with these filters. Please reload the page and try again.');
    } finally {
      this.applying.set(false);
    }
  }

  /** Clears every filter and shows the unfiltered dashboard, like Dalgo's "Clear All". */
  async clearFilters(): Promise<void> {
    this.selectedStates.set([]);
    this.selectedCities.set([]);
    this.selectedYears.set([]);
    this.selectedIndicators.set([]);
    this.selectedHeads.set([]);
    if (!sameFilters(this.appliedFilters(), NO_FILTERS)) await this.applyFilters();
  }

  /** Downloads the Property Tax Excel for the filters the dashboard currently shows. */
  async downloadPropertyTaxReport(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.downloadError.set('');
    try {
      await this.propertyTaxReport.download(this.appliedFilters());
    } catch (error) {
      console.error('Property Tax report download failed:', error);
      this.downloadError.set('The report could not be downloaded. Please try again.');
    } finally {
      this.downloading.set(false);
    }
  }

  /** Drops picked years or cities that the narrowed options no longer include. */
  private pruneChildSelections(): void {
    const years = new Set(this.yearOptions());
    this.selectedYears.update((picked) => picked.filter((y) => years.has(y)));
    const cities = new Set(this.cityOptions());
    this.selectedCities.update((picked) => picked.filter((c) => cities.has(c)));
  }

  private draftFilters(): DataHubFilters {
    return {
      states: this.canPickState() ? this.selectedStates() : [],
      cities: this.selectedCities(),
      years: this.selectedYears(),
      indicators: this.selectedIndicators(),
      headsOfAccount: this.selectedHeads(),
    };
  }

  private async initialize(): Promise<void> {
    try {
      await firstValueFrom(this.authService.waitForAuthReady());
      if (this.destroyed) return;

      const resolution = resolveDashboardFilters(this.authService.getCurrentUserSnapshot(), this.dashboard);
      if (!resolution.ok) {
        this.fail(resolution.reason);
        return;
      }
      this.role.set(resolution.role);
      this.profileFilters = resolution.filters;
      if (this.hasFilterBar()) void this.loadFilterOptions();

      await this.embedDashboard();
      if (this.destroyed) return;
      this.status.set('ready');
      if (this.hasFilterBar()) this.watchPropertyTaxTab();
      // The filter options may have failed while the first embed was loading.
      await this.reembedIfFilterBarChanged();
    } catch (error) {
      console.error('Failed to embed Superset dashboard:', error);
      this.fail('The dashboard could not be loaded. Please try again later.');
    }
  }

  private async loadFilterOptions(): Promise<void> {
    try {
      this.filterOptions.set(await firstValueFrom(this.propertyTaxReport.getFilterOptions()));
    } catch (error) {
      console.error('Data Hub filter options could not be loaded:', error);
      this.filterOptionsFailed.set(true);
      await this.reembedIfFilterBarChanged();
    }
  }

  /** Re-embeds (once the first embed is done) when MoHUA has to fall back to Dalgo's own filter bar. */
  private async reembedIfFilterBarChanged(): Promise<void> {
    if (this.status() !== 'ready' || this.useDalgoFilterBar() === this.embeddedWithDalgoBar) return;
    try {
      await this.embedDashboard();
    } catch (error) {
      console.error('Failed to re-embed the dashboard with its own filter bar:', error);
      this.fail('The dashboard could not be loaded. Please try again later.');
    }
  }

  /** (Re-)embeds the dashboard with the profile filters plus the applied filter bar selection. */
  private async embedDashboard(): Promise<void> {
    const applied = this.appliedFilters();
    const { stateFilter, cityFilter, yearFilter, indicatorFilter, headOfAccountFilter } = this.dashboard;
    const filters: AppliedFilter[] = [...this.profileFilters];
    if (applied.states.length) filters.push({ ...stateFilter, value: applied.states });
    if (applied.cities.length) filters.push({ ...cityFilter, value: applied.cities });
    if (applied.years.length) filters.push({ ...yearFilter, value: applied.years });
    if (applied.indicators.length) filters.push({ ...indicatorFilter, value: applied.indicators });
    if (applied.headsOfAccount.length) filters.push({ ...headOfAccountFilter, value: applied.headsOfAccount });

    const dalgoBar = this.useDalgoFilterBar();
    this.embedded?.unmount();
    this.embedded = null;
    this.embeddedWithDalgoBar = dalgoBar;
    const embedded = await this.supersetEmbed.embed({
      dashboardId: this.dashboard.id,
      mountPoint: this.mountPoint().nativeElement,
      filters: { expanded: dalgoBar, visible: dalgoBar },
      nativeFilters: buildNativeFilters(filters),
      initialTab: this.activeTab ?? undefined,
    });
    if (this.destroyed) {
      embedded.unmount();
      return;
    }
    this.embedded = embedded;
  }

  /** Shows the download button only while the Property Tax tab is open, and remembers the open tab. */
  private watchPropertyTaxTab(): void {
    const tabId = this.dashboard.propertyTaxTabId;
    let checking = false;
    const check = async () => {
      if (checking || !this.embedded) return;
      checking = true;
      try {
        const activeTabs = await this.embedded.getActiveTabs();
        if (this.destroyed) return;
        this.activeTab = activeTabs.at(-1) ?? null;
        this.showPropertyTaxDownload.set(!!tabId && activeTabs.includes(tabId));
      } catch {
        // The iframe may still be loading; try again on the next tick.
      } finally {
        checking = false;
      }
    };
    void check();
    this.tabPoll = setInterval(() => void check(), ACTIVE_TAB_POLL_MS);
  }

  private stopTabPoll(): void {
    if (this.tabPoll) clearInterval(this.tabPoll);
    this.tabPoll = null;
  }

  private fail(message: string): void {
    this.errorMessage.set(message);
    this.status.set('error');
  }
}

function sameFilters(a: DataHubFilters, b: DataHubFilters): boolean {
  const same = (x: string[], y: string[]) =>
    x.length === y.length && [...x].sort().join('\u0000') === [...y].sort().join('\u0000');
  return (
    same(a.states, b.states) &&
    same(a.cities, b.cities) &&
    same(a.years, b.years) &&
    same(a.indicators, b.indicators) &&
    same(a.headsOfAccount, b.headsOfAccount)
  );
}
