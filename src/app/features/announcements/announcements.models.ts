export type AnnouncementAudience = 'EVERYONE' | 'ROLES' | 'STATES';
export type AnnouncementRole = 'ULB' | 'STATE' | 'PARTNER';
export type AnnouncementStatus = 'ACTIVE' | 'EXPIRED' | 'ARCHIVED' | 'WITHDRAWN';

export interface LatestAnnouncement {
  id: string;
  title: string;
  publishedAt: string;
  isNew: boolean;
}

export interface LatestAnnouncements {
  /** Only a MoHUA Viewer can write. The API decides; the UI cannot tell from the access level alone. */
  canWrite: boolean;
  items: LatestAnnouncement[];
}

export interface AnnouncementRow extends LatestAnnouncement {
  message: string;
  audience: AnnouncementAudience;
  roles: AnnouncementRole[];
  states: { id: string; name: string }[];
  status: AnnouncementStatus;
  /** Last day it shows (YYYY-MM-DD), or null when no expiry date was set. */
  expiryDate: string | null;
  /** The moment it stops (or stopped) showing. */
  endsAt: string;
  withdrawnAt: string | null;
  publishedBy: { name: string; designation: string };
  attachment: { name: string; size: number; url: string } | null;
  /** Sent to writers only: States with at least one view, highest first. */
  viewsByState?: { state: string; count: number }[];
}

export interface AnnouncementPage {
  canWrite: boolean;
  /** MoHUA only. */
  canFilterStatus: boolean;
  items: AnnouncementRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

export interface AnnouncementQuery {
  page: number;
  audience: AnnouncementAudience | '';
  status: AnnouncementStatus | 'ALL';
}

export interface AnnouncementPayload {
  title: string;
  message: string;
  audience: AnnouncementAudience;
  roles: AnnouncementRole[];
  states: string[];
  expiryDate: string | null;
}

export type AnnouncementField = 'title' | 'message' | 'roles' | 'states' | 'expiryDate' | 'file';
export type AnnouncementErrors = Partial<Record<AnnouncementField, string>>;

/** Mirrors the API's ANNOUNCEMENT_LIMITS. */
export const ANNOUNCEMENT_LIMITS = {
  titleMin: 8,
  titleMax: 120,
  messageWords: 250,
  messageChars: 5000,
  fileBytes: 5 * 1024 * 1024,
} as const;

/** The form starts with this many days until expiry. */
export const DEFAULT_EXPIRY_DAYS = 30;

export const ANNOUNCEMENT_ROLE_LABELS: Record<AnnouncementRole, string> = {
  ULB: 'ULB',
  STATE: 'State DMA',
  PARTNER: 'Institutional',
};

/** The XVI-FC theme, for the page, its dialogs and their dropdowns. */
export const ANNOUNCEMENT_THEME = 'xvifc-theme';

/** Dates are Indian calendar days, as on the API. For Angular's date pipe. */
export const IST = '+0530';

/** The Indian calendar day `days` from now, as YYYY-MM-DD. */
export function istDay(days = 0, now = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000 + days * 86_400_000).toISOString().slice(0, 10);
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

export function fileError(file: File): string {
  if (!/\.pdf$/i.test(file.name)) return 'This file is not a PDF. Choose a PDF file.';
  if (file.size > ANNOUNCEMENT_LIMITS.fileBytes) return 'This file is larger than 5 MB. Choose a smaller PDF.';
  return '';
}

/** One message per wrong field; the API makes the same checks. */
export function checkAnnouncement(form: AnnouncementPayload, today = istDay()): AnnouncementErrors {
  const L = ANNOUNCEMENT_LIMITS;
  const errors: AnnouncementErrors = {};
  const title = form.title.replace(/\s+/g, ' ').trim();
  const message = form.message.trim();

  if (title.length < L.titleMin) errors.title = `Enter a title of at least ${L.titleMin} characters.`;
  else if (title.length > L.titleMax) errors.title = `The title can have up to ${L.titleMax} characters.`;

  if (!message) errors.message = 'Enter the message.';
  else if (countWords(message) > L.messageWords) errors.message = `The message can have up to ${L.messageWords} words.`;
  else if (message.length > L.messageChars) {
    errors.message = `The message can have up to ${L.messageChars} characters.`;
  }

  if (form.audience === 'ROLES' && !form.roles.length) errors.roles = 'Select at least one role.';
  if (form.audience === 'STATES' && !form.states.length) errors.states = 'Select at least one State.';

  if (form.expiryDate !== null) {
    if (!form.expiryDate) errors.expiryDate = 'Select an expiry date.';
    else if (form.expiryDate <= today) errors.expiryDate = 'The expiry date must be after today.';
  }
  return errors;
}
