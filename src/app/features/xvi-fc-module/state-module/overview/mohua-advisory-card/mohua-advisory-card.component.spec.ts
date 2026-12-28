import { ComponentFixture, TestBed } from '@angular/core/testing';

import { MohuaAdvisoryCardComponent } from './mohua-advisory-card.component';

describe('MohuaAdvisoryCardComponent', () => {
  let fixture: ComponentFixture<MohuaAdvisoryCardComponent>;
  let host: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [MohuaAdvisoryCardComponent] }).compileComponents();

    fixture = TestBed.createComponent(MohuaAdvisoryCardComponent);
    fixture.detectChanges();
    host = fixture.nativeElement;
  });

  it('opens the advisory PDF in a new tab, relative to the base href', () => {
    const link = host.querySelector<HTMLAnchorElement>('a[mat-flat-button]');

    expect(link?.getAttribute('href')).toBe('assets/files/XVIFC/mohua-advisory-2026-12-18.pdf');
    expect(link?.target).toBe('_blank');
    expect(link?.rel).toBe('noopener noreferrer');
    expect(link?.textContent).toContain('Read advisory');
  });

  it('shows the title, New tag, date and reference number of the letter', () => {
    expect(host.querySelector('h3')?.textContent).toContain('MoHUA advisory to all State Governments');
    expect(host.querySelector('.badge')?.textContent).toBe('New');
    expect(host.textContent).toContain('18 December 2026');
    expect(host.textContent).toContain('No. N-11012/15/2026-FC/9222699');
  });
});
