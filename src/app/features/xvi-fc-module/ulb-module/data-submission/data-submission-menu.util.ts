import { SideBarModel } from '../../../../shared/components/side-menu';
import { buildXvifcFeatureLink, XvifcYearId } from '../../xvi-fc-side-menu.config';

export const DATA_SUBMISSION_SEGMENT = 'data-submission';
export const DATA_SUBMISSION_TITLE = 'Excel Data Submission';

/**
 * The whole side menu of an Excel Data Submission ULB (DATA_SUBMISSION_STATE_CODES). It is built
 * here, not loaded from the API, because these ULBs only use the upload page and their team page.
 * Items marked `disabled` are shown but not clickable yet.
 */
export function buildDataSubmissionSideMenu(yearId: XvifcYearId): SideBarModel {
  const link = (segment: string) => buildXvifcFeatureLink('ULB', '', yearId, segment);
  return {
    topModel: [
      { label: 'Data Hub Dashboard', icon: 'bi bi-speedometer2', routerLink: link('data-hub'), disabled: true },
      { label: DATA_SUBMISSION_TITLE, icon: 'bi bi-cloud-arrow-up', routerLink: link(DATA_SUBMISSION_SEGMENT) },
      {
        label: 'ULB Profile',
        items: [{ label: 'People and Roles', icon: 'bi bi-people-fill', routerLink: link('roles-teams-unified-view') }],
      },
      {
        label: 'Support',
        items: [
          { label: 'For contact & support', icon: 'bi bi-headset', routerLink: link('support-hours'), disabled: true },
          {
            label: 'Submit Feedback',
            icon: 'bi bi-chat-square-text',
            routerLink: link('support-hours'),
            disabled: true,
          },
          { label: 'FAQs', icon: 'bi bi-question-circle', routerLink: link('faq'), disabled: true },
        ],
      },
    ],
    bottomModel: [],
  };
}
