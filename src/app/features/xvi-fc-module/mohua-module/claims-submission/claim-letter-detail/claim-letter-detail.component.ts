import { Location } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  EMPTY,
  Observable,
  Subject,
  catchError,
  debounceTime,
  distinctUntilChanged,
  forkJoin,
  map,
  switchMap,
} from 'rxjs';
import { AuthPermissionService } from '../../../../../core/auth/auth-permission.service';
import { UtilityService } from '../../../../../core/services/utility.service';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { BackButtonComponent } from '../../../shared/back-navigation/back-button.component';
import { rememberPlace } from '../../../shared/back-navigation/back-navigation.service';
import { NearEndDirective } from '../../../shared/near-end/near-end.directive';
import { readEligibilityReturn } from '../../eligibility-return.util';
import { TermExpiryCutoffComponent } from '../../../shared/term-expiry/term-expiry-cutoff.component';
import { TermExpiryHintComponent } from '../../../shared/term-expiry/term-expiry-hint.component';
import {
  TermExpiryReturnDialogComponent,
  TermExpiryReturnDialogData,
} from '../../../shared/term-expiry/term-expiry-return-dialog.component';
import { defaultTermReturnRemark, formatTermDay } from '../../../shared/term-expiry/term-expiry.models';
import { MohuaPageLoaderComponent } from '../../page-loader/page-loader.component';
import { MohuaStateDetailService } from '../../state-detail/mohua-state-detail.service';
import { CountUpDirective, RevealDirective } from '../../state-detail/state-detail.directives';
import { CONDITION_ICON, CONDITION_VIEW_ROUTE } from '../../state-detail/state-detail.types';
import type { StateForm } from '../../overview/overview.models';
import { ExemptionRequestCardComponent } from '../exemption-request-card/exemption-request-card.component';
import {
  CLAIMS_INSTALLMENT,
  ClaimLetterDetail,
  ClaimLetterReturnedForm,
  ClaimLetterSoDecision,
  ClaimLetterStateFormDecision,
  ClaimLetterUlbRow,
  CLAIM_LETTER_RETURNED_STATUSES,
  CLAIM_LETTER_VERIFIED_STATUS,
  ClaimLetterUlbs,
  ExemptionRequestDetails,
  claimStatusBadgeClass,
  claimLettersPageName,
  claimStatusLabel,
  formatReceivedOn,
  formatRupeesInCrore,
} from '../claims-submission.models';
import { ClaimsSubmissionService } from '../claims-submission.service';
import {
  RETURN_ROW_FORM_IDS,
  RETURN_ROW_FORM_OPTIONS,
  RETURN_STATE_FORM_OPTIONS,
  RETURN_ULB_FORM_OPTIONS,
  ReturnClaimLetterDialogComponent,
  ReturnClaimLetterDialogData,
  ReturnClaimLetterDialogResult,
  ReturnLetterDialogResult,
  ReturnUlbDialogResult,
  exemptionFormLabel,
  stateFormLockFor,
} from '../return-dialog/return-claim-letter-dialog.component';

const FORM_LABELS = new Map(
  [...RETURN_ULB_FORM_OPTIONS, ...RETURN_ROW_FORM_OPTIONS, ...RETURN_STATE_FORM_OPTIONS].map((o) => [
    o.formId,
    o.label,
  ]),
);

function ulbCountText(count: number): string {
  return `${count} ULB${count === 1 ? '' : 's'}`;
}

/** A return mark that picks a State-form row: returning the letter then reopens that State form. */
function hasRowPicks(decision: ClaimLetterSoDecision | null | undefined): boolean {
  return decision?.status === 'RETURNED' && decision.rowFormIds.length > 0;
}

