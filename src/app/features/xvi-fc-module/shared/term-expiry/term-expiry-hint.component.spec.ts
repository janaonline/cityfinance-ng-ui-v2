import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TermExpiryHintComponent } from './term-expiry-hint.component';

describe('TermExpiryHintComponent', () => {
  let fixture: ComponentFixture<TermExpiryHintComponent>;
  let el: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [TermExpiryHintComponent] });
    fixture = TestBed.createComponent(TermExpiryHintComponent);
    el = fixture.nativeElement;
  });

  it('shows a soft chip for a term ending soon and a grey one once ended', () => {
    fixture.componentRef.setInput('expiry', { state: 'FLAGGED', expiresOn: '2026-12-26', daysLeft: 4 });
    fixture.detectChanges();
    const chip = el.querySelector('[data-cy="term-expiry-chip"]') as HTMLElement;
    expect(chip.textContent?.trim()).toBe('Ends in 4 days');
    expect(chip.classList).not.toContain('term-chip--ended');

    fixture.componentRef.setInput('expiry', { state: 'ENDED', expiresOn: '2026-12-20', daysLeft: -2 });
    fixture.detectChanges();
    expect(el.querySelector('[data-cy="term-expiry-chip"]')?.classList).toContain('term-chip--ended');
  });

  it('shows the full text beside a ULB name in label mode', () => {
    fixture.componentRef.setInput('mode', 'label');
    fixture.componentRef.setInput('expiry', { state: 'ENDED', expiresOn: '2026-12-20', daysLeft: -2 });
    fixture.detectChanges();
    const label = el.querySelector('[data-cy="term-expiry-label"]') as HTMLElement;
    expect(label.textContent?.trim()).toBe('Elected body term ended on 20 Dec 2026');
    expect(label.classList).toContain('term-chip--ended');
    expect(el.querySelector('[data-cy="term-expiry-chip"]')).toBeNull();
  });

  it('shows an icon with the text read out, and nothing for a term well ahead', () => {
    fixture.componentRef.setInput('mode', 'icon');
    fixture.componentRef.setInput('expiry', { state: 'FLAGGED', expiresOn: '2026-12-26', daysLeft: 4 });
    fixture.detectChanges();
    expect(el.querySelector('[data-cy="term-expiry-icon"]')?.getAttribute('aria-label')).toBe(
      'Elected body term ends in 4 days (26 Dec 2026)',
    );

    fixture.componentRef.setInput('expiry', { state: 'OK', expiresOn: '2031-11-22', daysLeft: 1796 });
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('');
  });
});
