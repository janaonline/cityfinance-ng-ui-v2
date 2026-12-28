import { Component, computed, input } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TermExpiry, termExpiryFullText, termExpiryText, termExpiryTooltip } from './term-expiry.models';

/**
 * An Elected Body term flag, shown only when the term has ended or ends before the cutoff:
 * - `chip`: short text ("Ends in 4 days") for the Elected Body Term column;
 * - `label`: the full text ("Elected body term ends in 4 days (26 Dec 2026)") beside a ULB name;
 * - `icon`: a clock with the full text on hover, for tight tables.
 */
@Component({
  selector: 'app-term-expiry-hint',
  standalone: true,
  imports: [MatTooltipModule],
  template: `
    @if (flagged(); as e) {
      @switch (mode()) {
        @case ('icon') {
          <i
            class="bi bi-clock-history term-icon"
            [class.term-icon--ended]="e.state === 'ENDED'"
            role="img"
            [attr.aria-label]="tooltip()"
            [matTooltip]="tooltip()"
            data-cy="term-expiry-icon"
          ></i>
        }
        @case ('label') {
          <span
            class="term-chip term-chip--label"
            [class.term-chip--ended]="e.state === 'ENDED'"
            [matTooltip]="tooltip()"
            [matTooltipDisabled]="tooltip() === fullText()"
            data-cy="term-expiry-label"
            >{{ fullText() }}</span
          >
        }
        @default {
          <span
            class="term-chip"
            [class.term-chip--ended]="e.state === 'ENDED'"
            [matTooltip]="tooltip()"
            data-cy="term-expiry-chip"
            >{{ text() }}</span
          >
        }
      }
    }
  `,
  styleUrl: './term-expiry.scss',
})
export class TermExpiryHintComponent {
  readonly expiry = input<TermExpiry | null | undefined>(null);
  readonly mode = input<'chip' | 'label' | 'icon'>('chip');

  readonly flagged = computed(() => {
    const e = this.expiry();
    return e && (e.state === 'ENDED' || e.state === 'FLAGGED') ? e : null;
  });
  readonly text = computed(() => {
    const e = this.flagged();
    return e ? termExpiryText(e) : '';
  });
  readonly fullText = computed(() => {
    const e = this.flagged();
    return e ? termExpiryFullText(e) : '';
  });
  readonly tooltip = computed(() => {
    const e = this.flagged();
    return e ? termExpiryTooltip(e) : '';
  });
}
