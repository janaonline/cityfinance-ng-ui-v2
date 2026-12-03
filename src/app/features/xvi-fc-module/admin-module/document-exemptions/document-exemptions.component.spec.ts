import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { StateService } from '../../../../core/services/state/state.service';
import { UtilityService } from '../../../../core/services/utility.service';
import type { NoteDialogData } from '../../../../shared/components/note-dialog/note-dialog.component';
import { NoteDialogService } from '../../../../shared/components/note-dialog/note-dialog.service';
import { UploadDocumentsService } from '../../ulb-module/ulb-forms/upload-documents/upload-documents.service';
import { DocumentExemptionsComponent } from './document-exemptions.component';
import { type DocumentExemptionRow, DocumentExemptionsService } from './document-exemptions.service';

const KARNATAKA = 'state-ka';
const TRIPURA = 'state-tr';
const PIN = '482915';
const LETTER = {
  originalName: 'mohua-approval.pdf',
  path: 'xvi-fc/document-exemptions/mohua-approval_1.pdf',
  mimeType: 'application/pdf',
  sizeKb: 120,
  pageCount: 2,
};
const docs = (cashFlowStates: string[]): DocumentExemptionRow[] => [
  { key: 'auditors-report', label: "Auditor's Report", required: true, exemptStateIds: [] },
  {
    key: 'cash-flow',
    label: 'Cash Flow Statement',
    required: true,
    exemptStateIds: cashFlowStates,
    letters: { [KARNATAKA]: { name: 'ka-letter.pdf', url: 'https://api/file/download?signature=ka', sizeKb: 90 } },
  },
];

