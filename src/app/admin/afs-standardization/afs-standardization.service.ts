import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, map } from 'rxjs';
import {
  AfsDigitizationV3Service,
  DigitizationV3Info,
  DigitizationV3Query,
  DigitizationV3Row,
} from '../afs-digitization-v3/afs-digitization-v3.service';

/** The four statements standardization needs, in display order */
export const STANDARDIZATION_DOC_TYPES = [
  { key: 'bal_sheet', short: 'BS', label: 'Balance Sheet' },
  { key: 'bal_sheet_schedules', short: 'BSS', label: 'Balance Sheet Schedules' },
  { key: 'inc_exp', short: 'IE', label: 'Income & Expenditure' },
  { key: 'inc_exp_schedules', short: 'IES', label: 'Income & Expenditure Schedules' },
] as const;

export type StandardizationDocKey = (typeof STANDARDIZATION_DOC_TYPES)[number]['key'];

/** Standardization has no API yet: until it does, a row is either not eligible or eligible and not started */
export type StandardizationStatus = 'not-eligible' | 'eligible';

export interface StandardizationDoc {
  key: StandardizationDocKey;
  short: string;
  label: string;
  /** null when the ULB has no record for this statement */
  row: DigitizationV3Row | null;
  status: string;
}

/** One ULB + financial year, covering all four statements */
export interface StandardizationRow {
  ulb: string;
  ulbName: string;
  ulbCode?: string;
  stateName: string;
  yearLabel: string;
  docs: StandardizationDoc[];
  /** Every statement is digitized */
  eligible: boolean;
  status: StandardizationStatus;
}

export interface StandardizationQuery {
  yearId: string;
  auditType: string;
  stateId?: string[];
  ulbId?: string[];
  populationCategory?: string;
  page: number;
  limit: number;
}

export interface StandardizationPage {
  rows: StandardizationRow[];
  totalCount: number;
}

@Injectable({ providedIn: 'root' })
export class AfsStandardizationService {
  private readonly digitization = inject(AfsDigitizationV3Service);

  /**
   * One page of ULB-year rows. The digitization list is per statement, so the four statements are fetched in
   * parallel for the same page and merged by ULB. A dedicated grouped endpoint would remove this merge.
   */
  list(query: StandardizationQuery): Observable<StandardizationPage> {
    const requests = STANDARDIZATION_DOC_TYPES.map((d) => {
      const q: DigitizationV3Query = { ...query, docType: d.key };
      return this.digitization.list(q);
    });
    return forkJoin(requests).pipe(
      map((responses) => ({
        rows: this.group(responses.map((r) => r.data)),
        // Each statement lists the same ULBs, so any of the totals is the page count basis; take the largest to be safe
        totalCount: Math.max(...responses.map((r) => r.totalCount)),
      })),
    );
  }

  private group(perDoc: DigitizationV3Row[][]): StandardizationRow[] {
    const byUlb = new Map<string, StandardizationRow>();

    perDoc.forEach((rows, i) => {
      const doc = STANDARDIZATION_DOC_TYPES[i];
      for (const row of rows) {
        let entry = byUlb.get(row.ulb);
        if (!entry) {
          entry = {
            ulb: row.ulb,
            ulbName: row.ulbName,
            ulbCode: row.ulbCode,
            stateName: row.stateName,
            yearLabel: row.yearLabel,
            docs: STANDARDIZATION_DOC_TYPES.map((d) => ({ ...d, row: null, status: 'missing' })),
            eligible: false,
            status: 'not-eligible',
          };
          byUlb.set(row.ulb, entry);
        }
        entry.docs[i] = { ...doc, row, status: this.statusOf(row.digitization) };
      }
    });

    const grouped = [...byUlb.values()];
    for (const g of grouped) {
      g.eligible = g.docs.every((d) => d.status === 'digitized');
      g.status = g.eligible ? 'eligible' : 'not-eligible';
    }
    return grouped;
  }

  private statusOf(info?: DigitizationV3Info): string {
    return info?.status ?? 'not-digitized';
  }
}