const FORM_STATUS_UNDER_REVIEW_BY_SO = 15;
/** Elected Body: the row form a flagged term returns. */
const ELECTED_BODY_FORM_ID = 23;
/** The API's minimum for an SO remark. */
const SO_REMARK_MIN_LENGTH = 10;
const APPROVE_ERROR = 'Could not approve the claim letter. Please try again.';
const RETURN_ERROR = 'Could not return the claim letter. Please try again.';
const DECIDE_ERROR = 'Could not save the decision for this ULB. Please try again.';
const BULK_DECIDE_ERROR = 'Could not mark the ULBs for return. Please try again.';
const LOAD_ERROR = 'Could not load this claim letter. Please try again.';
const ULBS_LOAD_ERROR = 'Could not load the ULBs. Please try again.';
const ULBS_PER_LOAD = 50;
/** The most the API gives per request. A multiple of `ULBS_PER_LOAD`, so loading can go on from there. */
const ULBS_PER_REQUEST_MAX = 100;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * One headline card: an amount (whole Rupees) and a ULB count. `amount: null` is a figure not tracked yet
 * ("Coming soon"); an amount and a ULB count of 0 show "None" with `emptyNote`. Notes are kept to one line.
 */
interface ClaimLetterStat {
  label: string;
  icon: string;
  tone: 'good' | 'orange' | 'teal' | 'info';
  amount: number | null;
  ulbs: number | null;
  note: string;
  emptyNote: string;
}

/**
 * The State's five condition forms as cards, keyed by the State page API's form keys. `whole`: the SO approves or
 * returns the form itself (SFC, GTC); the other three are returned ULB by ULB, from ULB Review.
 */
const STATE_FORM_CARDS: readonly { key: string; formId: number; name: string; description: string; whole: boolean }[] =
  [
    {
      key: 'SFC_STATUS',
      formId: 22,
      name: 'SFC Status',
      description: 'State Finance Commission constitution',
      whole: true,
    },
    {
      key: 'ELECTED_BODIES',
      formId: 23,
      name: 'Elected Bodies',
      description: 'ULBs with elected councils in place',
      whole: false,
    },
    {
      key: 'DEVOLUTION',
      formId: 24,
      name: 'ULB-wise Grant Allocation',
      description: 'Grant allocation for each ULB',
      whole: false,
    },
    {
      key: 'FC_UNSPENT',
      formId: 25,
      name: 'FC Unspent Disclosure',
      description: '14th FC unspent balance declaration',
      whole: false,
    },
    {
      key: 'GTC',
      formId: 35,
      name: 'Grant Transfer Certificate',
      description: '15th FC grants received and transferred to ULBs',
      whole: true,
    },
  ];

export type ClaimLetterTab = 'letter' | 'ulbs';
const STATE_FORM_DECIDE_ERROR = 'Could not save the decision for this form. Please try again.';

interface UlbListPlace {
  search: string;
  /** How many ULBs were loaded: the list opens with as many, so the one the user left is there. */
  rows: number;
}

/** The list from its start with this many ULBs, or the ones after those shown. */
type UlbRequest = { rows: number } | 'next';

