import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA } from '@angular/material/dialog';
import { of } from 'rxjs';
import { FORM_STATUS } from '../../common/constants/form-status.constants';
import { StatusHistoryDialogComponent, StatusHistoryDialogData } from './status-history-dialog.component';
import { StatusHistoryEntry } from './status-history.models';

const entry = (id: string, toStatus: number, toStatusLabel: string, extra: Partial<StatusHistoryEntry> = {}) =>
  ({
    id,
    fromStatusLabel: null,
    toStatus,
    toStatusLabel,
    actorRole: 'State',
    changedAt: '2026-12-01T05:30:00.000Z',
    ...extra,
  }) as StatusHistoryEntry;

describe('StatusHistoryDialogComponent', () => {
  let fixture: ComponentFixture<StatusHistoryDialogComponent>;

  async function render(entries: StatusHistoryEntry[], currentLabel?: string): Promise<HTMLElement[]> {
    const data: StatusHistoryDialogData = {
      heading: 'ULB a',
      currentLabel,
      loader: () => of({ entries, hasMore: false, nextCursor: null }),
    };
    await TestBed.configureTestingModule({
      imports: [StatusHistoryDialogComponent],
      providers: [{ provide: MAT_DIALOG_DATA, useValue: data }],
    }).compileComponents();
    fixture = TestBed.createComponent(StatusHistoryDialogComponent);
    fixture.detectChanges();
    return Array.from((fixture.nativeElement as HTMLElement).querySelectorAll<HTMLElement>('.timeline-item'));
  }

  const note = (item: HTMLElement) => item.querySelector('.entry-note')?.textContent?.trim() ?? null;

  it('shows where the form is now under the latest step when the step alone does not say it', async () => {
    const [latest, older] = await render(
      [
        entry('1', FORM_STATUS.APPROVED_BY_STATE, 'Approved by State'),
        entry('2', FORM_STATUS.APPROVED_BY_STATE, 'Approved by State'),
      ],
      'Pending PMU Review',
    );
    expect(note(latest)).toBe('Now: Pending PMU Review');
    expect(note(older)).toBeNull();
  });

  it('adds no "Now" line under a return, or when the step already reads like the table', async () => {
    const [returned] = await render(
      [entry('1', FORM_STATUS.RETURNED_BY_PMU, 'Returned for Correction', { actorRole: 'PMU' })],
      'Returned by PMU',
    );
    expect(note(returned)).toBeNull();

    TestBed.resetTestingModule();
    const [same] = await render([entry('1', FORM_STATUS.UNDER_REVIEW_BY_SO, 'Approved by PMU')], 'Approved by PMU');
    expect(note(same)).toBeNull();
  });

  it('titles an undo "Decision undone" and names the status it went back to', async () => {
    const [undone] = await render(
      [entry('1', FORM_STATUS.UNDER_REVIEW_BY_STATE, 'Under Review by State', { undo: true })],
      'Under Review by State',
    );
    expect(undone.querySelector('.entry-title')!.textContent).toContain('Decision undone');
    expect(note(undone)).toBe('Back to Under Review by State');
  });

  it('labels the SO chip with its full title', async () => {
    const [returned] = await render([
      entry('1', FORM_STATUS.RETURNED_BY_SO, 'Returned for Correction', { actorRole: 'SO', remarks: 'Seal missing' }),
    ]);
    const chip = returned.querySelector('.role-chip')!;
    expect(chip.textContent!.trim()).toBe('SO');
    expect(chip.getAttribute('title')).toBe('MoHUA Section Officer');
    expect(returned.textContent).toContain('Seal missing');
  });
});
