import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';

/** MoHUA's 18 December 2026 advisory to the States, shown under the State name on the State overview. */
@Component({
  selector: 'app-mohua-advisory-card',
  imports: [MatButtonModule],
  templateUrl: './mohua-advisory-card.component.html',
  styleUrl: './mohua-advisory-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MohuaAdvisoryCardComponent {
  /** No leading slash: it must resolve against the base href (/fc/ in built apps). */
  readonly advisoryUrl = 'assets/files/XVIFC/mohua-advisory-2026-12-18.pdf';
}