/** One claim letter, read-only: the State-signed document, headline figures and the ULBs it covers. */
@Component({
  selector: 'app-mohua-claim-letter-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    BackButtonComponent,
    NearEndDirective,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatTooltipModule,
    MohuaPageLoaderComponent,
    RevealDirective,
    CountUpDirective,
    ExemptionRequestCardComponent,
    TermExpiryCutoffComponent,
    TermExpiryHintComponent,
  ],
  templateUrl: './claim-letter-detail.component.html',
  styleUrl: './claim-letter-detail.component.scss',
})
export class ClaimLetterDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly service = inject(ClaimsSubmissionService);
  private readonly stateDetailService = inject(MohuaStateDetailService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialog = inject(MatDialog);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly utilityService = inject(UtilityService);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthPermissionService);
  /** PMU opens this page to monitor MoHUA's work: read-only, so only MoHUA gets the actions. */
  private readonly isMohua = this.auth.isMohuaUser();
  /** MoHUA admin and reviewer may approve / return; a MoHUA viewer only reads (the API would refuse it with a 403). */
  private readonly canDecide = this.isMohua && this.auth.canApproveStateSubmissions();
  /** The OM page is a MoHUA route (any MoHUA user may read it); PMU sees only the letter's OM status. */
  readonly canOpenOm = this.isMohua;
  private readonly search$ = new Subject<string>();
  /** Every load of the ULB list; a newer one cancels the one before. */
  private readonly ulbRequest$ = new Subject<UlbRequest>();
  private readonly ulbsTop = viewChild<ElementRef<HTMLElement>>('ulbsTop');

  /** Parent (MoHUA module) route — links are built from it, so they never depend on how many URL segments this route has. */
  readonly mohuaRoute = this.route.parent;
  /** Set when the letter was opened from the ULB Eligibility page: its Back link after a refresh, filters included. */
  readonly eligibilityUrl = readEligibilityReturn(this.router, this.location);
  readonly parentName = computed(() =>
    this.eligibilityUrl ? 'Claim Eligibility' : claimLettersPageName(this.letter()?.state.name),
  );
  /** Where the user left the ULB list, when they come back to it. */
  private readonly place: UlbListPlace | null = rememberPlace<UlbListPlace>('claim-letter', {
    name: () => this.letter()?.number,
    save: () => ({ search: this.search(), rows: this.ulbRows() }),
  });
  readonly installment = CLAIMS_INSTALLMENT;
  readonly formatCrore = formatRupeesInCrore;
  readonly formatDate = formatReceivedOn;
  readonly badgeClass = claimStatusBadgeClass;
  readonly statusLabel = claimStatusLabel;

  readonly stateId = this.route.snapshot.paramMap.get('stateId') ?? '';
  readonly claimLetterId = this.route.snapshot.paramMap.get('claimLetterId') ?? '';

  readonly letter = signal<ClaimLetterDetail | null>(null);

  /** "Claim Letter and State Forms" or "ULB Review"; kept in `?tab=` so coming back from a ULB page reopens it. */
  readonly tab = signal<ClaimLetterTab>(this.route.snapshot.queryParamMap.get('tab') === 'ulbs' ? 'ulbs' : 'letter');

  /** The five forms' live statuses (State page API); null until loaded, or when that call failed (cards still show). */
  private readonly stateFormStatuses = signal<StateForm[] | null>(null);

  /** The SFC / GTC card whose mark is being saved. */
  readonly decidingFormId = signal<number | null>(null);

  /** One card per State form: its status, its read-only screen and, for SFC / GTC, the SO's mark or its lock. */
  readonly stateFormCards = computed(() => {
    const letter = this.letter();
    const statuses = this.stateFormStatuses();
    return STATE_FORM_CARDS.map((card) => {
      const status = statuses?.find((form) => form.key === card.key) ?? null;
      const returnable = letter?.stateForms?.find((form) => form.formId === card.formId) ?? null;
      return {
        ...card,
        icon: CONDITION_ICON[card.key] ?? 'bi-file-earmark',
        statusLabel: status?.statusLabel ?? null,
        approved: status?.approved === true,
        viewLink: status?.canView
          ? ['review-state-submissions', this.stateId, ...CONDITION_VIEW_ROUTE[card.key]]
          : null,
        soDecision: returnable?.soDecision ?? null,
        // Only while the letter is under SO review does the API describe SFC / GTC; otherwise there is nothing to act on.
        lock: returnable && !returnable.returnable ? stateFormLockFor(returnable) : null,
        decidable: card.whole && !!returnable?.returnable,
      };
    });
  });

  /** SFC / GTC marked Returned: like a marked ULB, it blocks Approve until the letter is returned or the mark cleared. */
  readonly returnedStateFormCount = computed(
    () => (this.letter()?.stateForms ?? []).filter((form) => form.soDecision === 'RETURNED').length,
  );

  /** The four headline cards. Grant Released comes last: it is "Coming soon" until the DoE release step exists. */
  readonly stats = computed<ClaimLetterStat[]>(() => {
    const summary = this.letter()?.summary;
    if (!summary) return [];
    return [
      {
        label: 'Amount Claimed',
        icon: 'bi-file-earmark-text',
        tone: 'orange',
        amount: summary.claimAmountReceived,
        ulbs: summary.totalCities,
        note: 'this letter',
        emptyNote: 'Nothing claimed',
      },
      {
        label: 'Claims Submitted',
        icon: 'bi-send-check',
        tone: 'teal',
        amount: summary.submittedClaimAmount,
        ulbs: summary.submittedUlbs,
        note: 'all letters',
        emptyNote: 'No letters submitted',
      },
      {
        label: 'Exemption Requested',
        icon: 'bi-shield-exclamation',
        tone: 'info',
        amount: summary.exemptionAmount,
        ulbs: summary.exemptionsApplied,
        note: 'with exemption',
        emptyNote: 'No exemption requests',
      },
      {
        label: 'Grant Released',
        icon: 'bi-cash-coin',
        tone: 'good',
        amount: null,
        ulbs: null,
        note: 'Released by DoE',
        emptyNote: 'Nothing released',
      },
    ];
  });
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly approving = signal(false);
  readonly returning = signal(false);

  readonly ulbs = signal<ClaimLetterUlbs | null>(null);
  readonly ulbsLoading = signal(false);
  readonly ulbsError = signal<string | null>(null);
  /** The next ULBs could not be loaded; the ones shown stay. */
  readonly moreUlbsFailed = signal(false);
  /** The letter is being fetched again while the old copy stays on screen: decisions wait for the new one. */
  readonly reloadingLetter = signal(false);
  readonly search = signal(this.place?.search ?? '');
  readonly ulbsPerLoad = ULBS_PER_LOAD;
  readonly canLoadMoreUlbs = computed(() => {
    const ulbs = this.ulbs();
    return !!ulbs && ulbs.items.length < ulbs.pagination.total && !this.ulbsLoading() && !this.moreUlbsFailed();
  });
  /** Elected Body term cutoff picked by the SO; null means the formjson's default. */
  readonly cutoff = signal<string | null>(null);
  readonly flaggedOnly = signal(false);
  readonly markingFlagged = signal(false);
  /** The cutoff in use and which of the letter's ULBs it flags. */
  readonly termView = computed(() => this.ulbs()?.expiry ?? null);

  /** Only MoHUA acts, and only on a letter still under SO review; returned and acknowledged ones are read-only. */
  /** The SO's marks show to everyone who can open the page while the letter is under SO review; PMU reads them. */
  readonly isUnderSoReview = computed(() => this.letter()?.status === FORM_STATUS_UNDER_REVIEW_BY_SO);
  /** Marking, clearing and the letter's decision buttons: MoHUA admin and reviewer only (not the viewer, not PMU). */
  readonly canReview = computed(() => this.canDecide && this.isUnderSoReview());

  /** Only a letter the SO verified (5) can get an OM; the API refuses any other status. A MoHUA viewer cannot issue
   *  OMs, so it never sees the action (the API would refuse it with a 403). */
  readonly canGenerateOm = computed(
    () =>
      this.isMohua && this.auth.canIssueOfficeMemorandum() && this.letter()?.status === CLAIM_LETTER_VERIFIED_STATUS,
  );

  /** Claim Eligibility filtered to this batch. A returned letter holds no ULBs there, so it opens the whole State. */
  readonly eligibilityQuery = computed(() => {
    const l = this.letter();
    return l && !CLAIM_LETTER_RETURNED_STATUSES.includes(l.status) ? { batch: l.batchNumber } : {};
  });

  /** The ULB whose mark is being saved; its icons show a spinner meanwhile. */
  readonly decidingUlbId = signal<string | null>(null);

  /** ULBs marked for return in the whole letter, loaded here or not: Approve is blocked while any is. */
  readonly returnedUlbCount = computed(() => this.letter()?.returnedUlbCount ?? 0);
  /** Also while the letter reloads (after a bulk mark or a conflict), so nothing acts on the old copy. */
  readonly busy = computed(
    () =>
      this.reloadingLetter() ||
      this.approving() ||
      this.returning() ||
      this.decidingUlbId() !== null ||
      this.decidingFormId() !== null ||
      this.markingFlagged(),
  );
  /** Why the letter's Approve is off while marks block it; empty when nothing does. */
  readonly approveBlockedReason = computed(() =>
    this.returnedUlbCount() > 0
      ? 'Some ULBs are marked returned: return the letter, or clear those marks'
      : this.returnedStateFormCount() > 0
        ? 'A State form is marked returned: return the letter, or undo that mark'
        : '',
  );
  /** The shown cutoff and flagged ULBs belong to the list on screen: not while a new cutoff loads, nor after a failure. */
  readonly termViewCurrent = computed(() => !this.ulbsLoading() && !this.ulbsError());

  /** ulbId -> what the State filed for the exemptions this letter relied on; stays after MoHUA decides them. */
  readonly requestsByUlb = computed<ReadonlyMap<string, ExemptionRequestDetails[]>>(
    () =>
      new Map(
        (this.ulbs()?.items ?? []).map((row) => [
          row.ulbId,
          row.exemptions.flatMap((e) => (e.request ? [e.request] : [])),
        ]),
      ),
  );

  ngOnInit(): void {
    this.search$
      .pipe(debounceTime(SEARCH_DEBOUNCE_MS), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((term) => {
        this.search.set(term);
        // The search box stays in view far down the list, but new results start at its top.
        this.ulbsTop()?.nativeElement.scrollIntoView({ block: 'nearest' });
        this.ulbRequest$.next({ rows: ULBS_PER_LOAD });
      });
    this.ulbRequest$
      .pipe(
        switchMap((request) => this.requestUlbs(request)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((ulbs) => {
        // Approved meanwhile: no term check, so "only flagged" would list nothing with no "Show all" to undo it.
        if (!ulbs.expiry && this.flaggedOnly()) {
          this.flaggedOnly.set(false);
          this.restartUlbs();
          return;
        }
        this.ulbs.set(ulbs);
        this.ulbsLoading.set(false);
      });
    this.load();
  }

  load(): void {
    // A letter already shown stays while it is loaded again (after a conflict), and with it the user's place in the list.
    this.loading.set(!this.letter() || !!this.error());
    this.reloadingLetter.set(true);
    this.error.set(null);
    this.service
      .getClaimLetter(this.claimLetterId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (letter) => {
          this.letter.set(letter);
          this.loading.set(false);
          this.reloadingLetter.set(false);
          this.loadUlbs();
          this.loadStateFormStatuses(letter.yearId);
        },
        error: () => {
          this.error.set(LOAD_ERROR);
          this.loading.set(false);
          this.reloadingLetter.set(false);
        },
      });
  }

  /** Asks for confirmation, then approves the whole claim letter; refused while any ULB is marked returned. */
  approve(): void {
    const letter = this.letter();
    if (!letter || this.busy() || this.approveBlockedReason()) return;
    // SFC / GTC this approval settles for every letter of the State (ADR 0009); none when already settled or exempted.
    const settling = (letter.stateForms ?? []).filter((form) => form.returnable).map((form) => form.name);
    this.confirmDialogService
      .confirm({
        title: 'Approve this claim letter?',
        message:
          `Approve ${letter.number} for ${letter.summary.totalCities} ULB(s), ${this.formatCrore(letter.summary.claimAmountReceived)}? ` +
          'This also approves its State and ULB forms' +
          (letter.pendingExemptionCount ? ` and ${letter.pendingExemptionCount} pending exemption request(s)` : '') +
          '.' +
          (settling.length
            ? ` ${settling.join(' and ')} will then be final for all of this State's claim letters.`
            : ''),
        confirmText: 'Yes, approve',
        cancelText: 'Cancel',
        confirmButtonColor: 'success',
        icon: 'bi-check-circle-fill',
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.submitApproval(letter);
      });
  }

  private submitApproval(letter: ClaimLetterDetail): void {
    this.approving.set(true);
    this.service
      .approveClaimLetter(letter.id, letter.revision)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.letter.set(updated);
          this.approving.set(false);
          this.utilityService.triggerSnackbar('Claim letter approved.', 'snackbar-success');
          this.loadUlbs();
        },
        error: (err: HttpErrorResponse) => {
          this.approving.set(false);
          const message = err.error?.message;
          this.utilityService.triggerSnackbar(typeof message === 'string' ? message : APPROVE_ERROR, 'snackbar-danger');
          // A conflict means the letter changed or was already decided: show it as it is now.
          if (err.status === 409) this.load();
        },
      });
  }

  /** Switches tab and records it in the URL (replacing the entry), so Back from a ULB page reopens the same tab. */
  setTab(tab: ClaimLetterTab): void {
    this.tab.set(tab);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: tab === 'ulbs' ? 'ulbs' : null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  /** The five forms' statuses for the cards. A failure only leaves the status badges out: the actions still work. */
  private loadStateFormStatuses(yearId: string): void {
    this.stateDetailService
      .getDetail(this.stateId, yearId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => this.stateFormStatuses.set(detail.forms),
        error: () => this.stateFormStatuses.set(null),
      });
  }

  /** Approve / Return / Undo on the SFC or GTC card: saves the SO's mark; nothing moves until the letter is decided. */
  decideStateForm(formId: number, status: ClaimLetterStateFormDecision | 'PENDING'): void {
    if (this.busy()) return;
    this.decidingFormId.set(formId);
    this.service
      .decideStateForm(this.claimLetterId, formId, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (soDecision) => {
          this.decidingFormId.set(null);
          const letter = this.letter();
          if (letter) {
            this.letter.set({
              ...letter,
              stateForms: (letter.stateForms ?? []).map((form) =>
                form.formId === formId ? { ...form, soDecision } : form,
              ),
            });
          }
        },
        error: (err: HttpErrorResponse) => {
          this.decidingFormId.set(null);
          const message = err.error?.message;
          this.utilityService.triggerSnackbar(
            typeof message === 'string' ? message : STATE_FORM_DECIDE_ERROR,
            'snackbar-danger',
          );
          // A conflict means the letter or the form moved on: show it as it is now.
          if (err.status === 409) this.load();
        },
      });
  }

  /** Opens the letter-level return (State-wide items + remark); the ULBs marked returned go with it. */
  openReturnDialog(): void {
    const letter = this.letter();
    if (!letter || this.busy()) return;
    this.openDialog({
      mode: 'letter',
      returnedUlbCount: this.returnedUlbCount(),
      returnedRowUlbCount: letter.returnedRowUlbCount ?? 0,
      stateForms: letter.stateForms ?? [],
      otherLetters: letter.otherLettersUnderReview ?? [],
    }).subscribe((result) => {
      if (result) this.submitReturn(letter, result as ReturnLetterDialogResult);
    });
  }

  private submitReturn(letter: ClaimLetterDetail, result: ReturnLetterDialogResult): void {
    this.returning.set(true);
    this.service
      .returnClaimLetter(letter.id, letter.revision, result)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.letter.set(updated);
          this.returning.set(false);
          this.utilityService.triggerSnackbar('Claim letter returned for correction.', 'snackbar-success');
          this.loadUlbs();
        },
        error: (err: HttpErrorResponse) => {
          this.returning.set(false);
          const message = err.error?.message;
          this.utilityService.triggerSnackbar(typeof message === 'string' ? message : RETURN_ERROR, 'snackbar-danger');
          if (err.status === 409) this.load();
        },
      });
  }

  formLabel(formId: number): string {
    return FORM_LABELS.get(formId) ?? `Form ${formId}`;
  }

  formLabels(formIds: readonly number[]): string {
    return formIds.map((id) => this.formLabel(id)).join(', ');
  }

  /** A row form reads "Elected Bodies (rows for 2 ULBs)"; any other State form just its name. */
  stateFormLabel(form: ClaimLetterReturnedForm): string {
    const label = this.formLabel(form.formId);
    return RETURN_ROW_FORM_IDS.includes(form.formId) ? `${label} (rows for ${ulbCountText(form.ulbCount)})` : label;
  }

  ulbFormLabel(form: ClaimLetterReturnedForm): string {
    return `${this.formLabel(form.formId)} (${ulbCountText(form.ulbCount)})`;
  }

  /** ↩ on a ULB: opens the return dialog for it (prefilled when already marked); confirming marks it returned. */
  openUlbReturn(row: ClaimLetterUlbRow): void {
    if (this.busy()) return;
    this.openDialog({ mode: 'ulb', ulbName: row.name, decision: row.soDecision, exemptions: row.exemptions }).subscribe(
      (result) => {
        if (result) this.saveDecision(row, { status: 'RETURNED', ...(result as ReturnUlbDialogResult) });
      },
    );
  }

  /** Clears a ULB's returned mark, back to pending. */
  clearDecision(row: ClaimLetterUlbRow): void {
    this.saveDecision(row, { status: 'PENDING' });
  }

  private saveDecision(
    row: ClaimLetterUlbRow,
    decision: { status: 'PENDING' } | ({ status: 'RETURNED' } & ReturnUlbDialogResult),
  ): void {
    if (this.busy()) return;
    this.decidingUlbId.set(row.ulbId);
    this.service
      .decideUlb(this.claimLetterId, row.ulbId, decision)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (soDecision) => {
          this.decidingUlbId.set(null);
          this.applyDecision(row, soDecision);
        },
        error: (err: HttpErrorResponse) => {
          this.decidingUlbId.set(null);
          const message = err.error?.message;
          this.utilityService.triggerSnackbar(typeof message === 'string' ? message : DECIDE_ERROR, 'snackbar-danger');
          // A conflict means the letter is no longer under SO review: show it as it is now.
          if (err.status === 409) this.load();
        },
      });
  }

  /** Puts the saved mark on its row and keeps the whole letter's counts in step, without reloading. The row count
   *  drives the return dialog's warning about the State's other letters, so it follows marking, editing and clearing. */
  private applyDecision(row: ClaimLetterUlbRow, soDecision: ClaimLetterSoDecision | null): void {
    const ulbs = this.ulbs();
    if (ulbs) {
      this.ulbs.set({
        ...ulbs,
        items: ulbs.items.map((item) => (item.ulbId === row.ulbId ? { ...item, soDecision } : item)),
      });
    }
    const letter = this.letter();
    if (letter) {
      const marked = Number(!!soDecision) - Number(!!row.soDecision);
      const withRows = Number(hasRowPicks(soDecision)) - Number(hasRowPicks(row.soDecision));
      this.letter.set({
        ...letter,
        returnedUlbCount: letter.returnedUlbCount + marked,
        returnedRowUlbCount: (letter.returnedRowUlbCount ?? 0) + withRows,
      });
    }
  }

  /** Red while under review for a marked ULB; once the letter is closed, only for a ULB its return reopened. */
  isReturnedRow(row: ClaimLetterUlbRow): boolean {
    return this.isUnderSoReview() ? row.soDecision?.status === 'RETURNED' : row.returnedFormIds.length > 0;
  }

  /** The returned ULB's picks, as one line: its forms, then its State-form rows, then exemptions to reject. */
  decisionFormsText(decision: ClaimLetterSoDecision): string {
    return [
      ...[...decision.ulbFormIds, ...decision.rowFormIds].map((id) => this.formLabel(id)),
      ...(decision.rejectExemptionFormIds ?? []).map((id) => `${exemptionFormLabel(id)} (exemption)`),
    ].join(', ');
  }

  private openDialog(data: ReturnClaimLetterDialogData) {
    return this.dialog
      .open<
        ReturnClaimLetterDialogComponent,
        ReturnClaimLetterDialogData,
        ReturnClaimLetterDialogResult | undefined
      >(ReturnClaimLetterDialogComponent, { data, width: '640px', maxWidth: '95vw' })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef));
  }

  onCutoffChange(day: string): void {
    this.cutoff.set(day);
    this.restartUlbs();
  }

  onFlaggedOnlyChange(only: boolean): void {
    this.flaggedOnly.set(only);
    this.restartUlbs();
  }

  /** A new term filter changes which ULBs match, so the list starts again at its top, as after a search. */
  private restartUlbs(): void {
    this.ulbsTop()?.nativeElement.scrollIntoView({ block: 'nearest' });
    this.ulbRequest$.next({ rows: ULBS_PER_LOAD });
  }

  /** Marks every flagged ULB for return in one call, Elected Body picked, with one remark. ULBs eligible via exemption
   *  or already marked are skipped (named in the message) for a one-by-one decision. */
  markFlaggedForReturn(): void {
    const view = this.termView();
    if (!view || !view.flaggedCount || !this.canReview() || this.busy() || !this.termViewCurrent()) return;
    const n = view.flaggedCount;
    this.dialog
      .open<TermExpiryReturnDialogComponent, TermExpiryReturnDialogData, string>(TermExpiryReturnDialogComponent, {
        width: '560px',
        maxWidth: '95vw',
        data: {
          title: `Mark ${ulbCountText(n)} for return`,
          message: `Each ULB whose Elected Body term ends before ${formatTermDay(view.cutoff)} is marked for return with its Elected Body row. Nothing moves until you return the claim letter.`,
          remark: defaultTermReturnRemark(view),
          confirmLabel: 'Mark for return',
          minLength: SO_REMARK_MIN_LENGTH,
        },
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((remark) => {
        if (remark) this.submitFlaggedMarks(view.flaggedUlbIds, remark);
      });
  }

  private submitFlaggedMarks(ulbIds: string[], remark: string): void {
    this.markingFlagged.set(true);
    this.service
      .decideUlbs(this.claimLetterId, { ulbIds, rowFormIds: [ELECTED_BODY_FORM_ID], remark })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.markingFlagged.set(false);
          const skipped = result.skipped.length
            ? ` ${ulbCountText(result.skipped.length)} left for you to decide: ${result.skipped.map((s) => s.name).join(', ')}.`
            : '';
          this.utilityService.triggerSnackbar(
            `${ulbCountText(result.markedUlbIds.length)} marked for return.${skipped}`,
            'snackbar-success',
            { persistent: !!skipped },
          );
          // The letter's counts and every page's marks change: reload both.
          this.load();
        },
        error: (err: HttpErrorResponse) => {
          this.markingFlagged.set(false);
          const message = err.error?.message;
          this.utilityService.triggerSnackbar(
            typeof message === 'string' ? message : BULK_DECIDE_ERROR,
            'snackbar-danger',
          );
          if (err.status === 409) this.load();
        },
      });
  }

  onSearch(term: string): void {
    this.search$.next(term.trim());
  }

  /** Loads the list again from its start, with as many ULBs as it shows now, so the user keeps their place in it. */
  loadUlbs(): void {
    this.ulbRequest$.next({ rows: Math.max(this.ulbRows(), ULBS_PER_LOAD) });
  }

  /** Adds the next ULBs below the ones shown. */
  loadMoreUlbs(): void {
    this.ulbRequest$.next('next');
  }

  private ulbRows(): number {
    return this.ulbs()?.items.length ?? this.place?.rows ?? 0;
  }

  private requestUlbs(request: UlbRequest): Observable<ClaimLetterUlbs> {
    const isNext = request === 'next';
    this.ulbsLoading.set(true);
    this.ulbsError.set(null);
    this.moreUlbsFailed.set(false);
    return (isNext ? this.nextUlbs() : this.firstUlbs(request.rows)).pipe(
      catchError(() => {
        if (isNext) this.moreUlbsFailed.set(true);
        else this.ulbsError.set(ULBS_LOAD_ERROR);
        this.ulbsLoading.set(false);
        return EMPTY;
      }),
    );
  }

  private firstUlbs(rows: number): Observable<ClaimLetterUlbs> {
    const limit = rows > ULBS_PER_LOAD ? ULBS_PER_REQUEST_MAX : ULBS_PER_LOAD;
    const pages = Array.from({ length: Math.ceil(rows / limit) }, (_, i) => this.ulbPage(i + 1, limit));
    return forkJoin(pages).pipe(
      map((loaded) => ({
        ...loaded[0],
        // Past the end the API gives its last page again. That happens when `rows` is from an older, longer search.
        items: loaded.filter((page, i) => page.pagination.page === i + 1).flatMap((page) => page.items),
      })),
    );
  }

  private nextUlbs(): Observable<ClaimLetterUlbs> {
    // Added to the list as it is when they arrive: a ULB may have been marked meanwhile.
    return this.ulbPage(this.ulbRows() / ULBS_PER_LOAD + 1, ULBS_PER_LOAD).pipe(
      map((page) => ({ ...page, items: [...(this.ulbs()?.items ?? []), ...page.items] })),
    );
  }

  private ulbPage(page: number, limit: number): Observable<ClaimLetterUlbs> {
    return this.service.getClaimLetterUlbs(this.claimLetterId, {
      search: this.search(),
      page,
      limit,
      // Only once picked, so the plain list asks for no more than it did.
      ...(this.cutoff() ? { expiryBefore: this.cutoff() } : {}),
      ...(this.flaggedOnly() ? { flaggedOnly: true } : {}),
    });
  }
}
