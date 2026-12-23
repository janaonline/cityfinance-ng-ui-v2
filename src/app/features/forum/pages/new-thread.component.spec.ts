import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { NewThreadComponent } from './new-thread.component';

const base = `${environment.api.url2}forum`;

describe('NewThreadComponent title limit', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [NewThreadComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(NewThreadComponent);
    fixture.detectChanges();
    http.expectOne(`${base}/categories`).flush({ success: true, data: [] });
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const input = el.querySelector<HTMLInputElement>('input[name=title]')!;
    const type = (text: string) => {
      input.value = text;
      input.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };
    return { el, input, type };
  }

  it('keeps a long title whole (no maxlength) instead of cutting it', () => {
    const { input } = render();
    expect(input.hasAttribute('maxlength')).toBe(false);
  });

  it('over 140: shows "150 / 140" and the message, and blocks posting', () => {
    const { el, input, type } = render();
    type('x'.repeat(150));
    expect(input.value.length).toBe(150);
    expect(el.querySelector('.field-count')?.textContent?.trim()).toBe('150 / 140');
    expect(el.querySelector('.field-count')?.classList).toContain('over');
    expect(el.textContent).toContain('Titles can be up to 140 characters');
    expect(el.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(true);
  });

  it('counts the trimmed title, the value that is validated and saved', () => {
    const { el, type } = render();
    type(` ${'x'.repeat(140)} `); // 142 characters typed, 140 after trimming
    expect(el.querySelector('.field-count')?.textContent?.trim()).toBe('140 / 140');
    expect(el.querySelector('.field-count')?.classList).not.toContain('over');
    expect(el.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
  });

  it('at exactly 140 the title is accepted', () => {
    const { el, type } = render();
    type('x'.repeat(140));
    expect(el.querySelector('.field-count')?.classList).not.toContain('over');
    expect(el.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled).toBe(false);
  });
});
