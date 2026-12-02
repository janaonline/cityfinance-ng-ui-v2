import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { HttpErrorResponse } from '@angular/common/http';
import { Subject, of, throwError } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import type { NoteDialogData } from '../../../../shared/components/note-dialog/note-dialog.component';
import { NoteDialogService } from '../../../../shared/components/note-dialog/note-dialog.service';
import { DocumentExemptionsComponent } from './document-exemptions.component';
import { type DocumentExemptionRow, DocumentExemptionsService } from './document-exemptions.service';

const KARNATAKA = 'state-ka';
const TRIPURA = 'state-tr';
const PIN = '482915';
const docs = (cashFlowStates: string[]): DocumentExemptionRow[] => [
  { key: 'auditors-report', label: "Auditor's Report", required: true, exemptStateIds: [] },
  { key: 'cash-flow', label: 'Cash Flow Statement', required: true, exemptStateIds: cashFlowStates },
];

describe('DocumentExemptionsComponent', () => {
  let service: jasmine.SpyObj<DocumentExemptionsService>;
  /** The shared note dialog in PIN mode: records what it was asked to show and answers with the PIN (or a cancel). */
  let lastDialog: NoteDialogData | null;
  let cancelDialog: boolean;
  let noteDialog: { prompt: jasmine.Spy };

  const create = () => {
    const fixture = TestBed.createComponent(DocumentExemptionsComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    service = jasmine.createSpyObj<DocumentExemptionsService>('DocumentExemptionsService', ['years', 'list', 'save']);
    service.years.and.returnValue(of([{ _id: 'y1', year: '2026-27' }]));
    service.list.and.callFake((_year, formId) => of(formId === 30 ? docs([KARNATAKA]) : docs([])));
    service.save.and.returnValue(of(docs([KARNATAKA, TRIPURA])));
    lastDialog = null;
    cancelDialog = false;
    noteDialog = {
      prompt: jasmine.createSpy('prompt').and.callFake((data: NoteDialogData) => {
        lastDialog = data;
        return of(cancelDialog ? undefined : PIN);
      }),
    };

    TestBed.configureTestingModule({
      imports: [DocumentExemptionsComponent],
      providers: [
        { provide: DocumentExemptionsService, useValue: service },
        { provide: NoteDialogService, useValue: noteDialog },
        { provide: UtilityService, useValue: jasmine.createSpyObj('UtilityService', ['triggerSnackbar']) },
        {
          provide: StateService,
          useValue: {
            getStates: () =>
              of({
                success: true,
                timestamp: '',
                data: [
                  { _id: TRIPURA, name: 'Tripura' },
                  { _id: KARNATAKA, name: 'Karnataka' },
                ],
              }),
          },
        },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ yearId: 'y1' }), parent: null } },
        },
      ],
    });
  });

  it('loads both forms for the route year and shows one card per State with its documents per form', () => {
    const fixture = create();
    const component = fixture.componentInstance;

    expect(service.list).toHaveBeenCalledWith('y1', 30);
    expect(service.list).toHaveBeenCalledWith('y1', 31);
    expect(component.entries()).toEqual([
      {
        stateId: KARNATAKA,
        stateName: 'Karnataka',
        formId: 30,
        formLabel: 'Audited',
        docKey: 'cash-flow',
        docLabel: 'Cash Flow Statement',
      },
    ]);
    const card = (fixture.nativeElement as HTMLElement).querySelector('.de-state');
    expect(card?.querySelector('.de-state__name')?.textContent?.trim()).toBe('Karnataka');
    expect(card?.querySelector('.de-form-row__label')?.textContent?.trim()).toBe('Audited');
    expect(card?.querySelector('.de-chip')?.textContent?.trim()).toBe('Cash Flow Statement');
  });

  it('adds a State to a document after the PIN dialog states what its ULBs will see', () => {
    const component = create().componentInstance;

    component.stateId.set(TRIPURA);
    component.docKey.set('cash-flow');
    component.add();

    expect(lastDialog?.message).toContain(
      'ULBs of Tripura will no longer be asked for Cash Flow Statement (Audited, 2026-27)',
    );
    // Only the one State is sent, never the whole list, so a concurrent change by another admin is not overwritten.
    expect(service.save).toHaveBeenCalledWith('y1', 30, 'cash-flow', TRIPURA, true, PIN);
    expect(component.entries().map((e) => e.stateName)).toEqual(['Karnataka', 'Tripura']);
    expect(component.docKey()).toBe('');
  });

  it('groups each State exemptions by form, leaving out forms with none', () => {
    service.list.and.callFake((_year, formId) => of(docs([KARNATAKA])));
    const component = create().componentInstance;

    expect(component.groups()).toEqual([
      jasmine.objectContaining({
        stateName: 'Karnataka',
        count: 2,
        forms: [
          jasmine.objectContaining({ formLabel: 'Audited' }),
          jasmine.objectContaining({ formLabel: 'Provisional' }),
        ],
      }),
    ]);
  });

  it('does not allow adding a State that is already exempt from that document', () => {
    const component = create().componentInstance;

    component.stateId.set(KARNATAKA);
    component.docKey.set('cash-flow');

    expect(component.alreadyExempt()).toBeTrue();
    expect(component.canAdd()).toBeFalse();
  });

  it('removes one State from one document, keeping the others', () => {
    service.save.and.returnValue(of(docs([])));
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(lastDialog?.message).toContain('ULBs of Karnataka must upload');
    expect(service.save).toHaveBeenCalledWith('y1', 30, 'cash-flow', KARNATAKA, false, PIN);
    expect(component.entries()).toEqual([]);
  });

  it('asks for the 6-digit PIN, and asks again with the server message when the PIN is wrong', () => {
    service.save.and.returnValues(
      throwError(
        () => new HttpErrorResponse({ status: 422, error: { message: 'Incorrect security PIN. 4 tries left.' } }),
      ),
      of(docs([])),
    );
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(noteDialog.prompt).toHaveBeenCalledTimes(2);
    expect(noteDialog.prompt.calls.first().args[0]).toEqual(jasmine.objectContaining({ pinLength: 6, errorText: '' }));
    expect(lastDialog?.errorText).toBe('Incorrect security PIN. 4 tries left.');
    expect(component.entries()).toEqual([]);
  });

  it('does not ask for the PIN again when the failure is not about the PIN', () => {
    service.save.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 503,
            error: { message: 'The security PIN is not configured on the server. Contact the tech team.' },
          }),
      ),
    );
    const utility = TestBed.inject(UtilityService) as jasmine.SpyObj<UtilityService>;
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(noteDialog.prompt).toHaveBeenCalledTimes(1);
    expect(utility.triggerSnackbar).toHaveBeenCalledWith(
      'The security PIN is not configured on the server. Contact the tech team.',
      'snackbar-danger',
    );
  });

  it('ignores a slower load of a year the admin already switched away from', () => {
    const y1 = new Subject<DocumentExemptionRow[]>();
    service.list.and.callFake((year: string) => (year === 'y1' ? y1.asObservable() : of(docs([TRIPURA]))));
    const component = create().componentInstance;

    component.selectYear('y2');
    y1.next(docs([KARNATAKA]));
    y1.complete();

    expect(component.entries().map((e) => e.stateName)).toEqual(['Tripura', 'Tripura']);
    expect(component.loading()).toBeFalse();
  });

  it('keeps a save for one year out of another year the admin switched to meanwhile', () => {
    const saved = new Subject<DocumentExemptionRow[]>();
    service.save.and.returnValue(saved.asObservable());
    const component = create().componentInstance;

    component.remove(component.entries()[0]);
    component.selectYear('y2');
    const y2Entries = component.entries();
    saved.next(docs([]));
    saved.complete();

    expect(component.entries()).toEqual(y2Entries);
  });

  it('reloads the table for another year and saves nothing when the admin cancels', () => {
    const component = create().componentInstance;

    component.selectYear('y2');
    expect(service.list).toHaveBeenCalledWith('y2', 30);
    expect(service.list).toHaveBeenCalledWith('y2', 31);

    cancelDialog = true;
    component.remove(component.entries()[0]);
    expect(service.save).not.toHaveBeenCalled();
  });
});
