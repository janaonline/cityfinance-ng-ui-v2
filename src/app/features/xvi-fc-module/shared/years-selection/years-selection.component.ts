import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { Subscription, fromEvent } from 'rxjs';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { HttpClient } from '@angular/common/http';
import { MatRadioModule } from '@angular/material/radio';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { environment } from '../../../../../environments/environment';
import { buildXvifcFeatureLink, Roles } from '../../xvi-fc-side-menu.config';
import { resolveXvifcLandingPage, skipsYearPicker, XVIFC_NEXT_PARAM, xvifcNextQueryParams } from '../xvifc-next-page';
import { setExcelDataSubmissionModule } from '../../ulb-module/data-submission/data-submission-module';

type ProfileRole = 'state' | 'ulb' | 'mohua';

interface YearItem {
  _id: string;
  year: string;
  /** xvi-fc dynamic year access — backend returns all cycle years; ULB eligibility is indicated per item (e.g., years before a new ULB’s startYear are marked ineligible). */
  isEnabled: boolean;
}

interface DocumentYearEntry {
  _id: string;
  year: string;
}

export interface XvifcDocumentYears {
  audited: DocumentYearEntry;
  provisional: DocumentYearEntry;
}

interface StoredUser {
  role?: string;
  ulb?: string;
  state?: string;
  isXVIFCProfileVerified?: boolean;
  isNewUser?: boolean;
}

/**
 * Financial year records for the document references in the 16th FC annual account.
 * These are the FY-level years (not the grant year) used as yearId in uploaded documents.
 * Hardcoded because they don't change — 2024-25 is always the audited year and
 * 2025-26 is always the provisional year for this grant cycle.
 */
const DOCUMENT_YEARS: XvifcDocumentYears = {
  audited: { _id: '606aafcf4dff55e6c075d424', year: '2024-25' },
  provisional: { _id: '606aafda4dff55e6c075d48f', year: '2025-26' },
};

export const XVIFC_LS_KEYS = {
  selectedYearId: 'xvifc_selectedYearId',
  selectedYearString: 'xvifc_selectedYearString',
  documentYears: 'xvifc_document_years',
} as const;

function resolveProfileRole(userRole: string): ProfileRole {
  const r = userRole.toUpperCase();
  if (r === 'STATE' || r === 'XVIFC_STATE' || r.startsWith('STATE-')) return 'state';
  if (r === 'ULB' || r === 'XVIFC' || r.startsWith('ULB-')) return 'ulb';
  // MoHUA, PMU and DoE are national roles with no state/ULB of their own — all take the 'mohua' flow.
  if (r === 'MOHUA' || r === 'MOHUA_PMU' || r === 'XVIFC_DOE') return 'mohua';
  return 'state';
}

function resolveRouteRole(userRole: string): Roles {
  const r = userRole.toUpperCase();
  if (r === 'STATE' || r === 'XVIFC_STATE' || r.startsWith('STATE-')) return 'STATE';
  if (r === 'ULB' || r === 'XVIFC' || r.startsWith('ULB-')) return 'ULB';
  if (r === 'MOHUA') return 'MOHUA';
  if (r === 'MOHUA_PMU') return 'MOHUA_PMU';
  if (r === 'XVIFC_DOE') return 'DOE';
  return 'STATE';
}

@Component({
  selector: 'app-years-selection',
  standalone: true,
  imports: [CommonModule, MatRadioModule, MatButtonModule, MatCardModule],
  templateUrl: './years-selection.component.html',
  styleUrl: './years-selection.component.scss',
})
export class YearsSelectionComponent implements OnInit, OnDestroy {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly http = inject(HttpClient);
  private popstateSub?: Subscription;

  private yearItems: YearItem[] = [];

  readonly isLoading = signal(true);
  /** Selectable tiles — every year the backend tagged `enabled: true` for this caller. */
  readonly enabledYears = signal<string[]>([]);
  /** Locked tiles — every year tagged `enabled: false` (e.g. before a new ULB's startYear). */
  readonly disabledYears = signal<string[]>([]);

  selectedYear = signal<string>('');

  /**
   * True while this screen picks the year by itself and forwards (skipsYearPicker), so the
   * picker is never drawn. Falls back to the picker if no year is open.
   */
  readonly forwarding = signal(skipsYearPicker(this.route.snapshot.queryParamMap.get(XVIFC_NEXT_PARAM)));

  ngOnDestroy(): void {
    this.popstateSub?.unsubscribe();
  }

