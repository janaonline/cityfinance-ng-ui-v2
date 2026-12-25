import { ForumCategoryContent, ForumReportReason } from './forum.models';

/** Page copy for the canonical categories, keyed by slug. Ported from Next `forum-categories.ts`. */
export const FORUM_CATEGORY_CONTENT: readonly ForumCategoryContent[] = [
  {
    name: 'MoHUA',
    slug: 'mohua',
    description:
      'Official MoHUA guidance, policy clarifications, programme updates, and ministry-level discussions.',
    eyebrow: 'Ministry guidance',
    heading: 'MoHUA discussions',
    message:
      'Follow ministry guidance, raise policy questions, and discuss national urban-development programmes with MoHUA stakeholders.',
  },
  {
    name: 'State Specific',
    slug: 'state-specific',
    description: 'State-level implementation, finance, governance, and coordination discussions.',
    eyebrow: 'State coordination',
    heading: 'State-specific discussions',
    message:
      'Discuss state policies, implementation challenges, DMA coordination, and approaches that can support ULBs across the state.',
  },
  {
    name: 'ULB Queries',
    slug: 'ulb-queries',
    description:
      'Practical questions from ULBs about grants, compliance, reporting, and municipal finance.',
    eyebrow: 'ULB support',
    heading: 'ULB queries',
    message:
      'Ask practical questions about grant compliance, reporting, municipal finance, and day-to-day implementation at the ULB level.',
  },
];

export const FORUM_CATEGORY_SLUGS: string[] = FORUM_CATEGORY_CONTENT.map((c) => c.slug);

export function findCategoryContent(slug: string): ForumCategoryContent | undefined {
  return FORUM_CATEGORY_CONTENT.find((c) => c.slug === slug);
}

/** Report reasons, in the order the Report form lists them (values match the API enum). */
export const FORUM_REPORT_REASONS: readonly { value: ForumReportReason; label: string }[] = [
  { value: 'off-topic', label: 'Off-topic' },
  { value: 'wrong-information', label: 'Wrong information' },
  { value: 'personal-details', label: 'Personal details shared' },
  { value: 'other', label: 'Other' },
];

export function reportReasonLabel(reason: ForumReportReason): string {
  return FORUM_REPORT_REASONS.find((r) => r.value === reason)?.label ?? reason;
}

export const THREADS_PAGE_SIZE = 6;

/**
 * Thread title limit (matches the API). The title inputs deliberately have no `maxlength`: the
 * browser would silently cut a longer (e.g. pasted) title mid-sentence. Instead the forms show a
 * counter and refuse to submit while the title is too long.
 */
export const TITLE_MAX = 140;
export const TITLE_TOO_LONG_MESSAGE = `Titles can be up to ${TITLE_MAX} characters — please shorten it.`;
/** Comments nest to three levels: depth 0, 1 and 2. */
export const MAX_COMMENT_DEPTH = 3;
