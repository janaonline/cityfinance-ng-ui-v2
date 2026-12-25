import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription, forkJoin, map, of } from 'rxjs';
import { MaterialModule } from '../../../../../material.module';
import { UtilityService } from '../../../../../core/services/utility.service';
import { PreLoaderComponent } from '../../../../../shared/components/pre-loader/pre-loader.component';
import { FORM_STATUS } from '../../../common/constants/form-status.constants';
import { SlbReviewComponent } from '../../../state-module/ulb-submissions/slb-review/slb-review.component';
import { SlbFormData } from '../../../ulb-module/ulb-forms/slb/slb.models';
import { SlbService } from '../../../ulb-module/ulb-forms/slb/slb.service';
import { XvifcModuleService } from '../../../xvi-fc-module.service';
import {
  AdminFormActionDialogComponent,
  AdminFormActionDialogData,
} from '../admin-form-action-dialog/admin-form-action-dialog.component';
import { AdminFormActionView, AdminFormDetail, AdminFormHistoryEntry } from '../admin-form-actions.models';
import { AdminFormActionsService } from '../admin-form-actions.service';
import { adminStatusPillClass } from '../admin-status.util';

const SLB_FORM_ID = 32;
/** Every return a ULB can submit again from. */
const RESUBMIT_FROM: ReadonlySet<number> = new Set([
  FORM_STATUS.RETURNED_BY_STATE,
  FORM_STATUS.RETURNED_BY_MOHUA,
  FORM_STATUS.RETURNED_BY_PMU,
  FORM_STATUS.RETURNED_BY_SO,
]);

/** Timeline title per log row; a submit that leaves a returned form reads "Resubmitted". */
export function historyTitle(entry: AdminFormHistoryEntry): string {
  if (entry.action === 'SUBMITTED') {
    const by = entry.actorStage === 'ADMIN' ? 'Portal Admin' : 'ULB';
    const resubmit = entry.fromStatus !== null && RESUBMIT_FROM.has(entry.fromStatus);
    return resubmit ? `Resubmitted by ${by}` : `Submitted by ${by}`;
  }
  if (entry.actorStage === 'ADMIN')
    return entry.action === 'RETURNED'
      ? `Returned by Portal Admin${entry.batchId ? ' (bulk)' : ''}`
      : 'Portal Admin action';
  if (entry.actorStage === 'MOHUA')
    return entry.action === 'APPROVED' ? 'Approved on claim letter' : 'Returned on claim letter';
  if (entry.actorStage === 'PMU') {
    if (entry.action === 'APPROVED') return 'Approved by PMU';
    if (entry.action === 'RETURNED') return 'Returned by PMU';
    return 'PMU undid its decision';
  }
  return entry.action;
}

@Component({
  selector: 'app-admin-ulb-form-detail',
  imports: [MaterialModule, PreLoaderComponent, DatePipe, RouterLink, SlbReviewComponent],
  templateUrl: './admin-ulb-form-detail.component.html',
  styleUrl: './admin-ulb-form-detail.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminUlbFormDetailComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly dialog = inject(MatDialog);
  private readonly service = inject(AdminFormActionsService);
  private readonly slbService = inject(SlbService);
  private readonly moduleService = inject(XvifcModuleService);
  private readonly utilityService = inject(UtilityService);

  private readonly params = toSignal(
    this.route.paramMap.pipe(map((p) => ({ formId: Number(p.get('formId')), ulbId: p.get('ulbId') ?? '' }))),
    { initialValue: { formId: 0, ulbId: '' } },
  );

  readonly detail = signal<AdminFormDetail | null>(null);
  readonly slbData = signal<SlbFormData | null>(null);
  readonly isLoading = signal(true);
  readonly loadError = signal<string | null>(null);

  readonly pillClass = adminStatusPillClass;
  /** The load in flight; a newer one (route or year change) cancels it so its late answer can't land. */
  private loadSub?: Subscription;
  readonly isSlb = computed(() => this.params().formId === SLB_FORM_ID);
  readonly ulbName = computed(() => this.slbData()?.ulbName || 'ULB');
  readonly history = computed(() =>
    (this.detail()?.history ?? []).map((entry) => ({ ...entry, title: historyTitle(entry) })),
  );

  constructor() {
    effect(() => {
      const { formId, ulbId } = this.params();
      const yearId = this.moduleService.yearId();
      if (formId && ulbId && yearId) this.load(formId, ulbId, yearId);
    });
  }

  reload(): void {
    const { formId, ulbId } = this.params();
    const yearId = this.moduleService.yearId();
    if (formId && ulbId && yearId) this.load(formId, ulbId, yearId);
  }

  openAction(action: AdminFormActionView): void {
    const detail = this.detail();
    const yearId = this.moduleService.yearId();
    if (!detail || !yearId) return;

    const data: AdminFormActionDialogData = {
      formId: detail.formId,
      formName: detail.formName,
      yearId,
      ulbId: this.params().ulbId,
      ulbName: this.ulbName(),
      currentStatus: detail.currentStatus,
      currentStatusLabel: detail.currentStatusLabel,
      action,
    };
    this.dialog
      .open<AdminFormActionDialogComponent, AdminFormActionDialogData, boolean>(AdminFormActionDialogComponent, {
        data,
        width: '560px',
        maxWidth: '95vw',
      })
      .afterClosed()
      .subscribe((done) => {
        if (!done) return;
        // No "ULB notified": the email may be off for this action, or fail quietly on the server.
        this.utilityService.triggerSnackbar(`${action.label}: done.`, 'snackbar-success');
        this.reload();
      });
  }

  private load(formId: number, ulbId: string, yearId: string): void {
    this.loadSub?.unsubscribe();
    this.isLoading.set(true);
    this.loadError.set(null);
    this.loadSub = forkJoin({
      detail: this.service.getDetail(formId, yearId, ulbId),
      slb: formId === SLB_FORM_ID ? this.slbService.getSlbForm(ulbId, yearId) : of(null),
    }).subscribe({
      next: ({ detail, slb }) => {
        this.detail.set(detail);
        this.slbData.set(slb);
        this.isLoading.set(false);
      },
      error: (err: unknown) => {
        this.isLoading.set(false);
        this.loadError.set((err as { error?: { message?: string } })?.error?.message ?? 'Unable to load this form.');
      },
    });
  }
}
