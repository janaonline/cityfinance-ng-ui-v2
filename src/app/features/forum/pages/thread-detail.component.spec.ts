import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { environment } from '../../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { ForumThread } from '../forum.models';
import { ThreadDetailComponent } from './thread-detail.component';

const base = `${environment.api.url2}forum`;

const thread = (categorySlug: string): ForumThread =>
  ({
    id: 't1',
    title: 'A full thread title, with a comma, that is shown whole',
    slug: 'grant-query',
    body: 'body',
    categoryId: 'c1',
    categorySlug,
    user: { userId: 'u2', name: 'Kaithoon Municipality', role: 'ULB' },
    replyCount: 1,
    viewCount: 3,
    likeCount: 0,
    bookmarkCount: 0,
    isPublished: true,
    deletedAt: null,
    createdAt: '2026-11-01T10:00:00Z',
    updatedAt: '2026-11-01T10:00:00Z',
    lastActivityAt: '2026-11-01T10:00:00Z',
  }) as ForumThread;

describe('ThreadDetailComponent breadcrumb', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    const viewer = { _id: 'u1', role: 'ULB' };
    TestBed.configureTestingModule({
      imports: [ThreadDetailComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: { currentUser$: of(viewer), getCurrentUserSnapshot: () => viewer },
        },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ slug: 'grant-query' })) },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  function render(categorySlug: string, categories: { slug: string; name: string }[] = []) {
    const fixture = TestBed.createComponent(ThreadDetailComponent);
    fixture.detectChanges();
    http.expectOne(`${base}/categories`).flush({ success: true, data: categories });
    http
      .expectOne(`${base}/threads/grant-query`)
      .flush({ success: true, data: { thread: thread(categorySlug), comments: [] } });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    return Array.from(el.querySelectorAll<HTMLAnchorElement>('.breadcrumb-trail a'));
  }

  it('shows Home › <topic name> with links to the feed and the topic', () => {
    const [home, topic] = render('ulb-queries');
    expect(home.textContent?.trim()).toBe('Home');
    expect(home.getAttribute('href')).toBe('/forum');
    expect(topic.textContent?.trim()).toBe('ULB Queries');
    expect(topic.getAttribute('href')).toBe('/forum/categories/ulb-queries');
  });

  it('uses the API name for a category without built-in page copy', () => {
    const [, topic] = render('water-supply', [{ slug: 'water-supply', name: 'Water Supply' }]);
    expect(topic.textContent?.trim()).toBe('Water Supply');
  });
});
