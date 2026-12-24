import { A11yModule } from '@angular/cdk/a11y';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';
import { XVIFC_THEME_CLASS } from '../../../xvi-fc-module.constants';
import { AutoExemptionDetails, ExemptionRequestDetails } from '../claims-submission.models';

const GAP = 6;
let nextId = 0;

/**
 * Opens why a ULB is exempt: what the State filed when it asked MoHUA (`requests`), or a new ULB's automatic exemption
 * (`autoExemption`). The trigger is `label` as a link, or an info icon without one. An overlay, so a table's scroll
 * area does not cut the card off.
 */
@Component({
  selector: 'app-exemption-request-card',
  standalone: true,
  imports: [OverlayModule, A11yModule, DatePipe, NgTemplateOutlet],
  templateUrl: './exemption-request-card.component.html',
  styleUrl: './exemption-request-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ExemptionRequestCardComponent {
  readonly ulbName = input.required<string>();
  /** One per form the ULB was to be exempted from. */
  readonly requests = input<readonly ExemptionRequestDetails[]>([]);
  /** When given, the card shows this instead of `requests`. */
  readonly autoExemption = input<AutoExemptionDetails | null>();
  readonly label = input<string>();

  readonly open = signal(false);
  readonly titleId = `exemption-request-${nextId++}`;

  /** Starts with the visible text, as a label must. */
  readonly triggerLabel = computed(() => {
    const action = this.autoExemption()
      ? `view why ${this.ulbName()} is automatically exempt`
      : `view the State's exemption request for ${this.ulbName()}`;
    const label = this.label();
    return label ? `${label}: ${action}` : `V${action.slice(1)}`;
  });

  readonly title = computed(() =>
    this.autoExemption()
      ? 'Auto exemption'
      : `Exemption ${this.requests().length > 1 ? 'requests' : 'request'} from the State`,
  );

  /** The card opens outside the module's element, so it takes the module's font and colours through this class. */
  readonly themeClass = XVIFC_THEME_CLASS;

  readonly positions: ConnectedPosition[] = [
    { originX: 'center', originY: 'bottom', overlayX: 'center', overlayY: 'top', offsetY: GAP },
    { originX: 'center', originY: 'top', overlayX: 'center', overlayY: 'bottom', offsetY: -GAP },
  ];
}
