import { NgTemplateOutlet } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { AbstractControl, FormArray, FormGroup } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { distinctUntilChanged, filter, forkJoin, map, startWith } from 'rxjs';
import { FieldSupportingActionEvent, FieldSupportingContent } from '../../../../../shared/dynamic-form/field.interface';
import { withSupportingActionState } from '../../../../../shared/dynamic-form/supporting-action-state';
import { UtilityService } from '../../../../../core/services/utility.service';
import {
  CANCEL_CONFIRM_DIALOG_DEFAULTS,
  ConfirmDialogData,
  resolveThemeClass,
  themedDialogConfig,
} from '../../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { AmountDisplayToggleComponent } from '../../../../../shared/components/amount-display-toggle/amount-display-toggle.component';
import { PreLoaderComponent } from '../../../../../shared/components/pre-loader/pre-loader.component';
import { DynamicFormComponent } from '../../../../../shared/dynamic-form/dynamic-form.component';
import { DynamicFormService } from '../../../../../shared/dynamic-form/dynamic-form.service';
import {
  UploadedFileMetadata,
  isUploadedFileMetadata,
} from '../../../../../shared/dynamic-form/components/file/file-metadata.types';
import { ConditionalFieldConfig } from '../../../dynamic-form-visibility.service';
import { XvifcModuleService } from '../../../xvi-fc-module.service';
import { StateNotificationService } from '../../state-notification.service';
import { XvifcBreadcrumbComponent, XvifcBreadcrumbLink } from '../../../shared/breadcrumb/breadcrumb.component';
import {
  FORM_STATUS,
  FormProgressComponent,
  FormStatusValue,
} from '../../../shared/form-progress/form-progress.component';
import {
  ClaimRowRejection,
  ClaimUlbRowGroup,
  ClaimUlbTableComponent,
  createClaimUlbRowGroup,
} from '../components/claim-ulb-table/claim-ulb-table.component';
import {
  CLAIM_LETTER_TILE_LABELS,
  ClaimLetterSummaryTilesComponent,
  ClaimLetterSummaryTile,
  claimsUnderReviewTotal,
} from '../components/summary-tiles/claim-letter-summary-tiles.component';
import {
  CLAIM_LETTER_ERROR_CODE,
  CLAIM_LETTER_INSTALLMENT,
  CLAIM_LETTER_MAX_ULBS,
  ClaimLetterApiErrorMap,
  ClaimLetterBatchSummary,
  ClaimLetterClaimContext,
  ClaimLetterFinalPdf,
  ClaimLetterReturnedUlb,
  ClaimLetterUlbRow,
  ClaimLetterUlbSelection,
} from '../claim-letter.models';
import { parseFieldPrefixedMessages } from '../../../common/utils/xvi-fc-error-lookup.utils';
import { AmountDisplayModeService } from '../../../../../core/services/amount-display-mode.service';
import { ClaimLetterService } from '../claim-letter.service';
import {
  buildBatchNarrative,
  copiedLetterNote,
  copyReturnedLetterUlbs,
  describeEligibilitySourceLabel,
  formatClaimLetterBatchLabel,
  ineligibleUlbsMessage,
  readApiError,
} from '../claim-letter.utils';
import { joinWithAnd } from '../../../common/utils/xvi-fc-text.utils';
import {
  ClaimLetterDocumentPreviewDialogComponent,
  ClaimLetterDocumentPreviewDialogData,
  ClaimLetterDocumentPreviewDialogResult,
} from '../components/document-preview-dialog/claim-letter-document-preview-dialog.component';
import { ClaimLetterFinalClaimLetterComponent } from '../components/final-claim-letter/claim-letter-final-claim-letter.component';
import { MatCardModule } from '@angular/material/card';
import { ReturnedReasonBannerComponent } from '../../../shared/returned-reason-banner/returned-reason-banner.component';

/** Must match the backend's `CLAIM_LETTER_ACTION_PREVIEW_TEMPLATE`. */
const CLAIM_LETTER_ACTION = {
  PREVIEW_TEMPLATE: 'preview-template',
} as const;

const CLAIM_LETTER_SAVE_REMOVES_SIGNED_FILE_CONFIRM: Required<ConfirmDialogData> = {
  title: 'Save changes and remove the signed letter?',
  message:
    'Saving changes the ULBs in this claim, so the uploaded signed letter will be removed. You will need to download, sign and upload it again.',
  confirmText: 'Save',
  cancelText: 'Cancel',
  confirmButtonColor: 'warn',
  icon: 'bi-exclamation-triangle-fill',
};

/** Same ULBs with the same claimed amounts as the last load; ULBs only while the switch is off. */
function sameAsSaved(
  selections: readonly ClaimLetterUlbSelection[],
  saved: readonly ClaimLetterUlbRow[],
  claimAmountEditable: boolean,
): boolean {
  if (selections.length !== saved.length) return false;
  const claimed = new Map(saved.map((row) => [row.ulbId, row.claimAmount]));
  return selections.every(
    (s) => claimed.has(s.ulbId) && (!claimAmountEditable || claimed.get(s.ulbId) === s.claimedAmount),
  );
}

/** The last draft with the rule switched off: what submitting without the remaining ULBs means. No place count: the
 *  cap can be lowered below the letters already open. */
function ulbsLeftOutWarning(leftOut: number): string {
  const one = leftOut === 1;
  return (
    `${leftOut} ${one ? 'ULB is' : 'ULBs are'} in no claim letter. Every place for this installment is in use, so if ` +
    `you submit without ${one ? 'it, it' : 'them, they'} will have no place for this installment unless a letter is ` +
    'returned.'
  );
}

function submitConfirm(
  pageCount: number | null,
  exemptionUnderReviewUlbs: number,
  stateExemptionsUnderReview: readonly string[],
  leftOutWarning: string | null,
): Required<ConfirmDialogData> {
  const size = pageCount ? ` (${pageCount} ${pageCount === 1 ? 'page' : 'pages'})` : '';
  const pending: string[] = [];
  if (stateExemptionsUnderReview.length) {
    pending.push(`The State's exemption request for ${stateExemptionsUnderReview.join(', ')} is under MoHUA review.`);
  }
  if (exemptionUnderReviewUlbs) {
    pending.push(
      `${exemptionUnderReviewUlbs} ${exemptionUnderReviewUlbs === 1 ? 'ULB in this claim relies' : 'ULBs in this claim rely'} on exemption requests under MoHUA review.`,
    );
  }
  const exemptions = pending.length ? ` ${pending.join(' ')} MoHUA decides them during the claim review.` : '';
  const leftOut = leftOutWarning ? ` ${leftOutWarning}` : '';
  return {
    title: 'Submit to MoHUA?',
    message: `Submit the final claim letter${size} to MoHUA? You cannot edit it after submission unless MoHUA returns it.${exemptions}${leftOut}`,
    confirmText: 'Yes, submit',
    cancelText: 'No, check again',
    confirmButtonColor: 'primary',
    icon: 'bi-send-check-fill',
  };
}

