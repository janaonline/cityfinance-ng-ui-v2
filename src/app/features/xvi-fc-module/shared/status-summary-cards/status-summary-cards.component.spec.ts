import { ComponentFixture, TestBed } from '@angular/core/testing';
import { StatusSummaryCardsComponent } from './status-summary-cards.component';
import { StatusSummaryCard } from './status-summary-cards.models';

const CARDS: StatusSummaryCard[] = [
  { key: 'underReview', label: 'Under Review', value: 26, subText: 'MoHUA 12 · PMU 14', accent: 'warning' },
  { key: 'returned', label: 'Returned', value: 3, subText: 'MoHUA 1 · PMU 2', accent: 'danger' },
];

describe('StatusSummaryCardsComponent', () => {
  let fixture: ComponentFixture<StatusSummaryCardsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [StatusSummaryCardsComponent] }).compileComponents();
    fixture = TestBed.createComponent(StatusSummaryCardsComponent);
    fixture.componentRef.setInput('cards', CARDS);
    fixture.detectChanges();
  });

  it('keeps the number and its sub-text on one line, with the full text on hover', () => {
    const card: HTMLElement = fixture.nativeElement.querySelector('.summary-card');
    const body = card.querySelector('.summary-card__body') as HTMLElement;
    const sub = body.querySelector('.summary-card__sub') as HTMLElement;

    expect(body.querySelector('.summary-card__value')?.textContent?.trim()).toBe('26');
    expect(sub.getAttribute('title')).toBe('MoHUA 12 · PMU 14');
    expect(card.querySelector('.summary-card__label')?.getAttribute('title')).toBe('Under Review');
    expect(getComputedStyle(body).flexWrap).toBe('nowrap');
    expect(getComputedStyle(sub).whiteSpace).toBe('nowrap');
  });

  it('shows the sub-text at 0.75rem on a normal card and only shrinks it a little on a narrow one', () => {
    const host: HTMLElement = fixture.nativeElement;
    const sub = (): string => getComputedStyle(host.querySelector('.summary-card__sub') as HTMLElement).fontSize;

    host.style.width = '420px';
    expect(sub()).toBe('12px');
    host.style.width = '120px'; // narrower than the grid's 150px minimum card
    expect(sub()).toBe('11.2px');
  });

  it('gives every card the same height whatever its counts', () => {
    const heights = Array.from<HTMLElement>(fixture.nativeElement.querySelectorAll('.summary-card')).map(
      (c) => c.getBoundingClientRect().height,
    );
    expect(new Set(heights).size).toBe(1);
  });
});
