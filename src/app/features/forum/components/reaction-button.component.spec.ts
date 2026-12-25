import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { environment } from '../../../../environments/environment';
import { ReactionButtonComponent } from './reaction-button.component';

const url = `${environment.api.url2}forum/threads/t1/reactions`;

describe('ReactionButtonComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ReactionButtonComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  function render() {
    const fixture = TestBed.createComponent(ReactionButtonComponent);
    fixture.componentRef.setInput('target', 'thread-like');
    fixture.componentRef.setInput('targetId', 't1');
    fixture.componentRef.setInput('initialCount', 5);
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const count = () => el.querySelector('strong')?.textContent?.trim();
    return { fixture, el, count };
  }

  it('shows the click straight away, then the server count', () => {
    const { fixture, el, count } = render();
    el.querySelector('button')!.click();
    fixture.detectChanges();
    expect(count()).toBe('6');
    http.expectOne(url).flush({ success: true, data: { active: true, likeCount: 9 } });
    fixture.detectChanges();
    expect(count()).toBe('9');
  });

  it('after a failure, shows the refreshed count rather than undoing the click from it', () => {
    const { fixture, el, count } = render();
    el.querySelector('button')!.click();
    fixture.detectChanges();
    // A silent page refresh delivers a newer count while the request is still in flight.
    fixture.componentRef.setInput('initialCount', 7);
    fixture.detectChanges();
    http.expectOne(url).flush({ message: 'Oops' }, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(count()).toBe('7');
    expect(el.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');
  });

  describe('success without a server count', () => {
    it('adds the like to the refreshed count, not the click-time count', () => {
      const { fixture, el, count } = render();
      el.querySelector('button')!.click(); // 5 -> shows 6
      fixture.detectChanges();
      // A silent refresh: 7 likes, and it does not include this user's like yet.
      fixture.componentRef.setInput('initialCount', 7);
      fixture.componentRef.setInput('initialActive', false);
      fixture.detectChanges();
      http.expectOne(url).flush({ success: true, data: { active: true } });
      fixture.detectChanges();
      expect(count()).toBe('8');
      expect(el.querySelector('button')?.getAttribute('aria-pressed')).toBe('true');
    });

    it('a refresh that changes only the count also resets the like state (one snapshot)', () => {
      const { fixture, el, count } = render();
      el.querySelector('button')!.click(); // like
      fixture.detectChanges();
      http.expectOne(url).flush({ success: true, data: { active: true } }); // 6, liked
      fixture.detectChanges();
      el.querySelector('button')!.click(); // unlike, in flight
      fixture.detectChanges();
      // Refresh: count 7 and not liked (initialActive is still false, only the count input changes).
      fixture.componentRef.setInput('initialCount', 7);
      fixture.detectChanges();
      http.expectOne(url).flush({ success: true, data: { active: false } });
      fixture.detectChanges();
      // The refresh already excludes this user's like, so the unlike must not subtract again.
      expect(count()).toBe('7');
      expect(el.querySelector('button')?.getAttribute('aria-pressed')).toBe('false');
    });

    it('does not add the like twice when the refresh already includes it', () => {
      const { fixture, el, count } = render();
      el.querySelector('button')!.click();
      fixture.detectChanges();
      // The refresh already reflects this user's like (active, 7).
      fixture.componentRef.setInput('initialCount', 7);
      fixture.componentRef.setInput('initialActive', true);
      fixture.detectChanges();
      http.expectOne(url).flush({ success: true, data: { active: true } });
      fixture.detectChanges();
      expect(count()).toBe('7');
    });
  });
});
