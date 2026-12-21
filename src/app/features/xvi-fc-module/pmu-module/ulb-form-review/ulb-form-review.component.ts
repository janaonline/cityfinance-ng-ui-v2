import { animate, style, transition, trigger } from '@angular/animations';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatTooltipModule } from '@angular/material/tooltip';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, forkJoin } from 'rxjs';
import { environment } from '../../../../../environments/environment';
import { UtilityService } from '../../../../core/services/utility.service';
import { themedDialogConfig } from '../../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { MohuaUlbFormsService } from '../../mohua-module/ulb-detail/mohua-ulb-forms.service';
import { ProcessingStatus, UlbFormsData } from '../../mohua-module/ulb-detail/ulb-detail.models';
import { PageErrorStateComponent } from '../../shared/page-error-state/page-error-state.component';
import { SlbReviewComponent } from '../../state-module/ulb-submissions/slb-review/slb-review.component';
import type { UploadDocumentDef } from '../../ulb-module/ulb-forms/upload-documents/upload-documents.component';
import { pfmsAgencyRows } from '../../ulb-module/ulb-forms/xvi-fc-bank-account/pfms-agency-rows.util';
import { XvifcModuleService } from '../../xvi-fc-module.service';
import { extractFormLevelErrorMessage, isLongSnackbarMessage } from '../pmu-review.utils';
import {
  PMU_ULB_FORM_ID,
  PmuUlbAction,
  PmuUlbDecision,
  PmuUlbReview,
  PmuUlbReviewForm,
  pmuUlbCode,
  pmuUlbStatusBadgeClass,
  pmuUlbStatusOption,
} from '../pmu-ulb-forms.models';
import { PmuUlbFormsService } from '../pmu-ulb-forms.service';

type TabKey = 'auditedData' | 'unauditedData' | 'PFMS' | 'DUR' | 'SLB';

interface ReviewTab {
  key: TabKey;
  label: string;
  icon: string;
  /** Null for SLB, which PMU only views. */
  formId: number | null;
}

interface DocRow {
  docId: string;
  title: string;
  required: boolean;
  processingStatus: ProcessingStatus;
  fileName: string | null;
  fileUrl: string | null;
  uploadedAt: Date | null;
  decision: { status: 'APPROVED' | 'RETURNED'; note: string | null; by: 'STATE' | 'MOHUA' } | null;
  wasReuploaded: boolean;
  /** The State is exempt from this document: no upload, status or decision. */
  exempted: boolean;
}

/** TS-1398's flag; typed here because it is not on this branch's `UploadDocumentDef` yet (development and staging
 *  have it). */
type DocumentDef = UploadDocumentDef & { exempted?: boolean };

interface LogEntry {
  action: string;
  toStatusLabel?: string | null;
  actorStage: string;
  note: string | null;
  createdAt: string;
}

interface HistoryState {
  expanded: boolean;
  loading: boolean;
  loaded: boolean;
  logs: LogEntry[];
}

const TABS: readonly ReviewTab[] = [
  { key: 'auditedData', label: 'Audited', icon: 'file-earmark-text', formId: PMU_ULB_FORM_ID.AUDITED },
  { key: 'unauditedData', label: 'Provisional', icon: 'file-earmark-spreadsheet', formId: PMU_ULB_FORM_ID.PROVISIONAL },
  { key: 'PFMS', label: 'PFMS', icon: 'bank', formId: PMU_ULB_FORM_ID.PFMS },
  { key: 'DUR', label: 'Detailed Utilisation Report', icon: 'file-earmark-check', formId: PMU_ULB_FORM_ID.DUR },
  { key: 'SLB', label: 'Service Level Benchmarks', icon: 'speedometer2', formId: null },
];

const API = `${environment.api.url2}xvi-fc/`;
const REMARK_MIN = 10;
const REMARK_MAX = 500;
const HISTORY_SKELETON_ROWS = [0, 1, 2];
const EMPTY_HISTORY: HistoryState = { expanded: false, loading: false, loaded: false, logs: [] };

