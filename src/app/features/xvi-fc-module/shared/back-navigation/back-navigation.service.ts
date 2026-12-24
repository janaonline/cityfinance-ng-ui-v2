import { Location } from '@angular/common';
import { DestroyRef, Injectable, NgZone, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  NavigationStart,
  Router,
} from '@angular/router';
import { holdScroll } from './hold-scroll.util';

/** The page before the current one in the browser history; `name` is null when that page gave none. */
export interface CameFrom {
  name: string | null;
}

/** What a page tells the service about itself; both are read when the user leaves it. */
export interface PlaceOptions<T> {
  /** As "Back to ..." shows it. A section inside a page gives none. */
  name?: () => string | null | undefined;
  /** What the page needs to show itself again as it was left. */
  save?: () => T;
}

/** One browser history entry. */
interface HistoryEntry {
  url: string;
  cameFrom: CameFrom | null;
  /** Null until left, and for a page that does not keep its place: that one opens at the top. */
  scrollTop: number | null;
  places: ReadonlyMap<string, unknown>;
}

/** The navigation on its way. */
interface Arrival {
  id: number;
  /** Back or Forward, not a click on a link. */
  isHistory: boolean;
  replacesUrl: boolean;
  /** The entry Back or Forward returns to; null when it is not known (after a refresh). */
  returnsTo: HistoryEntry | null;
  /** That entry's places the arriving page has not asked for yet. */
  places: Map<string, unknown>;
}

const MAX_ENTRIES = 50;
/** Where `history.state` keeps the page load that wrote the entry. */
const PAGE_LOAD_KEY = 'xviFcPageLoad';

/**
 * Remembers, per browser history entry, where the user left a page and which page came before it, so Back returns to
 * the page they came from as they left it. In memory only: a refresh forgets it.
 *
 * Entries are found by the `navigationId` Angular keeps in `history.state`. Every navigation gives its entry a new id,
 * so an entry returned to is stored again under the new one. The ids start again after a refresh, so each entry is also
 * marked with the page load that wrote it.
 */
@Injectable({ providedIn: 'root' })
export class BackNavigationService {
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly zone = inject(NgZone);

  private readonly entries = new Map<number, HistoryEntry>();
  private readonly pages = new Map<string, PlaceOptions<unknown>>();
  private currentId: number | null = null;
  /** Differs for every load of the app. */
  private readonly pageLoad = performance.timeOrigin;
  private arrival: Arrival | null = null;
  /** Places the current page has not asked for yet: a section may load only when scrolled to. */
  private unread = new Map<string, unknown>();
  /** The name of the page being left, read while it is still on screen. */
  private leftName: string | null = null;
  private frame: () => HTMLElement | undefined = () => undefined;
  private held: { top: number; stop: () => void } | null = null;
  private goingBack = false;

  private readonly _cameFrom = signal<CameFrom | null>(null);
  /** Null when there is no earlier page to go back to: opened from a link, or refreshed. */
  readonly cameFrom = this._cameFrom.asReadonly();

  /** Called by the XVI FC shell: `frame` is its scrolling content pane. */
  connect(frame: () => HTMLElement | undefined, destroyRef: DestroyRef): void {
    this.frame = frame;
    this.router.events.pipe(takeUntilDestroyed(destroyRef)).subscribe((event) => {
      if (event instanceof NavigationStart) this.onStart(event);
      else if (event instanceof NavigationEnd) this.onEnd(event);
      else if (event instanceof NavigationCancel || event instanceof NavigationError) this.onStayed(event);
      // Back or Forward to the address already shown: Angular skips it without a NavigationStart.
      else if (event instanceof NavigationSkipped) this.goingBack = false;
    });
    destroyRef.onDestroy(() => this.reset());
  }

  /** True from `goBack` until that navigation is over. A leave guard need not ask then: the Back button already has. */
  get isGoingBack(): boolean {
    return this.goingBack;
  }

  /** Goes back one history entry. A second click while the first is still on its way is ignored. */
  goBack(): void {
    if (this.goingBack) return;
    this.goingBack = true;
    this.location.back();
  }

  /** Use `rememberPlace` in a component. Returns the function that takes the page out again. */
  join(key: string, options: PlaceOptions<unknown>): () => void {
    this.pages.set(key, options);
    return () => {
      if (this.pages.get(key) === options) this.pages.delete(key);
    };
  }

  /** The place saved under `key` when this page was left, once; null on a new page. */
  recall<T>(key: string): T | null {
    // The arriving page is created, and asks, before its navigation ends.
    const places = this.arrival?.places ?? this.unread;
    const place = places.get(key) as T | undefined;
    places.delete(key);
    return place ?? null;
  }

