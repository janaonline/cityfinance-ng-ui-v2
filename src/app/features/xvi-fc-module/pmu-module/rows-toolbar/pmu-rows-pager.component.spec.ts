import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PmuRowsPagerComponent } from './pmu-rows-pager.component';

describe('PmuRowsPagerComponent', () => {
  let fixture: ComponentFixture<PmuRowsPagerComponent>;
  const host = (): HTMLElement => fixture.nativeElement;
  const button = (label: string) => host().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;

  const render = (page: number, total: number, shown: number, loading = false) => {
    fixture.componentRef.setInput('page', page);
    fixture.componentRef.setInput('limit', 25);
    fixture.componentRef.setInput('total', total);
    fixture.componentRef.setInput('shown', shown);
    fixture.componentRef.setInput('loading', loading);
    fixture.detectChanges();
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [PmuRowsPagerComponent] });
    fixture = TestBed.createComponent(PmuRowsPagerComponent);
  });

  it('shows which rows are on screen and the page count', () => {
    render(2, 60, 25);
    expect(host().textContent).toContain('Showing 26–50 of 60 rows');
    expect(host().textContent).toContain('2 / 3');
  });

  it('asks for the next or previous page, and stops at either end', () => {
    const pages: number[] = [];
    fixture.componentInstance.pageChange.subscribe((page) => pages.push(page));
    render(1, 60, 25);
    expect(button('Previous page').disabled).toBeTrue();
    button('Next page').click();
    expect(pages).toEqual([2]);

    render(3, 60, 10);
    expect(host().textContent).toContain('Showing 51–60 of 60 rows');
    expect(button('Next page').disabled).toBeTrue();
  });

  it('turns the buttons off while a page is loading', () => {
    render(2, 60, 25, true);
    expect(button('Previous page').disabled).toBeTrue();
    expect(button('Next page').disabled).toBeTrue();
  });

  it('shows nothing when no rows match', () => {
    render(1, 0, 0);
    expect(host().textContent?.trim()).toBe('');
  });
});
