import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { EMPTY, Subject, catchError, map, of, switchMap } from 'rxjs';
import { CommentFormComponent } from '../components/comment-form.component';
import { CommentListComponent } from '../components/comment-list.component';
import { ReactionButtonComponent } from '../components/reaction-button.component';
import { ReportButtonComponent } from '../components/report-button.component';
import { ThreadActionsComponent } from '../components/thread-actions.component';
import { formatDate } from '../forum-date';
import { toFormError } from '../forum-errors';
import { Loadable } from '../forum-loadable';
import { canComment, canDeleteThread, canEditThread } from '../forum-permissions';
import { formatRole } from '../forum-role';
import { injectForumViewer } from '../forum-viewer';
import { findCategoryContent } from '../forum.constants';
import { ForumCategory, ForumThreadDetail } from '../forum.models';
import { ForumService } from '../forum.service';
import { MarkdownComponent } from '../markdown/markdown.component';
import { ForumNotFoundComponent } from './forum-not-found.component';
import { ForumStatusComponent } from './forum-status.component';
import { HttpErrorResponse } from '@angular/common/http';

@Component({
  selector: 'app-forum-thread-detail',
  standalone: true,
  imports: [
    RouterLink,
    MarkdownComponent,
    ReactionButtonComponent,
    ThreadActionsComponent,
    ReportButtonComponent,
    CommentListComponent,
    CommentFormComponent,
    ForumStatusComponent,
    ForumNotFoundComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (state(); as s) {
      @switch (s.status) {
        @case ('loading') {
          <div class="loading" role="status">
            <span></span>
            <p>Loading discussion…</p>
          </div>
        }
        @case ('error') {
          @if (s.notFound) {
            <app-forum-not-found />
          } @else {
            <app-forum-status heading="Could not load this discussion" [message]="s.message" />
          }
        }
        @case ('ready') {
          @let thread = s.data.thread;
          <div class="thread-page">
            <nav class="breadcrumb-trail" aria-label="Breadcrumb">
              <ol>
                <li><a routerLink="/forum">Home</a></li>
                <li>
                  <a [routerLink]="['/forum/categories', thread.categorySlug]">{{
                    topicName(thread.categorySlug)
                  }}</a>
                </li>
              </ol>
            </nav>
            <h1 class="thread-page-title">{{ thread.title }}</h1>
            @if (refreshError()) {
              <p class="form-alert" role="alert">
                Could not refresh this discussion: {{ refreshError() }}
                <button class="text-action" type="button" (click)="reload()">Retry</button>
              </p>
            }
            <article class="thread-detail">
              <div class="author-line">
                <div class="avatar">{{ thread.user.name.charAt(0).toUpperCase() }}</div>
                <div>
                  <strong>{{ thread.user.name }}</strong>
                  <p class="meta">
                    <span class="role-badge">{{ role(thread.user.role) }}</span> · Posted
                    {{ date(thread.createdAt) }} · {{ thread.viewCount }} views
                  </p>
                </div>
              </div>
              <div class="prose"><app-forum-markdown [source]="thread.body" /></div>
              <div class="thread-reactions">
                <app-forum-reaction-button
                  target="thread-like"
                  [targetId]="thread.id"
                  [initialCount]="thread.likeCount"
                  [initialActive]="!!thread.liked"
                />
                <app-forum-reaction-button
                  target="thread-bookmark"
                  [targetId]="thread.id"
                  [initialCount]="thread.bookmarkCount"
                  [initialActive]="!!thread.bookmarked"
                />
                @if (mayComment() && !thread.reported) {
                  <app-forum-report-button target="thread" [targetId]="thread.id" />
                }
              </div>
              @if (mayEdit(thread)) {
                <app-forum-thread-actions
                  [thread]="thread"
                  [canDelete]="mayDelete(thread)"
                  (saved)="reload()"
                />
              }
            </article>
            <section class="replies">
              <div class="section-heading">
                <h2>{{ thread.replyCount }} {{ thread.replyCount === 1 ? 'reply' : 'replies' }}</h2>
              </div>
              <app-forum-comment-list
                [comments]="s.data.comments"
                [threadId]="thread.id"
                [viewer]="viewer()"
                (changed)="reload()"
              />
            </section>
            <section class="reply-form">
              <h2>Add your reply</h2>
              @if (mayComment()) {
                <app-forum-comment-form [threadId]="thread.id" (posted)="reload()" />
              } @else {
                <p class="auth-prompt">Sign in with an eligible account to reply.</p>
              }
            </section>
          </div>
        }
      }
    }
  `,
})
export class ThreadDetailComponent {
  private readonly forum = inject(ForumService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly viewer = injectForumViewer();
  protected readonly state = signal<Loadable<ForumThreadDetail>>({ status: 'loading' });
  /** Message for a failed background refresh; the last loaded thread stays on screen. */
  protected readonly refreshError = signal('');
  /** Category names for the breadcrumb (cached for the session; empty if they cannot load). */
  private readonly categories = toSignal(
    this.forum.getCategories().pipe(catchError(() => of([] as ForumCategory[]))),
    { initialValue: [] as ForumCategory[] },
  );

  private slug = '';
  /** Emits `true` for a silent reload (keeps the page visible) and `false` for a fresh load. */
  private readonly load$ = new Subject<boolean>();

  constructor() {
    this.load$
      .pipe(
        switchMap((silent) => {
          if (!silent) this.state.set({ status: 'loading' });
          return this.forum.getThread(this.slug).pipe(
            map((data): Loadable<ForumThreadDetail> => {
              this.refreshError.set('');
              return { status: 'ready', data };
            }),
            catchError((err: unknown) => {
              const notFound = err instanceof HttpErrorResponse && err.status === 404;
              const message = toFormError(
                err,
                'The thread could not load. Please try again.',
              ).message;
              // A failed background refresh keeps the page (and any reply being typed) on screen.
              // Only a first load, or a thread that is now gone, switches to the error page.
              if (silent && !notFound && this.state().status === 'ready') {
                this.refreshError.set(message);
                return EMPTY;
              }
              return of<Loadable<ForumThreadDetail>>({ status: 'error', message, notFound });
            }),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((next) => this.state.set(next));

    this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      this.slug = params.get('slug') ?? '';
      this.load$.next(false);
    });
  }

  /** The topic's name for the breadcrumb: built-in page copy, then the API's name, then the slug. */
  protected topicName(slug: string): string {
    return (
      findCategoryContent(slug)?.name ??
      this.categories().find((c) => c.slug === slug)?.name ??
      slug
    );
  }

  protected reload(): void {
    this.load$.next(true);
  }

  protected date(value: string): string {
    return formatDate(value);
  }

  protected role(value: string): string {
    return formatRole(value);
  }

  protected mayEdit(thread: { user: { userId: string } }): boolean {
    return canEditThread(this.viewer(), thread);
  }

  protected mayDelete(thread: { user: { userId: string } }): boolean {
    return canDeleteThread(this.viewer(), thread);
  }

  protected mayComment(): boolean {
    return canComment(this.viewer());
  }
}
