/** Sections load one after another, so a restored position is held this long at most. */
const HOLD_MS = 10_000;
const USER_INPUT = ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown'] as const;

/**
 * Keeps `frame` at `top` while the page is still filling in (until then the position may not exist yet). Stops at the
 * user's first input or after 10 seconds, and then calls `onStop`. Returns a function that stops it. Call it outside
 * Angular's zone.
 */
export function holdScroll(frame: HTMLElement, top: number, onStop: () => void): () => void {
  const until = performance.now() + HOLD_MS;
  let request = 0;

  const stop = (): void => {
    cancelAnimationFrame(request);
    for (const type of USER_INPUT) document.removeEventListener(type, stop, true);
    onStop();
  };
  const hold = (): void => {
    if (Math.abs(frame.scrollTop - top) > 1) frame.scrollTop = top;
    if (performance.now() < until) request = requestAnimationFrame(hold);
    else stop();
  };

  for (const type of USER_INPUT) document.addEventListener(type, stop, { capture: true, passive: true });
  hold();
  return stop;
}
