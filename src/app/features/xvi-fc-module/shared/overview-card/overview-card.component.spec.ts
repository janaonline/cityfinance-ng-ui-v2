import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import {
  AMOUNT_DISPLAY_OVERRIDE_STORAGE_KEY,
  AmountDisplayModeService,
} from '../../../../core/services/amount-display-mode.service';
import { OverviewCardComponent, OverviewData } from './overview-card.component';

const SLOT_TEST_DATA: OverviewData = {
  name: 'Test State',
  financialYear: 'FY 2026-27',
  totalAllocation: 1000,
  totalAllocationNote: 'For 10 ULBs',
  grantSections: [],
};

@Component({
  imports: [OverviewCardComponent],
  template: `
    <app-overview-card id="with" [overviewData]="data"><p overviewAfterName>Slot content</p></app-overview-card>
    <app-overview-card id="without" [overviewData]="data" />
  `,
})
class SlotHostComponent {
  readonly data = SLOT_TEST_DATA;
}

describe('OverviewCardComponent', () => {
  let component: OverviewCardComponent;
  let fixture: ComponentFixture<OverviewCardComponent>;
  let amountDisplay: AmountDisplayModeService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ providers: [{ provide: MatDialogRef, useValue: { close: () => undefined } }, { provide: MAT_DIALOG_DATA, useValue: {} }], imports: [HttpClientTestingModule, RouterTestingModule, OverviewCardComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(OverviewCardComponent);
    component = fixture.componentInstance;
    amountDisplay = TestBed.inject(AmountDisplayModeService);
    fixture.detectChanges();
  });

  afterEach(() => {
    localStorage.removeItem(AMOUNT_DISPLAY_OVERRIDE_STORAGE_KEY);
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows overviewAfterName content between the name and the hero band, and nothing when none is passed', () => {
    const hostFixture = TestBed.createComponent(SlotHostComponent);
    hostFixture.detectChanges();
    const root = hostFixture.nativeElement as HTMLElement;

    const slot = root.querySelector('#with [overviewAfterName]');
    expect(slot?.previousElementSibling?.querySelector('h2')?.textContent).toContain('Test State');
    expect(slot?.nextElementSibling?.classList).toContain('ap-overview__hero');

    const nameRow = root.querySelector('#without h2')?.parentElement;
    expect(nameRow?.nextElementSibling?.classList).toContain('ap-overview__hero');
  });

  it('reformats a fixed national-policy grant amount (e.g. Special Infrastructure) when the amount-display override changes', () => {
    const overviewData: OverviewData = {
      name: 'Test State',
      financialYear: 'FY-2024',
      totalAllocation: 1000,
      totalAllocationNote: 'For 10 ULBs',
      grantSections: [
        {
          id: 'specialInfrastructure',
          label: 'Special Infrastructure',
          componentLabel: 'Grant Component',
          title: 'Special Infrastructure Grants',
          amount: 561_000_000_000,
          amountSuffix: 'for 22 cities',
          points: [],
        },
      ],
    };

    component.overviewData = overviewData;
    component.ngOnChanges({ overviewData: {} as any });
    fixture.detectChanges();

    const grant = component.selectedGrant;
    expect(component.isAmountNumber(grant?.amount)).toBe(true);

    amountDisplay.setOverride('cr');
    expect(component.formatAmount(grant!.amount as number)).toBe('₹ 56,100 Cr');

    amountDisplay.setOverride('lakh');
    expect(component.formatAmount(grant!.amount as number)).toBe('₹ 56,10,000 Lakh');
  });
});
