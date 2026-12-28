import { Injectable, inject } from '@angular/core';
import { embedDashboard } from '@superset-ui/embedded-sdk';
import { firstValueFrom } from 'rxjs';

import { SupersetService } from './superset.service';

export const SUPERSET_DOMAIN = 'https://janaagraha.dalgo.org';

export interface SupersetEmbedOptions {
  dashboardId: string;
  mountPoint: HTMLElement;
  /** Filter bar state; omit `visible` to leave Superset's default (shown). */
  filters: { expanded: boolean; visible?: boolean };
  /** Superset `native_filters` URL value (see `buildNativeFilters`). */
  nativeFilters?: string;
  /**
   * Tab to open first (a `TAB-…` id). Superset opens the tab named in the page's URL hash, so it is
   * added to the iframe URL. Used to stay on the same tab when the dashboard is re-embedded with new filters.
   */
  initialTab?: string;
}

export interface SupersetEmbedHandle {
  unmount: () => void;
  /** Ids of the dashboard tabs currently shown (e.g. `TAB-…`). */
  getActiveTabs: () => Promise<string[]>;
  /** URL of a permalink to the current view; the permalink stores the selected filters and tab. */
  getDashboardPermalink: (anchor: string) => Promise<string>;
}

/** Embeds a Superset dashboard in an iframe. Shared by the role-based and the public dashboards. */
@Injectable({ providedIn: 'root' })
export class SupersetEmbedService {
  private readonly supersetService = inject(SupersetService);

  async embed({
    dashboardId,
    mountPoint,
    filters,
    nativeFilters,
    initialTab,
  }: SupersetEmbedOptions): Promise<SupersetEmbedHandle> {
    // The SDK refreshes the guest token on a timer that its unmount() never clears. Once this embed is
    // unmounted, hand it a token request that never settles, so that timer chain stops (and makes no
    // more API calls) instead of piling up with every re-embed.
    let active = true;
    const pending = embedDashboard({
      id: dashboardId,
      supersetDomain: SUPERSET_DOMAIN,
      mountPoint,
      fetchGuestToken: () =>
        active ? firstValueFrom(this.supersetService.getGuestToken(dashboardId)) : new Promise<string>(() => undefined),
      dashboardUiConfig: {
        hideTitle: true,
        filters,
        ...(nativeFilters && { urlParams: { native_filters: nativeFilters } }),
      },
      iframeSandboxExtras: ['allow-top-navigation', 'allow-popups-to-escape-sandbox'],
    });

    // The SDK (0.1.3) creates the iframe synchronously, before its first await; point it at the tab
    // before the page loads. superset-embed.service.spec.ts pins this, so an SDK upgrade that changes it
    // fails the tests instead of silently losing the tab.
    if (initialTab && /^TAB-[\w-]+$/.test(initialTab)) {
      const created = mountPoint.querySelector('iframe');
      if (created?.src) created.src = `${created.src.split('#')[0]}#${initialTab}`;
    }
    let embedded: SupersetEmbedHandle;
    try {
      embedded = await pending;
    } catch (error) {
      active = false;
      throw error;
    }

    const iframe = mountPoint.querySelector('iframe');
    if (iframe) {
      iframe.width = '100%';
      iframe.height = '100%';
    }
    return {
      getActiveTabs: () => embedded.getActiveTabs(),
      getDashboardPermalink: (anchor: string) => embedded.getDashboardPermalink(anchor),
      unmount: () => {
        active = false;
        embedded.unmount();
      },
    };
  }
}
