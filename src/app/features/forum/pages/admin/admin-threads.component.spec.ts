import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../../../environments/environment';
import { ForumAdminComment, ForumThread } from '../../forum.models';
import { AdminThreadsComponent } from './admin-threads.component';

const base = `${environment.api.url2}forum/admin`;
const ok = <T>(data: T) => ({ success: true, data });

const thread = (id: string, replyCount: number): ForumThread =>
  ({
    id,
    title: `Thread ${id}`,
    slug: id,
    categorySlug: 'ulb-queries',
    user: { userId: 'u', name: 'A', role: 'ULB' },
    replyCount,
    isPublished: true,
    deletedAt: null,
    updatedAt: '2026-11-01T00:00:00Z',
  }) as ForumThread;

const comment = (
  id: string,
  threadId: string,
  parentId?: string,
  deletedAt: string | null = null,
): ForumAdminComment =>
  ({
    id,
    threadId,
    parentId,
    body: id,
    user: { userId: 'u', name: 'A', role: 'ULB' },
    deletedAt,
    deletedBy: null,
    updatedAt: '2026-11-01T00:00:00Z',
  }) as ForumAdminComment;

type Internals = {
  threads: () => ForumThread[];
  selectedId: { set: (id: string | null) => void };
  moderateComment: (r: { comment: ForumAdminComment; isDeleted: boolean }) => void;
  pendingCommentIds: () => ReadonlySet<string>;
};

describe('AdminThreadsComponent comment moderation', () => {
  let http: HttpTestingController;

  function setup(comments: ForumAdminComment[]) {
    TestBed.configureTestingModule({
      imports: [AdminThreadsComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AdminThreadsComponent);
    http.expectOne(`${base}/threads`).flush(ok([thread('A', 2), thread('B', 5)]));
    http.expectOne(`${base}/comments`).flush(ok(comments));
    fixture.detectChanges();
    return fixture.componentInstance as unknown as Internals;
  }

  afterEach(() => http.verify());

  it('applies the result to the comment’s own thread, even if another thread is selected', () => {
    const c = setup([comment('c1', 'A'), comment('c2', 'A', 'c1')]);
    c.selectedId.set('A');
    c.moderateComment({ comment: comment('c1', 'A'), isDeleted: true });
    c.selectedId.set('B'); // the admin moves on before the response
    http.expectOne(`${base}/comments/c1`).flush(ok({ updated: true }));
    const byId = new Map(c.threads().map((t) => [t.id, t.replyCount]));
    expect(byId.get('A')).toBe(0); // c1 + its reply c2 hidden
    expect(byId.get('B')).toBe(5);
  });

  it('counts only comments whose visibility actually changes, from the state at completion', () => {
    // c2 (a reply) and c1 (its parent) are both deleted; the reply's request finishes first.
    const c = setup([comment('c1', 'A'), comment('c2', 'A', 'c1')]);
    c.moderateComment({ comment: comment('c2', 'A', 'c1'), isDeleted: true });
    c.moderateComment({ comment: comment('c1', 'A'), isDeleted: true });
    http.expectOne(`${base}/comments/c2`).flush(ok({ updated: true }));
    http.expectOne(`${base}/comments/c1`).flush(ok({ updated: true }));
    expect(c.threads().find((t) => t.id === 'A')!.replyCount).toBe(0); // -2 total, not -3
  });

  it('restore brings back only the replies deleted in the same batch', () => {
    const batch = '2026-11-10T10:00:00.000Z';
    const c = setup([
      comment('c1', 'A', undefined, batch),
      comment('c2', 'A', 'c1', batch), // deleted together with c1
      comment('c3', 'A', 'c1', '2026-11-09T09:00:00.000Z'), // deleted on its own earlier
    ]);
    c.moderateComment({ comment: comment('c1', 'A', undefined, batch), isDeleted: false });
    http.expectOne(`${base}/comments/c1`).flush(ok({ updated: true }));
    expect(c.threads().find((t) => t.id === 'A')!.replyCount).toBe(4); // 2 + c1 + c2
  });

  it('ignores a second request for a comment that is still pending', () => {
    const c = setup([comment('c1', 'A')]);
    c.moderateComment({ comment: comment('c1', 'A'), isDeleted: true });
    c.moderateComment({ comment: comment('c1', 'A'), isDeleted: true });
    expect(c.pendingCommentIds().has('c1')).toBe(true);
    http.expectOne(`${base}/comments/c1`).flush(ok({ updated: true })); // only one request
    expect(c.pendingCommentIds().has('c1')).toBe(false);
  });
});