describe('DocumentExemptionsComponent', () => {
  let service: jasmine.SpyObj<DocumentExemptionsService>;
  /** The shared note dialog in PIN mode: records what it was asked to show and answers with the PIN (or a cancel). */
  let lastDialog: NoteDialogData | null;
  let cancelDialog: boolean;
  let noteDialog: { prompt: jasmine.Spy };
  let utility: jasmine.SpyObj<UtilityService>;

  const create = () => {
    const fixture = TestBed.createComponent(DocumentExemptionsComponent);
    fixture.detectChanges();
    return fixture;
  };

  beforeEach(() => {
    service = jasmine.createSpyObj<DocumentExemptionsService>('DocumentExemptionsService', ['list', 'save']);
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
    utility = jasmine.createSpyObj<UtilityService>('UtilityService', [
      'triggerSnackbar',
      'getNonEmptyString',
      'formatBytes',
      'getFileNameFromUrl',
    ]);
    // The approval-letter box (shared FileComponent) reads these.
    utility.getNonEmptyString.and.callFake((v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null));
    utility.formatBytes.and.returnValue('');
    utility.getFileNameFromUrl.and.returnValue('');

    TestBed.configureTestingModule({
      imports: [DocumentExemptionsComponent],
      providers: [
        provideNoopAnimations(),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: DocumentExemptionsService, useValue: service },
        { provide: NoteDialogService, useValue: noteDialog },
        { provide: UtilityService, useValue: utility },
        {
          provide: UploadDocumentsService,
          useValue: {
            getUploadConfig: (type: string) => of({ documentYear: type === 'audited' ? '2024-25' : '2025-26' }),
          },
        },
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

  it("loads both forms for the URL's cycle and shows one card per State, labelled with the accounts year", () => {
    const fixture = create();
    const component = fixture.componentInstance;

    expect(service.list).toHaveBeenCalledWith('y1', 30);
    expect(service.list).toHaveBeenCalledWith('y1', 31);
    expect(component.groups()).toEqual([
      jasmine.objectContaining({
        stateName: 'Karnataka',
        count: 1,
        forms: [jasmine.objectContaining({ formLabel: 'Audited · FY 2024-25' })],
      }),
    ]);
  });

  it('keeps the Year off until a form is picked, then enables and selects only that form’s accounts year', () => {
    const component = create().componentInstance;

    expect(component.formId()).toBeNull();
    expect(component.yearOptions().every((y) => !y.enabled)).toBeTrue();
    expect(component.docOptions()).toEqual([]);

    component.selectForm(31);

    expect(component.yearOptions()).toEqual([
      { formId: 30, label: '2024-25', enabled: false },
      { formId: 31, label: '2025-26', enabled: true },
    ]);
    expect(component.docOptions().length).toBe(2);
  });

  it('adds a State to a document with its approval letter after the PIN dialog states the outcome', () => {
    const component = create().componentInstance;

    component.selectForm(30);
    component.stateId.set(TRIPURA);
    component.docKey.set('cash-flow');
    component.letterForm.controls.letter.setValue(LETTER);
    component.add();

    expect(lastDialog?.message).toContain(
      'ULBs of Tripura will no longer be asked for Cash Flow Statement (Audited · FY 2024-25)',
    );
    expect(lastDialog?.message).toContain('Approval letter: mohua-approval.pdf.');
    expect(lastDialog?.pinLength).toBe(6);
    expect(service.save).toHaveBeenCalledWith('y1', 30, 'cash-flow', TRIPURA, true, PIN, LETTER);
    expect(component.entries().map((e) => e.stateName)).toEqual(['Karnataka', 'Tripura']);
    expect(component.docKey()).toBe('');
    expect(component.letter()).toBeNull();
  });

  it('does not allow adding before a form is picked, without a letter, or a State that is already exempt', () => {
    const component = create().componentInstance;

    component.stateId.set(KARNATAKA);
    component.letterForm.controls.letter.setValue(LETTER);
    expect(component.canAdd()).toBeFalse();

    component.selectForm(30);
    component.docKey.set('cash-flow');
    expect(component.alreadyExempt()).toBeTrue();
    expect(component.canAdd()).toBeFalse();

    component.stateId.set(TRIPURA);
    expect(component.canAdd()).toBeTrue();
    component.letterForm.controls.letter.setValue(null);
    expect(component.canAdd()).toBeFalse();
  });

  it('links each exemption to its approval letter, or says there is none', () => {
    service.list.and.callFake((_year, formId) => of(formId === 30 ? docs([KARNATAKA, TRIPURA]) : docs([])));
    const fixture = create();
    const el: HTMLElement = fixture.nativeElement;

    const link = el.querySelector<HTMLAnchorElement>('a.de-chip__letter');
    expect(link?.getAttribute('href')).toBe('https://api/file/download?signature=ka');
    expect(link?.getAttribute('target')).toBe('_blank');
    expect(el.querySelectorAll('.de-chip__no-letter').length).toBe(1);
    expect(el.querySelector('.de-chip__no-letter')?.textContent).toContain('No letter on file');
  });

  it('removes one State from one document', () => {
    service.save.and.returnValue(of(docs([])));
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(lastDialog?.message).toContain('ULBs of Karnataka must upload');
    expect(service.save).toHaveBeenCalledWith('y1', 30, 'cash-flow', KARNATAKA, false, PIN, undefined);
    expect(component.entries()).toEqual([]);
  });

  it('asks for the PIN again with the server message only when the PIN is wrong', () => {
    service.save.and.returnValues(
      throwError(
        () => new HttpErrorResponse({ status: 422, error: { message: 'Incorrect security PIN. 4 tries left.' } }),
      ),
      of(docs([])),
    );
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(noteDialog.prompt).toHaveBeenCalledTimes(2);
    expect(lastDialog?.errorText).toBe('Incorrect security PIN. 4 tries left.');
    expect(component.entries()).toEqual([]);
  });

  it('shows any other failure without asking for the PIN again', () => {
    service.save.and.returnValue(
      throwError(
        () => new HttpErrorResponse({ status: 503, error: { message: 'The security PIN is not configured.' } }),
      ),
    );
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(noteDialog.prompt).toHaveBeenCalledTimes(1);
    expect(utility.triggerSnackbar).toHaveBeenCalledWith('The security PIN is not configured.', 'snackbar-danger');
  });

  it('sums up States, exemptions and letters in the band, and filters the State cards by search', () => {
    service.list.and.callFake((_year, formId) => of(formId === 30 ? docs([KARNATAKA, TRIPURA]) : docs([])));
    const component = create().componentInstance;

    expect(component.groups().length).toBe(2);
    expect(component.lettersOnFile()).toBe(1);
    expect(component.lettersMissing()).toBe(1);

    component.search.set('trip');
    expect(component.filteredGroups().map((g) => g.stateName)).toEqual(['Tripura']);
  });

  it('saves nothing when the admin cancels the PIN dialog', () => {
    cancelDialog = true;
    const component = create().componentInstance;

    component.remove(component.entries()[0]);

    expect(service.save).not.toHaveBeenCalled();
  });
});