  ngOnInit(): void {
    // TEMP — the v2 years-selection screen isn't launched for production yet.
    // Prod users get bounced to the legacy v1 home page instead. Remove once v2 goes live in prod.
    // if (environment.isProduction) {
    //   // replace (not href) so this route isn't left in history — otherwise
    //   // Back from v1 lands here and immediately re-redirects forward, looping
    //   window.location.replace(`${environment.ui.urlV1.replace(/\/$/, '')}/fc-home-page`);
    //   return;
    // }

    // Block back navigation — years selection is the entry point; only logout exits. Not when
    // this screen forwards straight on (skipsYearPicker): there the extra history entry would make
    // Back from the next page land here and bounce forward again, so Home could never be reached.
    if (!this.forwarding()) {
      history.pushState(null, '', window.location.href);
      this.popstateSub = fromEvent<PopStateEvent>(window, 'popstate').subscribe(() => {
        history.pushState(null, '', window.location.href);
      });
    }

    this.http.get<any>(`${environment.api.url2}xvi-fc/years`).subscribe({
      next: (response) => {
        const items: YearItem[] = Array.isArray(response) ? response : (response?.data ?? []);
        if (items.length > 0) {
          this.yearItems = items;
          const enabled = items.filter((y) => y.isEnabled).map((y) => y.year);
          this.enabledYears.set(enabled);
          this.disabledYears.set(items.filter((y) => !y.isEnabled).map((y) => y.year));
          if (enabled.length > 0) this.selectedYear.set(enabled[0]);
        }
        // A page that doesn't need the year (e.g. ULB Data Hub upload): take the current year and
        // go on, keeping the skeleton up so the picker never flashes. With no open year, the
        // picker is shown as usual.
        if (this.forwarding() && this.selectedYear()) {
          this.continue();
          return;
        }
        this.forwarding.set(false);
        this.isLoading.set(false);
      },
      error: () => {
        this.forwarding.set(false);
        this.isLoading.set(false);
      },
    });
  }

  selectYear(year: string): void {
    this.selectedYear.set(year);
  }

  continue() {
    const yearString = this.selectedYear();
    if (!yearString) return;

    const yearItem = this.yearItems.find((y) => y.year === yearString);
    const yearId = yearItem?._id ?? yearString;
    const entityId = this.getEntityId();
    const routeRole = this.getRouteRole();

    const standaloneKey = localStorage.getItem('isXVIFCProfileVerified');
    const userDataRaw = localStorage.getItem('userData');
    let userDataVerified = false;
    let isNewUser = false;
    try {
      const parsedUser = userDataRaw ? (JSON.parse(userDataRaw) as StoredUser) : null;
      userDataVerified = parsedUser?.isXVIFCProfileVerified === true;
      isNewUser = parsedUser?.isNewUser === true;
    } catch {
      /* ignore */
    }

    const isVerified = standaloneKey === 'true' || userDataVerified;
    const next = this.route.snapshot.queryParamMap.get(XVIFC_NEXT_PARAM);
    // XVI-FC Grants (no `next`) leaves the Excel Data Submission module: teal theme, full menu.
    setExcelDataSubmissionModule(resolveXvifcLandingPage(next) === 'data-submission');

    // Persist year context so child components can read it without walking the route tree
    localStorage.setItem(XVIFC_LS_KEYS.selectedYearString, `FY-${yearString}`);
    localStorage.setItem(XVIFC_LS_KEYS.selectedYearId, yearId);
    localStorage.setItem(XVIFC_LS_KEYS.documentYears, JSON.stringify(DOCUMENT_YEARS));

    // New users and unverified users must go through profile-verify, regardless of role
    if (isNewUser || !isVerified) {
      this.router.navigate(['/xvifc', 'profile-verify'], {
        queryParams: { year: yearId, ...xvifcNextQueryParams(next) },
        replaceUrl: true,
      });
      return;
    }

    // MOHUA, PMU and DOE have no entity scope — navigate directly to the year root
    if (routeRole === 'MOHUA' || routeRole === 'MOHUA_PMU' || routeRole === 'DOE') {
      this.router.navigate(['/xvifc', yearId], { replaceUrl: true });
      return;
    }

    this.router.navigate(buildXvifcFeatureLink(routeRole, entityId, yearId, resolveXvifcLandingPage(next)), {
      replaceUrl: true,
    });
  }

  private getEntityId(): string {
    try {
      const raw = localStorage.getItem('userData');
      if (!raw) return '';
      const user = JSON.parse(raw) as StoredUser;
      const profileRole = resolveProfileRole(user.role ?? '');
      if (profileRole === 'ulb') return user.ulb ?? '';
      if (profileRole === 'state') return user.state ?? '';
      return user.state ?? user.ulb ?? '';
    } catch {
      return '';
    }
  }

  private getRouteRole(): Roles {
    try {
      const raw = localStorage.getItem('userData');
      if (!raw) return 'STATE';
      const user = JSON.parse(raw) as StoredUser;
      return resolveRouteRole(user.role ?? '');
    } catch {
      return 'STATE';
    }
  }
}
