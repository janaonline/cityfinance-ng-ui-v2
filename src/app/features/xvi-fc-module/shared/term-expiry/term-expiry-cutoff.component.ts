import { Component, DestroyRef, computed, inject, input, output, signal } from '@angular/core';
import { TermExpiryView, addWindow, cutoffText, formatTermDay, windowLabel } from './term-expiry.models';

const CUSTOM = 'custom';
/** Chrome fires `change` on every digit typed (year 2028 comes as 0002, 0020, 0202, 2028): wait for a pause. */
export const TYPED_DAY_SETTLE_MS = 800;

/**
 * "Term ends before" for Elected Body: the formjson's windows plus "Pick a date", and one line saying how many
 * rows/ULBs the cutoff flags, with "Show only these". Actions (return, mark) go in as content.
 */
@Component({
  selector: 'app-term-expiry-cutoff',
  standalone: true,
  templateUrl: './term-expiry-cutoff.component.html',
  styleUrl: './term-expiry-cutoff.component.scss',
})
export class TermExpiryCutoffComponent {
  readonly view = input.required<TermExpiryView>();
  readonly count = input(0);
  /** "row" or "ULB". */
  readonly noun = input('row');
  readonly flaggedOnly = input(false);
  readonly disabled = input(false);

  readonly cutoffChange = output<string>();
  readonly flaggedOnlyChange = output<boolean>();

  readonly windows = computed(() =>
    this.view().filterWindows.flatMap((token) => {
      const iso = addWindow(this.view().today, token);
      return iso ? [{ token, iso, label: `${windowLabel(token)} (${formatTermDay(iso)})` }] : [];
    }),
  );
  /** Set by "Pick a date…" so the date box shows before a day is chosen. */
  private readonly pickingDate = signal(false);
  /** A typed day waiting for the pause (or blur / Enter) before it is sent. */
  private pendingDay: string | null = null;
  private pendingTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearPending());
  }
  /** The picked window, or "custom" for a date no window gives. */
  readonly selected = computed(() =>
    !this.pickingDate() && this.windows().some((w) => w.iso === this.view().cutoff) ? this.view().cutoff : CUSTOM,
  );
  readonly isCustom = computed(() => this.selected() === CUSTOM);
  readonly cutoffLabel = computed(() => cutoffText(this.view()));
  readonly nounText = computed(() => (this.count() === 1 ? this.noun() : `${this.noun()}s`));
  readonly verb = computed(() => (this.count() === 1 ? 'has' : 'have'));

  onPick(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    // "Pick a date" keeps the current cutoff until a day is chosen.
    this.pickingDate.set(value === CUSTOM);
    if (value !== CUSTOM) this.cutoffChange.emit(value);
  }

  /** Sends a real day from today on once typing pauses; a past or half-typed one waits for more digits. */
  onDate(event: Event): void {
    this.clearPending();
    const day = this.acceptableDay(event.target as HTMLInputElement);
    if (!day) return;
    this.pendingDay = day;
    this.pendingTimer = setTimeout(() => this.sendPending(), TYPED_DAY_SETTLE_MS);
  }

  /** Blur or Enter: send a waiting day now, or put a past / half-typed day back to the cutoff in use. */
  onDateDone(event: Event): void {
    if (this.pendingDay) {
      this.sendPending();
      return;
    }
    const input = event.target as HTMLInputElement;
    if (!this.acceptableDay(input)) input.value = this.view().cutoff;
  }

  toggleOnly(): void {
    this.flaggedOnlyChange.emit(!this.flaggedOnly());
  }

  /** A typed value can skip `min`, so the day is checked here too. */
  private acceptableDay(input: HTMLInputElement): string | null {
    const value = input.value;
    return input.validity.valid && /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= this.view().today ? value : null;
  }

  private sendPending(): void {
    const day = this.pendingDay;
    this.clearPending();
    if (day && day !== this.view().cutoff) this.cutoffChange.emit(day);
  }

  private clearPending(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = null;
    this.pendingDay = null;
  }
}
