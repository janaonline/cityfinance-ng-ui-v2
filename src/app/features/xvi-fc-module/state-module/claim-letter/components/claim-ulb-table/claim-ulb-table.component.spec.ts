import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormArray } from '@angular/forms';
import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { of } from 'rxjs';
import { ClaimLetterUlbOption, ClaimLetterUlbRow } from '../../claim-letter.models';
import { ClaimLetterUlbPickerDialogComponent } from '../ulb-picker-dialog/claim-letter-ulb-picker-dialog.component';
import {
  ClaimRowRejection,
  ClaimUlbRowGroup,
  ClaimUlbTableComponent,
  createClaimUlbRowGroup,
} from './claim-ulb-table.component';

const ULB_OPTIONS: ClaimLetterUlbOption[] = [
  {
    ulbId: '66a000000000000000000001',
    ulbName: 'Sample Municipal Corporation',
    censusCode: '800123',
    sbCode: null,
    allocationAmount: 20,
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleReasonDetail: null,
    claimedInBatch: null,
  },
  {
    ulbId: '66a000000000000000000002',
    ulbName: 'Sample Municipal Council',
    censusCode: null,
    sbCode: 'SB-0142',
    allocationAmount: 8,
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleReasonDetail: null,
    claimedInBatch: null,
  },
];

const SAVED_ROWS: ClaimLetterUlbRow[] = [
  {
    ulbId: ULB_OPTIONS[0].ulbId,
    ulbName: ULB_OPTIONS[0].ulbName,
    censusCode: ULB_OPTIONS[0].censusCode,
    sbCode: ULB_OPTIONS[0].sbCode,
    allocationAmount: 20,
    claimAmount: 21,
    differencePercentage: 5,
    eligible: true,
  },
];

interface SetupOptions {
  canEdit?: boolean;
  savedRows?: readonly ClaimLetterUlbRow[];
  claimLetterId?: string;
  /** Defaults to on, so the claim-amount tests run on the editable mode; off has its own describe. */
  claimAmountEditable?: boolean;
  varianceLowerPercent?: number;
  varianceUpperPercent?: number;
}

