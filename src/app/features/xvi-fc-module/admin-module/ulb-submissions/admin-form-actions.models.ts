/** Mirrors cf-nest-api-v2 `xvi-fc/admin/form-actions` responses (Portal Admin actions, driven by formjsons). */

export type AdminFormActionType = 'RETURN_TO_ULB';

export interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

export interface AdminFormOption {
  formId: number;
  formName: string;
}

export interface AdminFormUlbRow {
  ulbId: string;
  ulbName: string;
  ulbCode: string;
  censusCode: string;
  formStatus: number;
  formStatusLabel: string;
  lastUpdatedAt: string | null;
  recordId: string | null;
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

export interface AdminFormActionPayload {
  action: AdminFormActionType;
  expectedStatus: number;
  remark: string;
  requestedBy?: string;
}
