import { Component, computed, inject } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AuthPermissionService } from '../../core/auth/auth-permission.service';
import { isDataSubmissionUlb } from '../../core/auth/data-submission-access';
import { LatestAnnouncementsCardComponent } from '../announcements/latest-announcements-card/latest-announcements-card.component';
import { isEligibleForMunicipalDataHub } from './municipal-data-hub.eligibility';
import { landingSections } from './cards.constant';

export type CardAccent = 'teal' | 'green' | 'blue' | 'orange' | 'purple' | 'gray';
export type CardStatus = 'live' | 'readonly' | 'comingSoon' | 'pendingReview';

export interface HomeCard {
  title: string;
  description: string;
  /** Small lock-prefixed line under the description, e.g. who a restricted module is open to. */
  note?: string;
  icon: string;
  accent: CardAccent;
  status: CardStatus;
  /** Allow-list of `IUserLoggedInDetails.role` values. Omitted = every role (used by "coming soon" cards). */
  roles?: string[];
  route?: string[];
  queryParams?: Record<string, string>;
  /** External href (opens a separate deployed app — see cards.constant.ts for which ones). */
  link?: string;
  /** Municipal Data Hub only: ULB/State additionally need a pilot-state match, MoHUA doesn't. */
  municipalDataHubGated?: boolean;
  /** Spans the full column as a horizontal row instead of one grid cell. */
  wide?: boolean;
  /** A data-submission ULB (see data-submission-access.ts) sees only the cards that set this. */
  forDataSubmissionUlb?: boolean;
  /** Hidden from everyone except data-submission ULBs. */
  dataSubmissionUlbOnly?: boolean;
}

export interface HomeSection {
  /** Bucket heading; omitted for the top, unlabelled bucket. */
  title?: string;
  cards: HomeCard[];
}

@Component({
  selector: 'app-landing',
  imports: [RouterLink, NgTemplateOutlet, MatIconModule, LatestAnnouncementsCardComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
})
export class LandingComponent {
  private readonly authPermissions = inject(AuthPermissionService);

  protected readonly user = this.authPermissions.user;
  protected readonly role = this.authPermissions.role;

  protected readonly sections = computed<HomeSection[]>(() => {
    const role = this.role();
    const user = this.user();
    const dataSubmissionUlb = isDataSubmissionUlb(user);

    return landingSections
      .map((section) => ({
        ...section,
        cards: section.cards.filter((card) => {
          if (dataSubmissionUlb) return !!card.forDataSubmissionUlb;
          if (card.dataSubmissionUlbOnly) return false;
          if (card.roles && (!role || !card.roles.includes(role))) return false;
          if (card.municipalDataHubGated && !isEligibleForMunicipalDataHub(role, user)) return false;
          return true;
        }),
      }))
      .filter((section) => section.cards.length > 0);
  });

  protected isOpenable(card: HomeCard): boolean {
    return card.status === 'live' || card.status === 'readonly';
  }

  protected statusLabel(status: CardStatus): string {
    switch (status) {
      case 'live':
        return 'Live';
      case 'readonly':
        return 'Read-only';
      case 'comingSoon':
        return 'Coming soon';
      case 'pendingReview':
        return 'Pending program review';
    }
  }
}
