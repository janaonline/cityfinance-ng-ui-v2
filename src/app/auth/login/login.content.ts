// Copy for the sign-in page, from the login-v3 prototype (https://xvi-fc.vercel.app/login-v3.html).

import { MUNICIPAL_DATA_HUB_STATES } from '../../features/landing/municipal-data-hub.eligibility';

/**
 * Community of Practitioners registration. Relative, so it resolves against <base href>: in a built
 * app (base href /fc/) it opens /fc/cop-registration.
 */
export const COP_REGISTER_URL = 'cop-registration';
/** Placeholder link: the public "Explore the XVI FC data" page does not exist yet. */
export const EXPLORE_XVIFC_DATA_URL = '#';

/** States named in the ticker — the same list that gates the Data Hub, so the two never disagree. */
export const TICKER_LIVE_STATES: readonly string[] = MUNICIPAL_DATA_HUB_STATES;

export type HeroIcon = 'data' | 'grants' | 'people' | 'announce' | 'chat' | 'medal';

export interface HeroModule {
  title: string;
  icon: HeroIcon;
  /** Finance Commission modules get the teal icon; every other module the orange one. */
  fc?: boolean;
  /** Live modules get the "Live" badge, the rest "Coming soon". The boxes are not clickable. */
  live?: boolean;
}

export const LOGIN_HERO_MODULES: readonly HeroModule[] = [
  { title: 'Municipal Finance Data Hub', icon: 'data', live: true },
  { title: 'XVI-FC Grants', icon: 'grants', fc: true, live: true },
  { title: 'Community of Practitioners', icon: 'people' },
  { title: 'MoHUA Announcements', icon: 'announce', live: true },
  // Live in this app (the prototype still says "Coming soon").
  { title: 'Discussion Board', icon: 'chat', live: true },
  { title: 'ULB Best Practices', icon: 'medal' },
];

/** A run of text; `href` makes it a link ('#' = placeholder), `bold` makes it bold. */
export interface FaqText {
  text: string;
  href?: string;
  bold?: boolean;
}

export type FaqBlock =
  | { kind: 'p'; parts: readonly FaqText[] }
  | { kind: 'ul' | 'ol'; items: readonly (readonly FaqText[])[] };

export interface LoginFaq {
  question: string;
  answer: readonly FaqBlock[];
}

const p = (...parts: (string | FaqText)[]): FaqBlock => ({
  kind: 'p',
  parts: parts.map((part) => (typeof part === 'string' ? { text: part } : part)),
});

export const LOGIN_FAQS: readonly LoginFaq[] = [
  {
    question: 'What is the Interactive Municipal Finance Data Hub?',
    answer: [
      p(
        'The Interactive Municipal Finance Data Hub is a one stop destination for ULBs, States, MoHUA and the Municipal Finance Community of Practitioners to share & publish data, share experiences and develop Municipal Finance capacities together. MoHUA announced it at the National Urban Conclave.',
      ),
      p({ text: 'Live now', bold: true }),
      {
        kind: 'ul',
        items: [
          [
            { text: 'Municipal Finance Data Hub:', bold: true },
            {
              text: ' municipal finance data from State systems, on a live dashboard. Live States: Andhra Pradesh, Kerala, Odisha and Telangana.',
            },
          ],
          [{ text: 'XVI-FC Grants:', bold: true }, { text: ' file conditions and track each grant to release.' }],
          [
            { text: 'MoHUA Announcements:', bold: true },
            { text: ' deadlines, guidelines and data calls from MoHUA, for your role and State.' },
          ],
        ],
      },
      p({ text: 'Coming soon', bold: true }),
      {
        kind: 'ul',
        items: [
          [
            { text: 'Community of Practitioners:', bold: true },
            { text: ' a directory of approved municipal finance experts.' },
          ],
          [
            { text: 'Discussion Board:', bold: true },
            { text: ' questions, updates and resources shared between ULBs, States and MoHUA.' },
          ],
          [
            { text: 'ULB Best Practices:', bold: true },
            { text: ' reforms that worked in other cities, reviewed by MoHUA.' },
          ],
        ],
      },
    ],
  },
  {
    question: 'I am a newly formed ULB and do not have a CityFinance account. What should I do?',
    answer: [
      p(
        'Please contact your State Nodal Department. The State DMA should create your account in the system so that your ULB can log in and begin submitting the required information.',
      ),
    ],
  },
  {
    question: 'I’m a practitioner, not a ULB official. Can I access the data?',
    answer: [
      p(
        'Yes. You do not need to sign in to see public data. Open ',
        { text: 'Explore the XVI FC data', href: EXPLORE_XVIFC_DATA_URL },
        ' for the Status Dashboard. ULB financial statements and budgets are on ',
        { text: 'cityfinance.in', href: 'https://cityfinance.in' },
        '.',
      ),
      p(
        'The live Data Hub dashboard is only for the four live States, their ULBs and MoHUA. A ULB sees its own data. A State sees the data for the State and its ULBs.',
      ),
    ],
  },
  {
    question: 'I’m a municipal finance expert. Can I register and join the platform?',
    answer: [
      p(
        'Use ',
        { text: 'Register for the Community of Practitioners', href: COP_REGISTER_URL },
        ' below the sign-in form. You do not need an account.',
      ),
      {
        kind: 'ol',
        items: [
          [
            {
              text: 'Fill in your qualification, areas of expertise and your work with ULBs. Chartered Accountants also give their ICAI membership number.',
            },
          ],
          [{ text: 'Verify your mobile number and email address with a one-time password (OTP).' }],
          [{ text: 'Agree to show your contact details to ULB, State and MoHUA officials, and submit.' }],
        ],
      },
    ],
  },
  {
    question: 'I forgot my password. What should I do?',
    answer: [
      p(
        'Use the ',
        { text: 'Forgot Password', bold: true },
        ' option on the login screen. You will receive an OTP on your registered email address to reset your password.',
      ),
    ],
  },
  {
    question: 'My question is not listed here. Whom should I contact?',
    answer: [
      p(
        'Please write to ',
        { text: 'outreach@cityfinance.in', href: 'mailto:outreach@cityfinance.in' },
        '. We will respond within 24 hours.',
      ),
    ],
  },
];

export interface HelpCard {
  icon: string;
  title: string;
  text: string;
  action: string;
  href: string;
}

export const LOGIN_HELP_CARDS: readonly HelpCard[] = [
  {
    icon: 'bi-life-preserver',
    title: 'Something not working?',
    text: 'Write to us about your account, sign-in or a form. We respond within 24 hours.',
    action: 'Get support',
    href: 'mailto:updates@cityfinance.in?subject=Support%20request',
  },
  {
    icon: 'bi-easel',
    title: 'Want a walk-through for your team?',
    text: 'We can show your team how the platform works, step by step.',
    action: 'Request a demo',
    href: 'mailto:updates@cityfinance.in?subject=Request%20a%20demo',
  },
];
