import { ConditionalFieldConfig } from '../../dynamic-form-visibility.service';

export interface RequestExemptionPermissions {
  canView: boolean;
  canEdit: boolean;
  canFinalSubmit: boolean;
}

export interface RequestExemptionData {
  stateId: string;
  yearId: string;
  stateName: string;
  fields: ConditionalFieldConfig[];
  permissions: RequestExemptionPermissions;
}

export interface RequestExemptionSaveData {
  /** Which branch of the form this submission is — 'ULB' (a specific ULB) or 'STATE' (the whole
   *  state, e.g. an SFC extension/compliance request). Optional on the wire (server defaults to
   *  'ULB' when absent); the field itself is Mandatory in the actual form config, so in practice
   *  this is always sent once the formjsons document includes the `exemptionFor` field. */
  exemptionFor?: 'ULB' | 'STATE';
  /** Several ids when the `ulb` field is a multi-select (each ULB becomes its own request); one id
   *  from the older single-select config. */
  ulb?: string[] | string | null;
  reasonForExemption?: number[];
  /** The whole-state-branch equivalent of `reasonForExemption` — a separate field/key, not the
   *  same one with different options (no mechanism in this dynamic-form system swaps a field's
   *  options based on another field's value). */
  reasonForExemptionState?: number[];
  supportingDetails?: string;
  supportingFile?: unknown;
}

/** No `requestId` field — the backend transparently resolves the right document by `{ulb, year}`
 *  and merges each submitted `formId` into it (a fresh `formId` is added, a rejected one is
 *  wholesale-replaced in place, a still-pending/approved one blocks the submission). See
 *  `RequestExemptionService.finalSubmit`'s own doc-comment on the backend. */
export interface RequestExemptionSavePayload {
  stateId: string;
  yearId: string;
  data: RequestExemptionSaveData;
}

/** `final-submit` response body — mirrors the backend's own `RequestExemptionSaveResponseData`
 *  (`request-exemption.types.ts`). */
export interface RequestExemptionSaveResponseData {
  /** The first saved request; `requestIds` has one per ULB. */
  _id: string;
  requestIds: string[];
  batchId: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
}

/** One `reasonForExemption` formId + its display label, sourced per-year from the backend's
 *  `GET :stateId/:yearId/reason-options` — mirrors the backend's own `RequestExemptionReasonOption`.
 *  Never hardcode this list on the frontend: next year's offered reasons are `formjsons` data, not
 *  compiled-in code. */
export interface RequestExemptionReasonOption {
  id: number;
  label: string;
}

/** Query params for the "Exemption Status" list — mirrors the backend's
 *  `GetRequestExemptionListQueryDto`. */
export interface RequestExemptionListQuery {
  page?: number;
  limit?: number;
  search?: string;
  reasonForExemption?: number | null;
  status?: number | null;
}

/**
 * One row of the "Exemption Status" table — mirrors the backend's own `RequestExemptionListItem`.
 * One row per `(document, formId)` pair, not one row per document — a ULB with two requested
 * reasons shows as two rows. `_id` is a stable synthetic key; `requestId`+`formId` is the real
 * addressable pair for any future decide/resume action.
 */
export interface RequestExemptionListItem {
  _id: string;
  requestId: string;
  formId: number;
  /** `censusCode` falls back to `sbCode` server-side when the census code isn't set. */
  ulb: { _id: string; name: string; censusCode: string | null } | null;
  /** Server-computed display label for `formId` — no client-side formId->label map needed. */
  reasonForExemptionLabel: string;
  currentFormStatus: number;
  currentFormStatusLabel: string;
  submittedAt: string | null;
  createdAt: string;
  /** Rows filed in the same submission share it; `null` for older rows. */
  batchId: string | null;
}

export interface RequestExemptionListResponseData {
  stateName: string;
  items: RequestExemptionListItem[];
  page: number;
  limit: number;
  total: number;
  pages: number;
  canCreate: boolean;
}

// ─── API response / error shapes (mirrors XviFcApiResponse / XviFcValidationErrorMap on the backend) ───

export interface ApiFieldError {
  field?: string;
  message: string;
  code?: string;
}

export type ApiErrorMap = Record<string, ApiFieldError[]>;

export interface RequestExemptionApiResponse<T = unknown> {
  success: boolean;
  message: string;
  data?: T;
  errors?: ApiErrorMap;
  meta?: Record<string, unknown>;
  timestamp?: string;
}
