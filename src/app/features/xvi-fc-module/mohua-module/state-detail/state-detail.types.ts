// Display types for the State detail summary cards. The data itself comes from the MoHUA state-detail API.
export type Tone = 'teal' | 'orange' | 'good' | 'bad' | 'grey';
export type IconMotion = 'grow' | 'pop' | 'bob' | 'flip' | 'back' | 'fly';

export interface StatItem {
  value: string;
  label: string;
  note: string;
  icon: string;
  tone: Tone;
  motion: IconMotion;
}

/** Route segments (after review-state-submissions/:stateId) of the read-only form screens, keyed by the API's form keys. */
export const CONDITION_VIEW_ROUTE: Record<string, string[]> = {
  SFC_STATUS: ['sfc-status'],
  ELECTED_BODIES: ['elected-body'],
  DEVOLUTION: ['devolution-formula', '1'],
  FC_UNSPENT: ['fc-unspent'],
  GTC: ['gtc', '1'],
};

/** Icons keyed by the API's form keys. */
export const CONDITION_ICON: Record<string, string> = {
  SFC_STATUS: 'bi-bank',
  ELECTED_BODIES: 'bi-people',
  DEVOLUTION: 'bi-diagram-3',
  FC_UNSPENT: 'bi-wallet2',
  GTC: 'bi-file-earmark-check',
};
