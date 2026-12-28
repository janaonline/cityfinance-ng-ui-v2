import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatButtonToggleModule } from '@angular/material/button-toggle';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatTooltipModule } from '@angular/material/tooltip';
import { debounceTime, distinctUntilChanged, map } from 'rxjs';
import { AmountDisplayModeService } from '../../../../../../core/services/amount-display-mode.service';
import { CLAIM_LETTER_MAX_ULBS, ClaimLetterInstallment, ClaimLetterUlbOption } from '../../claim-letter.models';
import { ClaimLetterService } from '../../claim-letter.service';
import {
  buildExemptionBadges,
  formatClaimLetterBatchLabel,
  humanizeToken,
  inAnotherLetterText,
} from '../../claim-letter.utils';
import { TermExpiryHintComponent } from '../../../../shared/term-expiry/term-expiry-hint.component';

export type ClaimLetterEligibilityFilter = 'ALL' | 'ELIGIBLE' | 'INELIGIBLE' | 'IN_OTHER_BATCH';

export interface ClaimLetterUlbPickerDialogData {
  stateId: string;
  yearId: string;
  installment: ClaimLetterInstallment;
  /** Already in this draft's table, so disabled even when eligible. */
  excludeUlbIds: string[];
  /** Lets this draft's own locked ULBs show as selectable; undefined in create mode. */
  claimLetterId?: string;
  /** The last draft: the picker notes the ULBs still in no claim letter, which block its submit while the
   *  last-letter rule is on. */
  isFinalBatch?: boolean;
  /** formjson 26 switch (on unless false): off, those ULBs don't block the submit but lose their place. */
  lastLetterNeedsAllUlbs?: boolean;
}

const CLAIM_LETTER_ULB_PICKER_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 150;

const EMPTY_SEARCH_MESSAGE = 'No ULBs found for the current search.';
const EMPTY_FILTER_MESSAGES: Record<ClaimLetterEligibilityFilter, string> = {
  ALL: 'No ULBs found.',
  ELIGIBLE: 'No eligible ULBs.',
  INELIGIBLE: 'No ineligible ULBs.',
  IN_OTHER_BATCH: 'No ULBs are in another batch.',
};

/** Same rules as the backend's `eligibilityFilter`. */
function matchesFilter(option: ClaimLetterUlbOption, filter: ClaimLetterEligibilityFilter): boolean {
  if (filter === 'ELIGIBLE') return option.eligible;
  if (filter === 'INELIGIBLE') return !option.eligible && !option.claimedInBatch;
  if (filter === 'IN_OTHER_BATCH') return option.claimedInBatch !== null;
  return true;
}

const ulbsAre = (n: number) => (n === 1 ? 'ULB is' : 'ULBs are');

/** Same rule as the backend's search: a case-insensitive substring of name, Census Code or SB Code. */
function matchesSearch(option: ClaimLetterUlbOption, lowerTerm: string): boolean {
  return [option.ulbName, option.censusCode, option.sbCode].some((v) => !!v && v.toLowerCase().includes(lowerTerm));
}

/** Review list over every ULB of the State, loaded in one call (at most `CLAIM_LETTER_MAX_ULBS`) and then
 *  searched, filtered and paged locally. Every eligible ULB not already in the draft's table is selected on
 *  load and cannot be unticked (TS-1516): a claim letter takes all of them, and confirming adds them all. */
