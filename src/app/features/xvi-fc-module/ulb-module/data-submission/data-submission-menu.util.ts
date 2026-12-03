import { isDataSubmissionUlb } from '../../../../core/auth/data-submission-access';
import { MenuItem, SideBarModel } from '../../../../shared/components/side-menu';
import { buildXvifcFeatureLink, XvifcYearId } from '../../xvi-fc-side-menu.config';

export const DATA_SUBMISSION_SEGMENT = 'data-submission';

function lastSegment(item: MenuItem): unknown {
  return Array.isArray(item.routerLink) ? item.routerLink[item.routerLink.length - 1] : undefined;
}

function linksTo(items: readonly MenuItem[], segment: string): boolean {
  return items.some((item) => lastSegment(item) === segment || (item.items ? linksTo(item.items, segment) : false));
}

/**
 * The side menu comes from the API (database rows) for every ULB; data-submission ULBs also get
 * the "Municipal Data Hub" upload page, added here right after Overview.
 */
export function withDataSubmissionItem(menu: SideBarModel, user: unknown, yearId: XvifcYearId): SideBarModel {
  if (!isDataSubmissionUlb(user) || linksTo(menu.topModel, DATA_SUBMISSION_SEGMENT)) return menu;

  const item: MenuItem = {
    label: 'ULB Data Hub',
    icon: 'bi bi-cloud-arrow-up',
    routerLink: buildXvifcFeatureLink('ULB', '', yearId, DATA_SUBMISSION_SEGMENT),
  };
  const overviewIndex = menu.topModel.findIndex((entry) => lastSegment(entry) === 'overview');
  const topModel = [...menu.topModel];
  topModel.splice(overviewIndex + 1, 0, item);
  return { ...menu, topModel };
}
