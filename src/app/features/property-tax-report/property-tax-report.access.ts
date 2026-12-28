import { IUserLoggedInDetails } from '../../core/models/login/userLoggedInDetails';
import { MenuItem, SideBarModel } from '../../shared/components/side-menu';
import { isDalgoAvailable, resolveDalgoRole } from '../dalgo/dalgo.config';

/** Last route segment of the Report page (next to `data-hub` under the MoHUA and State areas). */
export const REPORT_SEGMENT = 'report';
const DATA_HUB_SEGMENT = 'data-hub';
const OVERVIEW_SEGMENT = 'overview';

export type ReportRole = 'MOHUA' | 'STATE';

/** MoHUA and State users get the report; ULBs read their own figures on the Data Hub. The API enforces the same. */
export function reportRole(user: IUserLoggedInDetails | null): ReportRole | null {
  const role = resolveDalgoRole(user?.role);
  return role === 'MOHUA' || role === 'STATE' ? role : null;
}

/**
 * Offered exactly like the Data Hub: MoHUA always, a State user only when their state is one the Data Hub
 * is enabled for (`DALGO_ENABLED_STATES`).
 */
export function isReportAvailable(user: IUserLoggedInDetails | null): boolean {
  return reportRole(user) !== null && isDalgoAvailable(user);
}

function lastSegment(item: MenuItem): unknown {
  const link = item.routerLink;
  return Array.isArray(link) && link.length ? link[link.length - 1] : undefined;
}

function hasSegment(items: readonly MenuItem[], segment: string): boolean {
  return items.some((item) => lastSegment(item) === segment || hasSegment(item.items ?? [], segment));
}

/** Inserts a Report item after every item whose link ends in `anchor`, with the same link prefix. */
function insertAfter(items: readonly MenuItem[], anchor: string): MenuItem[] {
  return items.flatMap((item) => {
    if (item.items?.length) return [{ ...item, items: insertAfter(item.items, anchor) }];
    if (lastSegment(item) !== anchor || !Array.isArray(item.routerLink)) return [item];
    const report: MenuItem = {
      label: 'Report',
      icon: 'bi bi-table',
      routerLink: [...item.routerLink.slice(0, -1), REPORT_SEGMENT],
    };
    return [item, report];
  });
}

/**
 * Adds the "Report" item for MoHUA and State users (the sidebar comes from the API, which has no Report row):
 * right after the Data Hub item, or right after Overview where the menu has no Data Hub row.
 */
export function addReportItem(menu: SideBarModel, user: IUserLoggedInDetails | null): SideBarModel {
  if (!isReportAvailable(user)) return menu;
  const all = [...menu.topModel, ...menu.bottomModel];
  if (hasSegment(all, REPORT_SEGMENT)) return menu;
  const anchor = hasSegment(all, DATA_HUB_SEGMENT) ? DATA_HUB_SEGMENT : OVERVIEW_SEGMENT;
  return { topModel: insertAfter(menu.topModel, anchor), bottomModel: insertAfter(menu.bottomModel, anchor) };
}
