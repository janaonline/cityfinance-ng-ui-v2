import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  OverviewCardComponent,
  OverviewData,
} from '../../shared/overview-card/overview-card.component';
import { AmountDisplayModeService } from '../../../../core/services/amount-display-mode.service';
import { OverviewService } from './overview-card.service';
import { DisbursementColumn, DisbursementRow } from './overview-card.models';
import { MohuaAdvisoryCardComponent } from './mohua-advisory-card/mohua-advisory-card.component';

@Component({
  selector: 'app-overview',
  standalone: true,
  imports: [OverviewCardComponent, MohuaAdvisoryCardComponent],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
})
export class OverviewComponent implements OnInit {
  private readonly overviewService = inject(OverviewService);
  private readonly amountDisplay = inject(AmountDisplayModeService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** Same 'auto' state-wide-aggregate page default used everywhere else on this dashboard;
   *  `null` renders as '—' (year had no performance grant, see `OverviewService.mapToDisbursementRows`). */
  readonly formatAmount = (value: number | null) =>
    value === null ? '—' : this.amountDisplay.format(value, 'auto');

  get selectedYear(): string | null {
    return localStorage.getItem('xvifc_selectedYearString') ?? null;
  }

  private get stateId(): string {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('userData') : null;
    return raw ? JSON.parse(raw)?.state ?? '' : '';
  }

  currentRequirementYear = 'FY 2026-27';
  isLoading = false;
  errorMessage = '';

  stateOverviewData: OverviewData | null = null;
  disbursementColumns: DisbursementColumn[] = [];
  disbursementRows: DisbursementRow[] = [];

  ngOnInit(): void {
    this.loadOverview();
    // this.isLoading = true;
    // setTimeout(() => {
    //   this.loadOverview();
    // }, 3000);
  }

  loadOverview(): void {
    this.isLoading = true;
    this.errorMessage = '';

    this.overviewService.getOverviewViewModel(this.stateId).subscribe({
      next: ({ stateOverviewData, disbursementColumns, disbursementRows }) => {
        this.stateOverviewData = stateOverviewData;
        this.disbursementColumns = disbursementColumns;
        this.disbursementRows = disbursementRows;
        this.currentRequirementYear = disbursementColumns[0]?.label ?? 'FY 2026-27';
        this.isLoading = false;
      },
      error: (error) => {
        console.error('Failed to load state overview', error);
        this.errorMessage = 'Failed to load overview data.';
        this.isLoading = false;
      },
    });
  }

  onViewRequirements(): void {
    void this.router.navigate(['../requirements'], { relativeTo: this.route });
  }
}
