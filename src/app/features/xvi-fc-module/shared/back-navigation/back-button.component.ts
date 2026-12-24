import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Params, Router, RouterLink, UrlTree } from '@angular/router';
import { Observable, finalize, take } from 'rxjs';
import { BackNavigationService } from './back-navigation.service';

/**
 * "Back to ...": returns to the page the user came from, as they left it. When there is no such page (opened from a
 * link, or refreshed) it links to `parentLink` instead.
 */
@Component({
  selector: 'app-back-button',
  imports: [RouterLink],
  templateUrl: './back-button.component.html',
  styleUrl: './back-button.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackButtonComponent {
  private readonly backNavigation = inject(BackNavigationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);
  /** `canLeave` has not answered yet (it may wait for a save), so another click must not ask again. */
  private asking = false;

  readonly parentLink = input.required<readonly unknown[] | UrlTree>();
  readonly parentName = input.required<string>();
  /** What a `parentLink` with no leading slash starts from. */
  readonly relativeTo = input<ActivatedRoute | null>();
  readonly parentQuery = input<Params>();
  /** For a page with a leave guard: asked before going back in history, since refusing after that breaks the history. */
  readonly canLeave = input<() => Observable<boolean>>();

  readonly cameFrom = this.backNavigation.cameFrom;
  readonly parentUrl = computed(() => {
    const link = this.parentLink();
    return link instanceof UrlTree
      ? link
      : this.router.createUrlTree([...link], { relativeTo: this.relativeTo(), queryParams: this.parentQuery() });
  });

  goBack(): void {
    const canLeave = this.canLeave();
    if (!canLeave) {
      this.backNavigation.goBack();
      return;
    }
    if (this.asking) return;
    this.asking = true;
    canLeave()
      .pipe(
        take(1),
        finalize(() => (this.asking = false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((leave) => {
        if (leave) this.backNavigation.goBack();
      });
  }
}
