import { Component, computed, input, output, signal } from '@angular/core';
import { TermExpiryView, addWindow, cutoffText, formatTermDay, windowLabel } from './term-expiry.models';

const CUSTOM = 'custom';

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

  onDate(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) this.cutoffChange.emit(value);
  }

  toggleOnly(): void {
    this.flaggedOnlyChange.emit(!this.flaggedOnly());
  }
}
