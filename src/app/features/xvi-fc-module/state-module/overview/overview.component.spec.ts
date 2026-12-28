import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { RouterTestingModule } from '@angular/router/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { OverviewComponent } from './overview.component';

describe('OverviewComponent', () => {
  let component: OverviewComponent;
  let fixture: ComponentFixture<OverviewComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ providers: [{ provide: MatDialogRef, useValue: { close: () => undefined } }, { provide: MAT_DIALOG_DATA, useValue: {} }], imports: [HttpClientTestingModule, RouterTestingModule, OverviewComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(OverviewComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('shows the MoHUA advisory under the State name once the overview has loaded', () => {
    const advisory = () => (fixture.nativeElement as HTMLElement).querySelector('app-mohua-advisory-card');

    component.isLoading = true;
    fixture.detectChanges();
    expect(advisory()).toBeNull();

    component.isLoading = false;
    component.stateOverviewData = {
      name: 'Test State',
      financialYear: 'FY 2026-27',
      totalAllocation: 1000,
      totalAllocationNote: 'For 10 ULBs',
      grantSections: [],
    };
    fixture.detectChanges();
    expect(advisory()?.previousElementSibling?.textContent).toContain('Test State');
  });
});
