import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import {
  CLAIM_LETTER_TILE_LABELS,
  ClaimLetterSummaryTilesComponent,
  allocationPercent,
  claimsUnderReviewTotal,
} from './claim-letter-summary-tiles.component';

describe('claim letter tile labels and totals', () => {
  it('names the total after the installment', () => {
    expect(CLAIM_LETTER_TILE_LABELS.total).toBe('Total Allocation for 1st Installment');
  });

  it('counts acknowledged batches under review', () => {
    expect(claimsUnderReviewTotal({ totalAlreadyAcknowledged: 5, totalClaimInProgress: 3 })).toBe(8);
    expect(claimsUnderReviewTotal({ totalAlreadyAcknowledged: 0, totalClaimInProgress: 0 })).toBe(0);
  });
});

describe('allocationPercent', () => {
  it('drops a trailing .0 on whole values', () => {
    expect(allocationPercent(48.75, 65)).toBe('75%');
    expect(allocationPercent(65, 65)).toBe('100%');
    expect(allocationPercent(0, 65)).toBe('0%');
  });

  it('keeps one decimal otherwise', () => {
    expect(allocationPercent(1, 3)).toBe('33.3%');
    expect(allocationPercent(2, 3)).toBe('66.7%');
  });

  it('shows "<0.1%" for a non-zero amount that would round to 0', () => {
    expect(allocationPercent(0.0004, 1)).toBe('<0.1%');
    expect(allocationPercent(0.0005, 1)).toBe('0.1%');
  });

  it('keeps the sign of a negative remainder', () => {
    expect(allocationPercent(-5, 25)).toBe('-20%');
    expect(allocationPercent(-0.01, 100)).toBe('-<0.1%');
  });

  it('shows 100% only when the amount is exactly the allocation', () => {
    expect(allocationPercent(99.96, 100)).toBe('>99.9%');
    expect(allocationPercent(100.04, 100)).toBe('>100%');
    expect(allocationPercent(100, 100)).toBe('100%');
  });

  it('returns null without an allocation or an amount to compare', () => {
    expect(allocationPercent(10, 0)).toBeNull();
    expect(allocationPercent(10, null)).toBeNull();
    expect(allocationPercent(10, undefined)).toBeNull();
    expect(allocationPercent(NaN, 100)).toBeNull();
  });
});

describe('ClaimLetterSummaryTilesComponent', () => {
  let fixture: ComponentFixture<ClaimLetterSummaryTilesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ClaimLetterSummaryTilesComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ClaimLetterSummaryTilesComponent);
  });

  it('renders one tile per input entry, with its label and a whole-Rupee amount auto-scaled to Cr', () => {
    fixture.componentRef.setInput('tiles', [
      { label: 'Total Allocation', value: 250_000_000 },
      { label: 'Already Claimed', value: 50_000_000 },
    ]);
    fixture.detectChanges();

    const tiles = fixture.debugElement.queryAll(By.css('.summary-tile'));
    expect(tiles.length).toBe(2);
    expect(tiles[0].nativeElement.textContent).toContain('Total Allocation');
    expect(tiles[0].nativeElement.textContent).toContain('25 Cr');
    expect(tiles[1].nativeElement.textContent).toContain('Already Claimed');
    expect(tiles[1].nativeElement.textContent).toContain('5 Cr');
  });

  it('shows each tile as a share of the allocation, and no share without one', () => {
    const percents = () =>
      fixture.debugElement
        .queryAll(By.css('.summary-tile-percent'))
        .map((el) => (el.nativeElement.textContent as string).trim());

    fixture.componentRef.setInput('tiles', [
      { label: 'Total Allocation', value: 650_000_000 },
      { label: 'Balance Available', value: 487_500_000 },
      { label: 'Claims in Draft', value: 0 },
    ]);
    fixture.componentRef.setInput('allocation', 650_000_000);
    fixture.detectChanges();
    expect(percents()).toEqual(['(100%)', '(75%)', '(0%)']);

    fixture.componentRef.setInput('allocation', 0);
    fixture.detectChanges();
    expect(percents()).toEqual([]);
  });

  it('renders nothing when given an empty tile list', () => {
    fixture.componentRef.setInput('tiles', []);
    fixture.detectChanges();

    expect(fixture.debugElement.queryAll(By.css('.summary-tile')).length).toBe(0);
  });

  it('applies the emphasized class only to tiles flagged emphasized', () => {
    fixture.componentRef.setInput('tiles', [
      { label: 'Available to Claim', value: 15, emphasized: true },
      { label: 'Total Allocation', value: 25 },
    ]);
    fixture.detectChanges();

    const tiles = fixture.debugElement.queryAll(By.css('.summary-tile'));
    expect(tiles[0].nativeElement.classList).toContain('summary-tile-emphasized');
    expect(tiles[1].nativeElement.classList).not.toContain('summary-tile-emphasized');
  });
});
