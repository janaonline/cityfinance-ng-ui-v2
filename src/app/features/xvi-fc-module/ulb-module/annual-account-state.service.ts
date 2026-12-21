import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../../environments/environment';

/** One State-filed condition for this ULB. `value`/`amount` are null unless `visible` (the State's form is under MoHUA review). */
export interface StateConditionData {
  form_status: string;
  form_status_id: number;
  visible: boolean;
  /** PMU acted on all 5 State forms and this one went back to the State (14/16/6). */
  returned?: boolean;
  /** `returned` and PMU ticked "Mark ineligible" (TS-1490). */
  ineligible?: boolean;
  /** Text answer (SFC, Elected Body). */
  value: string | null;
  /** Whole rupees (FC Unspent, ULB-wise allocation). */
  amount: number | null;
}

export interface StateConditionsData {
  sfcStatus: StateConditionData;
  electedBody: StateConditionData;
  devolution: StateConditionData;
  fcUnspent: StateConditionData;
  /** State forms PMU returned with "Mark ineligible" (TS-1490), with PMU's remark; shown to every ULB of the State. */
  ineligibleForms?: StateIneligibleForm[];
}

/** One State form PMU marked ineligible. */
export interface StateIneligibleForm {
  formName: string;
  remarks: string | null;
}

export interface FormStatusData {
  annualAccountId: string | null;
  auditedData: { form_status: string; form_status_id: number };
  unauditedData: { form_status: string; form_status_id: number };
  unspentBalanceDisclosure: {
    form_status: 'NOT_STARTED' | 'SUBMITTED';
    form_status_id: null;
  };
  xviFcBankAccount?: {
    form_status: string;
    form_status_id: number;
  };
  serviceLevelBenchmarks?: {
    form_status: string;
    form_status_id: number;
    /** Configured label (formjsons adminWorkflow.statusLabels), e.g. "Returned" for 4. */
    form_status_label?: string;
  };
  detailedUtilisationReport?: {
    form_status: string;
    form_status_id: number;
  };
  stateConditions?: StateConditionsData | null;
}

const API = `${environment.api.url2}`;

function unwrap<T>(response: unknown): T {
  const r = response as Record<string, unknown>;
  return (r && 'data' in r ? r['data'] : r) as T;
}

/** Holds the live annual-account form-status fetched from the API.
 *  Permission checks live in XviFcPermissionService, not here. */
@Injectable({ providedIn: 'root' })
export class AnnualAccountStateService {
  private readonly http = inject(HttpClient);

  readonly formStatus = signal<FormStatusData | null>(null);
  readonly loadError = signal<string | null>(null);

  /** Only the latest load writes: a late answer for another ULB or year (e.g. SLB's post-submit refresh after the
   *  user switched year) must not replace the current status. */
  private latestRequest = 0;

  async loadFormStatus(ulbId: string, designYearId: string): Promise<void> {
    const request = ++this.latestRequest;
    this.loadError.set(null);
    try {
      const result = await firstValueFrom(this.http.get<unknown>(`${API}xvi-fc/form-status/${ulbId}/${designYearId}`));
      if (request !== this.latestRequest) return;
      this.formStatus.set(unwrap<FormStatusData>(result));
    } catch (err) {
      if (request !== this.latestRequest) return;
      if (err instanceof HttpErrorResponse && err.status === 404) {
        // No record yet — leave formStatus null so UI shows pending state.
        return;
      }
      this.loadError.set('Failed to load form status. Please refresh and try again.');
    }
  }
}