const CLAIM_LETTER_ABANDON_CONFIRM: Required<ConfirmDialogData> = {
  title: 'Discard this claim letter draft?',
  message: 'This draft will be discarded, and its selected ULBs can be added to a new draft. This cannot be undone.',
  confirmText: 'Yes, discard',
  cancelText: 'No, keep editing',
  confirmButtonColor: 'warn',
  icon: 'bi-x-circle-fill',
};

/** The backend's `ulbSelections.<index>.<field>` error keys, from an `errors` map or `buildErrorMapFromMessages`. */
const CLAIM_ROW_ERROR_KEY_PATTERN = /^ulbSelections\.(\d+)\.(ulbId|claimedAmount)$/;

/** State form id -> its State page (the sidebar route), for the returned-letter box. */
const STATE_FORM_ROUTES: Readonly<Record<number, string>> = {
  22: 'sfc-status',
  35: 'gtc',
  23: 'elected-body-status',
  24: 'ulb-wise-allocation',
  25: 'fc-unspent-declaration',
};

/** The returned-letter box names this many ULBs, then "+N more"; the table marks every one. */
const RETURN_BOX_ULB_NAMES = 3;

/** Returned by the SO or by MoHUA: its ULBs can start a new letter. */
const RETURNED_LETTER_STATUSES: readonly number[] = [FORM_STATUS.RETURNED_BY_SO, FORM_STATUS.RETURNED_BY_MOHUA];

const COPY_FAILED_MESSAGE = "Couldn't copy the ULBs from that letter.";

/** Replaces the list of codes when every row fails the State-level gate; no remove button then. */
const CLAIM_LETTER_STATE_GATE_FAILED_MESSAGE =
  'The State-level eligibility conditions are not met, so no ULB can be claimed right now. Removing ULBs will not fix this. See the eligibility checklist on the Claim Letters page.';

