import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { AmountDisplayModeService } from '../../../../../../core/services/amount-display-mode.service';
import { CLAIM_LETTER_INSTALLMENT, ClaimLetterInstallment } from '../../claim-letter.models';

export interface ClaimLetterSummaryTile {
  label: string;
  value: number;
  /** Highlights the one figure the page is about (e.g. "Balance Available for Claim"). */
  emphasized?: boolean;
}

const INSTALLMENT_ORDINAL: Record<ClaimLetterInstallment, string> = { 1: '1st', 2: '2nd' };

/** Tile labels shared by the list and detail pages. */
export const CLAIM_LETTER_TILE_LABELS = {
  available: 'Balance Available for Claim',
  total: `Total Allocation for ${INSTALLMENT_ORDINAL[CLAIM_LETTER_INSTALLMENT]} Installment`,
  underReview: 'Claims Under Review by MoHUA',
  draft: 'Claims in Draft',
} as const;

/** Acknowledged batches are still with MoHUA for the State, so the tile adds them in. */
export function claimsUnderReviewTotal(s: { totalAlreadyAcknowledged: number; totalClaimInProgress: number }): number {
  return s.totalAlreadyAcknowledged + s.totalClaimInProgress;
}

/** Share of the installment allocation, 1 decimal ("75%", "33.3%"); null without an allocation or a number.
 *  A rounded 0% or 100% shows only when exact, else "<0.1%", "-<0.1%", ">99.9%" or ">100%". */
export function allocationPercent(value: number, allocation: number | null | undefined): string | null {
  if (!allocation) return null;
  const pct = (value / allocation) * 100;
  if (!Number.isFinite(pct)) return null;
  const rounded = Math.round(pct * 10) / 10;
  if (rounded === 0 && pct !== 0) return pct > 0 ? '<0.1%' : '-<0.1%';
  if (rounded === 100 && pct !== 100) return pct < 100 ? '>99.9%' : '>100%';
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

/** Stat-tile row; the list, create and detail pages each pass their own tiles. */
@Component({
  selector: 'app-claim-letter-summary-tiles',
  templateUrl: './claim-letter-summary-tiles.component.html',
  styleUrl: './claim-letter-summary-tiles.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClaimLetterSummaryTilesComponent {
  readonly tiles = input.required<readonly ClaimLetterSummaryTile[]>();
  /** Total installment allocation; each tile shows its share of it. */
  readonly allocation = input<number | null | undefined>();

  readonly rows = computed(() => {
    const allocation = this.allocation();
    return this.tiles().map((tile) => ({ ...tile, percent: allocationPercent(tile.value, allocation) }));
  });

  private readonly amountDisplay = inject(AmountDisplayModeService);
  readonly formatAmount = (value: number | null | undefined) => this.amountDisplay.format(value, 'auto');
}