@Component({
  selector: 'app-claim-letter-ulb-picker-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatButtonModule,
    MatButtonToggleModule,
    MatTooltipModule,
    TermExpiryHintComponent,
  ],
  templateUrl: './claim-letter-ulb-picker-dialog.component.html',
  styleUrl: './claim-letter-ulb-picker-dialog.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ClaimLetterUlbPickerDialogComponent implements OnInit {
  private readonly service = inject(ClaimLetterService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogRef = inject(MatDialogRef<ClaimLetterUlbPickerDialogComponent, ClaimLetterUlbOption[]>);
  private readonly amountDisplay = inject(AmountDisplayModeService);
  readonly data = inject<ClaimLetterUlbPickerDialogData>(MAT_DIALOG_DATA);

  readonly search = new FormControl('', { nonNullable: true });
  /** Trimmed and debounced, so typing does not refilter on every key. */
  readonly searchTerm = toSignal(
    this.search.valueChanges.pipe(
      debounceTime(SEARCH_DEBOUNCE_MS),
      map((value) => value.trim()),
      distinctUntilChanged(),
    ),
    { initialValue: '' },
  );
  readonly eligibilityFilter = signal<ClaimLetterEligibilityFilter>('ALL');

  /** Every ULB, in the backend's order: eligible, ineligible, in another batch, each A-Z. */
  readonly allOptions = signal<readonly ClaimLetterUlbOption[]>([]);
  /** The State has more ULBs than one load returns. */
  readonly loadedOfTotal = signal<{ loaded: number; total: number } | null>(null);
  readonly isLoading = signal(false);
  readonly loadError = signal(false);
  readonly isConfirming = signal(false);

  readonly filtered = computed(() => {
    const lowerTerm = this.searchTerm().toLowerCase();
    const filter = this.eligibilityFilter();
    return this.allOptions().filter((o) => matchesFilter(o, filter) && (!lowerTerm || matchesSearch(o, lowerTerm)));
  });
  readonly emptyMessage = computed(() =>
    this.searchTerm() ? EMPTY_SEARCH_MESSAGE : EMPTY_FILTER_MESSAGES[this.eligibilityFilter()],
  );

  readonly limit = CLAIM_LETTER_ULB_PICKER_PAGE_SIZE;
  /** Back to page 1 whenever the search or filter changes. */
  readonly page = linkedSignal({
    source: () => [this.searchTerm(), this.eligibilityFilter()],
    computation: () => 1,
  });
  readonly total = computed(() => this.filtered().length);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.limit)));
  readonly hasPrev = computed(() => this.page() > 1);
  readonly hasNext = computed(() => this.page() < this.totalPages());
  readonly pageRows = computed(() => this.filtered().slice((this.page() - 1) * this.limit, this.page() * this.limit));

  /** Every selectable ULB, set once the list loads, in the backend's order. */
  readonly selectedUlbs = signal<ReadonlyMap<string, ClaimLetterUlbOption>>(new Map());
  readonly selectedCount = computed(() => this.selectedUlbs().size);
  readonly selectedTotalAmount = computed(() => {
    let sum = 0;
    for (const option of this.selectedUlbs().values()) sum += option.allocationAmount ?? 0;
    return sum;
  });
  /** Eligible today only through an exemption MoHUA has not decided yet; Submit asks about these. */
  readonly selectedUnderReviewCount = computed(() => {
    let count = 0;
    for (const option of this.selectedUlbs().values()) {
      if (option.exemptionNotes?.some((n) => n.status === 'UNDER_REVIEW')) count++;
    }
    return count;
  });

  private readonly excludeSet = new Set(this.data.excludeUlbIds);

  /** The last draft only: the ULBs still in no letter, which keep it from being submitted while the rule is on, and
   *  lose their place if it is off. ULBs selected here count as added, since confirming adds them. */
  readonly finalBatchNote = computed<string | null>(() => {
    if (!this.data.isFinalBatch) return null;
    const selected = this.selectedUlbs();
    let eligibleNotAdded = 0;
    let ineligibleInNoBatch = 0;
    for (const option of this.allOptions()) {
      if (this.isExcluded(option.ulbId) || selected.has(option.ulbId)) continue;
      if (option.eligible) eligibleNotAdded++;
      else if (!option.claimedInBatch) ineligibleInNoBatch++;
    }
    const parts: string[] = [];
    if (eligibleNotAdded) parts.push(`${eligibleNotAdded} eligible ${ulbsAre(eligibleNotAdded)} not yet added`);
    if (ineligibleInNoBatch)
      parts.push(`${ineligibleInNoBatch} ineligible ${ulbsAre(ineligibleInNoBatch)} in no claim letter`);
    if (!parts.length) return null;
    // ponytail: TS-1540 hides the "no place this installment" note; the rule itself is unchanged.
    if (this.data.lastLetterNeedsAllUlbs === false) return null;
    return `This is the last draft for this installment, so it can be submitted only when every ULB is in a claim letter: ${parts.join(', and ')}.`;
  });

  readonly formatAmount = (value: number | null | undefined) => this.amountDisplay.format(value, 'inr');
  readonly formatTotal = (value: number | null | undefined) => this.amountDisplay.format(value, 'auto');
  readonly formatAmountExact = (value: number | null | undefined) => this.amountDisplay.formatExact(value);
  readonly humanizeToken = humanizeToken;
  readonly exemptionBadges = buildExemptionBadges;

  ngOnInit(): void {
    this.loadOptions();
  }

  loadOptions(): void {
    this.isLoading.set(true);
    this.loadError.set(false);

    this.service
      .getUlbOptions(this.data.stateId, this.data.yearId, this.data.installment, {
        claimLetterId: this.data.claimLetterId,
        page: 1,
        limit: CLAIM_LETTER_MAX_ULBS,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.allOptions.set(result.options);
          this.selectedUlbs.set(
            new Map(result.options.filter((o) => this.isSelectable(o)).map((o) => [o.ulbId, o] as const)),
          );
          this.loadedOfTotal.set(
            result.total > result.options.length ? { loaded: result.options.length, total: result.total } : null,
          );
          this.isLoading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.isLoading.set(false);
        },
      });
  }

  setEligibilityFilter(filter: ClaimLetterEligibilityFilter): void {
    this.eligibilityFilter.set(filter);
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages()) return;
    this.page.set(page);
  }

  /** Eligible and not already in this draft's table. */
  isSelectable(option: ClaimLetterUlbOption): boolean {
    return option.eligible && !this.excludeSet.has(option.ulbId);
  }

  isExcluded(ulbId: string): boolean {
    return this.excludeSet.has(ulbId);
  }

  isSelected(ulbId: string): boolean {
    return this.selectedUlbs().has(ulbId);
  }

  /** "In Letter 2-R1", or "In another letter" when the backend could not read it. */
  claimedBadgeText(option: ClaimLetterUlbOption): string {
    const claimed = option.claimedInBatch;
    if (!claimed || claimed.batchNumber === null) return 'In another letter';
    return `In Letter ${formatClaimLetterBatchLabel(claimed.batchNumber, claimed.resubmissionNumber ?? 0)}`;
  }

  /** The table's own hover text for a refused row, so both say the same. */
  claimedTooltip(option: ClaimLetterUlbOption): string {
    return option.claimedInBatch ? inAnotherLetterText(option.claimedInBatch) : '';
  }

  confirm(): void {
    if (this.isConfirming() || this.selectedCount() === 0) return;
    this.isConfirming.set(true);
    this.dialogRef.close(Array.from(this.selectedUlbs().values()));
  }

  cancel(): void {
    this.dialogRef.close(undefined);
  }
}
