import { Route } from '@angular/router';

import { MOHUA_DASHBOARD_ROUTES, MOHUA_ROUTES } from '../xvi-fc-module/mohua-module/mohua-module.routes';
import { ACTIVE_STATE_CHILD_ROUTES } from '../xvi-fc-module/state-module/state-module.routes';
import { REPORT_SEGMENT } from './property-tax-report.access';
import { PropertyTaxReportComponent } from './property-tax-report.component';

const reportRoute = (routes: readonly Route[] | undefined) => routes?.find((r) => r.path === REPORT_SEGMENT);

describe('Property Tax report routes', () => {
  it('MoHUA "report" loads the Report page', async () => {
    const route = reportRoute(MOHUA_ROUTES[0].children);
    expect(route).toBeTruthy();
    expect(await route!.loadComponent!()).toBe(PropertyTaxReportComponent);
  });

  it('State "report" loads the Report page', async () => {
    const route = reportRoute(ACTIVE_STATE_CHILD_ROUTES);
    expect(route).toBeTruthy();
    expect(await route!.loadComponent!()).toBe(PropertyTaxReportComponent);
  });

  it('is not in the MoHUA dashboard routes that DoE reuses', () => {
    expect(reportRoute(MOHUA_DASHBOARD_ROUTES)).toBeUndefined();
  });
});
