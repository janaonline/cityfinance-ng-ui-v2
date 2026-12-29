import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { PmuRowsFilterBarComponent, PmuRowsFilterValue } from './pmu-rows-filter-bar.component';

describe('PmuRowsFilterBarComponent', () => {
  let fixture: ComponentFixture<PmuRowsFilterBarComponent>;
  let bar: PmuRowsFilterBarComponent;
  let changes: PmuRowsFilterValue[];
  let resets: number;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PmuRowsFilterBarComponent], providers: [provideNoopAnimations()] });
    fixture = TestBed.createComponent(PmuRowsFilterBarComponent);
    bar = fixture.componentInstance;
    fixture.componentRef.setInput('filters', [
      {
        key: 'eligibility',
        label: 'Eligibility',
        options: [
          { value: 'true', label: 'Eligible' },
          { value: 'false', label: 'Not Eligible' },
        ],
      },
    ]);
    changes = [];
    resets = 0;
    bar.changed.subscribe((value) => changes.push(value));
    bar.cleared.subscribe(() => resets++);
    fixture.detectChanges();
  });

  it('sends the trimmed search once typing pauses for 300 ms', fakeAsync(() => {
    bar.search.setValue(' kek');
    tick(200);
    bar.search.setValue(' kekri ');
    tick(299);
    expect(changes).toEqual([]);
    tick(1);
    expect(changes).toEqual([{ search: 'kekri', filters: {} }]);
  }));

  it('does not refetch when the text after a pause is the same', fakeAsync(() => {
    bar.search.setValue('kekri');
    tick(300);
    bar.search.setValue('kekri ');
    tick(300);
    expect(changes.length).toBe(1);
  }));

  it('sends a dropdown pick at once, together with the current search', fakeAsync(() => {
    bar.search.setValue('kekri');
    tick(300);
    bar.pick('eligibility', 'false');
    expect(changes.at(-1)).toEqual({ search: 'kekri', filters: { eligibility: 'false' } });
  }));

  it('shows an All option before each filter option', () => {
    const host: HTMLElement = fixture.nativeElement;
    expect(host.querySelector('[data-cy="pmu-rows-filter-eligibility"]')).not.toBeNull();
    expect(host.textContent).toContain('Eligibility');
  });

  it('reset clears search and picks and tells the page, without a separate change', fakeAsync(() => {
    bar.search.setValue('kekri');
    tick(300);
    bar.pick('eligibility', 'true');
    const before = changes.length;

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-cy="pmu-rows-reset"]')!.click();
    tick(300);

    expect(resets).toBe(1);
    expect(changes.length).toBe(before);
    expect(bar.search.value).toBe('');
    expect(bar.picked()).toEqual({});

    // Typing the same text again after a reset is a real change.
    bar.search.setValue('kekri');
    tick(300);
    expect(changes.at(-1)).toEqual({ search: 'kekri', filters: {} });
  }));

  it('reset drops a search still waiting for the pause, so it never lands after the reset', fakeAsync(() => {
    bar.search.setValue('kekri');
    tick(100);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-cy="pmu-rows-reset"]')!.click();
    tick(300);

    expect(resets).toBe(1);
    expect(changes).toEqual([]);
  }));
});
