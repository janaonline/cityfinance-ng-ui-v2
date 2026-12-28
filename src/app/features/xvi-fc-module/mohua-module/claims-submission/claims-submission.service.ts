import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { ApiEnvelope, unwrapNullableResponse, unwrapResponse } from '../api-response.util';
import {
  CLAIMS_INSTALLMENT,
  ClaimLetterBulkDecision,
  ClaimLetterDetail,
  ClaimLetterSoDecision,
  ClaimLetterStateFormDecision,
  ClaimLetterUlbs,
  ClaimLettersStates,
  StateClaimLetters,
  UlbEligibility,
  UlbEligibilityQuery,
} from './claims-submission.models';
import type {
  ReturnLetterDialogResult,
  ReturnUlbDialogResult,
} from './return-dialog/return-claim-letter-dialog.component';

/** Claim letter data for MoHUA's Claims & Submissions screens, plus the SO's approve and return. */
@Injectable({ providedIn: 'root' })
export class ClaimsSubmissionService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.api.url2}xvi-fc/mohua/claim-letters/`;

  getStates(yearId: string): Observable<ClaimLettersStates> {
    return this.get<ClaimLettersStates>(`${yearId}/${CLAIMS_INSTALLMENT}`);
  }

  getStateClaimLetters(stateId: string, yearId: string): Observable<StateClaimLetters> {
    return this.get<StateClaimLetters>(`state/${stateId}/${yearId}/${CLAIMS_INSTALLMENT}`);
  }

  getClaimLetter(claimLetterId: string): Observable<ClaimLetterDetail> {
    return this.get<ClaimLetterDetail>(`letter/${claimLetterId}`);
  }

  getClaimLetterUlbs(
    claimLetterId: string,
    query: { search?: string; page?: number; limit?: number; expiryBefore?: string | null; flaggedOnly?: boolean },
  ): Observable<ClaimLetterUlbs> {
    let params = new HttpParams();
    if (query.search) params = params.set('search', query.search);
    if (query.page) params = params.set('page', query.page);
    if (query.limit) params = params.set('limit', query.limit);
    if (query.expiryBefore) params = params.set('expiryBefore', query.expiryBefore);
    if (query.flaggedOnly) params = params.set('flaggedOnly', 'true');
    return this.get<ClaimLetterUlbs>(`letter/${claimLetterId}/ulbs`, params);
  }

  /** Every ULB of a State, live: eligible or not, why, and the letter holding it. */
  getUlbEligibility(stateId: string, yearId: string, query: UlbEligibilityQuery): Observable<UlbEligibility> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(query)) {
      // A list (the column filters) goes as the same param repeated.
      if (Array.isArray(value)) for (const item of value) params = params.append(key, item);
      else if (value !== undefined && value !== null && value !== '' && value !== false)
        params = params.set(key, value);
    }
    return this.get<UlbEligibility>(`ulb-eligibility/${stateId}/${yearId}/${CLAIMS_INSTALLMENT}`, params);
  }

  approveClaimLetter(claimLetterId: string, expectedRevision: number, remark?: string): Observable<ClaimLetterDetail> {
    return this.http
      .post<ApiEnvelope<ClaimLetterDetail> | ClaimLetterDetail>(`${this.baseUrl}letter/${claimLetterId}/approve`, {
        expectedRevision,
        ...(remark ? { remark } : {}),
      })
      .pipe(map((response) => unwrapResponse(response)));
  }

  /** SO return: the letter closes; the ULBs marked returned and the picked State-wide items reopen for correction. */
  returnClaimLetter(
    claimLetterId: string,
    expectedRevision: number,
    selection: ReturnLetterDialogResult,
  ): Observable<ClaimLetterDetail> {
    return this.http
      .post<ApiEnvelope<ClaimLetterDetail> | ClaimLetterDetail>(`${this.baseUrl}letter/${claimLetterId}/return`, {
        expectedRevision,
        stateFormIds: selection.stateFormIds,
        affectedLetterIds: selection.affectedLetterIds,
        ...(selection.stateRemark ? { stateRemark: selection.stateRemark } : {}),
      })
      .pipe(map((response) => unwrapResponse(response)));
  }

  /** The SO's return mark on one ULB (its forms, rows and remark), or PENDING to clear it. */
  decideUlb(
    claimLetterId: string,
    ulbId: string,
    decision: { status: 'PENDING' } | ({ status: 'RETURNED' } & ReturnUlbDialogResult),
  ): Observable<ClaimLetterSoDecision | null> {
    return (
      this.http
        .put<ApiEnvelope<ClaimLetterSoDecision | null> | ClaimLetterSoDecision | null>(
          `${this.baseUrl}letter/${claimLetterId}/ulb/${ulbId}/decision`,
          decision,
        )
        // Clearing a mark (PENDING) answers `data: null`, which is a success, not an empty envelope.
        .pipe(map((response) => unwrapNullableResponse(response)))
    );
  }

  /** The SO's Approve / Return mark on SFC (22) or GTC (35); PENDING clears it. */
  decideStateForm(
    claimLetterId: string,
    formId: number,
    status: ClaimLetterStateFormDecision | 'PENDING',
  ): Observable<ClaimLetterStateFormDecision | null> {
    return this.http
      .put<
        ApiEnvelope<ClaimLetterStateFormDecision | null> | ClaimLetterStateFormDecision | null
      >(`${this.baseUrl}letter/${claimLetterId}/state-form/${formId}/decision`, { status })
      .pipe(map((response) => unwrapNullableResponse(response)));
  }

  /** One return mark on several ULBs (e.g. every flagged Elected Body term); ULBs eligible via exemption or already
   *  marked come back in `skipped`. */
  decideUlbs(
    claimLetterId: string,
    body: { ulbIds: string[]; rowFormIds?: number[]; ulbFormIds?: number[]; remark: string },
  ): Observable<ClaimLetterBulkDecision> {
    return this.http
      .put<
        ApiEnvelope<ClaimLetterBulkDecision> | ClaimLetterBulkDecision
      >(`${this.baseUrl}letter/${claimLetterId}/ulbs/decision`, body)
      .pipe(map((response) => unwrapResponse(response)));
  }

  private get<T>(path: string, params?: HttpParams): Observable<T> {
    return this.http
      .get<ApiEnvelope<T> | T>(`${this.baseUrl}${path}`, { params })
      .pipe(map((response) => unwrapResponse(response)));
  }
}