const TAB_SLIDE = trigger('tabSlide', [
  transition(':increment', [
    style({ transform: 'translateX(40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
  transition(':decrement', [
    style({ transform: 'translateX(-40px)', opacity: 0 }),
    animate('420ms ease-out', style({ transform: 'translateX(0)', opacity: 1 })),
  ]),
]);

/** PMU's review of one ULB's forms. Layout follows the State's ULB review page; actions come from the API's
 *  per-form permissions, so a form PMU can't act on simply shows no buttons. */
@Component({
  selector: 'app-pmu-ulb-form-review',
  standalone: true,
  imports: [
    DatePipe,
    NgTemplateOutlet,
    MatButtonModule,
    MatCheckboxModule,
    MatTooltipModule,
    PageErrorStateComponent,
    SlbReviewComponent,
  ],
  templateUrl: './ulb-form-review.component.html',
  styleUrl: './ulb-form-review.component.scss',
  animations: [TAB_SLIDE],
})
export class UlbFormReviewComponent {
  private readonly http = inject(HttpClient);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  private readonly utilityService = inject(UtilityService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly moduleService = inject(XvifcModuleService);
  private readonly ulbForms = inject(PmuUlbFormsService);
  private readonly formContents = inject(MohuaUlbFormsService);
  private readonly dialogConfig = themedDialogConfig();

  private readonly ulbId = this.route.snapshot.paramMap.get('ulbId') ?? '';

  readonly tabs = TABS;
  readonly remarkMin = REMARK_MIN;
  readonly remarkMax = REMARK_MAX;
  readonly historySkeletonRows = HISTORY_SKELETON_ROWS;
  readonly badgeClass = pmuUlbStatusBadgeClass;

  readonly isLoading = signal(true);
  readonly loadError = signal(false);
  readonly isActing = signal<PmuUlbAction | null>(null);
  readonly review = signal<PmuUlbReview | null>(null);
  readonly contents = signal<UlbFormsData | null>(null);
  readonly activeTab = signal<TabKey>(this.initialTab());
  readonly activeTabIndex = computed(() => TABS.findIndex((t) => t.key === this.activeTab()));

  readonly returning = signal(false);
  readonly remarkDraft = signal('');
  readonly pickedDocIds = signal<ReadonlySet<string>>(new Set());
  private readonly historyByTab = signal<Partial<Record<TabKey, HistoryState>>>({});

  readonly ulbName = computed(() => this.review()?.ulbName ?? '');
  readonly ulbCode = computed(() => {
    const review = this.review();
    return review ? pmuUlbCode(review) : null;
  });

  readonly activeForm = computed<PmuUlbReviewForm | null>(() => {
    const formId = TABS.find((t) => t.key === this.activeTab())?.formId;
    return formId ? (this.review()?.forms.find((f) => f.formId === formId) ?? null) : null;
  });

  /** The status the page shows; sent back so a form that moved meanwhile is a 409, not a silent overwrite. */
  private readonly expectedStatus = computed(() => this.activeForm()?.status ?? null);

  readonly isPending = computed(() => this.activeForm()?.status === FORM_STATUS.APPROVED_BY_STATE);
  readonly permissions = computed(
    () => this.activeForm()?.permissions ?? { canApprove: false, canReturn: false, canUndo: false },
  );
  readonly reasons = computed(() => this.activeForm()?.blockedReasons ?? null);
  readonly showDecisionBar = computed(
    () =>
      this.isPending() &&
      !this.contentFailed() &&
      (this.permissions().canApprove || this.permissions().canReturn) &&
      !this.returning(),
  );
  /** Why nothing can be decided on a pending form (review switched off, view-only user, ...). */
  readonly pendingNote = computed(() =>
    this.isPending() && !this.permissions().canApprove && !this.permissions().canReturn
      ? (this.reasons()?.approve ?? null)
      : null,
  );

  readonly pmuDecision = computed(() => {
    const form = this.activeForm();
    const decided = form?.status === FORM_STATUS.UNDER_REVIEW_BY_SO || form?.status === FORM_STATUS.RETURNED_BY_PMU;
    return decided ? (form?.pmuDecision ?? null) : null;
  });

  /** Who acts next on a form PMU decided, under the decision banner. */
  readonly nextStep = computed(() => pmuUlbStatusOption(this.activeForm()?.status ?? null)?.next ?? null);

  readonly stateDecision = computed<PmuUlbDecision | null>(() => this.activeForm()?.stateDecision ?? null);

  readonly isAnnual = computed(() => this.activeTab() === 'auditedData' || this.activeTab() === 'unauditedData');

  private readonly annualConfig = computed(() => {
    const contents = this.contents();
    if (!contents) return null;
    return (this.activeTab() === 'auditedData' ? contents.auditedConfig : contents.provisionalConfig).data;
  });

  readonly yearLabel = computed(() => this.annualConfig()?.documentYear ?? null);

  readonly docRows = computed<DocRow[]>(() => {
    const contents = this.contents();
    if (!contents) return [];

    if (this.isAnnual()) {
      const section = (this.activeTab() === 'auditedData' ? contents.audited : contents.unaudited).data?.data;
      return (this.annualConfig()?.documents ?? []).map((def: DocumentDef) => {
        if (def.exempted === true) {
          return {
            docId: def.id,
            title: def.title,
            required: false,
            processingStatus: 'NOT_STARTED',
            fileName: null,
            fileUrl: null,
            uploadedAt: null,
            decision: null,
            wasReuploaded: false,
            exempted: true,
          };
        }
        const doc = section?.documents.find((d) => d.docId === def.id);
        const uploadedAt = doc?.currentUpload?.uploadedAt ? new Date(doc.currentUpload.uploadedAt) : null;
        const raw = doc?.stateDecision ?? null;
        // A decision only counts for the file it was made on; a later upload makes it stale.
        const stale = !!raw && !!uploadedAt && uploadedAt.getTime() > new Date(raw.decidedAt).getTime();
        return {
          docId: def.id,
          title: def.title,
          required: def.required !== false,
          processingStatus: doc?.processingStatus ?? 'NOT_STARTED',
          fileName: doc?.currentUpload?.file.originalName ?? null,
          fileUrl: doc?.currentUpload?.file.fileUrl ?? null,
          uploadedAt,
          decision: raw && !stale ? { status: raw.status, note: raw.note, by: raw.by ?? 'STATE' } : null,
          wasReuploaded: stale,
          exempted: false,
        };
      });
    }

    if (this.activeTab() === 'DUR') {
      return (contents.dur.data?.documents ?? []).map((doc) => ({
        docId: doc.docId,
        title: doc.label,
        required: true,
        processingStatus: doc.processingStatus,
        fileName: doc.currentUpload?.file.originalName ?? null,
        fileUrl: doc.currentUpload?.file.fileUrl ?? null,
        uploadedAt: doc.currentUpload?.uploadedAt ? new Date(doc.currentUpload.uploadedAt) : null,
        decision: null,
        wasReuploaded: false,
        exempted: false,
      }));
    }
    return [];
  });

  /** AFS/PFS documents a return may re-open, with their titles. */
  readonly pickableDocs = computed(() => {
    const pickable = new Set(this.activeForm()?.pickableDocIds ?? []);
    return this.docRows().filter((row) => !row.exempted && pickable.has(row.docId));
  });

  readonly needsDocPicks = computed(() => this.isAnnual() && this.pickableDocs().length > 0);

  readonly canSubmitReturn = computed(() => {
    const length = this.remarkDraft().trim().length;
    const remarkOk = length >= REMARK_MIN && length <= REMARK_MAX;
    return remarkOk && (!this.needsDocPicks() || this.pickedDocIds().size > 0) && !this.isActing();
  });

  readonly bank = computed(() => this.contents()?.bank.data ?? null);
  /** The PFMS agency details, labelled from formjson 33, as on MoHUA's ULB page. */
  readonly bankAgencyRows = computed(() => pfmsAgencyRows(this.contents()?.bankConfig.data?.data, this.bank()));
  readonly slb = computed(() => this.contents()?.slb.data ?? null);

  /** The active tab's own content call failed: never decide on a form PMU couldn't see. */
  readonly contentFailed = computed(() => {
    const contents = this.contents();
    if (!contents) return false;
    switch (this.activeTab()) {
      case 'auditedData':
        return contents.audited.failed || contents.auditedConfig.failed;
      case 'unauditedData':
        return contents.unaudited.failed || contents.provisionalConfig.failed;
      case 'PFMS':
        return contents.bank.failed || contents.bankConfig.failed;
      case 'DUR':
        return contents.dur.failed;
      case 'SLB':
        return contents.slb.failed;
    }
  });

  readonly hasRecord = computed(() => {
    const contents = this.contents();
    if (!contents) return false;
    switch (this.activeTab()) {
      case 'auditedData':
        return !!contents.audited.data?.data;
      case 'unauditedData':
        return !!contents.unaudited.data?.data;
      case 'PFMS':
        return !!contents.bank.data;
      case 'DUR':
        return !!contents.dur.data;
      case 'SLB':
        return !!contents.slb.data;
    }
  });

  readonly history = computed(() => this.historyByTab()[this.activeTab()] ?? EMPTY_HISTORY);

  readonly historyDisplay = computed(() => {
    const logs = this.history().logs;
    // Newest first, so the earliest submission is the last one.
    const firstSubmission = logs.map((l) => l.action).lastIndexOf('SUBMITTED');
    return logs.map((log, index) => ({
      ...log,
      title:
        log.action === 'SUBMITTED'
          ? index === firstSubmission
            ? 'ULB SUBMITTED'
            : 'ULB RESUBMITTED'
          : `${log.actorStage} ${log.action}`,
    }));
  });

  constructor() {
    this.load();
  }

  load(): void {
    const yearId = this.moduleService.yearId();
    if (!this.ulbId || !yearId) {
      this.isLoading.set(false);
      this.loadError.set(true);
      return;
    }
    this.isLoading.set(true);
    this.loadError.set(false);
    forkJoin({
      review: this.ulbForms.getUlbReview(this.ulbId, yearId),
      contents: this.formContents.load(this.ulbId, yearId),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ review, contents }) => {
          this.review.set(review);
          this.contents.set(contents);
          this.historyByTab.set({});
          this.isLoading.set(false);
        },
        error: () => {
          this.loadError.set(true);
          this.isLoading.set(false);
        },
      });
  }

  selectTab(tab: ReviewTab): void {
    this.activeTab.set(tab.key);
    this.cancelReturn();
  }

  viewFile(fileUrl: string | null | undefined): void {
    if (!fileUrl) {
      this.utilityService.triggerSnackbar('This document is not available to view.', 'snackbar-danger');
      return;
    }
    window.open(fileUrl, '_blank', 'noopener');
  }

  // History

  async toggleHistory(): Promise<void> {
    const tab = this.activeTab();
    const current = this.history();
    this.setHistory(tab, { ...current, expanded: !current.expanded });
    if (current.expanded || current.loaded) return;

    const url = this.historyUrl();
    if (!url) {
      this.setHistory(tab, { ...current, expanded: true, loaded: true });
      return;
    }
    this.setHistory(tab, { ...current, expanded: true, loading: true });
    try {
      const response = await firstValueFrom(this.http.get<{ data?: LogEntry[] } | LogEntry[]>(url));
      const logs = Array.isArray(response) ? response : (response.data ?? []);
      this.setHistory(tab, { expanded: true, loading: false, loaded: true, logs });
    } catch {
      this.setHistory(tab, { ...current, expanded: true, loading: false });
      this.utilityService.triggerSnackbar('Failed to load the decision history.', 'snackbar-danger');
    }
  }

  private historyUrl(): string | null {
    const tab = this.activeTab();
    if (tab === 'auditedData' || tab === 'unauditedData') {
      // Both sections carry the same anchor id; the active one first, as the other's load may have failed.
      const contents = this.contents();
      const [active, other] =
        tab === 'auditedData' ? [contents?.audited, contents?.unaudited] : [contents?.unaudited, contents?.audited];
      const id = active?.data?.annualAccountId ?? other?.data?.annualAccountId;
      return id ? `${API}annual-account/${id}/logs?section=${tab}` : null;
    }
    const id = this.activeForm()?.id;
    if (!id) return null;
    return tab === 'PFMS' ? `${API}bank-account/${id}/logs` : tab === 'DUR' ? `${API}dur/${id}/logs` : null;
  }

  private setHistory(tab: TabKey, state: HistoryState): void {
    this.historyByTab.update((byTab) => ({ ...byTab, [tab]: state }));
  }

  // Actions

  startReturn(): void {
    this.remarkDraft.set('');
    this.pickedDocIds.set(new Set());
    this.returning.set(true);
  }

  cancelReturn(): void {
    this.returning.set(false);
    this.remarkDraft.set('');
    this.pickedDocIds.set(new Set());
  }

  togglePick(docId: string): void {
    this.pickedDocIds.update((set) => {
      const next = new Set(set);
      if (next.has(docId)) next.delete(docId);
      else next.add(docId);
      return next;
    });
  }

  async approve(): Promise<void> {
    const form = this.activeForm();
    if (!form) return;
    const confirmed = await firstValueFrom(
      this.confirmDialog.confirm(
        {
          title: `Approve ${form.label}?`,
          message:
            'The form moves to Approved by PMU and can go into a claim letter. The ULB and State see it as ' +
            '"Under Review by MoHUA".',
          confirmText: 'Yes, approve',
          cancelText: 'No, go back',
          confirmButtonColor: 'primary',
          icon: 'bi-check-circle-fill',
        },
        this.dialogConfig,
      ),
    );
    if (confirmed) await this.act('approve', `${form.label} approved.`);
  }

  async submitReturn(): Promise<void> {
    const form = this.activeForm();
    if (!form || !this.canSubmitReturn()) return;
    const docIds = this.needsDocPicks() ? [...this.pickedDocIds()] : undefined;
    const done = await this.act('return', `${form.label} returned to the ULB.`, {
      remark: this.remarkDraft().trim(),
      docIds,
    });
    if (done) this.cancelReturn();
  }

  async undo(): Promise<void> {
    const form = this.activeForm();
    if (!form) return;
    const returned = form.status === FORM_STATUS.RETURNED_BY_PMU;
    const confirmed = await firstValueFrom(
      this.confirmDialog.confirm(
        {
          title: returned ? 'Undo your return?' : 'Undo your approval?',
          message: returned
            ? 'The form goes back to Pending PMU Review, your remark is cleared and the documents you re-opened are ' +
              'approved again.'
            : 'The form goes back to Pending PMU Review and can no longer go into a claim letter until it is approved again.',
          confirmText: 'Yes, undo',
          cancelText: 'No, go back',
          confirmButtonColor: 'warn',
          icon: 'bi-arrow-counterclockwise',
        },
        this.dialogConfig,
      ),
    );
    if (confirmed) await this.act('undo', 'Decision undone.');
  }

  private async act(
    action: PmuUlbAction,
    successMessage: string,
    extra: { remark?: string; docIds?: string[] } = {},
  ): Promise<boolean> {
    const form = this.activeForm();
    const expectedStatus = this.expectedStatus();
    if (!form?.id || expectedStatus === null) return false;

    this.isActing.set(action);
    // Approve and return are also pinned on the State approval the page showed (undo isn't).
    const pin = action === 'undo' ? {} : { expectedStateDecidedAt: form.stateDecision?.decidedAt ?? null };
    try {
      await firstValueFrom(this.ulbForms.act(action, form.formId, form.id, { expectedStatus, ...pin, ...extra }));
      this.utilityService.triggerSnackbar(successMessage);
      this.load();
      return true;
    } catch (err) {
      const message = extractFormLevelErrorMessage(err, 'Something went wrong. Please try again.');
      this.utilityService.triggerSnackbar(message, 'snackbar-danger', { persistent: isLongSnackbarMessage(message) });
      // Someone else moved the form: show what it is now.
      if (err instanceof HttpErrorResponse && err.status === 409) this.load();
      return false;
    } finally {
      this.isActing.set(null);
    }
  }

  goBack(): void {
    const params = this.route.snapshot.queryParamMap;
    const formId = this.activeForm()?.formId ?? params.get('form');
    this.router.navigate(['..'], {
      relativeTo: this.route,
      queryParams: {
        form: formId,
        state: params.get('state'),
        status: params.get('status'),
        search: params.get('search'),
      },
    });
  }

  private initialTab(): TabKey {
    const formId = Number(this.route.snapshot.queryParamMap.get('form'));
    return TABS.find((t) => t.formId === formId)?.key ?? 'auditedData';
  }
}
