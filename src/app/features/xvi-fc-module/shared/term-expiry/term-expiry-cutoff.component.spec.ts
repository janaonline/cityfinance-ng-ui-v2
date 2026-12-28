import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TermExpiryCutoffComponent } from './term-expiry-cutoff.component';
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

  it('emits a window, and shows a date box for a picked day', () => {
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
    expect(picked).toEqual(['2027-01-22', '2027-03-31']);
    expect(el.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain('1 ULB has a term');

    render('2027-03-31', 0);
    expect(el.querySelector('[data-cy="term-expiry-date"]')).not.toBeNull();
    expect(el.querySelector('[data-cy="term-expiry-line"]')?.textContent).toContain(
      'No row has a term ending before 31 Mar 2027.',
    );
    expect(el.querySelector('[data-cy="term-expiry-only"]')).toBeNull();
  });

  it('toggles "only these"', () => {
    render('2026-12-29', 3);
    const toggles: boolean[] = [];
    fixture.componentInstance.flaggedOnlyChange.subscribe((v) => toggles.push(v));
    (el.querySelector('[data-cy="term-expiry-only"]') as HTMLButtonElement).click();
    expect(toggles).toEqual([true]);
  });
});
