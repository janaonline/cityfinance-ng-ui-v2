import { DatePipe } from '@angular/common';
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
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatPaginatorModule } from '@angular/material/paginator';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

import { AuthPermissionService } from '../../../core/auth/auth-permission.service';
import { provideMaterialThemeScope } from '../../../core/theming/material-theme.providers';
import { themedDialogConfig } from '../../../shared/components/confirm-dialog/confirm-dialog.component';
import { ConfirmDialogService } from '../../../shared/components/confirm-dialog/confirm-dialog.service';
import { AnnouncementFormDialogComponent } from '../announcement-form-dialog/announcement-form-dialog.component';
import { MohuaPageLoaderComponent } from '../../xvi-fc-module/mohua-module/page-loader/page-loader.component';
import {
  ANNOUNCEMENT_ROLE_LABELS,
  ANNOUNCEMENT_THEME,
  AnnouncementPage,
  AnnouncementQuery,
  AnnouncementRole,
  AnnouncementRow,
  AnnouncementStatus,
  IST,
} from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';

const FIRST_PAGE: AnnouncementQuery = { page: 1, audience: '', status: 'ACTIVE' };

/** /announcements — every announcement the user can see. `?open=<id>` opens one (from the home page card). */
@Component({
  selector: 'app-announcements-page',
  imports: [
    DatePipe,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatPaginatorModule,
    MatSelectModule,
    MohuaPageLoaderComponent,
  ],
  providers: [...provideMaterialThemeScope(ANNOUNCEMENT_THEME)],
  host: { class: ANNOUNCEMENT_THEME },
  templateUrl: './announcements-page.component.html',
  styleUrl: './announcements-page.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AnnouncementsPageComponent implements OnInit {
  private readonly service = inject(AnnouncementsService);
  private readonly permissions = inject(AuthPermissionService);
  private readonly confirmDialog = inject(ConfirmDialogService);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);
  private readonly destroyRef = inject(DestroyRef);
  /** Must be resolved here, in the injection context — see themedDialogConfig's own doc. */
  private readonly dialogConfig = themedDialogConfig();
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Id from the link; the first load that succeeds opens it. */
  private openOnLoad = inject(ActivatedRoute).snapshot.queryParamMap.get('open');
  private readonly reload$ = new Subject<void>();

  protected readonly ist = IST;
  protected readonly query = signal<AnnouncementQuery>(FIRST_PAGE);
  protected readonly data = signal<AnnouncementPage | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly withdrawing = signal<string | null>(null);
  /** The announcement named in the link is not among those the user can see. */
  protected readonly linkUnavailable = signal(false);

  protected readonly statusLabels: Record<AnnouncementStatus, string> = {
    ACTIVE: 'Active',
    EXPIRED: 'Expired',
    ARCHIVED: 'Archived',
    WITHDRAWN: 'Withdrawn',
  };
  protected readonly statusOptions: [AnnouncementQuery['status'], string][] = [
    ['ACTIVE', 'Active'],
    ['EXPIRED', 'Expired'],
    ['ARCHIVED', 'Archived'],
    ['WITHDRAWN', 'Withdrawn'],
    ['ALL', 'All statuses'],
  ];

  protected readonly audienceOptions = computed<[AnnouncementQuery['audience'], string][]>(() => {
    const all: [AnnouncementQuery['audience'], string][] = [
      ['', 'All announcements'],
      ['EVERYONE', 'Everyone'],
    ];
    if (this.permissions.isMohuaUser()) {
      return [...all, ['ROLES', 'Selected roles'], ['STATES', 'Selected States']];
    }
    const user = this.permissions.user();
    const role = ANNOUNCEMENT_ROLE_LABELS[user?.role as unknown as AnnouncementRole];
    if (role) all.push(['ROLES', `For ${role}`]);
    // `stateName` is in the user payload but not yet in this model on main.
    if (user?.state) all.push(['STATES', `For ${(user as { stateName?: string | null }).stateName || 'your State'}`]);
    return all;
  });

  ngOnInit(): void {
    this.reload$
      .pipe(
        startWith(undefined),
        // Only the newest request may fill the page.
        switchMap(() => {
          this.loading.set(true);
          this.failed.set(false);
          return this.service.getPage(this.query(), this.openOnLoad).pipe(
            map((page) => page as AnnouncementPage | null),
            catchError(() => of(null)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((page) => {
        this.loading.set(false);
        this.failed.set(!page);
        // The last item of a page can go (withdrawn or expired): step back instead of showing an empty page.
        if (page && !page.items.length && page.page > 1 && page.totalPages > 0) {
          this.goTo(page.totalPages);
          return;
        }
        this.data.set(page);
        if (page) this.openRequested(page);
      });
  }

  protected retry(): void {
    this.reload$.next();
  }

  protected setAudience(value: AnnouncementQuery['audience']): void {
    this.load({ audience: value, page: 1 });
  }

  protected setStatus(value: AnnouncementQuery['status']): void {
    this.load({ status: value, page: 1 });
  }

  protected goTo(page: number): void {
    this.load({ page });
  }

  protected toggle(id: string): void {
    this.expanded.update((set) => {
      const next = new Set(set);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }

  protected audienceTags(row: AnnouncementRow): string[] {
    if (row.audience === 'EVERYONE') return ['Everyone'];
    return row.audience === 'ROLES'
      ? row.roles.map((r) => ANNOUNCEMENT_ROLE_LABELS[r] ?? r)
      : row.states.map((s) => s.name);
  }

  /** For the table cell; the full list is in the opened row. */
  protected audienceSummary(row: AnnouncementRow): string {
    const tags = this.audienceTags(row);
    return tags.length > 3 ? `${tags.length} States` : tags.join(', ');
  }

  protected totalViews(row: AnnouncementRow): number {
    return (row.viewsByState ?? []).reduce((sum, v) => sum + v.count, 0);
  }

  protected openForm(): void {
    AnnouncementFormDialogComponent.open(this.dialog).subscribe((published) => {
      if (published) this.load(FIRST_PAGE);
    });
  }

  protected withdraw(row: AnnouncementRow): void {
    this.confirmDialog
      .confirm(
        {
          title: 'Withdraw this announcement?',
          message: `"${row.title}" will stop showing to users at once. This cannot be undone.`,
          confirmText: 'Yes, withdraw',
          cancelText: 'Cancel',
          confirmButtonColor: 'warn',
        },
        this.dialogConfig,
      )
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.withdrawing.set(row.id);
        this.service.withdraw(row.id).subscribe({
          next: () => {
            this.withdrawing.set(null);
            this.snackBar.open('Announcement withdrawn.', '', { duration: 6000 });
            this.reload$.next();
          },
          error: (err: HttpErrorResponse) => {
            this.withdrawing.set(null);
            const message =
              err.status === 403
                ? 'Your account cannot withdraw announcements.'
                : 'The announcement was not withdrawn. Please try again.';
            this.snackBar.open(message, '', { duration: 8000, panelClass: ['snack-error'] });
          },
        });
      });
  }

  private load(change: Partial<AnnouncementQuery>): void {
    this.linkUnavailable.set(false);
    this.query.update((query) => ({ ...query, ...change }));
    this.reload$.next();
  }

  private openRequested(page: AnnouncementPage): void {
    const id = this.openOnLoad;
    this.openOnLoad = null;
    if (!id) return;
    if (!page.items.some((item) => item.id === id)) {
      this.linkUnavailable.set(true);
      return;
    }
    // The API answered with the page that holds it, which may not be page 1.
    this.query.update((query) => ({ ...query, page: page.page }));
    this.expanded.set(new Set([id]));
    setTimeout(() => {
      const button = this.host.nativeElement.querySelector<HTMLElement>(`#ann-row-${id}`);
      button?.scrollIntoView({ block: 'center' });
      button?.focus({ preventScroll: true });
    });
  }
}
