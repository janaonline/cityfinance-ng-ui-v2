import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../../environments/environment';
import { AdminCategoriesComponent } from './admin-categories.component';

const url = `${environment.api.url2}forum/categories`;

describe('AdminCategoriesComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [AdminCategoriesComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(AdminCategoriesComponent);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const submit = () => el.querySelector<HTMLButtonElement>('button[type=submit]')!;
    return { fixture, el, submit };
  }

  it('cannot save while the list is still loading', () => {
    const { fixture, submit } = render();
    expect(submit().disabled).toBe(true);
    http.expectOne(url).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(submit().disabled).toBe(false); // enabled again, even for an empty list
  });

  it('shows a load error with Retry instead of "No categories yet"', () => {
    const { fixture, el } = render();
    http.expectOne(url).flush({ message: 'down' }, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(el.textContent).not.toContain('No categories yet');
    const retry = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Retry'),
    )!;
    retry.click();
    http.expectOne(url).flush({ success: true, data: [] });
    fixture.detectChanges();
    expect(el.textContent).toContain('No categories yet');
  });
});
