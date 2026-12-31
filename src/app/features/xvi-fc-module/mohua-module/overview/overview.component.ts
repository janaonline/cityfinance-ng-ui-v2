import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { ActivatedRoute } from '@angular/router';
import { Subscription } from 'rxjs';
import { AuthPermissionService } from '../../../../core/auth/auth-permission.service';
import { ClaimLettersStates } from '../claims-submission/claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission/claims-submission.service';
import { UlbEligibilityComponent } from '../claims-submission/ulb-eligibility/ulb-eligibility.component';
import { rememberPlace } from '../../shared/back-navigation/back-navigation.service';
import { XVIFC_LS_KEYS } from '../../shared/years-selection/years-selection.component';
import { findRouteParam } from '../route-params.util';
import { MohuaPageLoaderComponent } from '../page-loader/page-loader.component';
import { OverviewBriefingComponent } from './briefing/overview-briefing.component';
import { MohuaOverviewService } from './mohua-overview.service';
import { OverviewData, StateStatus } from './overview.models';
import { OverviewStatesGlanceComponent, StateFilter } from './states-glance/overview-states-glance.component';

const LOAD_ERROR = 'Could not load the overview. Please try again.';

interface OverviewPlace {
  stateFilter: StateFilter | null;
  selectedCode: string | null;
}

/** MoHUA overview: a briefing band with allocation and stage counts, every state at a glance, and (MoHUA and PMU) the
 *  selected State's claim eligibility. */
@Component({
  selector: 'app-mohua-overview',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MohuaPageLoaderComponent,
    OverviewBriefingComponent,
    OverviewStatesGlanceComponent,
    UlbEligibilityComponent,
  ],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
})
export class MohuaOverviewComponent {
  private readonly service = inject(MohuaOverviewService);
  private readonly claimsService = inject(ClaimsSubmissionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(AuthPermissionService);

  /** DoE and PMU share this dashboard with MoHUA, so only its subtitle names who is viewing. */
  readonly organisationName = this.permissions.isDoeUser()
    ? 'Department of Expenditure'
    : this.permissions.isPmuUser()
      ? 'Programme Management Unit'
      : 'Ministry of Housing and Urban Affairs';

  readonly yearLabel = signal<string>(this.readStored(XVIFC_LS_KEYS.selectedYearString));
  readonly overview = signal<OverviewData | null>(null);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly rows = computed(() => this.overview()?.rows ?? []);
  /** The filter and State as the user left them, when they come back. */
  private readonly place: OverviewPlace | null = rememberPlace<OverviewPlace>('overview', {
    name: () => 'Overview',
    save: () => ({ stateFilter: this.stateFilter(), selectedCode: this.selectedCode() }),
  });
  readonly stateFilter = signal<StateFilter | null>(this.place?.stateFilter ?? null);
  /** Claim letters per State and nationally; null until loaded, or if they fail, when the claim spots say "Coming soon". */
  readonly claims = signal<ClaimLettersStates | null>(null);
  private claimsRequest?: Subscription;

  /** MoHUA and PMU have the Claims & Submissions pages (PMU read-only); DoE has none, so no eligibility section. */
  readonly canOpenClaims = this.permissions.isMohuaUser() || this.permissions.isPmuUser();
  /** The State picked in States at a glance; null leaves its default (the earliest under review, ...). */
  readonly selectedCode = signal<string | null>(this.place?.selectedCode ?? null);

  private readonly statesSection = viewChild('states', { read: ElementRef<HTMLElement> });
  private readonly glance = viewChild(OverviewStatesGlanceComponent);
  /** The glance always has a State selected while it has rows; its own rule picks the default, so it isn't copied. */
  readonly eligibilityStateId = computed(() => this.glance()?.selected()?.stateId ?? null);

  constructor() {
    this.load();
  }

  load(): void {
    const yearId = findRouteParam(this.route.snapshot, 'yearId') || this.readStored(XVIFC_LS_KEYS.selectedYearId);
    if (!yearId) {
      this.loading.set(false);
      this.error.set('Select a financial year to view the overview.');
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    // A retry cancels the earlier claims request and clears its figures, so neither shows while the new one loads.
    this.claimsRequest?.unsubscribe();
    this.claims.set(null);
    this.claimsRequest = this.claimsService
      .getStates(yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({ next: (claims) => this.claims.set(claims), error: () => this.claims.set(null) });
    this.service
      .getOverview(yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.overview.set(data);
          this.loading.set(false);
        },
        error: (err: unknown) => {
          this.error.set(err instanceof HttpErrorResponse ? (err.error?.message ?? LOAD_ERROR) : LOAD_ERROR);
          this.loading.set(false);
        },
      });
  }

  /** A status button in the briefing band filters the states section and brings it into view; pressing the active one
   *  again clears the filter (there is no other control for it). */
  showStatus(status: StateStatus): void {
    this.stateFilter.update((current) => (current === status ? null : status));
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.statesSection()?.nativeElement.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  /** A State picked in the eligibility section's menu selects its bubble, which hands the State back to the section. */
  pickState(stateId: string): void {
    const row = this.rows().find((r) => r.stateId === stateId);
    if (row) this.selectedCode.set(row.code);
  }

  private readStored(key: string): string {
    try {
      return localStorage.getItem(key) ?? '';
    } catch {
      return '';
    }
  }
}
