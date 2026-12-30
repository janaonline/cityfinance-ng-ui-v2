import { DestroyRef, Directive, ElementRef, NgZone, afterNextRender, inject, output } from '@angular/core';

/** How far below the visible area the element may still be when it counts as near. */
const NEAR_PX = 800;

/** The pane that scrolls `element`; null for the window. */
function scrollParent(element: HTMLElement): HTMLElement | null {
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
  }
  return null;
}

/**
 * For infinite scroll: put it on an empty element below the list. It emits once, when the user gets near that element.
 * Show the element only while more rows can load: it is then created again after each load, and emits again if the rows
 * did not fill the screen.
 */
@Directive({ selector: '[appNearEnd]' })
export class NearEndDirective {
  readonly appNearEnd = output<void>();

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const zone = inject(NgZone);
    let observer: IntersectionObserver | undefined;
    inject(DestroyRef).onDestroy(() => observer?.disconnect());

    afterNextRender(() =>
      zone.runOutsideAngular(() => {
        observer = new IntersectionObserver(
          (entries) => {
            if (!entries.some((entry) => entry.isIntersecting)) return;
            observer?.disconnect();
            zone.run(() => this.appNearEnd.emit());
          },
          // The margin counts only for the root, so that has to be the pane, not the window around it.
          { root: scrollParent(host), rootMargin: `0px 0px ${NEAR_PX}px 0px` },
        );
        observer.observe(host);
      }),
    );
  }
}
