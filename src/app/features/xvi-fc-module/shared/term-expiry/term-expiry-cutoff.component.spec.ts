import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { TYPED_DAY_SETTLE_MS, TermExpiryCutoffComponent } from './term-expiry-cutoff.component';
import { TermExpiryView } from './term-expiry.models';

const view = (cutoff: string): TermExpiryView => ({
  today: '2026-12-22',
  cutoff,
  defaultCutoff: '2026-12-29',
  flagWithin: '1w',
  filterWindows: ['1w', '1m'],
  blocksEnded: true,
});

describe('TermExpiryCutoffComponent', () => {
  let fixture: ComponentFixture<TermExpiryCutoffComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TermExpiryCutoffComponent] });
    fixture = TestBed.createComponent(TermExpiryCutoffComponent);
    el = fixture.nativeElement;
  });

  function render(cutoff: string, count: number, noun = 'row'): void {
    fixture.componentRef.setInput('view', view(cutoff));
    fixture.componentRef.setInput('count', count);
    fixture.componentRef.setInput('noun', noun);
    fixture.detectChanges();
  }

  it('offers the windows and says how many rows the cutoff flags', () => {
    render('2026-12-29', 12);
    const options = Array.from(el.querySelectorAll('option')).map((o) => o.textContent?.trim());
    expect(options).toEqual(['1 week (29 Dec 2026)', '1 month (22 Jan 2027)', 'Pick a date…']);
    expect(el.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain(
      '12 rows have a term ending before 29 Dec 2026 (1 week from today).',
    );
    expect(el.querySelector('[data-cy="term-expiry-date"]')).toBeNull();
  });

  it('emits a window, and shows a date box for a picked day', fakeAsync(() => {
    render('2026-12-29', 1, 'ULB');
    const picked: string[] = [];
    fixture.componentInstance.cutoffChange.subscribe((d) => picked.push(d));
    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = '2027-01-22';
    select.dispatchEvent(new Event('change'));
    select.value = 'custom';
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(picked).toEqual(['2027-01-22']);
    const date = el.querySelector('[data-cy="term-expiry-date"]') as HTMLInputElement;
    expect(date).not.toBeNull();
    date.value = '2027-03-31';
    date.dispatchEvent(new Event('change'));
    tick(TYPED_DAY_SETTLE_MS);
    expect(picked).toEqual(['2027-01-22', '2027-03-31']);
    expect(el.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain('1 ULB has a term');

    render('2027-03-31', 0);
    expect(el.querySelector('[data-cy="term-expiry-date"]')).not.toBeNull();
    expect(el.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain(
      'No row has a term ending before 31 Mar 2027.',
    );
    expect(el.querySelector('[data-cy="term-expiry-only"]')).toBeNull();
  }));

  it('shows a later window as picked on the first render', () => {
    render('2027-01-22', 4);
    expect((el.querySelector('select') as HTMLSelectElement).value).toBe('2027-01-22');
  });

  it('shows "Pick a date" as picked on the first render for a day no window gives', () => {
    render('2027-03-31', 0);
    expect((el.querySelector('select') as HTMLSelectElement).value).toBe('custom');
  });

  describe('a typed day', () => {
    let picked: string[];
    let date: HTMLInputElement;
    const type = (value: string) => {
      date.value = value;
      date.dispatchEvent(new Event('change'));
    };

    beforeEach(() => {
      render('2027-03-31', 0);
      picked = [];
      fixture.componentInstance.cutoffChange.subscribe((d) => picked.push(d));
      date = el.querySelector('[data-cy="term-expiry-date"]') as HTMLInputElement;
    });

    it('waits for the year to be fully typed (Chrome sends 0002, 0020, 0202, 2028) and sends it once', fakeAsync(() => {
      for (const year of ['0002', '0020', '0202', '2028']) {
        type(`${year}-03-31`);
        tick(100);
        expect(date.value).toBe(`${year}-03-31`);
      }
      expect(picked).toEqual([]);
      tick(TYPED_DAY_SETTLE_MS);
      expect(picked).toEqual(['2028-03-31']);
    }));

    it('sends only the finished day when its first digit already makes a real day', fakeAsync(() => {
      type('2027-04-01');
      tick(200);
      type('2027-04-15');
      tick(TYPED_DAY_SETTLE_MS);
      expect(picked).toEqual(['2027-04-15']);
    }));

    it('sends a waiting day at once on blur, and on Enter', fakeAsync(() => {
      type('2027-05-10');
      date.dispatchEvent(new Event('blur'));
      expect(picked).toEqual(['2027-05-10']);
      tick(TYPED_DAY_SETTLE_MS);
      expect(picked).toEqual(['2027-05-10']);

      type('2027-06-10');
      date.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      expect(picked).toEqual(['2027-05-10', '2027-06-10']);
    }));

    it('ignores a day before today, and puts the box back to the cutoff in use on blur', fakeAsync(() => {
      type('2026-12-01');
      tick(TYPED_DAY_SETTLE_MS);
      expect(picked).toEqual([]);
      date.dispatchEvent(new Event('blur'));
      expect(date.value).toBe('2027-03-31');
    }));

    it('takes today itself, and a day picked from the calendar after the short wait', fakeAsync(() => {
      type('2026-12-22');
      tick(TYPED_DAY_SETTLE_MS - 1);
      expect(picked).toEqual([]);
      tick(1);
      expect(picked).toEqual(['2026-12-22']);
    }));
  });

  it('toggles "only these"', () => {
    render('2026-12-29', 3);
    const toggles: boolean[] = [];
    fixture.componentInstance.flaggedOnlyChange.subscribe((v) => toggles.push(v));
    (el.querySelector('[data-cy="term-expiry-only"]') as HTMLButtonElement).click();
    expect(toggles).toEqual([true]);
  });
});
