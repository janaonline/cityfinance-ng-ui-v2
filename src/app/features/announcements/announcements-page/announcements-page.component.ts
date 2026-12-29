import { DatePipe } from '@angular/common';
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
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subject, catchError, map, of, startWith, switchMap } from 'rxjs';

import { AuthPermissionService } from '../../../core/auth/auth-permission.service';
import { ConfirmDialogService } from '../../../shared/components/confirm-dialog/confirm-dialog.service';
import { AnnouncementFormDialogComponent } from '../announcement-form-dialog/announcement-form-dialog.component';
import {
  ANNOUNCEMENT_ROLE_LABELS,
  AnnouncementAudience,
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
  imports: [DatePipe, RouterLink],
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
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Opened once, after the first load. */
  private openOnLoad = inject(ActivatedRoute).snapshot.queryParamMap.get('open');
  private readonly reload$ = new Subject<void>();

  protected readonly ist = IST;
  protected readonly query = signal<AnnouncementQuery>(FIRST_PAGE);
  protected readonly data = signal<AnnouncementPage | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  protected readonly expanded = signal<ReadonlySet<string>>(new Set());
  protected readonly withdrawing = signal<string | null>(null);

  protected readonly statusOptions: [AnnouncementQuery['status'], string][] = [
    ['ACTIVE', 'Active'],
    ['EXPIRED', 'Expired'],
    ['ARCHIVED', 'Archived'],
    ['WITHDRAWN', 'Withdrawn'],
    ['ALL', 'All'],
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
          return this.service.getPage(this.query()).pipe(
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

  protected setAudience(value: string): void {
    this.load({ audience: value as AnnouncementAudience | '', page: 1 });
  }

  protected setStatus(value: string): void {
    this.load({ status: value as AnnouncementStatus | 'ALL', page: 1 });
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
      .confirm({
        title: 'Withdraw this announcement?',
        message: `"${row.title}" will stop showing to users at once. This cannot be undone.`,
        confirmText: 'Yes, withdraw',
        cancelText: 'Cancel',
      })
      .subscribe((confirmed) => {
        if (!confirmed) return;
        this.withdrawing.set(row.id);
        this.service.withdraw(row.id).subscribe({
          next: () => {
            this.withdrawing.set(null);
            this.snackBar.open('Announcement withdrawn.', '', { duration: 6000 });
            this.reload$.next();
          },
          error: () => {
            this.withdrawing.set(null);
            this.snackBar.open('The announcement was not withdrawn. Please try again.', '', {
              duration: 8000,
              panelClass: ['snack-error'],
            });
          },
        });
      });
  }

  private load(change: Partial<AnnouncementQuery>): void {
    this.query.update((query) => ({ ...query, ...change }));
    this.reload$.next();
  }

  private openRequested(page: AnnouncementPage): void {
    const id = this.openOnLoad;
    this.openOnLoad = null;
    if (!id || !page.items.some((item) => item.id === id)) return;
    this.expanded.set(new Set([id]));
    setTimeout(() => {
      const button = this.host.nativeElement.querySelector<HTMLElement>(`#ann-row-${id}`);
      button?.scrollIntoView({ block: 'center' });
      button?.focus({ preventScroll: true });
    });
  }
}
