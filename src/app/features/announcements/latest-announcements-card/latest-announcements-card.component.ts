import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { RouterLink } from '@angular/router';

import { AnnouncementFormDialogComponent } from '../announcement-form-dialog/announcement-form-dialog.component';
import { IST, LatestAnnouncements } from '../announcements.models';
import { AnnouncementsService } from '../announcements.service';

/** Home page card: the 5 newest active announcements for the user. A failure here never affects the page. */
@Component({
  selector: 'app-latest-announcements-card',
  imports: [DatePipe, RouterLink],
  templateUrl: './latest-announcements-card.component.html',
  styleUrl: './latest-announcements-card.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LatestAnnouncementsCardComponent implements OnInit {
  private readonly service = inject(AnnouncementsService);
  private readonly dialog = inject(MatDialog);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly ist = IST;
  protected readonly latest = signal<LatestAnnouncements | null>(null);
  protected readonly failed = signal(false);

  ngOnInit(): void {
    this.load();
  }

  protected load(): void {
    this.failed.set(false);
    this.service
      .getLatest()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (latest) => this.latest.set(latest),
        error: () => {
          this.latest.set(null);
          this.failed.set(true);
        },
      });
  }

  protected openForm(): void {
    AnnouncementFormDialogComponent.open(this.dialog).subscribe((published) => {
      if (published) this.load();
    });
  }
}
