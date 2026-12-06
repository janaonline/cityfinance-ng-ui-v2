import type { HomeSection } from './landing.component';
import { MUNICIPAL_DATA_HUB_STATES } from './municipal-data-hub.eligibility';

const pilotStates = MUNICIPAL_DATA_HUB_STATES.join(', ').replace(/, ([^,]*)$/, ' and $1');

// TS-1262 — module cards grouped under the prototype's headings, in its order
// (https://xvi-fc.vercel.app/login-v2.html). A heading is dropped when every card under it is
// hidden for the signed-in role. Cards with no page in this app yet are "comingSoon" (not
// clickable); the prototype's "Mockup" links point at its own mock pages, which don't exist here.
export const landingSections: HomeSection[] = [
  {
    cards: [
      {
        title: 'Announcements',
        description: 'Program updates and notices from MoHUA and the Finance Commission secretariat.',
        icon: 'campaign',
        accent: 'teal',
        status: 'comingSoon',
        wide: true,
        forDataSubmissionUlb: true,
      },
    ],
  },
  {
    title: 'ULB Data Hub',
    cards: [
      {
        title: 'ULB Data Hub',
        description: 'Live municipal finance data, received through APIs from State systems.',
        note: `${pilotStates}, their ULBs, and MoHUA.`,
        icon: 'storage',
        accent: 'teal',
        status: 'live',
        roles: ['MoHUA', 'ULB', 'STATE'],
        municipalDataHubGated: true,
        route: ['/municipal-data-hub'],
        wide: true,
      },
      {
        title: 'Excel Data Submission',
        description:
          'Upload your income and expenditure data — one Excel file per year, using the standard template.',
        icon: 'upload_file',
        accent: 'teal',
        status: 'live',
        // Year selection (and profile verification, if pending) forwards to this page instead of Overview.
        route: ['/xvifc/year'],
        queryParams: { next: 'data-submission' },
        forDataSubmissionUlb: true,
        dataSubmissionUlbOnly: true,
      },
    ],
  },
  {
    title: 'Finance Commission Modules',
    cards: [
      {
        title: 'XVI-FC Grants',
        description:
          'Compliance uploads, state review, MoHUA verification, and sanction letters for the 16th Finance Commission grant cycle.',
        icon: 'account_balance',
        accent: 'teal',
        status: 'live',
        // XVIFC/XVIFC_STATE are the old XVI-FC Data Collection portal's roles, not reviewers — even
        // though xvi-fc-module.routes.ts's canMatch guards bucket them with ULB/STATE for
        // ulb-module/state-module routing, product-wise they only get the Data Collection card.
        roles: ['ULB', 'STATE', 'MoHUA', 'ADMIN', 'MOHUA_PMU', 'XVIFC_DOE'],
        route: ['/xvifc/year'],
      },
      {
        title: 'XV-FC Grants',
        description:
          'Read-only record of 15th Finance Commission grant disbursements, utilisation reports, and sanction orders.',
        icon: 'inventory_2',
        accent: 'blue',
        status: 'readonly',
        roles: ['ULB', 'STATE', 'MoHUA', 'ADMIN'],
        // Separate deployed app (not this one) — same origin and token store, so no second sign-in on
        // staging/production. See login.service.ts navigateAfterLogin for the full explanation.
        link: '/v1/fc-home-page',
      },
      {
        title: 'XV-FC Data Review',
        description: 'A dedicated space to review XV Finance Commission ULB data once this module is ready.',
        icon: 'table_rows',
        accent: 'orange',
        status: 'comingSoon',
      },
    ],
  },
  {
    title: 'Platform',
    cards: [
      {
        title: 'Discussion Board',
        description: 'Questions, updates and resources shared between ULBs, States and MoHUA.',
        icon: 'forum',
        accent: 'green',
        status: 'live',
        // Open to every signed-in role, same as the route's own authGuard.
        route: ['/forum'],
      },
      {
        title: 'Newsletters',
        description:
          'Explainers, policy updates, and implementation guides — curated support material for ULBs, states, and ministry officials.',
        icon: 'newspaper',
        accent: 'purple',
        status: 'comingSoon',
      },
      {
        title: 'Public Disclosure',
        description: "See every state's SFC and Elected Bodies status, not just your own state or role.",
        icon: 'public',
        accent: 'blue',
        status: 'comingSoon',
      },
    ],
  },
  {
    title: 'Community of Practice',
    cards: [
      {
        title: 'Community of Practitioners',
        description:
          'Find municipal finance practitioners who support ULBs: Chartered Accountants, consultants and academics verified by MoHUA.',
        icon: 'groups',
        accent: 'green',
        status: 'comingSoon',
      },
      {
        title: 'Best Practices',
        description: 'Reforms that worked in ULBs and States, approved by MoHUA and collected in one Compendium.',
        icon: 'lightbulb',
        accent: 'orange',
        status: 'comingSoon',
      },
      {
        title: 'Learning Module',
        description:
          'Courses, manuals and toolkits on municipal finance, with links to NULP and other Government of India platforms.',
        icon: 'menu_book',
        accent: 'blue',
        status: 'comingSoon',
      },
      {
        title: 'Events and News',
        description:
          'Upcoming webinars and workshops, recordings of past webinars, and news on municipal finance reforms.',
        icon: 'calendar_today',
        accent: 'purple',
        status: 'comingSoon',
      },
    ],
  },
  {
    // Older portals kept visible to the roles that used them, but not openable from here.
    title: 'Older Modules',
    cards: [
      {
        title: 'XVI-FC Data Collection',
        description: 'The earlier XVI-FC data collection portal for ULBs and States.',
        icon: 'assignment',
        accent: 'orange',
        status: 'pendingReview',
        roles: ['ULB', 'XVIFC', 'XVIFC_STATE'],
      },
      {
        title: 'State Dashboard',
        description: 'The earlier dashboard of State-level grant and finance data.',
        icon: 'bar_chart',
        accent: 'orange',
        status: 'pendingReview',
        roles: ['STATE', 'STATE_DASHBOARD'],
      },
    ],
  },
];
