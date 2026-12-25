import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { MatTooltip } from '@angular/material/tooltip';
import { By } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';
import { ClaimLetterUlbOption, ClaimLetterUlbOptionsResult } from '../../claim-letter.models';
import { ClaimLetterService } from '../../claim-letter.service';
import {
  ClaimLetterUlbPickerDialogComponent,
  ClaimLetterUlbPickerDialogData,
} from './claim-letter-ulb-picker-dialog.component';

function makeOption(id: string, name: string, overrides: Partial<ClaimLetterUlbOption> = {}): ClaimLetterUlbOption {
  return {
    ulbId: id,
    ulbName: name,
    censusCode: `800${id}`,
    sbCode: null,
    allocationAmount: 10,
    eligible: true,
    ineligibleReasonCode: null,
    ineligibleReasonDetail: null,
    claimedInBatch: null,
    ...overrides,
  };
}

function makeResult(options: ClaimLetterUlbOption[], total = options.length): ClaimLetterUlbOptionsResult {
  return { options, page: 1, limit: 1000, total };
}

/** `n` eligible ULBs named "ULB 00".."ULB nn", A-Z like the backend sends them. */
function manyOptions(n: number, prefix = 'm'): ClaimLetterUlbOption[] {
  return Array.from({ length: n }, (_, i) => makeOption(`${prefix}-${i}`, `ULB ${String(i).padStart(2, '0')}`));
}

const baseData: ClaimLetterUlbPickerDialogData = {
  stateId: 'state-1',
  yearId: 'year-1',
  installment: 1,
  excludeUlbIds: ['ulb-2'],
  claimLetterId: 'claim-1',
};

