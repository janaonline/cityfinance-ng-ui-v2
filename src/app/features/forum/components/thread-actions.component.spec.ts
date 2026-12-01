import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { environment } from '../../../../environments/environment';
import { ForumThread } from '../forum.models';
import { ThreadActionsComponent } from './thread-actions.component';

const base = `${environment.api.url2}forum/threads`;
const thread = {
  id: 't1',
  slug: 'old-slug',
  title: 'Old title',
  body: 'x'.repeat(30),
} as ForumThread;

describe('ThreadActionsComponent', () => {
  let http: HttpTestingController;
  let navigate: jasmine.Spy;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ThreadActionsComponent],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    spyOn(window, 'confirm').and.returnValue(true);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(ThreadActionsComponent);
    fixture.componentRef.setInput('thread', thread);
    fixture.componentRef.setInput('canDelete', true);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const button = (text: string) =>
      Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes(text))!;
    return { fixture, el, button };
  }

  it('does not redirect after the page was left while Remove post was in flight', () => {
    const { fixture, button } = render();
    button('Remove post').click();
    const request = http.expectOne(`${base}/t1`);
    fixture.destroy(); // the user navigates away first
    // The subscription ends with the component: the request is cancelled and nothing redirects.
    expect(request.cancelled).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('still redirects to the forum when the page stays open', () => {
    const { button } = render();
    button('Remove post').click();
    http.expectOne(`${base}/t1`).flush({ success: true, data: { deleted: true } });
    expect(navigate).toHaveBeenCalledWith(['/forum']);
  });

  it('locks the title, editor and edit toggle while a save is in flight', () => {
    const { fixture, el, button } = render();
    button('Edit post').click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    fixture.detectChanges();
    expect(el.querySelector<HTMLInputElement>('input[name=title]')!.disabled).toBe(true);
    expect(el.querySelector<HTMLTextAreaElement>('textarea')!.disabled).toBe(true);
    expect(button('Cancel edit').disabled).toBe(true);
    http.expectOne(`${base}/t1`).flush({ success: true, data: { ...thread } });
  });
});
