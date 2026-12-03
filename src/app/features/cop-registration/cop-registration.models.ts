/** Contact channels verified by OTP on the form. */
export type CopChannel = 'mobile' | 'email';

export interface CopStateOption {
  _id: string;
  name: string;
  code: string;
  isUT?: boolean;
}

/** GET cop-registration/options (unwrapped from the API's `{ success, data }`). */
export interface CopOptions {
  qualifications: string[];
  expertise: string[];
  states: CopStateOption[];
  consent: { version: string; text: string };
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

export interface CopRegistrationPayload {
  name: string;
  qualification: string;
  qualificationOther?: string;
  icaiMembershipNo?: string;
  firm?: string;
  stateId: string;
  city: string;
  expertise: string[];
  yearsOfExperience: number;
  ulbsWorkedWith: string;
  workDescription: string;
  mobile: string;
  email: string;
  consent: true;
  /** Version of the consent wording shown (options.consent.version); the API refuses an outdated one. */
  consentVersion: string;
  mobileVerificationToken: string;
  emailVerificationToken: string;
}

export interface CopRegistrationResult {
  message: string;
  status: 'PENDING';
  email: string;
}

/** Error codes the API returns in `error.code`, with the affected form fields in `error.data.fields`. */
export const COP_ERROR_CODES = {
  CONTACT_NOT_VERIFIED: 'COP_CONTACT_NOT_VERIFIED',
  CONTACT_TAKEN: 'COP_CONTACT_TAKEN',
  INVALID_STATE: 'COP_INVALID_STATE',
  CONSENT_CHANGED: 'COP_CONSENT_CHANGED',
} as const;

export const CHARTERED_ACCOUNTANT = 'Chartered Accountant';
export const OTHER_QUALIFICATION = 'Other';

/** Same limits as the API (cf-nest-api-v2 PRACTITIONER_LIMITS). */
export const COP_LIMITS = {
  name: { min: 3, max: 100 },
  qualificationOther: { min: 2, max: 100 },
  firm: { max: 200 },
  city: { min: 2, max: 100 },
  ulbsWorkedWith: { min: 3, max: 500 },
  workDescription: { min: 50, max: 2000 },
  yearsOfExperience: { min: 0, max: 60 },
  email: { max: 254 },
} as const;

/** The existing OTP flow (same as login): 4 digits, valid 5 minutes, a new OTP after 30 seconds. */
export const COP_OTP = { length: 4, validMinutes: 5, resendSeconds: 30 } as const;

export const COP_DEFAULT_CONSENT_TEXT =
  'I agree that signed-in ULB, State DMA and MoHUA users can see my email and mobile number.';
