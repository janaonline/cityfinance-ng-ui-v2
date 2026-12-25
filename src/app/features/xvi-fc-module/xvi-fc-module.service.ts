import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { ActivatedRouteSnapshot, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { Login_Logout } from '../../core/util/logout.util';
import { SideBarModel } from '../../shared/components/side-menu';
import { filterDataHubItem } from '../dalgo/dalgo-menu.util';
import { addReportItem } from '../property-tax-report/property-tax-report.access';
import { isDataSubmissionUlb } from '../../core/auth/data-submission-access';
import {
  buildDataSubmissionSideMenu,
  DATA_SUBMISSION_SEGMENT,
} from './ulb-module/data-submission/data-submission-menu.util';
import {
  isInExcelDataSubmissionModule,
  setExcelDataSubmissionModule,
} from './ulb-module/data-submission/data-submission-module';
import { XviFcSideMenuApiService } from './xvi-fc-side-menu.service';
import { ROLES, Roles, XVIFC_LANDING_ROUTE, XvifcYearId } from './xvi-fc-side-menu.config';

export interface XvifcRouteContext {
  role: Roles;
  entityId: string;
  yearId: XvifcYearId;
  yearString: string;
  /** An Excel Data Submission ULB inside that module (not XVI-FC Grants): own menu, navy theme. */
  excelDataSubmission: boolean;
}

const EMPTY_SIDE_MENU_MODEL: SideBarModel = {
  topModel: [],
  bottomModel: [],
};

@Injectable({
  providedIn: 'root',
})
export class XvifcModuleService {
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);
  private readonly sideMenuApiService = inject(XviFcSideMenuApiService);

  readonly availableYearIds: readonly XvifcYearId[] = [
    '67d7d136d3d038946a5239e9',
    '69de2593f75f68f3bda51421',
    '69de2593f75f68f3bda51422',
    '69de2593f75f68f3bda51423',
    '69de2593f75f68f3bda51424',
  ];

  private readonly resolvedContext = signal<XvifcRouteContext | null>(null);
  private readonly lastMenuRequestKey = signal<string | null>(null);

  readonly role = computed<Roles | null>(() => this.resolvedContext()?.role ?? null);
  readonly entityId = computed<string>(() => this.resolvedContext()?.entityId ?? '');
  readonly yearId = computed<XvifcYearId | null>(() => this.resolvedContext()?.yearId ?? null);
  /**
   * An Excel Data Submission ULB (DATA_SUBMISSION_STATE_CODES) working in that module: it gets its
   * own side menu and the sign-in page's navy theme on every page of the shell. The same ULB in
   * XVI-FC Grants keeps the teal theme and the full API menu.
   */
  readonly isDataSubmissionShell = computed(() => this.resolvedContext()?.excelDataSubmission ?? false);

  readonly sideMenuModel = signal<SideBarModel>(EMPTY_SIDE_MENU_MODEL);
  readonly isSideMenuLoading = signal(false);

  constructor() {
    effect(() => {
      const context = this.resolvedContext();

      if (!context) {
        this.lastMenuRequestKey.set(null);
        this.sideMenuModel.set(EMPTY_SIDE_MENU_MODEL);
        this.isSideMenuLoading.set(false);
        return;
      }

      // untracked(): loadSideMenu reads/writes the dedupe signals synchronously,
      // so tracking them here would reschedule this effect and fire the API twice.
      untracked(() => void this.loadSideMenu(context));
    });
  }

  /**
   * Extracts the effective role/year from the provided route snapshot tree.
   *
   * Side effects:
   * - updates signal state when the snapshot is valid
   * - clears session state and redirects to landing when the snapshot is invalid
   */
  syncContextFromRoute(snapshot: ActivatedRouteSnapshot): void {
    const context = this.resolveContext(snapshot);

    if (!context) {
      this.handleInvalidState();
      return;
    }

    this.resolvedContext.set(context);
  }

  /** Clears any previously resolved context. */
  clearResolvedContext(): void {
    this.resolvedContext.set(null);
  }

  /** Executes the module's logout contract. */
  logout(): void {
    this.clearAuthDetailsAndRedirectToLandingPage();
  }

  /**
   * Resolves the route context required to render a XVI-FC workspace.
   * Both role and year are mandatory for any in-feature route.
   */
  private resolveContext(snapshot: ActivatedRouteSnapshot): XvifcRouteContext | null {
    const role = this.resolveRole(snapshot);
    const yearId = this.resolveYearId(snapshot);

    if (!role || !yearId) {
      return null;
    }

    const entityId = this.resolveEntityId(snapshot);
    const yearString = this.resolveYearString();
    // Opening the upload page puts the shell in the Excel Data Submission module; year selection
    // for XVI-FC Grants takes it out again (years-selection.component.ts).
    if (this.deepestPath(snapshot) === DATA_SUBMISSION_SEGMENT) setExcelDataSubmissionModule(true);
    const excelDataSubmission =
      role === 'ULB' &&
      isDataSubmissionUlb(this.authService.getCurrentUserSnapshot()) &&
      isInExcelDataSubmissionModule();
    return { role, entityId, yearId, yearString, excelDataSubmission };
  }

  /**
   * Walks the nested route tree and returns the deepest declared role.
   * Child routes are allowed to override parent data, so the last valid
   * role encountered wins.
   */
  private resolveRole(snapshot: ActivatedRouteSnapshot): Roles | null {
    let current: ActivatedRouteSnapshot | null = snapshot;
    let resolvedRole: Roles | null = null;

    while (current) {
      const routeRole = current.data['role'];

      if (routeRole !== undefined) {
        if (!this.isRole(routeRole)) {
          return null;
        }

        resolvedRole = routeRole;
      }

      current = current.firstChild ?? null;
    }

    return resolvedRole;
  }

  /**
   * Walks the nested route tree and returns the deepest `yearId` route param,
   * validating it against the configured list of available year IDs.
   */
  private resolveYearId(snapshot: ActivatedRouteSnapshot): XvifcYearId | null {
    let current: ActivatedRouteSnapshot | null = snapshot;
    let resolvedYearId: XvifcYearId | null = null;

    while (current) {
      const routeYearId = current.paramMap.get('yearId');

      if (routeYearId !== null && routeYearId.length > 0) {
        resolvedYearId = routeYearId;
      }

      current = current.firstChild ?? null;
    }

    if (resolvedYearId !== null && !this.availableYearIds.includes(resolvedYearId)) {
      return null;
    }

    return resolvedYearId;
  }

  private deepestPath(snapshot: ActivatedRouteSnapshot): string | undefined {
    let current = snapshot;
    while (current.firstChild) current = current.firstChild;
    return current.routeConfig?.path;
  }

  private resolveYearString(): string {
    const stored = typeof localStorage !== 'undefined' ? localStorage.getItem('xvifc_selectedYearString') : null;
    return stored ? stored.replace(/^FY-/, '') : '';
  }

  /** Walks the nested route tree and returns the deepest `entityId` route param. */
  private resolveEntityId(snapshot: ActivatedRouteSnapshot): string {
    let current: ActivatedRouteSnapshot | null = snapshot;
    let resolvedEntityId = '';

    while (current) {
      const routeEntityId = current.paramMap.get('entityId');
      if (routeEntityId !== null && routeEntityId.length > 0) {
        resolvedEntityId = routeEntityId;
      }
      current = current.firstChild ?? null;
    }

    return resolvedEntityId;
  }

  /**
   * Calls the side menu API and resolves one menu model.
   */
  private buildSideMenuItems(context: XvifcRouteContext): Promise<SideBarModel> {
    return firstValueFrom(this.sideMenuApiService.getSideMenu(context));
  }

  /**
   * Loads sidebar items asynchronously whenever role/year context changes.
   */
  private async loadSideMenu(context: XvifcRouteContext): Promise<void> {
    const requestKey = `${context.role}-${context.yearId}-${context.excelDataSubmission}`;

    if (this.lastMenuRequestKey() === requestKey && this.sideMenuModel().topModel.length > 0) {
      return;
    }

    this.lastMenuRequestKey.set(requestKey);

    // The Excel Data Submission module has a fixed menu of its own; the API menu is not used.
    if (context.excelDataSubmission) {
      this.sideMenuModel.set(buildDataSubmissionSideMenu(context.yearId));
      this.isSideMenuLoading.set(false);
      return;
    }

    this.isSideMenuLoading.set(true);

    try {
      const user = this.authService.getCurrentUserSnapshot();
      const menu = addReportItem(filterDataHubItem(await this.buildSideMenuItems(context), user), user);
      this.sideMenuModel.set({
        ...menu,
        bottomModel: [
          // ...menu.bottomModel,
          // { label: '', separator: true },
          // {
          //   label: 'Sign Out',
          //   icon: 'bi bi-box-arrow-right',
          //   command: () => this.logout(),
          // },
        ],
      });
    } catch (error) {
      console.error('Failed to load side menu', error);
      this.sideMenuModel.set(EMPTY_SIDE_MENU_MODEL);
    } finally {
      this.isSideMenuLoading.set(false);
    }
  }

  /** Treats unsupported route state as a broken or expired session. */
  private handleInvalidState(): void {
    this.clearResolvedContext();
    this.clearAuthDetailsAndRedirectToLandingPage();
  }

  /**
   * Executes the module's logout contract and then forces navigation back to
   * the XVI-FC landing page.
   */
  private clearAuthDetailsAndRedirectToLandingPage(): void {
    this.authService.loginLogoutCheck.next(false);
    this.authService.logout();
    sessionStorage.clear();
    Login_Logout.logout();
    void this.router.navigate([...XVIFC_LANDING_ROUTE], { replaceUrl: true });
  }

  /** Type guard for role values read from static route data. */
  private isRole(value: unknown): value is Roles {
    return ROLES.includes(value as Roles);
  }
}
