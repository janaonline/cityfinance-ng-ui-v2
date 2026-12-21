import { Observable } from 'rxjs';
import { FORM_STATUS } from '../../common/constants/form-status.constants';

/** 'ULB' and 'Admin' appear only in ULB-form histories. 'SO' is MoHUA's Section Officer. */
export type StatusHistoryActorRole = 'ULB' | 'State' | 'PMU' | 'SO' | 'MoHUA' | 'Admin';

/** One step of a form's status path, as returned by `GET xvi-fc/form-history/...` (newest first).
 *  `changedAt` is an ISO-8601 UTC string — format it for display, never parse by hand. */
export interface StatusHistoryEntry {
  id: string;
  fromStatusLabel: string | null;
  toStatus: number;
  /** The step taken; on an undo, the status the form went back to. */
  toStatusLabel: string;
  actorRole: StatusHistoryActorRole;
  changedAt: string;
  /** Only present on "returned" entries. */
  remarks?: string;
  /** An undo of the previous decision. */
  undo?: boolean;
}

/** One page of history (newest first). Pass `nextCursor` back to fetch the next, older page. */
export interface StatusHistoryPage {
  entries: StatusHistoryEntry[];
  hasMore: boolean;
  nextCursor: string | null;
}

/** What a reviewer table supplies per row: fetch the first page (no cursor) or the next one. */
export type StatusHistoryLoader = (cursor?: string) => Observable<StatusHistoryPage>;

/** Semantic colour of a status, shared by the history dialog's timeline dots and the overview cards'
 *  top borders so the two always match: neutral before review, warning while awaiting a reviewer,
 *  danger on a return, success once past PMU. The value is a Bootstrap theme-colour name. */
export type StatusAccent = 'secondary' | 'warning' | 'danger' | 'success';

export function statusHistoryAccent(toStatus: number): StatusAccent {
  switch (toStatus) {
    case FORM_STATUS.RETURNED_BY_STATE:
    case FORM_STATUS.RETURNED_BY_PMU:
    case FORM_STATUS.RETURNED_BY_MOHUA:
    case FORM_STATUS.RETURNED_BY_SO:
      return 'danger';
    case FORM_STATUS.UNDER_REVIEW_BY_STATE:
    case FORM_STATUS.UNDER_REVIEW_BY_PMU:
    case FORM_STATUS.UNDER_REVIEW_BY_SO:
      return 'warning';
    case FORM_STATUS.UNDER_REVIEW_BY_MOHUA:
    case FORM_STATUS.SUBMISSION_ACKNOWLEDGED_BY_MOHUA:
    case FORM_STATUS.APPROVED_BY_STATE:
      return 'success';
    default:
      return 'secondary';
  }
}

/** Timeline dot colour (Bootstrap background class) for a status — see `statusHistoryAccent`. */
export function statusHistoryDotClass(toStatus: number): string {
  return `bg-${statusHistoryAccent(toStatus)}`;
}
