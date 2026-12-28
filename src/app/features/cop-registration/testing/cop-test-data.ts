import { CopOptions } from '../cop-registration.models';

/** Test data shared by the Community of Practitioners specs (not used by the app). */
export const COP_TEST_OPTIONS: CopOptions = {
  qualifications: [
    'Chartered Accountant',
    'Cost Accountant',
    'Public Finance Consultant',
    'Economics, Commerce, Business Administration, or Management Graduate',
    'Retired Government Officer',
    'Other',
  ],
  qualificationFollowUps: {
    'Public Finance Consultant': 'EDUCATION',
    'Economics, Commerce, Business Administration, or Management Graduate': 'EDUCATION',
    'Retired Government Officer': 'DESIGNATION',
  },
  areas: ['Municipal Accounts', 'Municipal Budgeting', 'GIS mapping'],
  otherArea: 'Other',
  engagements: ['Full-time embedded expert', 'Part-time advisory'],
  states: [
    { _id: '64b7f0c2a1b2c3d4e5f60718', name: 'Maharashtra', code: 'MH' },
    { _id: '64b7f0c2a1b2c3d4e5f60719', name: 'Karnataka', code: 'KA' },
    { _id: '64b7f0c2a1b2c3d4e5f60720', name: 'Delhi', code: 'DL', isUT: true },
  ],
  replyDays: 15,
  consent: {
    version: '2026-12-24',
    displayText: 'I agree that signed-in ULB, State DMA and MoHUA users can see my email and mobile number.',
    storeText: 'I agree that you may store my information and contact me about future opportunities.',
  },
};

export const COP_TEST_MH = COP_TEST_OPTIONS.states[0]._id;
export const COP_TEST_KA = COP_TEST_OPTIONS.states[1]._id;
export const COP_TEST_ULB_PUNE = '64b7f0c2a1b2c3d4e5f60801';
export const COP_TEST_ULB_BLR = '64b7f0c2a1b2c3d4e5f60802';
export const COP_TEST_PROFILE_TOKEN = `${'a'.repeat(24)}.${'b'.repeat(32)}.${'c'.repeat(64)}`;