describe('ClaimLetterUlbPickerDialogComponent', () => {
  let fixture: ComponentFixture<ClaimLetterUlbPickerDialogComponent>;
  let component: ClaimLetterUlbPickerDialogComponent;
  let dialogRef: jasmine.SpyObj<MatDialogRef<ClaimLetterUlbPickerDialogComponent, ClaimLetterUlbOption[]>>;
  let getUlbOptionsSpy: jasmine.Spy;

  const options = [
    makeOption('ulb-1', 'Alpha ULB'),
    makeOption('ulb-2', 'Beta ULB'),
    makeOption('ulb-3', 'Gamma ULB', { eligible: false, ineligibleReasonCode: 'FORM_STATUS_3_NOT_ACCEPTED' }),
  ];

  async function setup(
    loaded: ClaimLetterUlbOption[] = options,
    data: ClaimLetterUlbPickerDialogData = baseData,
    total = loaded.length,
  ): Promise<void> {
    TestBed.resetTestingModule();
    dialogRef = jasmine.createSpyObj<MatDialogRef<ClaimLetterUlbPickerDialogComponent, ClaimLetterUlbOption[]>>(
      'MatDialogRef',
      ['close'],
    );

    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, ClaimLetterUlbPickerDialogComponent],
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: data },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(ClaimLetterUlbPickerDialogComponent);
    component = fixture.componentInstance;
    const service = TestBed.inject(ClaimLetterService);
    getUlbOptionsSpy = spyOn(service, 'getUlbOptions').and.returnValue(of(makeResult(loaded, total)));
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await setup();
  });

  function rows() {
    return fixture.debugElement.queryAll(By.css('[data-cy="claim-letter-ulb-picker-row"]'));
  }

  function rowFor(ulbId: string) {
    const index = component.pageRows().findIndex((o) => o.ulbId === ulbId);
    return rows()[index];
  }

  function byCy(cy: string): HTMLElement | null {
    return (fixture.nativeElement as HTMLElement).querySelector(`[data-cy="${cy}"]`);
  }

  // ─── Loading ─────────────────────────────────────────────────────────────────

  it('loads every ULB in one request, with the claimLetterId passthrough', () => {
    expect(getUlbOptionsSpy).toHaveBeenCalledOnceWith('state-1', 'year-1', 1, {
      claimLetterId: 'claim-1',
      page: 1,
      limit: 1000,
    });
    expect(component.allOptions()).toEqual(options);
  });

  it('omits claimLetterId when opened in create mode', async () => {
    await setup(options, { ...baseData, claimLetterId: undefined });
    expect(getUlbOptionsSpy).toHaveBeenCalledWith(
      'state-1',
      'year-1',
      1,
      jasmine.objectContaining({ claimLetterId: undefined }),
    );
  });

  it('notes when the State has more ULBs than one load returns', async () => {
    await setup(options, baseData, 1200);
    expect(byCy('claim-letter-ulb-picker-truncated-note')?.textContent?.trim()).toBe(
      'Showing the first 3 of 1200 ULBs.',
    );
  });

  it('shows a retryable failure state on error, and retry loads again', () => {
    getUlbOptionsSpy.and.returnValue(throwError(() => new Error('network error')));
    component.loadOptions();
    fixture.detectChanges();

    expect(component.loadError()).toBe(true);
    const retryButton = fixture.debugElement.query(By.css('button[aria-label="Retry loading ULBs"]'));

    getUlbOptionsSpy.and.returnValue(of(makeResult(options)));
    retryButton.nativeElement.click();
    fixture.detectChanges();

    expect(component.loadError()).toBe(false);
    expect(component.allOptions()).toEqual(options);
  });

  // ─── Local search, filter and paging ──────────────────────────────────────────

  it('searches locally after a short debounce, on a trimmed term, without another request', fakeAsync(() => {
    component.search.setValue('  alp  ');
    tick(149);
    expect(component.filtered().length).toBe(3);
    tick(1);
    fixture.detectChanges();

    expect(component.filtered().map((o) => o.ulbId)).toEqual(['ulb-1']);
    expect(getUlbOptionsSpy).toHaveBeenCalledTimes(1);
  }));

  it('searches the Census Code and SB Code too', fakeAsync(() => {
    component.search.setValue('800ulb-3');
    tick(150);
    expect(component.filtered().map((o) => o.ulbId)).toEqual(['ulb-3']);
  }));

  it('filters locally with the backend rules', () => {
    const inBatch = makeOption('ulb-4', 'Delta ULB', {
      eligible: false,
      ineligibleReasonCode: 'ALREADY_LOCKED_IN_ANOTHER_CLAIM',
      claimedInBatch: { batchNumber: 1, resubmissionNumber: 0, statusLabel: 'In Progress' },
    });
    component.allOptions.set([...options, inBatch]);

    component.setEligibilityFilter('ELIGIBLE');
    expect(component.filtered().map((o) => o.ulbId)).toEqual(['ulb-1', 'ulb-2']);
    component.setEligibilityFilter('INELIGIBLE');
    expect(component.filtered().map((o) => o.ulbId)).toEqual(['ulb-3']);
    component.setEligibilityFilter('IN_OTHER_BATCH');
    expect(component.filtered().map((o) => o.ulbId)).toEqual(['ulb-4']);
    expect(getUlbOptionsSpy).toHaveBeenCalledTimes(1);
  });

  it('clicking the In other batches toggle filters to ULBs in another batch', () => {
    const group = fixture.debugElement.query(By.css('[data-cy="claim-letter-ulb-picker-eligibility-filter"]'));
    const toggleButtons = group.queryAll(By.css('button'));
    expect((toggleButtons[3].nativeElement as HTMLElement).textContent?.trim()).toBe('In other batches');
    toggleButtons[3].nativeElement.click();
    fixture.detectChanges();

    expect(component.eligibilityFilter()).toBe('IN_OTHER_BATCH');
    expect(byCy('claim-letter-ulb-picker-empty')?.textContent?.trim()).toBe('No ULBs are in another batch.');
  });

  it('words the empty state for a search', fakeAsync(() => {
    component.search.setValue('zzz');
    tick(150);
    fixture.detectChanges();
    expect(byCy('claim-letter-ulb-picker-empty')?.textContent?.trim()).toBe('No ULBs found for the current search.');
  }));

  it('pages 20 at a time, and goes back to page 1 when the filter changes', async () => {
    await setup(manyOptions(45));
    expect(component.totalPages()).toBe(3);
    expect(rows().length).toBe(20);

    component.goToPage(3);
    fixture.detectChanges();
    expect(rows().length).toBe(5);

    component.goToPage(0);
    component.goToPage(4);
    expect(component.page()).toBe(3);

    component.setEligibilityFilter('ELIGIBLE');
    expect(component.page()).toBe(1);
  });

  // ─── Selection: every eligible ULB, chosen on load ────────────────────────────

  it('selects every eligible ULB not already in the table on load, leaving added and ineligible ones out', () => {
    expect([...component.selectedUlbs().keys()]).toEqual(['ulb-1']);
    expect(component.isSelected('ulb-2')).toBe(false); // already added
    expect(component.isSelected('ulb-3')).toBe(false); // ineligible
  });

  it('selects eligible ULBs across every page, not only the first', async () => {
    const list = [
      ...manyOptions(45),
      makeOption('x-ineligible', 'ZZ Ineligible', { eligible: false, ineligibleReasonCode: 'X' }),
    ];
    await setup(list, { ...baseData, excludeUlbIds: ['m-44'] });

    expect(component.selectedCount()).toBe(44);
    expect(component.isSelected('m-30')).toBe(true);
    expect(component.isSelected('m-44')).toBe(false);
    expect(component.isSelected('x-ineligible')).toBe(false);
  });

  it('keeps the selection through search, filter and paging', fakeAsync(() => {
    component.search.setValue('gamma');
    tick(150);
    component.setEligibilityFilter('INELIGIBLE');
    fixture.detectChanges();
    expect(component.selectedCount()).toBe(1);
  }));

  it('confirms every selected ULB in the backend order', async () => {
    await setup([makeOption('a', 'A'), makeOption('b', 'B', { eligible: false }), makeOption('c', 'C')], {
      ...baseData,
      excludeUlbIds: [],
    });
    component.confirm();
    expect(dialogRef.close).toHaveBeenCalledWith([component.allOptions()[0], component.allOptions()[2]]);
  });

  it('re-selects after a retry', () => {
    getUlbOptionsSpy.and.returnValue(of(makeResult([...options, makeOption('ulb-5', 'Epsilon ULB')])));
    component.loadOptions();
    expect([...component.selectedUlbs().keys()]).toEqual(['ulb-1', 'ulb-5']);
  });

  it('has no checkboxes, no select-all bar and no "Clear all", and a row click changes nothing', () => {
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('input[type="checkbox"]').length).toBe(0);
    expect(byCy('claim-letter-ulb-picker-select-all')).toBeNull();
    expect(byCy('claim-letter-ulb-picker-clear-all')).toBeNull();

    (rowFor('ulb-1').nativeElement as HTMLElement).click();
    fixture.detectChanges();
    expect(component.isSelected('ulb-1')).toBe(true);
  });

  it('marks a ULB already in the table as Added, and greys out the rows that will not be added', () => {
    const added = rowFor('ulb-2').query(By.css('[data-cy="claim-letter-ulb-picker-added-badge"]'));
    expect((added.nativeElement as HTMLElement).textContent?.trim()).toBe('Added');
    expect((rowFor('ulb-2').nativeElement as HTMLElement).classList).toContain('text-muted');
    expect((rowFor('ulb-3').nativeElement as HTMLElement).classList).toContain('text-muted');
    expect((rowFor('ulb-1').nativeElement as HTMLElement).classList).not.toContain('text-muted');
  });

  it('highlights only the selected rows', () => {
    const row = (ulbId: string) => rowFor(ulbId).nativeElement as HTMLElement;
    expect(row('ulb-1').classList).toContain('claim-letter-ulb-picker-row-selected');
    expect(row('ulb-1').getAttribute('aria-selected')).toBe('true');
    expect(row('ulb-2').classList).not.toContain('claim-letter-ulb-picker-row-selected');
    expect(row('ulb-3').classList).not.toContain('claim-letter-ulb-picker-row-selected');
    expect(row('ulb-3').getAttribute('aria-selected')).toBe('false');
  });

  // ─── Footer ───────────────────────────────────────────────────────────────────

  it('shows the count, the total allocation and how many rely on an exemption under review', async () => {
    await setup([
      makeOption('a', 'A', { allocationAmount: 1_00_00_000 }),
      makeOption('b', 'B', {
        allocationAmount: 50_00_000,
        exemptionNotes: [{ label: 'SLB', status: 'UNDER_REVIEW' }],
      }),
    ]);

    expect(byCy('claim-letter-ulb-picker-selected-count')?.textContent).toContain('2 ULBs selected');
    expect(component.selectedTotalAmount()).toBe(1_50_00_000);
    expect(byCy('claim-letter-ulb-picker-selected-total')).not.toBeNull();
    expect(byCy('claim-letter-ulb-picker-under-review-count')?.textContent?.trim()).toBe(
      '· 1 relies on an exemption under review',
    );
  });

  it('tells automatic exemptions from requests under each ULB name, and counts only requests in the footer', async () => {
    await setup([
      makeOption('a', 'Soreng', {
        exemptionNotes: [
          { label: 'Provisional FS', status: 'UNDER_REVIEW' },
          { label: 'AFS', status: 'AUTOMATIC' },
          { label: 'DUR', status: 'AUTOMATIC' },
        ],
      }),
      makeOption('b', 'Mulugu', { exemptionNotes: [{ label: 'AFS', status: 'AUTOMATIC' }] }),
      makeOption('c', 'Gangtok', { exemptionNotes: [] }),
    ]);

    const badges = (ulbId: string) =>
      rowFor(ulbId)
        .queryAll(By.css('[data-cy="claim-letter-ulb-picker-exemption-badge"]'))
        .map((badge) => [
          (badge.nativeElement as HTMLElement).textContent?.trim(),
          badge.injector.get(MatTooltip).message,
        ]);
    expect(badges('a')).toEqual([
      ['Exemption under review', 'Exemption request under MoHUA review: Provisional FS'],
      ['Auto Exempted', 'Automatically exempt as a new ULB: AFS, DUR'],
    ]);
    expect(badges('b')).toEqual([['Auto Exempted', 'Automatically exempt as a new ULB: AFS']]);
    expect(badges('c')).toEqual([]);
    expect(component.selectedUnderReviewCount()).toBe(1);
  });

  it('shows the count in the Add selected ULBs button, and confirm runs once', () => {
    const confirmButton = byCy('claim-letter-ulb-picker-confirm') as HTMLButtonElement;
    expect(confirmButton.textContent?.replace(/\s+/g, ' ').trim()).toBe('Add selected ULBs (1)');
    expect(confirmButton.disabled).toBe(false);

    component.confirm();
    component.confirm();
    expect(dialogRef.close).toHaveBeenCalledTimes(1);
  });

  it('disables Add selected ULBs when every eligible ULB is already in the table', async () => {
    await setup(options, { ...baseData, excludeUlbIds: ['ulb-1', 'ulb-2'] });
    const confirmButton = byCy('claim-letter-ulb-picker-confirm') as HTMLButtonElement;
    expect(byCy('claim-letter-ulb-picker-selected-count')?.textContent).toContain('0 ULBs selected');
    expect(confirmButton.disabled).toBe(true);
    expect(confirmButton.textContent?.trim()).toBe('Add selected ULBs');

    component.confirm();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it('cancel and the close icon return no result', () => {
    fixture.debugElement.query(By.css('button[aria-label="Close dialog"]')).nativeElement.click();
    expect(dialogRef.close).toHaveBeenCalledWith(undefined);
  });

  // ─── Final batch note ─────────────────────────────────────────────────────────

  it('on the last draft, notes the ineligible ULBs in no claim letter, counting the selected ones as added', async () => {
    const inBatch = makeOption('ulb-4', 'Delta ULB', {
      eligible: false,
      claimedInBatch: { batchNumber: 1, resubmissionNumber: 0, statusLabel: 'In Progress' },
    });
    await setup([...options, inBatch], { ...baseData, isFinalBatch: true });

    expect(byCy('claim-letter-ulb-picker-final-batch-note')?.textContent?.trim()).toBe(
      'This is the last draft for this installment, so it can be submitted only when every ULB is in a claim ' +
        'letter: 1 ineligible ULB is in no claim letter.',
    );
  });

  it('with the last-letter rule switched off, shows no note (TS-1540)', async () => {
    await setup(options, { ...baseData, isFinalBatch: true, lastLetterNeedsAllUlbs: false });

    expect(byCy('claim-letter-ulb-picker-final-batch-note')).toBeNull();
  });

  it('shows no final batch note on other batches, or when nothing is left out', async () => {
    expect(byCy('claim-letter-ulb-picker-final-batch-note')).toBeNull();

    await setup(options.slice(0, 2), { ...baseData, isFinalBatch: true });
    expect(byCy('claim-letter-ulb-picker-final-batch-note')).toBeNull();
  });

  // ─── Badges and tooltips ──────────────────────────────────────────────────────

  function tooltipMessageFor(ulbId: string): string {
    return rowFor(ulbId).query(By.directive(MatTooltip)).injector.get(MatTooltip).message;
  }

  it('shows the failing form(s) when the backend supplies ineligibleReasonDetail, else the humanized code', async () => {
    expect(tooltipMessageFor('ulb-3')).toBe('Form Status 3 Not Accepted');

    await setup([
      makeOption('ulb-3', 'Gamma ULB', {
        eligible: false,
        ineligibleReasonCode: 'ULB_LEVEL_ELIGIBILITY_CRITERIA_NOT_MET',
        ineligibleReasonDetail: 'SLB eligibility criteria not met',
      }),
    ]);
    expect(tooltipMessageFor('ulb-3')).toBe('SLB eligibility criteria not met');
  });

  const claimedOption = (claimedInBatch: ClaimLetterUlbOption['claimedInBatch']) =>
    makeOption('ulb-9', 'Bicholim Municipality', {
      eligible: false,
      ineligibleReasonCode: 'ALREADY_LOCKED_IN_ANOTHER_CLAIM',
      claimedInBatch,
    });

  it('shows "In Letter N" for a ULB in another letter, and leaves it out of the selection', async () => {
    await setup([claimedOption({ batchNumber: 2, resubmissionNumber: 0, statusLabel: 'In Progress' })]);
    const row = rowFor('ulb-9');

    const badge = row.query(By.css('[data-cy="claim-letter-ulb-picker-claimed-badge"]'));
    expect((badge.nativeElement as HTMLElement).textContent?.trim()).toBe('In Letter 2');
    // The same words as the table's refused row.
    expect(badge.injector.get(MatTooltip).message).toBe('Already in Claim Letter 2 (In Progress).');
    expect((row.nativeElement as HTMLElement).textContent).not.toContain('Ineligible');
    expect(component.isSelected('ulb-9')).toBeFalse();
  });

  it('names a resubmitted letter with -R<n>', async () => {
    await setup([claimedOption({ batchNumber: 1, resubmissionNumber: 1, statusLabel: 'Under Review by SO' })]);
    const badge = rowFor('ulb-9').query(By.css('[data-cy="claim-letter-ulb-picker-claimed-badge"]'));
    expect((badge.nativeElement as HTMLElement).textContent?.trim()).toBe('In Letter 1-R1');
    expect(badge.injector.get(MatTooltip).message).toBe('Already in Claim Letter 1-R1 (Under Review by SO).');
  });

  it('says "In another letter" when the letter is unknown', async () => {
    await setup([claimedOption({ batchNumber: null, resubmissionNumber: 0, statusLabel: null })]);
    const badge = rowFor('ulb-9').query(By.css('[data-cy="claim-letter-ulb-picker-claimed-badge"]'));
    expect((badge.nativeElement as HTMLElement).textContent?.trim()).toBe('In another letter');
    expect(badge.injector.get(MatTooltip).message).toBe('Already in another claim letter.');
  });

  it('keeps the "Ineligible" badge for a ULB that is not in another batch', () => {
    expect(rowFor('ulb-3').query(By.css('[data-cy="claim-letter-ulb-picker-claimed-badge"]'))).toBeNull();
    expect((rowFor('ulb-3').nativeElement as HTMLElement).textContent).toContain('Ineligible');
  });

  it('shows one tips line above the table, with its info icon, and no Shift+click tip', () => {
    const tips = byCy('claim-letter-ulb-picker-tips');
    expect(tips?.textContent?.replace(/\s+/g, ' ').trim()).toBe(
      'Every loaded eligible ULB not yet in this claim letter is selected · hover a status pill for details',
    );
    expect(tips?.querySelector('i.bi-info-circle')).not.toBeNull();
    expect((fixture.nativeElement as HTMLElement).textContent).not.toContain('Shift+click');
  });

  it('centres the Eligibility header and its badges', () => {
    const header = fixture.debugElement
      .queryAll(By.css('th'))
      .find((th) => (th.nativeElement as HTMLElement).textContent?.trim() === 'Eligibility');
    expect((header?.nativeElement as HTMLElement).classList).toContain('text-center');
    const badgeCell = (rowFor('ulb-1').nativeElement as HTMLElement).querySelector('.badge')?.closest('td');
    expect(badgeCell?.classList).toContain('text-center');
  });
});