describe('ClaimUlbTableComponent', () => {
  let component: ClaimUlbTableComponent;
  let fixture: ComponentFixture<ClaimUlbTableComponent>;
  let dialog: jasmine.SpyObj<MatDialog>;
  let rows: FormArray<ClaimUlbRowGroup>;

  function dialogRefReturning(
    options: ClaimLetterUlbOption[] | undefined,
  ): jasmine.SpyObj<MatDialogRef<ClaimLetterUlbPickerDialogComponent, ClaimLetterUlbOption[]>> {
    const ref = jasmine.createSpyObj<MatDialogRef<ClaimLetterUlbPickerDialogComponent, ClaimLetterUlbOption[]>>(
      'MatDialogRef',
      ['afterClosed'],
    );
    ref.afterClosed.and.returnValue(of(options));
    return ref;
  }

  function setupWithRows(rowGroups: ClaimUlbRowGroup[], options: SetupOptions = {}): void {
    rows = new FormArray<ClaimUlbRowGroup>(rowGroups);
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('savedRows', options.savedRows ?? []);
    fixture.componentRef.setInput('canEdit', options.canEdit ?? true);
    fixture.componentRef.setInput('stateId', 'state-1');
    fixture.componentRef.setInput('yearId', 'year-1');
    fixture.componentRef.setInput('claimLetterId', options.claimLetterId);
    fixture.componentRef.setInput('claimAmountEditable', options.claimAmountEditable ?? true);
    fixture.componentRef.setInput('varianceLowerPercent', options.varianceLowerPercent ?? 90);
    fixture.componentRef.setInput('varianceUpperPercent', options.varianceUpperPercent ?? 110);
    fixture.detectChanges();
  }

  beforeEach(async () => {
    dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);

    await TestBed.configureTestingModule({
      imports: [ClaimUlbTableComponent],
      providers: [{ provide: MatDialog, useValue: dialog }],
    }).compileComponents();

    fixture = TestBed.createComponent(ClaimUlbTableComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    setupWithRows([]);
    expect(component).toBeTruthy();
  });

  it('shows an empty state with zero rows', () => {
    setupWithRows([]);
    expect(fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-empty"]'))).toBeTruthy();
  });

  describe('returned and refused rows', () => {
    const second: ClaimLetterUlbRow = {
      ...SAVED_ROWS[0],
      ulbId: ULB_OPTIONS[1].ulbId,
      ulbName: ULB_OPTIONS[1].ulbName,
      censusCode: null,
      sbCode: 'SB-0142',
    };
    const rowFor = (name: string) =>
      fixture.debugElement
        .queryAll(By.css('tr[data-cy="claim-ulb-table-row"]'))
        .find((tr) => (tr.nativeElement as HTMLElement).textContent?.includes(name))!;
    const isRed = (name: string) => (rowFor(name).nativeElement as HTMLElement).classList.contains('table-danger');

    beforeEach(() => {
      setupWithRows(
        [SAVED_ROWS[0], second].map((row) =>
          createClaimUlbRowGroup(false, { ulbId: row.ulbId, claimedAmount: row.claimAmount }),
        ),
        { canEdit: false, savedRows: [SAVED_ROWS[0], second] },
      );
    });

    it('marks a ULB the SO returned light red, with a badge and its forms and remark on hover', () => {
      fixture.componentRef.setInput(
        'returnedUlbs',
        new Map([
          [
            ULB_OPTIONS[0].ulbId,
            {
              ulbId: ULB_OPTIONS[0].ulbId,
              ulbName: ULB_OPTIONS[0].ulbName,
              items: ['Annual Accounts (Audited)', 'Elected Body Status'],
              remark: 'Audit report missing',
            },
          ],
        ]),
      );
      fixture.detectChanges();

      const returned = rowFor('Sample Municipal Corporation');
      const other = rowFor('Sample Municipal Council');
      expect(isRed('Sample Municipal Corporation')).toBeTrue();
      expect(returned.attributes['tabindex']).toBe('0');
      expect(returned.injector.get(MatTooltip).message).toBe(
        'Returned: Annual Accounts (Audited), Elected Body Status. Remark: Audit report missing',
      );
      expect(returned.query(By.css('[data-cy="claim-ulb-table-returned"]'))).not.toBeNull();
      expect(isRed('Sample Municipal Council')).toBeFalse();
      expect(other.attributes['tabindex']).toBeFalsy();
      expect(other.injector.get(MatTooltip).disabled).toBeTrue();
      expect(other.query(By.css('[data-cy="claim-ulb-table-returned"]'))).toBeNull();
    });

    it('leaves the remark out of the hover text when there is none', () => {
      expect(component.returnedTooltip({ ulbId: 'x', ulbName: 'X', items: ['Bank Account'], remark: null })).toBe(
        'Returned: Bank Account.',
      );
    });

    it('marks a ULB the last save refused light red, with its reason on hover anywhere on the row', () => {
      fixture.componentRef.setInput(
        'rejectedRows',
        new Map([[second.ulbId, { ulbId: 'Already in Claim Letter 2 (In Progress).' }]]),
      );
      fixture.detectChanges();

      const refused = rowFor('Sample Municipal Council');
      expect(isRed('Sample Municipal Council')).toBeTrue();
      expect(refused.attributes['tabindex']).toBe('0');
      expect(refused.injector.get(MatTooltip).message).toBe('Already in Claim Letter 2 (In Progress).');
      expect(refused.injector.get(MatTooltip).disabled).toBeFalse();
      // The red row and its hover say it all; no pill.
      expect(refused.query(By.css('.badge.text-bg-danger'))).toBeNull();
      expect(isRed('Sample Municipal Corporation')).toBeFalse();
    });
  });

  describe('rows already known to be ineligible', () => {
    const reopen = (second: Partial<ClaimLetterUlbRow>) => {
      const savedRows: ClaimLetterUlbRow[] = [
        SAVED_ROWS[0],
        { ...SAVED_ROWS[0], ulbId: ULB_OPTIONS[1].ulbId, ulbName: ULB_OPTIONS[1].ulbName, ...second },
      ];
      setupWithRows(
        savedRows.map((row) => createClaimUlbRowGroup(true, { ulbId: row.ulbId, claimedAmount: row.claimAmount })),
        { savedRows },
      );
    };
    const rowAt = (i: number) => fixture.debugElement.queryAll(By.css('tr[data-cy="claim-ulb-table-row"]'))[i];

    it("marks a reopened draft's ineligible ULB red before any save, first, with the backend reason", () => {
      reopen({ eligible: false, stateGatePassed: true, ineligibleReason: 'Audited Accounts under review by MoHUA.' });

      // "Sample Municipal Council" sorts after "...Corporation" A-Z, but a refused row comes first.
      const first = rowAt(0);
      expect((first.nativeElement as HTMLElement).textContent).toContain('Sample Municipal Council');
      expect((first.nativeElement as HTMLElement).classList.contains('table-danger')).toBeTrue();
      expect(first.injector.get(MatTooltip).message).toBe('Audited Accounts under review by MoHUA.');
      expect((rowAt(1).nativeElement as HTMLElement).classList.contains('table-danger')).toBeFalse();
    });

    it('falls back to a plain reason when the response has none', () => {
      reopen({ eligible: false, stateGatePassed: true });
      expect(rowAt(0).injector.get(MatTooltip).message).toBe('This ULB is no longer eligible.');
    });

    it('leaves the rows alone when the State gate fails; the page banner covers that', () => {
      reopen({ eligible: false, stateGatePassed: false, ineligibleReason: null });
      const red = fixture.debugElement.queryAll(By.css('tr.table-danger'));
      expect(red.length).toBe(0);
      expect(component.rowViewModels().every((vm) => vm.refusal === null)).toBeTrue();
    });
  });

  it('hydrates a saved row from savedRows, not the picker', () => {
    setupWithRows(
      [createClaimUlbRowGroup(true, { ulbId: SAVED_ROWS[0].ulbId, claimedAmount: SAVED_ROWS[0].claimAmount })],
      { savedRows: SAVED_ROWS },
    );

    expect(dialog.open).not.toHaveBeenCalled();
    expect(component.rowViewModels()[0].ulbName).toBe('Sample Municipal Corporation');
    expect(component.rowViewModels()[0].allocationAmount).toBe(20);
    expect(component.rowViewModels()[0].eligible).toBe(true);
    expect(component.rowViewModels()[0].savedDifferencePercentage).toBe(5);
  });

  it('badges a row by exemption: under MoHUA review, rejected, automatic', () => {
    setupWithRows(
      [createClaimUlbRowGroup(true, { ulbId: SAVED_ROWS[0].ulbId, claimedAmount: SAVED_ROWS[0].claimAmount })],
      {
        savedRows: [
          {
            ...SAVED_ROWS[0],
            eligible: false,
            exemptionNotes: [
              { label: 'Audited Accounts', status: 'UNDER_REVIEW' },
              { label: 'Provisional Accounts', status: 'REJECTED' },
              { label: 'DUR', status: 'AUTOMATIC' },
            ],
          },
        ],
      },
    );

    const badges = fixture.debugElement.queryAll(By.css('[data-cy="claim-ulb-table-exemption-badge"]'));
    expect(badges.map((badge) => (badge.nativeElement as HTMLElement).textContent?.trim())).toEqual([
      'Exemption under review',
      'Exemption rejected by MoHUA',
      'Newly Formed ULB',
    ]);
    ['text-bg-warning', 'text-bg-danger', 'text-bg-info'].forEach((cssClass, i) => {
      const classes = (badges[i].nativeElement as HTMLElement).classList;
      expect(classes).toContain('badge');
      expect(classes).toContain(cssClass);
    });
    // Focusable, so keyboard users can open the tooltip naming the forms.
    expect(badges.map((badge) => (badge.nativeElement as HTMLElement).getAttribute('tabindex'))).toEqual([
      '0',
      '0',
      '0',
    ]);
  });

  it('shows a re-picked ULB with the picker data, not the older saved row', () => {
    setupWithRows(
      [createClaimUlbRowGroup(true, { ulbId: SAVED_ROWS[0].ulbId, claimedAmount: SAVED_ROWS[0].claimAmount })],
      {
        savedRows: [
          {
            ...SAVED_ROWS[0],
            eligible: false,
            exemptionNotes: [{ label: 'Audited Accounts', status: 'REJECTED' }],
          },
        ],
      },
    );
    dialog.open.and.returnValue(
      dialogRefReturning([
        { ...ULB_OPTIONS[0], exemptionNotes: [{ label: 'Audited Accounts', status: 'UNDER_REVIEW' }] },
      ]),
    );

    // The page's "Remove this ULB" takes the row out, then the State adds it back.
    rows.removeAt(0);
    component.addRow();
    fixture.detectChanges();

    expect(component.rowViewModels()[0].eligible).toBe(true);
    expect(component.rowViewModels()[0].exemptionBadges.map((badge) => badge.status)).toEqual(['UNDER_REVIEW']);
    expect(component.invalidRowIdentifiers()).toEqual([]);
  });

  it('drops the picked data when savedRows changes, so the reloaded saved row shows', () => {
    setupWithRows([]);
    dialog.open.and.returnValue(
      dialogRefReturning([
        { ...ULB_OPTIONS[0], exemptionNotes: [{ label: 'Audited Accounts', status: 'UNDER_REVIEW' }] },
      ]),
    );
    component.addRow();

    fixture.componentRef.setInput('savedRows', [{ ...SAVED_ROWS[0], exemptionNotes: [] }]);
    fixture.detectChanges();

    expect(component.pickedUlbByUlbId().size).toBe(0);
    expect(component.rowViewModels()[0].exemptionBadges).toEqual([]);
  });

  it('falls back to sbCode when censusCode is null, for a saved row', () => {
    const rowWithSbCodeOnly: ClaimLetterUlbRow = {
      ulbId: ULB_OPTIONS[1].ulbId,
      ulbName: ULB_OPTIONS[1].ulbName,
      censusCode: null,
      sbCode: 'SB-0142',
      allocationAmount: 8,
      claimAmount: 8,
      differencePercentage: 0,
      eligible: true,
    };
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[1].ulbId, claimedAmount: 8 })], {
      savedRows: [rowWithSbCodeOnly],
    });

    expect(component.rowViewModels()[0].censusCode).toBeNull();
    expect(component.rowViewModels()[0].sbCode).toBe('SB-0142');

    const cell = fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-row"] td:nth-child(3)'));
    expect(cell.nativeElement.textContent.trim()).toBe('SB-0142');
  });

  it('falls back to sbCode when censusCode is null, for a freshly-picked row', () => {
    setupWithRows([]);
    dialog.open.and.returnValue(dialogRefReturning([ULB_OPTIONS[1]])); // censusCode null, sbCode 'SB-0142'

    component.addRow();
    fixture.detectChanges();

    expect(component.rowViewModels()[0].censusCode).toBeNull();
    expect(component.rowViewModels()[0].sbCode).toBe('SB-0142');
  });

  it('shows an em dash when both censusCode and sbCode are null', () => {
    const rowWithNeither: ClaimLetterUlbRow = {
      ulbId: ULB_OPTIONS[0].ulbId,
      ulbName: ULB_OPTIONS[0].ulbName,
      censusCode: null,
      sbCode: null,
      allocationAmount: 20,
      claimAmount: 20,
      differencePercentage: 0,
      eligible: true,
    };
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })], {
      savedRows: [rowWithNeither],
    });

    const cell = fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-row"] td:nth-child(3)'));
    expect(cell.nativeElement.textContent.trim()).toBe('—');
  });

  // ─── Add / remove via picker ─────────────────────────────────────────────────

  it('addRow opens the picker excluding current row ulbIds', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })]);
    dialog.open.and.returnValue(dialogRefReturning(undefined));

    component.addRow();

    expect(dialog.open).toHaveBeenCalledWith(
      ClaimLetterUlbPickerDialogComponent,
      jasmine.objectContaining({
        data: jasmine.objectContaining({
          stateId: 'state-1',
          yearId: 'year-1',
          installment: 1,
          excludeUlbIds: [ULB_OPTIONS[0].ulbId],
          claimLetterId: undefined,
        }),
      }),
    );
  });

  it('addRow forwards claimLetterId in edit mode', () => {
    setupWithRows([], { claimLetterId: 'claim-1' });
    dialog.open.and.returnValue(dialogRefReturning(undefined));

    component.addRow();

    expect(dialog.open).toHaveBeenCalledWith(
      ClaimLetterUlbPickerDialogComponent,
      jasmine.objectContaining({ data: jasmine.objectContaining({ claimLetterId: 'claim-1' }) }),
    );
  });

  it('addRow pushes one row per selected option, seeding claimedAmount to the allocation', () => {
    setupWithRows([]);
    dialog.open.and.returnValue(dialogRefReturning([ULB_OPTIONS[0], ULB_OPTIONS[1]]));

    component.addRow();

    expect(rows.length).toBe(2);
    expect(rows.at(0).controls.ulbId.value).toBe(ULB_OPTIONS[0].ulbId);
    expect(rows.at(0).controls.claimedAmount.value).toBe(20);
    expect(rows.at(1).controls.ulbId.value).toBe(ULB_OPTIONS[1].ulbId);
  });

  it('addRow is a no-op when canEdit is false', () => {
    setupWithRows([], { canEdit: false });
    component.addRow();
    expect(dialog.open).not.toHaveBeenCalled();
  });

  it('never applies a duplicate ulbId already present in the table', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })]);
    dialog.open.and.returnValue(dialogRefReturning([ULB_OPTIONS[0], ULB_OPTIONS[1]]));

    component.addRow();

    expect(rows.length).toBe(2); // only ULB_OPTIONS[1] was actually new
    expect(rows.at(1).controls.ulbId.value).toBe(ULB_OPTIONS[1].ulbId);
  });

  it('has no Remove column and no Remove all button, whether or not the table can be edited', () => {
    for (const canEdit of [true, false]) {
      setupWithRows([createClaimUlbRowGroup(canEdit, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })], {
        canEdit,
      });
      const host = fixture.nativeElement as HTMLElement;
      const headers = Array.from(host.querySelectorAll('thead th')).map((th) => th.textContent?.trim());
      expect(headers).not.toContain('Remove');
      expect(host.querySelector('[aria-label="Remove row"]')).toBeNull();
      expect(host.querySelector('[data-cy="claim-ulb-table-remove-all"]')).toBeNull();
      expect(host.querySelector('.bi-trash')).toBeNull();
    }
  });

  // ─── Live ±10% variance preview ──────────────────────────────────────────────
  // The live preview needs a known allocationAmount, which the table only ever knows from a saved
  // row's snapshot or a picker selection — never invented client-side — so these seed `savedRows`.

  const ALLOCATION_ROW: ClaimLetterUlbRow = {
    ulbId: ULB_OPTIONS[0].ulbId,
    ulbName: ULB_OPTIONS[0].ulbName,
    censusCode: ULB_OPTIONS[0].censusCode,
    sbCode: ULB_OPTIONS[0].sbCode,
    allocationAmount: 20,
    claimAmount: 20,
    differencePercentage: 0,
    eligible: true,
  };

  it('reports within-variance for a claim inside ±10% of allocation', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 21 })], {
      savedRows: [ALLOCATION_ROW],
    }); // 20 * 1.05
    expect(component.rowViewModels()[0].liveWithinVariance).toBe(true);
  });

  it('reports outside-variance for a claim beyond +10% of allocation', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 23 })], {
      savedRows: [ALLOCATION_ROW],
    }); // 20 * 1.15
    expect(component.rowViewModels()[0].liveWithinVariance).toBe(false);
  });

  it('recomputes the live preview as the claim amount is edited', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })], {
      savedRows: [ALLOCATION_ROW],
    });
    expect(component.rowViewModels()[0].liveWithinVariance).toBe(true);

    rows.at(0).controls.claimedAmount.setValue(100);
    fixture.detectChanges();

    expect(component.rowViewModels()[0].liveWithinVariance).toBe(false);
  });

  it('shows the variance warning icon only when out of range and untouched-required errors are absent', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 100 })], {
      savedRows: [ALLOCATION_ROW],
    });
    expect(fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-variance-warning-icon"]'))).toBeTruthy();
  });

  it('is null (no badge) when allocation is unknown', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: 'unknown-ulb', claimedAmount: 10 })]);
    expect(component.rowViewModels()[0].liveWithinVariance).toBeNull();
  });

  // ─── invalidRowIdentifiers (known-invalid rows, for pre-submit gating) ───────

  it('is empty when every row is within variance and eligible', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 21 })], {
      savedRows: [ALLOCATION_ROW],
    });
    expect(component.invalidRowIdentifiers()).toEqual([]);
  });

  it('is empty for an incomplete row (no claim amount yet), not a false positive', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: null })], {
      savedRows: [ALLOCATION_ROW],
    });
    expect(component.invalidRowIdentifiers()).toEqual([]);
  });

  it('includes the censusCode of a row outside the ±10% band', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 23 })], {
      savedRows: [ALLOCATION_ROW],
    }); // 20 * 1.15, ALLOCATION_ROW.censusCode is '800123'
    expect(component.invalidRowIdentifiers()).toEqual(['800123']);
  });

  it('includes the censusCode of an ineligible row even when its claim amount is within variance', () => {
    const ineligibleRow: ClaimLetterUlbRow = { ...ALLOCATION_ROW, eligible: false };
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })], {
      savedRows: [ineligibleRow],
    });
    expect(component.invalidRowIdentifiers()).toEqual(['800123']);
  });

  it('falls back to sbCode when censusCode is unavailable on an invalid row', () => {
    const sbCodeOnlyInvalid: ClaimLetterUlbRow = {
      ...ALLOCATION_ROW,
      ulbId: ULB_OPTIONS[1].ulbId,
      censusCode: null,
      sbCode: 'SB-0142',
    };
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[1].ulbId, claimedAmount: 23 })], {
      savedRows: [sbCodeOnlyInvalid],
    });
    expect(component.invalidRowIdentifiers()).toEqual(['SB-0142']);
  });

  it('falls back to ulbName when neither censusCode nor sbCode is available on an invalid row', () => {
    const neitherCodeInvalid: ClaimLetterUlbRow = {
      ...ALLOCATION_ROW,
      ulbId: ULB_OPTIONS[1].ulbId,
      ulbName: ULB_OPTIONS[1].ulbName,
      censusCode: null,
      sbCode: null,
    };
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[1].ulbId, claimedAmount: 23 })], {
      savedRows: [neitherCodeInvalid],
    });
    expect(component.invalidRowIdentifiers()).toEqual(['Sample Municipal Council']);
  });

  // ─── Validation error icon ────────────────────────────────────────────────────

  it('shows a required error icon once the claim amount control is touched and empty', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: null })]);
    rows.at(0).controls.claimedAmount.markAsTouched();
    fixture.detectChanges();

    const icon = fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-amount-error-icon"]'));
    expect(icon).toBeTruthy();
  });

  it('shows no error icon while the control is untouched', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: null })]);
    expect(fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-amount-error-icon"]'))).toBeFalsy();
  });

  it('marks the claim amount control invalid for a non-integer value (no decimals allowed)', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 100 })]);
    const claimedAmount = rows.at(0).controls.claimedAmount;

    claimedAmount.setValue(100.5);
    expect(claimedAmount.hasError('decimal')).toBeTrue();

    claimedAmount.setValue(100);
    expect(claimedAmount.hasError('decimal')).toBeFalse();
  });

  it('clears a server-set apiErrors entry as soon as the claim amount control is edited', () => {
    setupWithRows([createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 100 })]);
    const claimedAmount = rows.at(0).controls.claimedAmount;

    claimedAmount.setErrors({ apiErrors: ['claimedAmount must be an integer number'] });
    expect(claimedAmount.hasError('apiErrors')).toBeTrue();

    claimedAmount.setValue(101);
    expect(claimedAmount.hasError('apiErrors')).toBeFalse();
  });

  // ─── Totals ────────────────────────────────────────────────────────────────────

  it('shows a refused claim amount from the page, only while it is still the amount that was sent', () => {
    const group = createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 });
    setupWithRows([group], { savedRows: SAVED_ROWS });
    fixture.componentRef.setInput(
      'rejectedRows',
      new Map([[ULB_OPTIONS[0].ulbId, { claimedAmount: { message: 'Not allowed.', sentAmount: 20 } }]]),
    );
    fixture.detectChanges();

    const errorIcon = () => fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-amount-error-icon"]'));
    expect(errorIcon()).not.toBeNull();
    expect(
      component.amountErrorText(group.controls.claimedAmount, component.rejectedRows().get(ULB_OPTIONS[0].ulbId)),
    ).toBe('Not allowed.');

    group.controls.claimedAmount.setValue(21);
    fixture.detectChanges();
    expect(errorIcon()).toBeNull();
  });

  it('computes running totals from the live FormArray', () => {
    setupWithRows(
      [
        createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 21 }),
        createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[1].ulbId, claimedAmount: 8 }),
      ],
      { savedRows: SAVED_ROWS.concat({ ...SAVED_ROWS[0], ulbId: ULB_OPTIONS[1].ulbId, allocationAmount: 8 }) },
    );

    expect(component.totalAllocation()).toBe(28);
    expect(component.totalClaim()).toBe(29);
  });

  // ─── Read-only mode ────────────────────────────────────────────────────────────

  it('disables the Add button and row controls when canEdit is false', () => {
    setupWithRows([createClaimUlbRowGroup(false, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 20 })], {
      canEdit: false,
    });

    const addButton = fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-add"]'))
      .nativeElement as HTMLButtonElement;
    expect(addButton.disabled).toBe(true);
    expect(rows.at(0).controls.claimedAmount.disabled).toBe(true);
  });

  // ─── Claim-amount switch off (claim = allocation) ──────────────────────────────

  describe('with the claim-amount switch off', () => {
    function headerTexts(): string[] {
      return fixture.debugElement
        .queryAll(By.css('thead th'))
        .map((th) => (th.nativeElement as HTMLElement).textContent?.trim() ?? '');
    }

    beforeEach(() => {
      setupWithRows(
        [
          createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[0].ulbId, claimedAmount: 21 }),
          createClaimUlbRowGroup(true, { ulbId: ULB_OPTIONS[1].ulbId, claimedAmount: 9 }),
        ],
        {
          claimAmountEditable: false,
          savedRows: SAVED_ROWS.concat({ ...SAVED_ROWS[0], ulbId: ULB_OPTIONS[1].ulbId, allocationAmount: 8 }),
        },
      );
    });

    it('shows only the allocation: no claim input and no difference column', () => {
      expect(headerTexts().length).toBe(4);
      expect(headerTexts().some((text) => text.startsWith('Claim Amount'))).toBeFalse();
      expect(headerTexts()).not.toContain('Difference (%)');
      expect(fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-claim-amount"]'))).toBeNull();
    });

    it('totals the claim as the allocation, whatever the hidden controls hold', () => {
      expect(component.totalAllocation()).toBe(28);
      expect(component.totalClaim()).toBe(28);
    });

    it('never flags a row for the band or shows a difference', () => {
      expect(component.invalidRowIdentifiers()).toEqual([]);
      expect(component.rowViewModels().every((row) => row.liveWithinVariance === null)).toBeTrue();
      expect(component.rowViewModels().every((row) => row.savedDifferencePercentage === null)).toBeTrue();
    });

    it('spans the empty state over the four remaining columns', () => {
      setupWithRows([], { claimAmountEditable: false });
      const empty = fixture.debugElement.query(By.css('[data-cy="claim-ulb-table-empty"]'))
        .nativeElement as HTMLTableCellElement;
      expect(empty.getAttribute('colspan')).toBe('4');
    });
  });

  // ─── Large batches (select all can add hundreds of ULBs) ───────────────────────

  describe('with hundreds of rows', () => {
    /** "ULB 000".. in name order; ids are 24-hex like real ones. */
    function pickedOption(i: number, overrides: Partial<ClaimLetterUlbOption> = {}): ClaimLetterUlbOption {
      return {
        ...ULB_OPTIONS[0],
        ulbId: `66b${String(i).padStart(21, '0')}`,
        ulbName: `ULB ${String(i).padStart(3, '0')}`,
        censusCode: `9${String(i).padStart(5, '0')}`,
        ...overrides,
      };
    }

    /** Picked Z-A, so the table's A-Z display order differs from the FormArray order. */
    function addPicked(count: number): ClaimLetterUlbOption[] {
      const picked = Array.from({ length: count }, (_, i) => pickedOption(count - 1 - i));
      dialog.open.and.returnValue(dialogRefReturning(picked));
      component.addRow();
      fixture.detectChanges();
      return picked;
    }

    const domRows = () => fixture.debugElement.queryAll(By.css('[data-cy="claim-ulb-table-row"]'));
    const byCy = (cy: string) =>
      (fixture.nativeElement as HTMLElement).querySelector(`[data-cy="${cy}"]`) as HTMLElement | null;
    const rowText = (i: number) => (domRows()[i].nativeElement as HTMLElement).textContent ?? '';

    beforeEach(() => setupWithRows([], { claimAmountEditable: false }));

    it('adds a whole pick with a single valueChanges emission', () => {
      const emissions: unknown[] = [];
      rows.valueChanges.subscribe((value) => emissions.push(value));

      addPicked(800);

      expect(rows.length).toBe(800);
      expect(emissions.length).toBe(1);
      expect(component.totalAllocation()).toBe(800 * 20);
    });

    it('shows 50 rows a page, A-Z by name and numbered by position, while the FormArray keeps the picked order', () => {
      const picked = addPicked(60);

      expect(domRows().length).toBe(50);
      expect(rowText(0)).toContain('ULB 000');
      expect(byCy('claim-ulb-table-range')?.textContent?.trim()).toBe('Showing 1-50 of 60');
      expect(rows.at(0).controls.ulbId.value).toBe(picked[0].ulbId); // ULB 059, picked first

      byCy('claim-ulb-table-next')!.click();
      fixture.detectChanges();

      expect(domRows().length).toBe(10);
      expect(rowText(0)).toContain('ULB 050');
      expect(rowText(0)).toContain('51');
      expect(byCy('claim-ulb-table-range')?.textContent?.trim()).toBe('Showing 51-60 of 60');
    });

    it('searches by name or code from page 1, and says when nothing matches', () => {
      addPicked(60);
      component.goToTablePage(2);

      const search = byCy('claim-ulb-table-search') as HTMLInputElement;
      search.value = '900055';
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();

      expect(component.currentTablePage()).toBe(1);
      expect(domRows().length).toBe(1);
      expect(rowText(0)).toContain('ULB 055');

      search.value = 'nowhere';
      search.dispatchEvent(new Event('input'));
      fixture.detectChanges();
      expect(domRows().length).toBe(0);
      expect(byCy('claim-ulb-table-no-match')?.textContent?.trim()).toBe('No ULBs match your search.');
    });

    it('steps back a page once the page removes the only row on the last page', () => {
      addPicked(51);
      component.goToTablePage(2);
      fixture.detectChanges();
      expect(rowText(0)).toContain('ULB 050');

      // The page's "Remove this ULB" banner button, not the table, takes rows out.
      rows.removeAt(rows.controls.findIndex((row) => row.controls.ulbId.value === pickedOption(50).ulbId));
      fixture.detectChanges();

      expect(rows.length).toBe(50);
      expect(component.currentTablePage()).toBe(1);
      expect(domRows().length).toBe(50);
    });

    it('says the footer total covers every row while only a page is shown', () => {
      addPicked(60);
      const footer = (fixture.nativeElement as HTMLElement).querySelector('tfoot')?.textContent ?? '';
      expect(footer).toContain('Total (all 60 ULBs)');
    });

    it('lists the rows known to be ineligible, for the page to offer removing them', () => {
      dialog.open.and.returnValue(dialogRefReturning([pickedOption(1), pickedOption(2, { eligible: false })]));
      component.addRow();
      expect(component.ineligibleUlbIds()).toEqual([pickedOption(2).ulbId]);
    });

    it('lists the rows a save refused first and goes back to page 1, so none hides on a later page', () => {
      const picked = addPicked(60); // picked[0] is ULB 059, picked[1] ULB 058: both A-Z on page 2
      component.goToTablePage(2);
      fixture.detectChanges();

      fixture.componentRef.setInput(
        'rejectedRows',
        new Map<string, ClaimRowRejection>([
          [picked[0].ulbId, { ulbId: 'Already in Claim Letter 2 (In Progress).' }],
          [picked[1].ulbId, { claimedAmount: { message: 'Not allowed.', sentAmount: 1 } }],
        ]),
      );
      fixture.detectChanges();

      expect(component.currentTablePage()).toBe(1);
      const names = domRows().map((tr) => (tr.nativeElement as HTMLElement).textContent ?? '');
      expect(names[0]).toContain('ULB 058');
      expect(names[1]).toContain('ULB 059');
      expect(names[2]).toContain('ULB 000');
      const red = domRows().filter((tr) => (tr.nativeElement as HTMLElement).classList.contains('table-danger'));
      expect(red.length).toBe(1); // the refused ULB; a refused amount shows its message instead
    });

    it('keeps the order while a claim amount is typed', () => {
      const picked = addPicked(3);
      fixture.componentRef.setInput(
        'rejectedRows',
        new Map<string, ClaimRowRejection>([[picked[0].ulbId, { ulbId: 'This ULB is no longer active.' }]]),
      );
      fixture.detectChanges();
      const before = component.displayIndexes();

      rows.at(1).controls.claimedAmount.setValue(12345);
      fixture.detectChanges();

      expect(component.displayIndexes()).toBe(before);
    });

    it('adds nothing while a save is in flight', () => {
      addPicked(3);
      fixture.componentRef.setInput('locked', true);
      fixture.detectChanges();

      component.addRow();

      expect(dialog.open).toHaveBeenCalledTimes(1); // addPicked's own pick
      expect(rows.length).toBe(3);
      expect(byCy('claim-ulb-table-add')?.hasAttribute('disabled')).toBeTrue();
    });

    it('does not re-sort the rows when only a claim amount changes', () => {
      addPicked(3);
      const order = component.displayIndexes();

      rows.at(0).controls.claimedAmount.setValue(5);

      expect(component.displayIndexes()).toBe(order);
    });

    it('tells the picker when this is the final batch, and whether the last-letter rule is on', () => {
      fixture.componentRef.setInput('isFinalBatch', true);
      fixture.componentRef.setInput('lastLetterNeedsAllUlbs', false);
      dialog.open.and.returnValue(dialogRefReturning(undefined));
      component.addRow();
      expect(dialog.open).toHaveBeenCalledWith(
        ClaimLetterUlbPickerDialogComponent,
        jasmine.objectContaining({
          data: jasmine.objectContaining({ isFinalBatch: true, lastLetterNeedsAllUlbs: false }),
        }),
      );
    });
  });
});