  private onStart(event: NavigationStart): void {
    this.saveCurrent();
    const restored = event.restoredState as ({ navigationId: number } & Record<string, unknown>) | null | undefined;
    // An entry from before a refresh can carry the id of a newer one.
    const isKnown = restored?.[PAGE_LOAD_KEY] === this.pageLoad;
    const returnsTo = (isKnown && this.entries.get(restored.navigationId)) || null;
    this.arrival = {
      id: event.id,
      isHistory: event.navigationTrigger !== 'imperative',
      replacesUrl: !!this.router.getCurrentNavigation()?.extras.replaceUrl,
      returnsTo,
      places: new Map(returnsTo?.places),
    };
  }

  private onEnd(event: NavigationEnd): void {
    const arrival = this.arrival?.id === event.id ? this.arrival : null;
    const left = this.currentId === null ? undefined : this.entries.get(this.currentId);
    const url = event.urlAfterRedirects;
    // Only the address of this entry changed (a filter kept in it): still the same page, opened from the same place.
    const sameEntry = !!left && !arrival?.isHistory && (arrival?.replacesUrl || left.url === url);

    let cameFrom: CameFrom | null;
    if (arrival?.isHistory) cameFrom = arrival.returnsTo?.cameFrom ?? null;
    else if (sameEntry) cameFrom = left.cameFrom;
    else cameFrom = left ? { name: this.leftName } : null;

    if (!sameEntry) this.unread = arrival?.places ?? new Map();
    else if (this.currentId !== null) this.entries.delete(this.currentId);
    this.currentId = event.id;
    this.entries.set(event.id, { url, cameFrom, scrollTop: null, places: new Map() });
    // Map keeps insertion order, so the first key is the oldest.
    if (this.entries.size > MAX_ENTRIES) this.entries.delete(this.entries.keys().next().value!);

    this._cameFrom.set(cameFrom);
    this.arrival = null;
    this.goingBack = false;
    this.markEntry();
    this.scrollTo(arrival?.returnsTo?.scrollTop ?? 0);
  }

  /** The navigation did not happen, so the page shown is still the current entry. */
  private onStayed(event: NavigationCancel | NavigationError): void {
    if (this.arrival?.id !== event.id) return;
    const { isHistory } = this.arrival;
    this.arrival = null;
    const isTakenOver =
      event instanceof NavigationCancel &&
      (event.code === NavigationCancellationCode.SupersededByNewNavigation ||
        event.code === NavigationCancellationCode.Redirect);
    if (isTakenOver) return; // the navigation that took over ends by itself

    this.goingBack = false;
    // Angular has written the page shown over the entry it writes back to, without our mark.
    this.markEntry();
    if (!isHistory) return;
    // Back or Forward had already moved to that entry, so the page named is no longer the one before this.
    const current = this.currentId === null ? undefined : this.entries.get(this.currentId);
    if (current) current.cameFrom = null;
    this._cameFrom.set(null);
  }

  private markEntry(): void {
    const state = this.location.getState() as Record<string, unknown> | null;
    this.location.replaceState(this.location.path(true), '', { ...state, [PAGE_LOAD_KEY]: this.pageLoad });
  }

  private saveCurrent(): void {
    const entry = this.currentId === null ? undefined : this.entries.get(this.currentId);
    if (!entry) return;

    const options = [...this.pages.entries()];
    this.leftName = options.map(([, page]) => page.name?.()).find((name) => !!name) ?? null;
    entry.places = new Map([
      ...this.unread,
      ...options.flatMap(([key, { save }]): [string, unknown][] => (save ? [[key, save()]] : [])),
    ]);
    // A page left before it filled in was still on its way to the held position.
    entry.scrollTop = options.length ? (this.held?.top ?? this.frame()?.scrollTop ?? null) : null;
  }

  private scrollTo(top: number): void {
    this.held?.stop();
    this.held = null;
    const frame = this.frame();
    if (!frame) return;
    frame.scrollTop = top;
    if (!top) return;
    this.zone.runOutsideAngular(() => {
      const stop = holdScroll(frame, top, () => (this.held = null));
      this.held = { top, stop };
    });
  }

  private reset(): void {
    this.held?.stop();
    this.held = null;
    this.frame = () => undefined;
    this.entries.clear();
    this.unread.clear();
    this.arrival = null;
    this.currentId = null;
    this.goingBack = false;
    this._cameFrom.set(null);
  }
}

/**
 * Keeps a page's place while the user looks at another one. Call it in a field initializer, before the fields that
 * start from it: it returns what `save` gave when the user left, or null on a new page.
 */
export function rememberPlace<T>(key: string, options: PlaceOptions<T>): T | null {
  const service = inject(BackNavigationService);
  inject(DestroyRef).onDestroy(service.join(key, options));
  return service.recall<T>(key);
}
