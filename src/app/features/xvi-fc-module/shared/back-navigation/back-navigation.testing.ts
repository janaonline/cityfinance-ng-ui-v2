import { TestBed } from '@angular/core/testing';
import { BackNavigationService, PlaceOptions } from './back-navigation.service';

/**
 * For page specs: stands in for leaving a page and coming back, with no router. Call it before creating the page;
 * `leave()` saves the page on screen and returns its name, and the next one created gets those places back.
 */
export function fakePlaces(): { leave: () => string | null; saved: Map<string, unknown> } {
  const service = TestBed.inject(BackNavigationService);
  const pages = new Map<string, PlaceOptions<unknown>>();
  const saved = new Map<string, unknown>();
  spyOn(service, 'join').and.callFake((key: string, options: PlaceOptions<unknown>) => {
    pages.set(key, options);
    return () => undefined;
  });
  spyOn(service, 'recall').and.callFake(((key: string) => saved.get(key) ?? null) as typeof service.recall);
  return {
    saved,
    leave: () => {
      const options = [...pages.entries()];
      pages.clear();
      for (const [key, page] of options) if (page.save) saved.set(key, page.save());
      return options.map(([, page]) => page.name?.()).find((name) => !!name) ?? null;
    },
  };
}
