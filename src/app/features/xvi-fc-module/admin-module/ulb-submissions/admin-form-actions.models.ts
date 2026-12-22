/** Mirrors cf-nest-api-v2 `xvi-fc/admin/form-actions` responses (Portal Admin actions, driven by formjsons). */

import { FORM_STATUS } from '../../common/constants/form-status.constants';

export type AdminFormActionType = 'RETURN_TO_ULB';

/** The bulk buttons' verb ("Return Selected (3)"); keyed by type so a new action can't compile without one. */
export const ADMIN_ACTION_VERB: Record<AdminFormActionType, string> = { RETURN_TO_ULB: 'Return' };

/** Why a row can't be ticked for an action, by the row's status; the tooltip on its disabled checkbox. */
export const ADMIN_ACTION_NOT_ALLOWED: Record<
  AdminFormActionType,
  { byStatus: Partial<Record<number, string>>; fallback: string }
> = {
  RETURN_TO_ULB: {
    byStatus: {
      [FORM_STATUS.NOT_STARTED]: "The ULB hasn't started this form, so there is nothing to return.",
      [FORM_STATUS.IN_PROGRESS]: "The ULB hasn't submitted this form yet, so there is nothing to return.",
      [FORM_STATUS.RETURNED_BY_STATE]: 'Already returned to the ULB for correction. Waiting for the ULB to resubmit.',
      [FORM_STATUS.RETURNED_BY_SO]: 'Already returned to the ULB for correction. Waiting for the ULB to resubmit.',
      [FORM_STATUS.UNDER_REVIEW_BY_MOHUA]: "MoHUA is reviewing this form in a claim letter, so it can't be returned.",
      [FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA]: "MoHUA has acknowledged this form, so it can't be returned.",
      [FORM_STATUS.EXEMPTED_ACKNOWLEDGED]: 'This ULB is exempted from this form, so there is nothing to return.',
    },
    fallback: "Only a form the ULB has submitted, and that isn't in a claim letter, can be returned.",
  },
};

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface AdminFormOption {
  formId: number;
  formName: string;
  /** The form's configured actions, so the list can offer bulk without opening a ULB. */
  actions: AdminFormBulkActionView[];
}

export interface AdminFormUlbRow {
  ulbId: string;
  /** The ULB's State; the page names it from its own State list. */
  stateId: string | null;
  ulbName: string;
  ulbCode: string;
  censusCode: string;
  formStatus: number;
  formStatusLabel: string;
  lastUpdatedAt: string | null;
  recordId: string | null;
  /** Why the admin can't act on this row now (e.g. it is in a claim letter), or null. */
  blockedReason: string | null;
}

export interface AdminFormUlbList {
  total: number;
  page: number;
  pageSize: number;
  rows: AdminFormUlbRow[];
  counts: Record<number, number>;
  /** Only the configured overrides, e.g. `{ 4: 'Returned' }`. */
  statusLabels: Record<number, string>;
  formName: string;
}

export interface AdminFormUlbQuery {
  stateId?: string;
  search?: string;
  status?: number[];
  page: number;
  pageSize: number;
  sortField?: 'ulbName' | 'formStatus' | 'lastUpdatedAt';
  sortDirection?: 'asc' | 'desc';
}

export interface AdminActionTextRule {
  label: string;
  minLength: number;
  maxLength: number;
}

export interface AdminFormActionView {
  action: AdminFormActionType;
  label: string;
  toStatus: number;
  toStatusLabel: string;
  confirmText: string | null;
  remark: AdminActionTextRule;
  requestedBy: AdminActionTextRule | null;
}

export interface AdminFormHistoryEntry {
  id: string;
  action: 'SUBMITTED' | 'RETURNED' | 'APPROVED' | string;
  actorStage: 'ULB' | 'ADMIN' | 'MOHUA' | string;
  actorName: string | null;
  actorRole: string | null;
  fromStatus: number | null;
  fromStatusLabel: string | null;
  toStatus: number;
  toStatusLabel: string;
  note: string | null;
  requestedBy: string | null;
  /** Set on rows written by one bulk request. */
  batchId?: string | null;
  createdAt: string | null;
}

export interface AdminFormDetail {
  formId: number;
  formName: string;
  recordId: string | null;
  currentStatus: number;
  currentStatusLabel: string;
  availableActions: AdminFormActionView[];
  blockedActions: Array<{ action: AdminFormActionType; label: string; reason: string }>;
  history: AdminFormHistoryEntry[];
}

/** An action with the statuses it starts from, so the list knows which rows it can tick. */
export interface AdminFormBulkActionView extends AdminFormActionView {
  fromStatuses: number[];
}

/** One ULB a bulk action will reach: `expectedStatus` is the status the admin saw. */
export interface AdminFormBulkItem {
  ulbId: string;
  ulbName: string;
  /** censusCode || sbCode, as on the list rows. */
  censusCode: string;
  expectedStatus: number;
}

export interface AdminFormBulkExcluded {
  ulbId: string;
  ulbName: string;
  censusCode: string;
  reason: string;
}

export interface AdminFormBulkPreview {
  action: AdminFormBulkActionView;
  eligible: AdminFormBulkItem[];
  excluded: AdminFormBulkExcluded[];
}

export interface AdminFormBulkPayload {
  action: AdminFormActionType;
  items: Array<{ ulbId: string; expectedStatus: number }>;
  remark: string;
  requestedBy?: string;
}

export interface AdminFormBulkResult {
  batchId: string;
  total: number;
  succeeded: number;
  failed: number;
  results: Array<{ ulbId: string; ulbName: string; success: boolean; error?: string }>;
}

export interface AdminFormActionPayload {
  action: AdminFormActionType;
  expectedStatus: number;
  remark: string;
  requestedBy?: string;
}
