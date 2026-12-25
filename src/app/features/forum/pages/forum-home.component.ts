import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { forkJoin, map, switchMap } from 'rxjs';
import { CategoryNavComponent } from '../components/category-nav.component';
import { ThreadListComponent } from '../components/thread-list.component';
import { toLoadable } from '../forum-loadable';
import { ForumCategory, ForumThread } from '../forum.models';
import { ForumService } from '../forum.service';

interface HomeData {
  query: string;
  categories: ForumCategory[];
  threads: ForumThread[];
}

@Component({
  selector: 'app-forum-home',
  standalone: true,
  imports: [RouterLink, CategoryNavComponent, ThreadListComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="hero">
      <div>
        <h1>Discussion forum</h1>
        <p>
          A collaborative space for ULBs, State DMAs, and MoHUA to ask questions, share resources,
          and exchange notes on grant compliance and municipal finance.
        </p>
      </div>
      <a
        class="btn btn-cfPrimary fw-bold d-inline-flex align-items-center gap-2"
        routerLink="/forum/threads/new"
        ><i class="bi bi-plus-lg" aria-hidden="true"></i>Start a discussion</a
      >
    </section>

    <aside class="guidelines">
      <h2>Community guidelines</h2>
      <ol>
        <li>Keep posts relevant to urban finance, grant compliance, or municipal governance.</li>
        <li>Treat colleagues across roles and states with professional courtesy.</li>
        <li>
          Do not share unpublished government orders, internal references, or personal details.
        </li>
      </ol>
    </aside>

    @if (vm(); as v) {
      @switch (v.status) {
        @case ('loading') {
          <div class="loading" role="status">
            <span></span>
            <p>Loading discussions…</p>
          </div>
        }
        @case ('error') {
          <div class="empty-state error-state">
            <h2>Could not load discussions</h2>
            <p>{{ v.message }}</p>
          </div>
        }
        @case ('ready') {
          <div class="board-layout">
            <section class="board-feed">
              <div class="feed-toolbar">
                <app-forum-category-nav [categories]="v.data.categories" />
              </div>
              @if (v.data.query) {
                <div class="search-summary">
                  <span
                    >{{ v.data.threads.length }}
                    {{ v.data.threads.length === 1 ? 'result' : 'results' }} for
                    <strong>{{ v.data.query }}</strong></span
                  >
                  <a routerLink="/forum">Clear search</a>
                </div>
              }
              <app-forum-thread-list [threads]="v.data.threads" />
            </section>
          </div>
        }
      }
    }
  `,
})
export class ForumHomeComponent {
  private readonly forum = inject(ForumService);
  private readonly route = inject(ActivatedRoute);

  protected readonly vm = toSignal(
    this.route.queryParamMap.pipe(
      map((params) => params.get('q')?.trim() ?? ''),
      switchMap((query) =>
        toLoadable(
          forkJoin({
            categories: this.forum.getCategories(),
            threads: this.forum.getThreads(undefined, query),
          }).pipe(map(({ categories, threads }): HomeData => ({ query, categories, threads }))),
        ),
      ),
    ),
  );
}
