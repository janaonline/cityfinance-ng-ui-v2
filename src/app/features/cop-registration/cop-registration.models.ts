/** Contact channels verified by OTP on the form. */
export type CopChannel = 'mobile' | 'email';

export interface CopStateOption {
  _id: string;
  name: string;
  code: string;
  isUT?: boolean;
}

export interface CopUlbOption {
  _id: string;
  name: string;
  state: string;
}

/** Which follow-up question a qualification asks (absent = none). */
export type CopQualificationFollowUp = 'EDUCATION' | 'DESIGNATION';

/** GET cop-registration/options (unwrapped from the API's `{ success, data }`). */
export interface CopOptions {
  qualifications: string[];
  qualificationFollowUps: Record<string, CopQualificationFollowUp>;
  areas: string[];
  /** The value of the "Other (Please specify)" tick box. */
  otherArea: string;
  engagements: string[];
  states: CopStateOption[];
  replyDays: number;
  consent: { version: string; displayText: string; storeText: string };
}

export interface CopAvailability {
  mobile?: { available: boolean };
  email?: { available: boolean };
}

/** Each contact must come with the verificationToken its OTP returned; the API answers only for those. */
export interface CopAvailabilityRequest {
  mobile?: string;
  mobileVerificationToken?: string;
  email?: string;
  emailVerificationToken?: string;
}

export interface CopRegisterPayload {
  name: string;
  qualification: string;
  icaiMembershipNo?: string;
  qualificationDetail?: string;
  institution?: string;
  firm?: string;
  stateId: string;
  city: string;
  expertise: string[];
  expertiseOther?: string;
  yearsOfExperience: number;
  ulbYearsOfExperience: number;
  mobile: string;
  email: string;
  displayConsent: true;
  storeConsent: true;
  /** Version of the consent wording shown (options.consent.version); the API refuses an outdated one. */
  consentVersion: string;
  mobileVerificationToken: string;
  emailVerificationToken: string;
}

/** Step 1 saved (there is no experience check): `profileToken` opens Step 2 now. */
export interface CopRegisterResult {
  email: string;
  name: string;
  profileToken: string;
}

export interface CopResendLinkPayload {
  mobile: string;
  email: string;
  mobileVerificationToken: string;
  emailVerificationToken: string;
}

/** The person a Step 2 link belongs to. */
export interface CopProfileHolder {
  name: string;
  email: string;
}

export type CopWorkBlockSlot = 'STATE_1' | 'STATE_2' | 'STATE_3' | 'OTHERS';

export interface CopWorkBlockPayload {
  slot: CopWorkBlockSlot;
  stateIds: string[];
  ulbIds: string[];
  areas: string[];
  areasOther?: string;
  description?: string;
}

export interface CopProfilePayload {
  token: string;
  workBlocks: CopWorkBlockPayload[];
  engagement?: string;
  linkedin?: string;
  note?: string;
}

export interface CopProfileResult {
  email: string;
  replyDays: number;
}

/** The API's error body: `code`, and the affected fields (with their messages) in `data`. */
export interface CopApiError {
  code?: string;
  message?: string | string[];
  data?: { fields?: string[]; errors?: Record<string, string>; retryAfterSeconds?: number };
}

/** Error codes the API returns in `error.code`. */
export const COP_ERROR_CODES = {
  CONTACT_NOT_VERIFIED: 'COP_CONTACT_NOT_VERIFIED',
  CONTACT_TAKEN: 'COP_CONTACT_TAKEN',
  INVALID_STATE: 'COP_INVALID_STATE',
  INVALID_CITY: 'COP_INVALID_CITY',
  INVALID_FIELDS: 'COP_INVALID_FIELDS',
  REGISTRATION_IN_PROGRESS: 'COP_REGISTRATION_IN_PROGRESS',
  CONSENT_CHANGED: 'COP_CONSENT_CHANGED',
  PROFILE_INCOMPLETE: 'COP_PROFILE_INCOMPLETE',
  LINK_INVALID: 'COP_LINK_INVALID',
  LINK_EXPIRED: 'COP_LINK_EXPIRED',
  RESEND_COOLDOWN: 'COP_RESEND_COOLDOWN',
  NOT_FOUND: 'COP_NOT_FOUND',
} as const;

export const CHARTERED_ACCOUNTANT = 'Chartered Accountant';

/** Same limits as the API (cf-nest-api-v2 PRACTITIONER_LIMITS). */
export const COP_LIMITS = {
  name: { min: 3, max: 100 },
  qualificationDetail: { min: 2, max: 200 },
  institution: { min: 2, max: 200 },
  firm: { max: 200 },
  areasOther: { min: 2, max: 100 },
  yearsOfExperience: { min: 0, max: 60 },
  email: { max: 254 },
  workDescription: { max: 2000 },
  linkedin: { max: 300 },
  note: { max: 2000 },
  cvBytes: 5 * 1024 * 1024,
} as const;

/** The existing OTP flow (same as login): 4 digits, valid 5 minutes, a new OTP after 30 seconds. */
export const COP_OTP = { length: 4, validMinutes: 5, resendSeconds: 30 } as const;

/** The work blocks of Step 2, in the order "Add …" opens them. State 1 is required. */
export const COP_WORK_BLOCKS: readonly { slot: CopWorkBlockSlot; title: string }[] = [
  { slot: 'STATE_1', title: 'State 1' },
  { slot: 'STATE_2', title: 'State 2' },
  { slot: 'STATE_3', title: 'State 3' },
  { slot: 'OTHERS', title: 'Others' },
];

/** The step of "How it works" each screen belongs to. */
export type CopStep = 1 | 2 | 3 | 4;

/** Short descriptions of the two engagement options (prototype wording). */
export const COP_ENGAGEMENT_HINTS: Record<string, string> = {
  'Full-time embedded expert': 'Work from the ULB office',
  'Part-time advisory': 'Practicing professional advising once or twice a week',
};

/** Message for the answers still wrong after a submit (prototype wording). */
export function copAttentionMessage(count: number): string {
  return `${count} ${count === 1 ? 'answer needs' : 'answers need'} attention. Each one is marked in red.`;
}