@Component({
  selector: 'app-claim-letter-detail',
  imports: [
    NgTemplateOutlet,
    MatCardModule,
    MatButtonModule,
    PreLoaderComponent,
    ClaimUlbTableComponent,
    DynamicFormComponent,
    FormProgressComponent,
    XvifcBreadcrumbComponent,
    ClaimLetterSummaryTilesComponent,
    AmountDisplayToggleComponent,
    ClaimLetterFinalClaimLetterComponent,
    ReturnedReasonBannerComponent,
    RouterLink,
  ],
  templateUrl: './claim-letter-detail.component.html',
  styleUrl: './claim-letter-detail.component.scss',
})
export class ClaimLetterDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly utilityService = inject(UtilityService);
  private readonly confirmDialogService = inject(ConfirmDialogService);
  private readonly claimLetterService = inject(ClaimLetterService);
  private readonly stateNotifications = inject(StateNotificationService);
  private readonly moduleService = inject(XvifcModuleService);
  private readonly amountDisplay = inject(AmountDisplayModeService);
  /** Applies the feature's current theme to all confirm dialogs opened by this component. */
  private readonly dialogConfig = themedDialogConfig();
  /** For the preview dialog, opened through `MatDialog` directly, which takes a bare panelClass. */
  private readonly themeClass = resolveThemeClass();
  private readonly dynamicService = inject(DynamicFormService);
  private readonly dialog = inject(MatDialog);

  /** `new` (or no param) means create mode. Read once: `new` and `:claimLetterId` are separate
   *  routes, so a mode change always creates a new component. */
  private readonly routeClaimLetterId = this.route.snapshot.paramMap.get('claimLetterId');
  readonly isCreateMode = this.routeClaimLetterId === null || this.routeClaimLetterId === 'new';

  readonly claimLetterId = signal<string | null>(this.isCreateMode ? null : this.routeClaimLetterId);
  /** Create mode from a returned letter's "Start a new letter with these ULBs": that letter's id. */
  private readonly copyFromId = this.isCreateMode ? this.route.snapshot.queryParamMap.get('from') : null;
  /** What the copy kept and left out, shown above the table. */
  readonly copyNote = signal<string | null>(null);
  /** A returned letter: the State gate now, since create is refused while a State form fails it (null until loaded). */
  readonly reuseGate = signal<{ passed: boolean; failingForms: string[] } | null>(null);
  /** The State gate could not be read, so the button can't tell whether create would pass. */
  readonly reuseGateFailed = signal(false);
  readonly claim = signal<ClaimLetterBatchSummary | null>(null);
  readonly installment = CLAIM_LETTER_INSTALLMENT;

  readonly rows = new FormArray<ClaimUlbRowGroup>([]);
  readonly savedUlbRows = signal<readonly ClaimLetterUlbRow[]>([]);

  /** Claim-context, in both modes: create-mode totals, the narrative and the final-batch check. A
   *  failed load is non-fatal (no `loadError`). */
  readonly eligibilityOverview = signal<ClaimLetterClaimContext | null>(null);

  /** formjson 26 switch, from getDetail in edit mode and claim-context in create mode. Off (also before
   *  either loads): each claim is its allocation, so `claimedAmount` is neither shown, validated nor sent. */
  readonly claimAmountEditable = computed(
    () => this.claim()?.claimAmountEditable ?? this.eligibilityOverview()?.claimAmountEditable ?? false,
  );

  /** From getDetail in edit mode, claim-context in create mode; 90 / 110 only shows before either loads. */
  readonly varianceLowerPercent = computed(
    () => this.claim()?.varianceLowerPercent ?? this.eligibilityOverview()?.varianceLowerPercent ?? 90,
  );
  readonly varianceUpperPercent = computed(
    () => this.claim()?.varianceUpperPercent ?? this.eligibilityOverview()?.varianceUpperPercent ?? 110,
  );

  /** OnPush child: needs `refreshValidationDisplay()` after this component changes a row control. */
  private readonly claimTable = viewChild(ClaimUlbTableComponent);

  /** The last draft (every place taken, no other draft open), whose submit needs every ULB in a letter; the picker
   *  then says what is left. A new letter is it when it takes the last place with no draft open; a saved one is told
   *  by the backend. */
  readonly isFinalBatch = computed(() => {
    if (!this.isCreateMode) return this.claim()?.isLastPlace === true;
    const overview = this.eligibilityOverview();
    if (!overview) return false;
    return (
      overview.nextBatchNumber !== null &&
      overview.batchSlotsUsed + 1 >= overview.batchSlotsMax &&
      overview.openDraftCount === 0
    );
  });

  /** Rows the last save refused, by ULB id and field, with the server's reasons; cleared when the next
   *  save starts, and per ULB when the user removes it. Kept here, not on the controls: a row's
   *  `[formGroup]` re-validates (dropping set errors) whenever the table re-renders it, which paging
   *  and search do. */
  readonly rejectedRows = signal<ReadonlyMap<string, ClaimRowRejection>>(new Map());
  /** Every saved row fails the State-level gate, which removing ULBs cannot fix. */
  readonly stateGateFailed = computed(() => this.savedUlbRows().some((row) => row.stateGatePassed === false));
  /** ULBs still in the table that the last save refused; the save-error banner offers to remove them. */
  readonly refusedUlbIds = computed<ReadonlySet<string>>(() => {
    const table = this.claimTable();
    if (!table) return new Set();
    const rejected = this.rejectedRows();
    return new Set(table.currentUlbIds().filter((ulbId) => !!rejected.get(ulbId)?.ulbId));
  });
  /** ULBs known to be ineligible before any save; none while the State-level gate fails. */
  readonly ineligibleUlbIdsToRemove = computed<ReadonlySet<string>>(() => {
    const table = this.claimTable();
    if (!table || this.stateGateFailed()) return new Set();
    return new Set(table.ineligibleUlbIds());
  });

  /** The signed-file field from getDetail's `questions` (formjson-driven, never hand-written here). */
  readonly signedClaimFileField = signal<ConditionalFieldConfig | null>(null);
  readonly signedFileForm = new FormGroup({});

  /** `rows` as a signal, structural changes included. `?? null` because typed forms mark each value
   *  optional (disabled controls), though `getRawValue()` never omits them. */
  private readonly rowValues = toSignal(
    this.rows.valueChanges.pipe(
      startWith(this.rows.getRawValue()),
      map((values) =>
        values.map((value) => ({ ulbId: value.ulbId ?? null, claimedAmount: value.claimedAmount ?? null })),
      ),
    ),
    { initialValue: [] as { ulbId: string | null; claimedAmount: number | null }[] },
  );

  /** Rows differ from the last save. The letter shows saved data only, so its action is disabled meanwhile. */
  readonly hasUnsavedRowChanges = computed(() => {
    if (this.isCreateMode) return false;
    const savedAmountByUlbId = new Map(this.savedUlbRows().map((row) => [row.ulbId, row.claimAmount]));
    if (!this.claimAmountEditable()) {
      const liveUlbIds = this.rowValues().flatMap((row) => (row.ulbId === null ? [] : [row.ulbId]));
      return liveUlbIds.length !== savedAmountByUlbId.size || liveUlbIds.some((id) => !savedAmountByUlbId.has(id));
    }
    const liveRows = this.rowValues().filter(
      (row): row is { ulbId: string; claimedAmount: number } => row.ulbId !== null && row.claimedAmount !== null,
    );
    if (liveRows.length !== savedAmountByUlbId.size) return true;
    return liveRows.some((row) => savedAmountByUlbId.get(row.ulbId) !== row.claimedAmount);
  });

  /** The signed-file field with "Letter details & Preview" disabled, and the reason shown, while rows
   *  are unsaved (a client-only state the backend cannot know). */
  readonly effectiveSignedClaimFileField = computed<ConditionalFieldConfig | null>(() => {
    const field = this.signedClaimFileField();
    if (!field) return field;

    const unsaved = this.hasUnsavedRowChanges();
    if (!unsaved) return field;

    const withActionState = withSupportingActionState(field, [
      { actionId: CLAIM_LETTER_ACTION.PREVIEW_TEMPLATE, disabled: true },
    ]);

    return {
      ...withActionState,
      supportingContent: withActionState.supportingContent?.map(
        (block): FieldSupportingContent =>
          block.type === 'actions'
            ? {
                ...block,
                description: 'Save your changes to update the claim letter preview.',
                descriptionTone: 'danger',
              }
            : block,
      ),
    };
  });

  /** The claim and its ULB rows (`loadDetail`). */
  readonly isLoading = signal(false);
  /** Claim-context (`loadEligibilityOverview`), tracked apart so whichever request ends first does not
   *  end the other's spinner. */
  readonly contextLoading = signal(false);
  readonly pageLoading = computed(() => this.isLoading() || this.contextLoading());
  readonly loadError = signal(false);
  readonly isSaving = signal(false);
  readonly isAbandoning = signal(false);
  readonly isUploadingSignedFile = signal(false);
  readonly isSubmitting = signal(false);
  /** Set by the final claim letter card once its copy is ready (null while it checks). */
  readonly finalPdf = signal<ClaimLetterFinalPdf | null>(null);
  /** What Submit sends: only a draft's copy (a removed signed letter hides it) with no required
   *  document missing. */
  readonly submittableFinalPdf = computed(() => {
    const finalPdf = this.finalPdf();
    if (this.claim()?.finalClaimLetterStage !== 'DRAFT' || !finalPdf) return null;
    return finalPdf.missingRequired.length ? null : finalPdf;
  });
  /** After Submit the submitted copy replaces the upload field; while a State-level condition fails nothing can be
   *  signed, so the field is hidden and the reason shows instead. */
  readonly showSignedFileField = computed(
    () => this.claim()?.finalClaimLetterStage !== 'SUBMITTED' && !this.claim()?.blockedReason,
  );
  /** The one place that says why a draft is blocked by a State form: the notice after another letter's State form
   *  return, else the block reason. The alerts above the buttons stay quiet while this shows. */
  readonly stateFormBanner = computed<string | null>(() => {
    const claim = this.claim();
    if (!claim || this.isCreateMode) return null;
    return claim.stateFormNotice ?? claim.blockedReason ?? null;
  });

  /** Returned ULBs by id, for the red rows. */
  readonly returnedUlbs = computed<ReadonlyMap<string, ClaimLetterReturnedUlb>>(
    () => new Map((this.claim()?.returnSummary?.ulbs ?? []).map((ulb) => [ulb.ulbId, ulb])),
  );

  /** "Agra, Aligarh, Mathura +4 more": the box stays short however many ULBs went back. */
  readonly returnedUlbNames = computed(() => {
    const ulbs = this.claim()?.returnSummary?.ulbs ?? [];
    const names = ulbs
      .slice(0, RETURN_BOX_ULB_NAMES)
      .map((ulb) => ulb.ulbName)
      .join(', ');
    const more = ulbs.length - RETURN_BOX_ULB_NAMES;
    return more > 0 ? `${names} +${more} more` : names;
  });

  readonly isReturnedLetter = computed(
    () => !this.isCreateMode && RETURNED_LETTER_STATUSES.includes(this.claim()?.currentFormStatus ?? -1),
  );

  /** Offered to anyone who can prepare letters (a full cap still names itself as the reason). */
  readonly canOfferReuse = computed(() => {
    const overview = this.eligibilityOverview();
    return this.isReturnedLetter() && !!overview && (overview.canCreate || !!overview.createBlockedReason);
  });

  /** Why a new letter can't start yet: every place taken, or a State form still being corrected. */
  readonly reuseBlockedReason = computed<string | null>(() => {
    const blocked = this.eligibilityOverview()?.createBlockedReason;
    if (blocked) return blocked;
    if (this.reuseGateFailed()) return "Couldn't check the State-level conditions. Reload to try again.";
    const gate = this.reuseGate();
    if (!gate || gate.passed) return null;
    const forms = gate.failingForms;
    return forms.length
      ? `Available once ${joinWithAnd(forms)} ${forms.length === 1 ? 'is' : 'are'} verified again.`
      : 'Available once the State-level conditions are met again.';
  });

  /** Banner text from the most recent failed create, save, abandon, upload or submit. */
  readonly formLevelErrors = signal<readonly string[]>([]);

  /** Backend gates, never inferred from status; create mode has no batch yet, so it uses `canCreate`. */
  readonly canEdit = computed(() => {
    if (this.isCreateMode) return this.eligibilityOverview()?.canCreate ?? false;
    return this.claim()?.permissions.canEdit ?? false;
  });

  readonly canFinalSubmit = computed(() => this.claim()?.permissions.canFinalSubmit ?? false);

  /** Why Submit is unavailable: missing mandatory letter details. A failing State-level condition hides Submit (via
   *  `canFinalSubmit`) and is explained once, by `stateFormBanner`. */
  readonly submitBlockedReason = computed<string | null>(() => {
    const claim = this.claim();
    if (!claim || this.isCreateMode) return null;
    if (claim.permissions.canFinalSubmit && claim.letterDetailsComplete === false) {
      return 'Complete the mandatory letter details (Letter details & Preview) before submitting.';
    }
    return null;
  });

  readonly stateName = computed(() => {
    if (this.isCreateMode) return this.eligibilityOverview()?.stateName ?? '';
    return this.claim()?.stateName ?? '';
  });

  /** formjson 26 switch (on unless set false); off, the last draft may leave ULBs out once the State confirms. */
  readonly lastLetterNeedsAllUlbs = computed(
    () => this.claim()?.lastLetterNeedsAllUlbs ?? this.eligibilityOverview()?.lastLetterNeedsAllUlbs ?? true,
  );

  /** The last draft with ULBs in no letter. The count comes with the flag on every detail load, so a save that adds
   *  the ULBs clears it. */
  private readonly lastDraftLeavesUlbs = computed(() => {
    const claim = this.claim();
    return claim?.isLastPlace === true && (claim.remainingUlbCount ?? 0) > 0;
  });

  /** Saves a round trip: with the rule on, that last draft cannot be submitted (the backend enforces it too). */
  readonly finalBatchIncomplete = computed(() => this.lastLetterNeedsAllUlbs() && this.lastDraftLeavesUlbs());

  /** With the rule off, that last draft submits after this warning, which the submit dialog repeats. */
  readonly finalBatchLeavesUlbsOutWarning = computed(() =>
    !this.lastLetterNeedsAllUlbs() && this.lastDraftLeavesUlbs()
      ? ulbsLeftOutWarning(this.claim()?.remainingUlbCount ?? 0)
      : null,
  );

  /** Narrowed to `FormStatusValue` here rather than widening the shared component's input. */
  readonly currentFormStatusValue = computed<FormStatusValue>(
    () => (this.claim()?.currentFormStatus ?? FORM_STATUS.NOT_STARTED) as FormStatusValue,
  );

  /** A returned State form's own page, or null for a form with no State page. */
  stateFormLink(formId: number): string[] | null {
    const route = STATE_FORM_ROUTES[formId];
    return route ? ['/xvifc', this.yearId, route] : null;
  }

  readonly breadcrumbLinks = computed<XvifcBreadcrumbLink[]>(() => {
    const listLink: XvifcBreadcrumbLink = {
      label: 'Claim Letter',
      routerLink: ['/xvifc', this.yearId, 'claim-letter'],
    };
    if (this.isCreateMode) return [listLink, { label: 'New Claim Letter' }];
    return [listLink, { label: this.claim() ? 'Batch #' + this.batchLabel() : 'Claim Letter' }];
  });

  /** "2", or "2-R1" for a letter built after a return: the title and breadcrumb. */
  readonly batchLabel = computed(() => {
    const claim = this.claim();
    return claim ? formatClaimLetterBatchLabel(claim.batchNumber, claim.resubmissionNumber) : '';
  });

  /** Create mode: 3 State-wide tiles. Edit mode: 4, with this batch's claim and the remainder live
   *  from the table (the saved figure until the table renders). */
  readonly summaryTiles = computed<ClaimLetterSummaryTile[]>(() => {
    if (this.isCreateMode) {
      const overview = this.eligibilityOverview()?.financialOverview;
      if (!overview) return [];
      return [
        { label: CLAIM_LETTER_TILE_LABELS.total, value: overview.totalInstallmentAllocation },
        { label: CLAIM_LETTER_TILE_LABELS.underReview, value: claimsUnderReviewTotal(overview) },
        { label: CLAIM_LETTER_TILE_LABELS.available, value: overview.availableToClaim },
      ];
    }

    const claim = this.claim();
    if (!claim) return [];
    const { totalInstallmentAllocation, totalAlreadyAcknowledged, totalClaimInProgress, totalClaimInDraft } =
      claim.financialSummary;
    const currentSelectedClaim = this.claimTable()?.totalClaim() ?? claim.financialSummary.currentSelectedClaim;

    return [
      { label: CLAIM_LETTER_TILE_LABELS.total, value: totalInstallmentAllocation },
      { label: CLAIM_LETTER_TILE_LABELS.underReview, value: claimsUnderReviewTotal(claim.financialSummary) },
      { label: 'Claimed in This Batch', value: currentSelectedClaim },
      {
        label: 'Remaining After This Batch',
        value:
          totalInstallmentAllocation -
          totalAlreadyAcknowledged -
          totalClaimInProgress -
          totalClaimInDraft -
          currentSelectedClaim,
      },
    ];
  });

  /** The tiles' percentage base: the same total the "Total Allocation" tile shows. */
  readonly summaryAllocation = computed(() =>
    this.isCreateMode
      ? this.eligibilityOverview()?.financialOverview.totalInstallmentAllocation
      : this.claim()?.financialSummary.totalInstallmentAllocation,
  );

  /** Edit mode takes amounts from `claim().financialSummary`, which excludes this batch; the overview
   *  does not, and would count this batch twice. Counts and slots come from the overview. */
  readonly batchNarrative = computed<string[]>(() => {
    if (!this.canEdit()) return [];
    const overview = this.eligibilityOverview();
    if (!overview) return [];

    const rowCount = this.claimTable()?.currentUlbIds().length ?? 0;
    const liveClaimedTotal = this.claimTable()?.totalClaim() ?? 0;

    let totalInstallmentAllocation: number;
    let remainingAfterThisBatch: number;
    let slotsRemaining: number;

    if (this.isCreateMode) {
      const financialOverview = overview.financialOverview;
      totalInstallmentAllocation = financialOverview.totalInstallmentAllocation;
      remainingAfterThisBatch = financialOverview.availableToClaim - liveClaimedTotal;
      // Places left once this new letter takes one (slot numbers can be out of order after a return).
      slotsRemaining = overview.nextBatchNumber !== null ? overview.batchSlotsMax - overview.batchSlotsUsed - 1 : 0;
    } else {
      const claim = this.claim();
      if (!claim) return [];
      const {
        totalInstallmentAllocation: total,
        totalAlreadyAcknowledged,
        totalClaimInProgress,
        totalClaimInDraft,
      } = claim.financialSummary;
      totalInstallmentAllocation = total;
      remainingAfterThisBatch =
        total - totalAlreadyAcknowledged - totalClaimInProgress - totalClaimInDraft - liveClaimedTotal;
      slotsRemaining = overview.batchSlotsMax - overview.batchSlotsUsed;
    }

    return buildBatchNarrative({
      rowCount,
      expectedUlbCount: overview.expectedUlbCount,
      liveClaimedTotal,
      totalInstallmentAllocation,
      remainingAfterThisBatch,
      slotsRemaining,
      installment: CLAIM_LETTER_INSTALLMENT,
      formatAmount: (value) => this.amountDisplay.format(value, 'auto'),
    });
  });

  readonly hasInvalidRows = computed(() => (this.claimTable()?.invalidRowIdentifiers().length ?? 0) > 0);

  /** Same wording as the backend's rejection, so the user sees one message either way. A State-level failure is left
   *  to `stateFormBanner` when it shows; this says it only as a fallback. */
  readonly rowValidationMessage = computed<string | null>(() => {
    const identifiers = this.claimTable()?.invalidRowIdentifiers() ?? [];
    if (!identifiers.length) return null;
    if (!this.stateGateFailed()) return ineligibleUlbsMessage(identifiers);
    return this.stateFormBanner() ? null : CLAIM_LETTER_STATE_GATE_FAILED_MESSAGE;
  });

  get stateId(): string {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('userData') : null;
      return raw ? ((JSON.parse(raw) as { state?: string }).state ?? '') : '';
    } catch {
      return '';
    }
  }

  get yearId(): string {
    return this.moduleService.yearId() ?? '';
  }

  ngOnInit(): void {
    if (this.copyFromId) {
      this.copyUlbsFrom(this.copyFromId);
      return;
    }
    this.loadEligibilityOverview();
    if (!this.isCreateMode) {
      this.loadDetail();
    }
  }

  /** Opens New Claim Letter with this returned letter's ULBs (`copyUlbsFrom`). */
  startLetterFromThis(): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId || !this.reuseGate() || this.reuseBlockedReason()) return;
    this.router.navigate(['/xvifc', this.yearId, 'claim-letter', 'new'], { queryParams: { from: claimLetterId } });
  }

  /** The State gate for a returned letter's button; create would be refused while it fails. */
  private loadReuseGate(): void {
    const stateId = this.stateId;
    const yearId = this.yearId;
    if (!stateId || !yearId) return;
    this.claimLetterService
      .getEligibilitySummary(stateId, yearId, CLAIM_LETTER_INSTALLMENT)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ stateLevelGate }) =>
          this.reuseGate.set({
            passed: stateLevelGate.passed,
            failingForms: stateLevelGate.sources
              .filter((source) => source.result === 'FAILED')
              .map(describeEligibilitySourceLabel),
          }),
        error: (err: unknown) => {
          console.error('Failed to load the State-level conditions', err);
          this.reuseGateFailed.set(true);
        },
      });
  }

  /**
   * Create mode from a returned letter: its ULBs that can go into a new letter now fill the table. Loaded with the
   * claim context, so the rows are built editable (`canEdit` is `canCreate` here). On any failure the page stays a
   * plain New Claim Letter.
   */
  private copyUlbsFrom(sourceId: string): void {
    const stateId = this.stateId;
    const yearId = this.yearId;
    if (!stateId || !yearId) return;

    this.isLoading.set(true);
    forkJoin({
      context: this.claimLetterService.getClaimContext(stateId, yearId, CLAIM_LETTER_INSTALLMENT),
      source: this.claimLetterService.getDetail(sourceId),
      rows: this.claimLetterService.getAllUlbs(sourceId),
      options: this.claimLetterService.getUlbOptions(stateId, yearId, CLAIM_LETTER_INSTALLMENT, {
        limit: CLAIM_LETTER_MAX_ULBS,
      }),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ context, source, rows, options }) => {
          this.eligibilityOverview.set(context);
          this.isLoading.set(false);
          // A ULB missing from a partial option list would read as ineligible, so copy nothing rather than guess.
          if (!RETURNED_LETTER_STATUSES.includes(source.currentFormStatus) || options.total > options.options.length) {
            this.utilityService.triggerSnackbar(COPY_FAILED_MESSAGE, 'snackbar-danger');
            return;
          }
          const copied = copyReturnedLetterUlbs(
            rows,
            source.returnSummary?.ulbs ?? [],
            options.options,
            context.claimAmountEditable,
          );
          this.savedUlbRows.set(copied.rows);
          this.hydrateRows(copied.rows);
          this.copyNote.set(
            copiedLetterNote(formatClaimLetterBatchLabel(source.batchNumber, source.resubmissionNumber), copied),
          );
        },
        error: (err: unknown) => {
          console.error('Failed to copy the ULBs of the returned claim letter', err);
          this.isLoading.set(false);
          this.utilityService.triggerSnackbar(COPY_FAILED_MESSAGE, 'snackbar-danger');
          this.loadEligibilityOverview();
        },
      });
  }

  private loadEligibilityOverview(): void {
    const stateId = this.stateId;
    const yearId = this.yearId;
    if (!stateId || !yearId) return;

    this.contextLoading.set(true);
    this.claimLetterService
      .getClaimContext(stateId, yearId, CLAIM_LETTER_INSTALLMENT)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (context) => {
          this.eligibilityOverview.set(context);
          this.contextLoading.set(false);
        },
        error: (err: unknown) => {
          console.error('Failed to load the claim-letter financial overview', err);
          this.contextLoading.set(false);
        },
      });
  }

  loadDetail(): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId) return;

    this.isLoading.set(true);
    this.loadError.set(false);

    forkJoin({
      detail: this.claimLetterService.getDetail(claimLetterId),
      // Every page: the table total and the save payload need all of the batch's ULBs.
      ulbs: this.claimLetterService.getAllUlbs(claimLetterId),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ detail, ulbs }) => {
          this.claim.set(detail);
          this.savedUlbRows.set(ulbs);
          this.hydrateRows(ulbs);
          this.initSignedFileFormIfNeeded(detail);
          this.isLoading.set(false);
          if (this.isReturnedLetter()) this.loadReuseGate();
        },
        error: (err: unknown) => {
          console.error('Failed to load Claim Letter', err);
          this.loadError.set(true);
          this.isLoading.set(false);
          this.utilityService.triggerSnackbar('Unable to load the claim letter. Please try again.', 'snackbar-danger');
        },
      });
  }

  /** One valueChanges for the whole batch, not one per row: a batch can hold hundreds. */
  private hydrateRows(rows: readonly ClaimLetterUlbRow[]): void {
    this.rows.clear({ emitEvent: false });
    for (const row of rows) {
      this.rows.push(createClaimUlbRowGroup(this.canEdit(), { ulbId: row.ulbId, claimedAmount: row.claimAmount }), {
        emitEvent: false,
      });
    }
    this.rows.updateValueAndValidity();
  }

  /** The control is built once per component instance (the user's in-progress file selection must
   *  survive a reload); the field config is refreshed on every load so its supporting content stays
   *  current, and a signed file removed server-side (ULB or letter-details edit) clears the control. */
  private initSignedFileFormIfNeeded(detail: ClaimLetterBatchSummary): void {
    const field = detail.questions?.find((question) => question.key === 'signedClaimFile') ?? null;
    if (!field) return;
    this.signedClaimFileField.set(field);

    const existing = this.signedFileForm.get('signedClaimFile') as AbstractControl<unknown> | null;
    if (existing) {
      if (!detail.hasSignedFile && existing.value) existing.setValue(null, { emitEvent: false });
      return;
    }

    const control = this.dynamicService.createContorl(field, false, false);
    this.signedFileForm.addControl('signedClaimFile', control);

    control.valueChanges
      .pipe(
        filter(isUploadedFileMetadata),
        // The file field emits a picked file twice (setValue, then updateValueAndValidity): upload it once.
        distinctUntilChanged((a, b) => a.path === b.path),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((file) => this.uploadSignedFile(file));
  }

  /** Re-reads only the batch summary (not every ULB page) after a dialog changed something. */
  private refreshSummary(): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId) return;
    this.claimLetterService
      .getDetail(claimLetterId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.claim.set(detail);
          this.initSignedFileFormIfNeeded(detail);
        },
        error: (err: unknown) => console.error('Failed to refresh the claim letter', err),
      });
  }

  private uploadSignedFile(fileRef: UploadedFileMetadata): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId) return;

    this.isUploadingSignedFile.set(true);

    this.claimLetterService
      .uploadSignedFile(claimLetterId, fileRef)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isUploadingSignedFile.set(false);
          this.utilityService.triggerSnackbar('Signed claim letter uploaded.', 'snackbar-success');
          this.loadDetail();
        },
        error: (err: unknown) => {
          console.error('Failed to upload the signed claim letter', err);
          this.isUploadingSignedFile.set(false);
          (this.signedFileForm.get('signedClaimFile') as AbstractControl<unknown> | null)?.setValue(null, {
            emitEvent: false,
          });
          this.handleSaveError(err, 'Unable to upload the signed claim letter. Please try again.');
        },
      });
  }

  onSupportingAction(event: FieldSupportingActionEvent): void {
    if (event.fieldKey !== 'signedClaimFile') return;
    // The button is disabled too (effectiveSignedClaimFileField); this guards a stale click.
    if (this.hasUnsavedRowChanges()) return;
    if (event.actionId === CLAIM_LETTER_ACTION.PREVIEW_TEMPLATE) this.previewTemplate();
  }

  /** Opens the letter full-screen with inline boxes for the details; a save may have removed the
   *  signed letter, so the summary is refreshed afterwards. */
  previewTemplate(): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId) return;
    this.dialog
      .open<
        ClaimLetterDocumentPreviewDialogComponent,
        ClaimLetterDocumentPreviewDialogData,
        ClaimLetterDocumentPreviewDialogResult
      >(ClaimLetterDocumentPreviewDialogComponent, {
        data: { claimLetterId },
        panelClass: [...(this.themeClass ? [this.themeClass] : []), 'cl-fullscreen-dialog-panel'],
        width: '100vw',
        maxWidth: '100vw',
        height: '100vh',
        maxHeight: '100vh',
        autoFocus: false,
        disableClose: true,
      })
      .afterClosed()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result?.saved) this.refreshSummary();
      });
  }

  /** Submits the final claim letter the card shows (View is on the card itself). */
  submitToMohua(): void {
    const claimLetterId = this.claimLetterId();
    const finalPdf = this.submittableFinalPdf();
    if (!claimLetterId || !finalPdf || this.isSubmitting()) return;
    if (!this.claim()?.hasSignedFile || this.finalBatchIncomplete() || this.submitBlockedReason()) return;

    const leftOutWarning = this.finalBatchLeavesUlbsOutWarning();
    const leftOutCount = leftOutWarning ? (this.claim()?.remainingUlbCount ?? 0) : 0;
    this.confirmDialogService
      .confirm(
        submitConfirm(
          finalPdf.pageCount,
          this.claim()?.exemptionUnderReviewUlbCount ?? 0,
          this.claim()?.stateExemptionsUnderReview ?? [],
          leftOutWarning,
        ),
        this.dialogConfig,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        // The dialog gave the count left out, so confirming it confirms that count; more by now is a 409.
        if (confirmed) this.submit(claimLetterId, finalPdf.sourceKey, leftOutCount);
      });
  }

  private submit(claimLetterId: string, sourceKey: string, confirmedUlbsLeftOut: number): void {
    this.isSubmitting.set(true);
    this.formLevelErrors.set([]);
    this.claimLetterService
      .submit(claimLetterId, sourceKey, confirmedUlbsLeftOut)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSubmitting.set(false);
          this.utilityService.triggerSnackbar('Claim letter submitted to MoHUA.', 'snackbar-success');
          this.loadDetail();
          // A new letter clears a returned-letter alert: update the bell now, not on the next navigation.
          void this.stateNotifications.refreshNow(this.stateId);
        },
        error: (err: unknown) => {
          this.isSubmitting.set(false);
          if (readApiError(err).code === CLAIM_LETTER_ERROR_CODE.FINAL_PDF_OUTDATED) {
            this.utilityService.triggerSnackbar(
              'The documents changed. Check the updated final claim letter and submit again.',
              'snackbar-warn',
            );
            // A new summary makes the card fetch the updated copy.
            this.refreshSummary();
            return;
          }
          const api = readApiError(err);
          if (api.code === CLAIM_LETTER_ERROR_CODE.ULBS_LEFT_OUT_NOT_CONFIRMED) {
            // More ULBs are left out than the dialog said (or it said none). The message names them, which only the
            // server can; reloading updates the warning before a retry.
            this.utilityService.triggerSnackbar(
              'Some ULBs are now in no claim letter. Check them and submit again.',
              'snackbar-warn',
            );
            if (api.message) this.formLevelErrors.set([api.message]);
            this.refreshSummary();
            return;
          }
          this.handleSaveError(err, 'Unable to submit the claim letter. Please try again.');
          // A refusal can mean the page is out of date (e.g. the last-letter rule switched back on).
          this.refreshSummary();
        },
      });
  }

  createDraft(): void {
    if (!this.validateRows()) {
      this.utilityService.triggerSnackbar('Please correct the errors before creating the draft.', 'snackbar-danger');
      return;
    }

    const stateId = this.stateId;
    const yearId = this.yearId;
    if (!stateId || !yearId) return;

    const selections = this.buildUlbSelections();
    this.isSaving.set(true);
    this.formLevelErrors.set([]);
    this.rejectedRows.set(new Map());

    this.claimLetterService
      .createDraft(stateId, yearId, CLAIM_LETTER_INSTALLMENT, {
        ulbSelections: selections,
        idempotencyKey: this.createIdempotencyKey(selections),
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (claim) => {
          this.isSaving.set(false);
          this.utilityService.triggerSnackbar('Claim letter draft created.', 'snackbar-success');
          this.router.navigate(['/xvifc', yearId, 'claim-letter', claim.claimLetterId], { replaceUrl: true });
        },
        error: (err: unknown) => {
          console.error('Failed to create Claim Letter draft', err);
          this.isSaving.set(false);
          this.handleSaveError(err, 'Unable to create the claim letter draft. Please try again.', selections);
        },
      });
  }

  saveChanges(): void {
    if (!this.validateRows()) {
      this.utilityService.triggerSnackbar('Please correct the errors before saving.', 'snackbar-danger');
      return;
    }

    const claim = this.claim();
    const claimLetterId = this.claimLetterId();
    if (!claim || !claimLetterId) return;

    const selections = this.buildUlbSelections();
    if (sameAsSaved(selections, this.savedUlbRows(), this.claimAmountEditable())) {
      this.utilityService.triggerSnackbar('No changes to save.', 'snackbar-warn');
      return;
    }
    if (!claim.hasSignedFile) {
      this.updateDraft(claimLetterId, selections, claim.revision);
      return;
    }
    this.confirmDialogService
      .confirm(CLAIM_LETTER_SAVE_REMOVES_SIGNED_FILE_CONFIRM, this.dialogConfig)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.updateDraft(claimLetterId, selections, claim.revision);
      });
  }

  private updateDraft(claimLetterId: string, selections: ClaimLetterUlbSelection[], revision: number): void {
    this.isSaving.set(true);
    this.formLevelErrors.set([]);
    this.rejectedRows.set(new Map());

    this.claimLetterService
      .updateDraft(claimLetterId, { ulbSelections: selections, expectedRevision: revision })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.utilityService.triggerSnackbar('Claim letter updated.', 'snackbar-success');
          this.loadDetail();
        },
        error: (err: unknown) => {
          console.error('Failed to update Claim Letter draft', err);
          this.isSaving.set(false);
          this.handleSaveError(err, 'Unable to save changes. Please try again.', selections);
        },
      });
  }

  abandonDraft(): void {
    const claimLetterId = this.claimLetterId();
    if (!claimLetterId || !this.canEdit()) return;

    this.confirmDialogService
      .confirm(CLAIM_LETTER_ABANDON_CONFIRM, this.dialogConfig)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.doAbandon(claimLetterId);
      });
  }

  private doAbandon(claimLetterId: string): void {
    this.isAbandoning.set(true);
    this.formLevelErrors.set([]);

    this.claimLetterService
      .abandonDraft(claimLetterId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isAbandoning.set(false);
          this.utilityService.triggerSnackbar('Claim letter draft discarded.', 'snackbar-success');
          this.loadDetail();
        },
        error: (err: unknown) => {
          console.error('Failed to abandon Claim Letter draft', err);
          this.isAbandoning.set(false);
          this.handleSaveError(err, 'Unable to discard the draft. Please try again.');
        },
      });
  }

  cancel(): void {
    if (this.rows.length === 0) {
      this.goToList();
      return;
    }

    this.confirmDialogService
      .confirm(CANCEL_CONFIRM_DIALOG_DEFAULTS, this.dialogConfig)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((confirmed) => {
        if (confirmed) this.goToList();
      });
  }

  private goToList(): void {
    this.router.navigate(['/xvifc', this.yearId, 'claim-letter']);
  }

  /** The last create attempt. Re-sending the same selection reuses its key, so a create that timed out
   *  but finished on the server returns that batch instead of colliding with its own locks; a changed
   *  selection gets a new key. */
  private lastCreateAttempt: { selections: string; key: string } | null = null;

  private createIdempotencyKey(selections: readonly ClaimLetterUlbSelection[]): string {
    const signature = JSON.stringify(selections);
    if (this.lastCreateAttempt?.selections !== signature) {
      // randomUUID exists only on HTTPS and localhost; `npm run host` / `net` serve plain HTTP.
      const key =
        typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      this.lastCreateAttempt = { selections: signature, key };
    }
    return this.lastCreateAttempt.key;
  }

  /** No `claimedAmount` while the switch is off: the server stores each ULB's allocation. */
  private buildUlbSelections(): ClaimLetterUlbSelection[] {
    if (!this.claimAmountEditable()) {
      return this.rows.controls
        .filter((row) => row.controls.ulbId.value !== null)
        .map((row) => ({ ulbId: row.controls.ulbId.value as string }));
    }
    return this.rows.controls
      .filter((row) => row.controls.ulbId.value !== null && row.controls.claimedAmount.value !== null)
      .map((row) => ({
        ulbId: row.controls.ulbId.value as string,
        claimedAmount: row.controls.claimedAmount.value as number,
      }));
  }

  /** At least one row and every row valid: a claim draft has no partial-save mode. The hidden
   *  claim amount is not checked while the switch is off. */
  private validateRows(): boolean {
    let valid = this.rows.length > 0;
    const claimAmountEditable = this.claimAmountEditable();

    for (const row of this.rows.controls) {
      if (claimAmountEditable ? row.invalid : row.controls.ulbId.invalid) {
        valid = false;
        row.controls.ulbId.markAsTouched();
        if (claimAmountEditable) row.controls.claimedAmount.markAsTouched();
      }
    }

    // Row state changed outside the OnPush child's template.
    this.claimTable()?.refreshValidationDisplay();

    return valid;
  }

  /** Drops the given rows in one structural change, then asks for a fresh save. */
  removeUlbRows(ulbIds: ReadonlySet<string>): void {
    if (!this.canEdit() || this.isSaving() || ulbIds.size === 0) return;

    // From the end, so the indexes still to visit stay valid.
    for (let i = this.rows.length - 1; i >= 0; i--) {
      const ulbId = this.rows.at(i).controls.ulbId.value;
      if (ulbId && ulbIds.has(ulbId)) this.rows.removeAt(i, { emitEvent: false });
    }
    this.rows.updateValueAndValidity();
    this.forgetRejected([...ulbIds]);
    this.formLevelErrors.set([]);
    const n = ulbIds.size;
    this.utilityService.triggerSnackbar(
      `Removed ${n} ${n === 1 ? 'ULB' : 'ULBs'}. Save again to continue.`,
      'snackbar-success',
    );
  }

  /** A removed ULB's refusal goes with it, so adding it back later shows no stale mark. */
  forgetRejected(ulbIds: readonly string[]): void {
    const current = this.rejectedRows();
    if (!ulbIds.some((ulbId) => current.has(ulbId))) return;
    const next = new Map(current);
    for (const ulbId of ulbIds) next.delete(ulbId);
    this.rejectedRows.set(next);
  }

  /** `sent`: the selections a save sent, which its row errors point into; other requests have none. */
  private handleSaveError(err: unknown, fallbackMessage: string, sent?: readonly ClaimLetterUlbSelection[]): void {
    const api = readApiError(err);
    const message = api.message ?? fallbackMessage;
    this.utilityService.triggerSnackbar(message, 'snackbar-danger');
    this.formLevelErrors.set([message]);
    if (!sent) return;

    // A bare class-validator message array (no `errors` map) still points at rows.
    const errors = api.errors ?? this.buildErrorMapFromMessages(api.messages ?? []);
    if (errors) this.applyRowApiErrors(errors, sent);
  }

  /** Class-validator messages to row error keys; unmatched ones go under `_form`, shown only in the banner. */
  private buildErrorMapFromMessages(messages: readonly string[]): ClaimLetterApiErrorMap | undefined {
    if (!messages.length) return undefined;

    const { claimed, unclaimed } = parseFieldPrefixedMessages(messages, ['ulbId', 'claimedAmount'], 'ulbSelections');
    const errors: ClaimLetterApiErrorMap = {};
    for (const entry of claimed) {
      const key = entry.rowIndex !== null ? `ulbSelections.${entry.rowIndex}.${entry.field}` : entry.field;
      errors[key] = [...(errors[key] ?? []), { message: entry.message }];
    }
    if (unclaimed.length) {
      errors['_form'] = unclaimed.map((message) => ({ message }));
    }
    return Object.keys(errors).length ? errors : undefined;
  }

  /** Each key indexes the request that was `sent`, so it resolves through that request's ULB id, never
   *  through a row position, which could have moved since (the table is locked while saving, too). */
  private applyRowApiErrors(errors: ClaimLetterApiErrorMap, sent: readonly ClaimLetterUlbSelection[]): void {
    const rowByUlbId = new Map(this.rows.controls.map((row) => [row.controls.ulbId.value, row]));
    const rejected = new Map<string, ClaimRowRejection>();
    for (const [key, fieldErrors] of Object.entries(errors)) {
      if (!fieldErrors?.length) continue;

      const rowMatch = CLAIM_ROW_ERROR_KEY_PATTERN.exec(key);
      if (!rowMatch) continue;

      const selection = sent[Number(rowMatch[1])];
      const row = selection ? rowByUlbId.get(selection.ulbId) : undefined;
      if (!selection || !row) continue;

      const field = rowMatch[2] as 'ulbId' | 'claimedAmount';
      const control = row.controls[field];
      control.setErrors({ ...(control.errors ?? {}), apiErrors: fieldErrors.map((e) => e.message) });
      control.markAsTouched();

      // A refused ULB can only be removed; a refused amount is fixed by editing it.
      const message = fieldErrors.map((e) => e.message).join(' ');
      const entry: ClaimRowRejection = { ...rejected.get(selection.ulbId) };
      if (field === 'ulbId') entry.ulbId = message;
      else entry.claimedAmount = { message, sentAmount: selection.claimedAmount ?? null };
      rejected.set(selection.ulbId, entry);
    }
    this.rejectedRows.set(rejected);

    // Same OnPush nudge as validateRows().
    this.claimTable()?.refreshValidationDisplay();
  }
}
