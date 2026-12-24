import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { AutoExemptionDetails, ExemptionRequestDetails } from '../claims-submission.models';
import { ExemptionRequestCardComponent } from './exemption-request-card.component';

const election: ExemptionRequestDetails = {
  ground: 'Election / ULB constitution status',
  details: 'Elections were held on 12 Aug 2026.\nThe council will sit in November.',
  document: { name: 'SEC-notification.pdf', url: 'https://signed/sec' },
};
const accounts: ExemptionRequestDetails = {
  ground: 'Audited Financial Statement',
  details: 'Audit due',
  document: null,
};

const newUlb: AutoExemptionDetails = {
  constitutedOn: '2025-12-13T00:00:00.000Z',
  gazetteNumber: '462',
  forms: ['Audited Financial Statements', 'DUR'],
  document: { name: 'Gaz. No. 462.pdf', url: 'https://signed/gazette' },
};

describe('ExemptionRequestCardComponent', () => {
  let fixture: ComponentFixture<ExemptionRequestCardComponent>;
  let overlay: HTMLElement;

  const create = (requests: ExemptionRequestDetails[], label?: string): HTMLButtonElement => {
    fixture = TestBed.createComponent(ExemptionRequestCardComponent);
    fixture.componentRef.setInput('ulbName', 'Pakyong');
    fixture.componentRef.setInput('requests', requests);
    fixture.componentRef.setInput('label', label);
    fixture.detectChanges();
    overlay = TestBed.inject(OverlayContainer).getContainerElement();
    return (fixture.nativeElement as HTMLElement).querySelector('button')!;
  };
  const createAuto = (autoExemption: Partial<AutoExemptionDetails> = {}, label?: string): HTMLButtonElement => {
    const trigger = create([], label);
    fixture.componentRef.setInput('autoExemption', { ...newUlb, ...autoExemption });
    fixture.detectChanges();
    return trigger;
  };
  const card = () => overlay.querySelector<HTMLElement>('[role="dialog"]');
  const open = (trigger: HTMLButtonElement) => {
    trigger.focus();
    trigger.click();
    fixture.detectChanges();
  };
  const cellTexts = () => Array.from(card()!.querySelectorAll('dd')).map((dd) => dd.textContent?.trim());

  afterEach(() => fixture.destroy());

  it('opens the ground, details and a document link in a new tab from the info icon', () => {
    const trigger = create([election]);
    expect(trigger.querySelector('.bi-info-circle')).not.toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe("View the State's exemption request for Pakyong");
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(card()).toBeNull();

    open(trigger);

    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    // The module's font and colours, which a card outside its element would not inherit.
    expect(card()!.closest('.xvifc-theme')).not.toBeNull();
    const title = document.getElementById(card()!.getAttribute('aria-labelledby')!);
    expect(title?.textContent?.trim()).toBe('Exemption request from the State');
    expect(cellTexts()).toEqual([election.ground, election.details, 'SEC-notification.pdf (opens in a new tab)']);
    const link = card()!.querySelector('a')!;
    expect(link.href).toBe('https://signed/sec');
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
  });

  it('uses the given text as the trigger, and says so to a screen reader', () => {
    const trigger = create([election], 'Exemption requested');

    expect(trigger.textContent?.trim()).toBe('Exemption requested');
    expect(trigger.querySelector('i')).toBeNull();
    expect(trigger.getAttribute('aria-label')).toBe(
      "Exemption requested: view the State's exemption request for Pakyong",
    );
  });

  it('lists every request, one after the other, and says when one has no document', () => {
    open(create([election, accounts]));

    expect(card()!.querySelector('h3')?.textContent?.trim()).toBe('Exemption requests from the State');
    expect(card()!.querySelectorAll('dl').length).toBe(2);
    expect(cellTexts().slice(3)).toEqual(['Audited Financial Statement', 'Audit due', 'No document attached']);
  });

  it("opens a new ULB's automatic exemption: the reason, the forms and the gazette, view only", () => {
    const trigger = createAuto();
    expect(trigger.getAttribute('aria-label')).toBe('View why Pakyong is automatically exempt');
    open(trigger);

    expect(card()!.querySelector('h3')?.textContent?.trim()).toBe('Auto exemption');
    expect(Array.from(card()!.querySelectorAll('dt')).map((dt) => dt.textContent)).toEqual([
      'Reason',
      'Exempt from',
      'Gazette no.',
      'Document',
    ]);
    expect(cellTexts()).toEqual([
      'New ULB, constituted on 13 Dec 2025',
      'Audited Financial Statements, DUR',
      '462',
      'Gaz. No. 462.pdf (opens in a new tab)',
    ]);
    const link = card()!.querySelector('a')!;
    expect([link.href, link.target]).toEqual(['https://signed/gazette', '_blank']);
    // Close is the only button: nothing here approves or removes the exemption.
    expect(Array.from(card()!.querySelectorAll('button')).map((b) => b.getAttribute('aria-label'))).toEqual(['Close']);
  });

  it('says what is missing from an automatic exemption, and uses the given text as its trigger', () => {
    const trigger = createAuto({ constitutedOn: null, gazetteNumber: null, document: null }, 'Auto Exempted');
    expect(trigger.textContent?.trim()).toBe('Auto Exempted');
    expect(trigger.getAttribute('aria-label')).toBe('Auto Exempted: view why Pakyong is automatically exempt');
    open(trigger);

    const [reason, , gazette, file] = cellTexts();
    expect([reason, gazette, file]).toEqual(['New ULB', 'Not recorded', 'No document attached']);
  });

  it('keeps keyboard focus inside a card with no document, and closes from its Close button', async () => {
    const trigger = create([accounts]);
    open(trigger);
    await fixture.whenStable();
    const close = card()!.querySelector<HTMLButtonElement>('button[aria-label="Close"]')!;

    // Tabbing past either end lands on the trap's anchors, which send focus back in.
    const anchors = overlay.querySelectorAll<HTMLElement>('.cdk-focus-trap-anchor');
    expect(anchors.length).toBe(2);
    anchors.forEach((anchor) => {
      anchor.focus();
      expect(document.activeElement).toBe(close);
    });

    close.click();
    fixture.detectChanges();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes on Esc and on an outside click, and gives focus back to the trigger', async () => {
    const trigger = create([election]);

    open(trigger);
    await fixture.whenStable();
    expect(card()!.contains(document.activeElement)).toBeTrue();
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    fixture.detectChanges();
    expect(card()).toBeNull();
    expect(document.activeElement).toBe(trigger);

    open(trigger);
    expect(card()).not.toBeNull();
    overlay.querySelector<HTMLElement>('.cdk-overlay-backdrop')!.click();
    fixture.detectChanges();
    expect(card()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });
});
