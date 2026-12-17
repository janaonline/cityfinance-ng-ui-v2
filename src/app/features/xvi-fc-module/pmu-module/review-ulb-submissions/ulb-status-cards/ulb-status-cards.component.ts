import { Component, input } from '@angular/core';
import { MatTooltipModule } from '@angular/material/tooltip';
import { StatusSummaryCard } from '../../../shared/status-summary-cards/status-summary-cards.models';

export interface UlbStatusCard extends StatusSummaryCard {
  info: string;
  next: string;
}

/** The shared overview cards' look, plus what each status means (info tooltip) and who acts next. */
@Component({
  selector: 'app-ulb-status-cards',
  standalone: true,
  imports: [MatTooltipModule],
  templateUrl: './ulb-status-cards.component.html',
  styleUrls: [
    '../../../shared/status-summary-cards/status-summary-cards.component.scss',
    './ulb-status-cards.component.scss',
  ],
})
export class UlbStatusCardsComponent {
  readonly heading = input('');
  readonly cards = input.required<UlbStatusCard[]>();
  readonly loading = input(false);

  readonly placeholders = [0, 1, 2, 3, 4];
}
