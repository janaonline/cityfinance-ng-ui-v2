import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { CopStep } from '../cop-registration.models';

/** "How it works": the 4 steps of joining, with the person's current step marked (prototype wording). */
@Component({
  selector: 'app-cop-how-it-works',
  standalone: true,
  template: `
    <div class="cop-how">
      <h2 id="copHowTitle">How it works</h2>
      <ol class="cop-path">
        @for (s of steps; track s.n) {
          <li [class.is-next]="s.n > current()" [attr.aria-current]="s.n === current() ? 'step' : null">
            <span class="cop-n">{{ s.n }}</span
            ><b>{{ s.title }}</b>
            <p>{{ s.text }}</p>
          </li>
        }
      </ol>
    </div>
  `,
  styleUrl: './cop-how-it-works.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopHowItWorksComponent {
  /** The step the page is on: Step 1 / Not eligible → 1, the choice and Step 2 → 2, received → 3. */
  readonly current = input<CopStep>(1);

  readonly steps: readonly { n: CopStep; title: string; text: string }[] = [
    { n: 1, title: 'Register', text: 'Verify your mobile number and email address with an OTP. About 3 minutes.' },
    {
      n: 2,
      title: 'Complete your profile',
      text: 'Add your work with ULBs. You can do this now, or later from the link we email you.',
    },
    { n: 3, title: 'MoHUA reviews it', text: 'Only complete profiles are reviewed. We email you the decision.' },
    {
      n: 4,
      title: 'Your profile goes live',
      text: 'It appears in the directory. ULB and State officials can contact you by email.',
    },
  ];
}
