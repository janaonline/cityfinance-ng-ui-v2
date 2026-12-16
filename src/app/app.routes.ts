import { Routes } from '@angular/router';
import { authGuard, xvifcAuthGuard, xvifcEligibilityGuard } from './core/guards/auth.guard';
import { municipalDataHubGuard } from './core/guards/municipal-data-hub.guard';
import { MaintenanceGuard } from './core/guards/maintenance/maintenance.guard';
import { ErrorComponent } from './features/error/error.component';
import { MaintenanceComponent } from './features/maintenance/maintenance.component';

export const routes: Routes = [
  // {
  //   path: '',
  //   // redirectTo: 'cfr',
  //   // pathMatch: 'full',
  //   loadChildren: () => import('./features/cfr/cfr.routes').then((mod) => mod.CFR_ROUTES),
  // },
  {
    path: 'xvifc-form',
    loadComponent: () => import('./features/xvi-fc-form/xvi-fc-form.component').then((m) => m.XviFcFormComponent),
    canActivate: [authGuard],
  },
  {
    // Standalone page (no XVI-FC side-menu shell). Uses xvifcAuthGuard (not the generic
    // authGuard) so an unauthenticated visit lands on the explicit /auth/login/16thFC form
    // instead of the generic /auth/login page, which defaults to the unrelated "15thFC"
    // login type and can bounce off-app on redirect.
    path: 'xv-fc-review',
    loadComponent: () =>
      import('./features/xv-fc-review/xv-fc-data-review.component').then(
        (m) => m.XvFcDataReviewComponent,
      ),
    canActivate: [xvifcAuthGuard],
  },
  {
    path: 'admin',
    loadChildren: () => import('./admin/admin.routes').then((mod) => mod.ADMIN_ROUTES),
    canActivate: [authGuard],
  },
  // { path: 'login', component: LoginComponent },
  // {
  //   path: 'login',
  //   loadComponent: () => import('./auth/login/login.component').then((m) => m.LoginComponent),
  // },
  {
    // TS-1262: the unified post-login home page (module cards) — public front-door content for
    // logged-out visitors is a separate ticket.
    path: '',
    pathMatch: 'full',
    canActivate: [authGuard],
    loadComponent: () =>
      import('./features/landing/landing.component').then((m) => m.LandingComponent),
  },
  {
    path: 'municipal-data-hub',
    canActivate: [authGuard, municipalDataHubGuard],
    loadComponent: () =>
      import('./features/municipal-data-hub/municipal-data-hub.component').then((m) => m.MunicipalDataHubComponent),
  },
  // {
  //     path: '',
  //     component: HomeComponent,
  //     canActivate: [MaintenanceGuard],
  // },
  {
    path: 'cfr',
    // loadComponent: () => import('./features/cfr/cfr-home/cfr-home.component').then((m) => m.CfrHomeComponent),
    loadChildren: () => import('./features/cfr/cfr.routes').then((mod) => mod.CFR_ROUTES),
  },
  {
    path: 'map',
    loadComponent: () => import('./shared/components/map/map.component').then((m) => m.MapComponent),
  },
  {
    // Public (no login) Superset dashboards, e.g. /fc/dalgo/rt_municipal_finance_dashboard.
    path: 'dalgo/:pageType',
    loadComponent: () => import('./features/dalgo/public/dalgo-public.component').then((m) => m.DalgoPublicComponent),
  },
  {
    // Public (no login) Community of Practitioners registration, e.g. /fc/cop-registration.
    path: 'cop-registration',
    loadComponent: () =>
      import('./features/cop-registration/cop-registration.component').then((m) => m.CopRegistrationComponent),
  },
  {
    path: 'afs-dashboard',
    loadComponent: () => import('./admin/afs-dashboard/afs-dashboard.component').then((m) => m.AfsDashboardComponent),
    canActivate: [authGuard],
  },
  {
    path: 'afs-digitization-v3',
    loadComponent: () =>
      import('./admin/afs-digitization-v3/afs-digitization-v3.component').then((m) => m.AfsDigitizationV3Component),
    canActivate: [authGuard],
  },
  {
    path: 'afs-xl-files',
    loadComponent: () =>
      import('./admin/afs-xl-files-list/afs-xl-files-list.component').then((m) => m.AfsXlFilesListComponent),
    canActivate: [authGuard],
  },
  {
    path: 'afs-old-dashboard',
    loadComponent: () =>
      import('./admin/afs-dashboard/old-dashboard/old-dashboard.component').then((m) => m.OldDashboardComponent),
    canActivate: [authGuard],
  },
  {
    path: 'ocr',
    loadChildren: () => import('./admin/ocr/ocr.routes').then((mod) => mod.OCR_ROUTES),
    canActivate: [authGuard],
  },
  {
    path: 'events-dashboard',
    loadComponent: () => import('./admin/events/events.component').then((m) => m.EventsComponent),
    canActivate: [authGuard],
  },
  {
    path: 'forum',
    loadChildren: () => import('./features/forum/forum.routes').then((m) => m.FORUM_ROUTES),
    canActivate: [authGuard],
  },
  {
    path: 'xvifc',
    canActivate: [xvifcAuthGuard, xvifcEligibilityGuard],
    loadChildren: () => import('./features/xvi-fc-module/xvi-fc-module.routes').then((m) => m.XVIFC_ROUTES),
  },
  {
    // Keep this route outside /xvifc to avoid a redirect loop with xvifcEligibilityGuard.
    //
    // No authGuard: this page must be accessible both after a login rejection (before a session
    // exists) and when redirected by xvifcEligibilityGuard. It only shows a static message and a
    // "Log out" button, which is a safe no-op without a session.
    path: 'xvifc-not-eligible',
    loadComponent: () =>
      import('./features/xvi-fc-module/shared/not-eligible/not-eligible.component').then((m) => m.NotEligibleComponent),
  },
  {
    path: 'auth',
    loadChildren: () => import('./auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },

  {
    path: 'v1',
    children: [
      {
        path: 'fc_grant',
        canActivate: [
          () => {
            window.location.href = window.location.origin;
            return false;
          },
        ],
        component: ErrorComponent,
      },
    ],
  },
  {
    path: 'maintenance',
    component: MaintenanceComponent,
  },
  // {
  //     path: 'pdf',
  //     loadComponent: () => import('./pdf-content/pdf-content.component').then(m => m.PdfContentComponent),
  // },
  {
    path: 'error',
    component: ErrorComponent,
    canActivate: [MaintenanceGuard],
  },

  {
    path: '**',
    redirectTo: 'auth',
  },
];
