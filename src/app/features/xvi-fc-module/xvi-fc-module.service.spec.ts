import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, convertToParamMap } from '@angular/router';
import { of, Subject } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { MenuItem } from '../../shared/components/side-menu';
import { Login_Logout } from '../../core/util/logout.util';
import { SIDE_MENU_ITEMS } from './temp';
import { XvifcModuleService } from './xvi-fc-module.service';
import { XviFcSideMenuApiService } from './xvi-fc-side-menu.service';
import { XVIFC_LANDING_ROUTE } from './xvi-fc-side-menu.config';

describe('XvifcModuleService', () => {
  let service: XvifcModuleService;
  let mockRouter: jasmine.SpyObj<Router>;
  let mockAuthService: {
    logout: jasmine.Spy;
    loginLogoutCheck: Subject<boolean>;
    getCurrentUserSnapshot: jasmine.Spy;
  };
  let getSideMenuSpy: jasmine.Spy;

  beforeEach(() => {
    mockRouter = jasmine.createSpyObj<Router>('Router', ['navigate']);
    mockAuthService = {
      logout: jasmine.createSpy('logout'),
      loginLogoutCheck: new Subject<boolean>(),
      getCurrentUserSnapshot: jasmine.createSpy('getCurrentUserSnapshot').and.returnValue(null),
    };
    // Default behavior matches the pre-existing tests below (resolves immediately); individual
    // tests may override with `.and.returnValue(...)` to control response timing (see the
    // "exactly once" regression test, which needs a genuinely pending response to reproduce the
    // race a synchronous `of(...)` response can't).
    getSideMenuSpy = jasmine
      .createSpy('getSideMenu')
      .and.callFake(({ role, yearId }: { role: keyof typeof SIDE_MENU_ITEMS; yearId: string }) =>
        of(SIDE_MENU_ITEMS[role](yearId as any)),
      );

    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, RouterTestingModule],
      providers: [
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: {} },
        XvifcModuleService,
        { provide: Router, useValue: mockRouter },
        { provide: AuthService, useValue: mockAuthService },
        { provide: XviFcSideMenuApiService, useValue: { getSideMenu: getSideMenuSpy } },
      ],
    });

    service = TestBed.inject(XvifcModuleService);
  });

  function createRouteSnapshot(options?: {
    role?: unknown;
    yearId?: string | null;
    firstChild?: ActivatedRouteSnapshot | null;
  }): ActivatedRouteSnapshot {
    const data = options?.role !== undefined ? { role: options.role } : {};
    const paramMap = convertToParamMap(
      options?.yearId !== undefined && options?.yearId !== null ? { yearId: options.yearId } : {},
    );

    return {
      data,
      paramMap,
      firstChild: options?.firstChild ?? null,
    } as ActivatedRouteSnapshot;
  }

  it('should expose the configured list of year options', () => {
    expect(service.availableYearIds).toEqual([
      '67d7d136d3d038946a5239e9',
      '69de2593f75f68f3bda51421',
      '69de2593f75f68f3bda51422',
      '69de2593f75f68f3bda51423',
      '69de2593f75f68f3bda51424',
    ]);
  });

  it('should sync the deepest valid role and yearId from the route tree', async () => {
    const child = createRouteSnapshot({ role: 'STATE', yearId: '69de2593f75f68f3bda51421' });
    const root = createRouteSnapshot({ role: 'ULB', yearId: '67d7d136d3d038946a5239e9', firstChild: child });

    service.syncContextFromRoute(root);
    (TestBed as any).flushEffects();
    await Promise.resolve();
    await Promise.resolve();

    expect(service.role()).toBe('STATE');
    expect(service.yearId()).toBe('69de2593f75f68f3bda51421');
    // Service currently overrides bottomModel to [] — check topModel directly.
    expect(service.sideMenuModel().topModel).toEqual(SIDE_MENU_ITEMS.STATE('69de2593f75f68f3bda51421').topModel);
    expect(service.sideMenuModel().bottomModel).toEqual([]);
  });

  it('should call the side-menu API exactly once per context, even while the response is still pending', async () => {
    // A synchronous `of(...)` response (the default mock, and the other tests below) can't
    // reproduce this race: `loadSideMenu`'s dedupe guard only blocks a repeat call once
    // `sideMenuModel().topModel.length > 0`, which is only true after this response resolves. A
    // pending Subject keeps that window open long enough to catch a regression of the effect
    // re-triggering itself before the first response lands (see xvi-fc-module.service.ts's
    // `untracked(...)` call and its doc comment for the mechanism this guards against).
    const response$ = new Subject<ReturnType<(typeof SIDE_MENU_ITEMS)['STATE']>>();
    getSideMenuSpy.and.returnValue(response$);

    service.syncContextFromRoute(createRouteSnapshot({ role: 'STATE', yearId: '69de2593f75f68f3bda51421' }));
    (TestBed as any).flushEffects();
    await Promise.resolve();
    await Promise.resolve();

    expect(getSideMenuSpy).toHaveBeenCalledTimes(1);

    response$.next(SIDE_MENU_ITEMS.STATE('69de2593f75f68f3bda51421'));
    response$.complete();
    await Promise.resolve();
    await Promise.resolve();

    expect(getSideMenuSpy).toHaveBeenCalledTimes(1);
    expect(service.sideMenuModel().topModel).toEqual(SIDE_MENU_ITEMS.STATE('69de2593f75f68f3bda51421').topModel);
  });

  describe('Excel Data Submission ULB', () => {
    const YEAR = '67d7d136d3d038946a5239e9';
    const page = (path: string) =>
      createRouteSnapshot({
        role: 'ULB',
        yearId: YEAR,
        firstChild: { ...createRouteSnapshot(), routeConfig: { path } } as ActivatedRouteSnapshot,
      });
    const settle = async () => {
      (TestBed as any).flushEffects();
      await Promise.resolve();
      await Promise.resolve();
    };

    beforeEach(() => {
      sessionStorage.removeItem('xvifc_module');
      mockAuthService.getCurrentUserSnapshot.and.returnValue({ role: 'ULB', stateCode: 'DL' });
    });
    afterEach(() => sessionStorage.removeItem('xvifc_module'));

    it('gets its own menu and the navy theme once the upload page is opened, on every page after it', async () => {
      service.syncContextFromRoute(page('data-submission'));
      await settle();
      expect(service.isDataSubmissionShell()).toBeTrue();
      expect(service.sideMenuModel().topModel.map((i) => i.label)).toContain('Excel Data Submission');

      service.syncContextFromRoute(page('roles-teams-unified-view'));
      await settle();
      expect(service.isDataSubmissionShell()).toBeTrue();
      expect(getSideMenuSpy).not.toHaveBeenCalled();
    });

    it('gets the XVI-FC Grants API menu and teal theme when it came through XVI-FC Grants', async () => {
      service.syncContextFromRoute(page('overview'));
      await settle();
      expect(service.isDataSubmissionShell()).toBeFalse();
      expect(getSideMenuSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('Report side-menu item', () => {
    const YEAR = '69de2593f75f68f3bda51421';

    /** Labels and links of every menu item, groups flattened. */
    function flatten(items: readonly MenuItem[]): MenuItem[] {
      return items.flatMap((item) => [item, ...flatten(item.items ?? [])]);
    }

    // The shape of the menus the API sends: an Overview and a Data Hub row (the Report row goes after Data Hub).
    beforeEach(() => {
      getSideMenuSpy.and.callFake(({ role, yearId }: { role: string; yearId: string }) =>
        of({
          topModel: [
            { label: 'Overview', routerLink: ['/xvifc', role, yearId, 'overview'] },
            { label: 'Data Hub', routerLink: ['/xvifc', role, yearId, 'data-hub'] },
          ],
          bottomModel: [],
        }),
      );
    });

    async function menuFor(routeRole: string, user: { role: string; stateName?: string }): Promise<MenuItem[]> {
      mockAuthService.getCurrentUserSnapshot.and.returnValue(user);
      service.syncContextFromRoute(createRouteSnapshot({ role: routeRole, yearId: YEAR }));
      TestBed.tick();
      await Promise.resolve();
      await Promise.resolve();
      return flatten(service.sideMenuModel().topModel);
    }

    const reportItems = (items: MenuItem[]) => items.filter((item) => item.label === 'Report');

    it('adds Report for MoHUA, linking to the MoHUA report route', async () => {
      const items = await menuFor('MOHUA', { role: 'MoHUA' });
      expect(items.map((item) => item.label)).toEqual(['Overview', 'Data Hub', 'Report']);
      expect(reportItems(items)[0].routerLink).toEqual(['/xvifc', 'MOHUA', YEAR, 'report']);
    });

    it('adds Report for a State user in a Data Hub state', async () => {
      const items = await menuFor('STATE', { role: 'STATE', stateName: 'Kerala' });
      expect(items.map((item) => item.label)).toEqual(['Overview', 'Data Hub', 'Report']);
      expect(reportItems(items)[0].routerLink).toEqual(['/xvifc', 'STATE', YEAR, 'report']);
    });

    it('leaves Report out for a State user outside the Data Hub states', async () => {
      const items = await menuFor('STATE', { role: 'STATE', stateName: 'Tripura' });
      expect(reportItems(items)).toEqual([]);
    });

    it('leaves Report out for DoE, PMU and ULB users', async () => {
      expect(reportItems(await menuFor('DOE', { role: 'XVIFC_DOE' }))).toEqual([]);
      expect(reportItems(await menuFor('MOHUA_PMU', { role: 'MOHUA_PMU' }))).toEqual([]);
      expect(reportItems(await menuFor('ULB', { role: 'ULB', stateName: 'Kerala' }))).toEqual([]);
    });
  });

  it('should keep DOE as a supported role for future routes', async () => {
    const snapshot = createRouteSnapshot({ role: 'DOE', yearId: '69de2593f75f68f3bda51422' });

    service.syncContextFromRoute(snapshot);
    (TestBed as any).flushEffects();
    await Promise.resolve();
    await Promise.resolve();

    expect(service.role()).toBe('DOE');
    expect(service.yearId()).toBe('69de2593f75f68f3bda51422');
    expect(service.sideMenuModel()).toEqual(SIDE_MENU_ITEMS.DOE('69de2593f75f68f3bda51422'));
  });

  it('should clear stale context, clear auth details, and redirect when role is missing', () => {
    const logoutEventSpy = spyOn(Login_Logout, 'logout');
    const loginLogoutNextSpy = spyOn(mockAuthService.loginLogoutCheck, 'next');
    const sessionStorageClearSpy = spyOn(sessionStorage, 'clear');

    service.syncContextFromRoute(createRouteSnapshot({ role: 'ULB', yearId: '67d7d136d3d038946a5239e9' }));
    service.syncContextFromRoute(createRouteSnapshot({ yearId: '67d7d136d3d038946a5239e9' }));

    expect(service.role()).toBeNull();
    expect(service.yearId()).toBeNull();
    expect(service.sideMenuModel()).toEqual({ topModel: [], bottomModel: [] });
    expect(loginLogoutNextSpy).toHaveBeenCalledWith(false);
    expect(mockAuthService.logout).toHaveBeenCalled();
    expect(sessionStorageClearSpy).toHaveBeenCalled();
    expect(logoutEventSpy).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith([...XVIFC_LANDING_ROUTE], {
      replaceUrl: true,
    });
  });

  it('should redirect when role is malformed', () => {
    const logoutEventSpy = spyOn(Login_Logout, 'logout');

    service.syncContextFromRoute(createRouteSnapshot({ role: 'NOT_A_ROLE', yearId: '67d7d136d3d038946a5239e9' }));

    expect(service.role()).toBeNull();
    expect(service.yearId()).toBeNull();
    expect(mockAuthService.logout).toHaveBeenCalled();
    expect(logoutEventSpy).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith([...XVIFC_LANDING_ROUTE], {
      replaceUrl: true,
    });
  });

  it('should redirect when yearId is malformed', () => {
    const logoutEventSpy = spyOn(Login_Logout, 'logout');

    service.syncContextFromRoute(createRouteSnapshot({ role: 'ULB', yearId: '2025' }));

    expect(service.role()).toBeNull();
    expect(service.yearId()).toBeNull();
    expect(mockAuthService.logout).toHaveBeenCalled();
    expect(logoutEventSpy).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith([...XVIFC_LANDING_ROUTE], {
      replaceUrl: true,
    });
  });

  it('should redirect when yearId is missing', () => {
    const logoutEventSpy = spyOn(Login_Logout, 'logout');

    service.syncContextFromRoute(createRouteSnapshot({ role: 'MOHUA' }));

    expect(service.role()).toBeNull();
    expect(service.yearId()).toBeNull();
    expect(mockAuthService.logout).toHaveBeenCalled();
    expect(logoutEventSpy).toHaveBeenCalled();
    expect(mockRouter.navigate).toHaveBeenCalledWith([...XVIFC_LANDING_ROUTE], {
      replaceUrl: true,
    });
  });

  it('should allow consumers to clear the resolved context explicitly', () => {
    service.syncContextFromRoute(createRouteSnapshot({ role: 'STATE', yearId: '69de2593f75f68f3bda51423' }));

    service.clearResolvedContext();

    expect(service.role()).toBeNull();
    expect(service.yearId()).toBeNull();
    expect(service.sideMenuModel()).toEqual({ topModel: [], bottomModel: [] });
  });
});
