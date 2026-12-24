import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import type { JSONContent } from '@tiptap/core';
import { NEVER, Subject, of, throwError } from 'rxjs';
import { BackNavigationService } from '../../../shared/back-navigation/back-navigation.service';
import { ConfirmDialogService } from '../../../../../shared/components/confirm-dialog/confirm-dialog.service';
import { XviFcDownloadedFile } from '../../../download-file-name.util';
import { UtilityService } from '../../../../../core/services/utility.service';
import { OmEditorView } from '../om-generation.models';
import { OmGenerationService } from '../om-generation.service';
import { OmLetterComponent } from './om-letter.component';

const doc = (text: string): JSONContent => ({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text }] }],
});

const view = (status: OmEditorView['status']): OmEditorView =>
  ({
    omId: 'o1',
    status,
    refNo: 'OM/TR/2026-27/1',
    fields: [],
    values: { omNumber: 'F-1', omDate: '2026-11-04' },
    content: { ulbCount: 2 },
    document: doc('System OM'),
    documentRevision: 4,
    counts: { noActionRecorded: 2, excluded: 0, included: 2 },
    ulbs: [],
  }) as unknown as OmEditorView;

describe('OmLetterComponent (OM editing)', () => {
  let service: jasmine.SpyObj<OmGenerationService>;
  let snackbar: jasmine.Spy;
  let dialog: jasmine.SpyObj<MatDialog>;
  let confirm: jasmine.Spy;
  let component: OmLetterComponent;
  let fixture: ComponentFixture<OmLetterComponent>;

  function create(status: OmEditorView['status']): void {
    service.getEditor.and.returnValue(of(view(status)));
    fixture = TestBed.createComponent(OmLetterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    service = jasmine.createSpyObj<OmGenerationService>('OmGenerationService', [
      'getEditor',
      'saveDocument',
      'resetDocument',
      'downloadPdf',
      'generate',
      'saveDraft',
      'downloadedRevision',
    ]);
    dialog = jasmine.createSpyObj<MatDialog>('MatDialog', ['open']);
    snackbar = jasmine.createSpy('triggerSnackbar');
    confirm = jasmine.createSpy('confirm').and.returnValue(of(false));
    TestBed.configureTestingModule({
      imports: [OmLetterComponent],
      providers: [
        { provide: OmGenerationService, useValue: service },
        { provide: UtilityService, useValue: { triggerSnackbar: snackbar } },
        { provide: MatDialog, useValue: dialog },
        { provide: ConfirmDialogService, useValue: { confirm } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ claimLetterId: 'c1' }) }, parent: null },
        },
      ],
    });
    // Only the page's logic is under test here; the editor has its own spec.
    TestBed.overrideComponent(OmLetterComponent, { set: { template: '', imports: [] } });
  });

  it('autosaves the latest edit after a pause, on the revision it was loaded at', fakeAsync(() => {
    create('GENERATED');
    service.saveDocument.and.returnValue(of({ document: doc('Edited 2'), documentRevision: 5 }));

    component.onDocumentChange(doc('Edited 1'));
    tick(1000);
    component.onDocumentChange(doc('Edited 2'));
    expect(component.editsPending()).toBeTrue();
    tick(2000);

    expect(service.saveDocument).toHaveBeenCalledOnceWith('c1', doc('Edited 2'), 4);
    expect(component.saveState()).toBe('saved');
    expect(component.editsPending()).toBeFalse();
  }));

  it('saves at once when the editor loses focus, and sends the new revision next time', fakeAsync(() => {
    create('GENERATED');
    service.saveDocument.and.returnValues(
      of({ document: doc('a'), documentRevision: 5 }),
      of({ document: doc('b'), documentRevision: 6 }),
    );

    component.onDocumentChange(doc('a'));
    component.flushDocument();
    component.onDocumentChange(doc('b'));
    tick(2000);

    expect(service.saveDocument.calls.argsFor(1)).toEqual(['c1', doc('b'), 5]);
  }));

  it('stops editing on a 409 (saved elsewhere) and offers a reload', fakeAsync(() => {
    create('GENERATED');
    service.saveDocument.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

    component.onDocumentChange(doc('mine'));
    tick(2000);
    component.onDocumentChange(doc('more'));
    tick(2000);

    expect(component.saveState()).toBe('conflict');
    expect(service.saveDocument).toHaveBeenCalledTimes(1);
    expect(snackbar).toHaveBeenCalled();
  }));

  it('keeps a failed edit to retry, and holds the download until it is saved', fakeAsync(() => {
    create('GENERATED');
    service.saveDocument.and.returnValues(
      throwError(() => new HttpErrorResponse({ status: 500 })),
      of({ document: doc('x'), documentRevision: 5 }),
    );

    component.onDocumentChange(doc('x'));
    tick(2000);
    expect(component.saveState()).toBe('failed');
    component.download();
    expect(service.downloadPdf).not.toHaveBeenCalled();

    component.flushDocument();
    expect(service.saveDocument.calls.argsFor(1)).toEqual(['c1', doc('x'), 4]);
    expect(component.saveState()).toBe('saved');
  }));

  it('keeps a failed text save visible (and Generate blocked) after a box save succeeds', fakeAsync(() => {
    create('DRAFT');
    service.saveDocument.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
    service.saveDraft.and.returnValue(of(view('DRAFT')));
    component.editor.set({ fields: {}, controls: { omNumber: new FormControl('F-2') } } as never);

    component.onDocumentChange(doc('x'));
    tick(2000);
    component.onFieldCommitted('omNumber');

    expect(component.saveState()).toBe('failed');
    expect(component.editsPending()).toBeTrue();
    expect(component.canGenerate()).toBeFalse();
    expect(component.generateHint()).toBe('Waiting for your latest changes to save');
  }));

  it('saves the last edit when the page is left before the autosave pause', () => {
    create('GENERATED');
    service.saveDocument.and.returnValue(of({ document: doc('late'), documentRevision: 5 }));

    component.onDocumentChange(doc('late'));
    fixture.destroy();

    expect(service.saveDocument).toHaveBeenCalledOnceWith('c1', doc('late'), 4);
  });

  it('does not reset while a save is in flight (its revision would be stale)', () => {
    create('DRAFT');
    service.saveDocument.and.returnValue(NEVER);

    component.onDocumentChange(doc('x'));
    component.flushDocument();
    component.confirmReset();

    expect(dialog.open).not.toHaveBeenCalled();
    expect(service.resetDocument).not.toHaveBeenCalled();
  });

  it('ignores edits and holds download / upload while a reset runs, so no autosave overwrites the reset', fakeAsync(() => {
    create('GENERATED');
    dialog.open.and.returnValue({ afterClosed: () => of(true) } as never);
    service.resetDocument.and.returnValue(NEVER);

    component.confirmReset();
    expect(component.resetting()).toBeTrue();
    component.onDocumentChange(doc('typed during reset'));
    tick(5000);

    expect(service.saveDocument).not.toHaveBeenCalled();
    expect(component.editsPending()).toBeTrue();
    component.download();
    expect(service.downloadPdf).not.toHaveBeenCalled();
  }));

  it('downloads on the saved revision and uploads the signed copy with the downloaded revision', () => {
    create('GENERATED');
    const pdf = new Subject<XviFcDownloadedFile>();
    service.downloadPdf.and.returnValue(pdf);
    service.downloadedRevision.and.returnValue(3);
    dialog.open.and.returnValue({ afterClosed: () => of(undefined) } as never);

    component.download();
    // The text is locked while the PDF is fetched, so no save can move the revision it was recorded at.
    expect(component.downloading()).toBeTrue();
    expect(component.editsPending()).toBeTrue();
    component.uploadSigned();
    expect(dialog.open).not.toHaveBeenCalled();

    pdf.complete();
    expect(component.downloading()).toBeFalse();
    component.uploadSigned();

    expect(service.downloadPdf).toHaveBeenCalledWith('o1', 4);
    expect(service.downloadedRevision).toHaveBeenCalledWith('o1', 4);
    const config = dialog.open.calls.mostRecent().args[1] as { data: { documentRevision: number } };
    expect(config.data.documentRevision).toBe(3);
  });

  describe('leaving the page', () => {
    function leave(): boolean | undefined {
      let result: boolean | undefined;
      component.canLeave().subscribe((ok) => (result = ok));
      TestBed.tick();
      return result;
    }

    it('leaves at once with nothing to save', () => {
      create('DRAFT');
      expect(leave()).toBeTrue();
      expect(confirm).not.toHaveBeenCalled();
    });

    it('saves the last edit first and leaves once it is saved', () => {
      create('DRAFT');
      const save = new Subject<{ document: JSONContent; documentRevision: number }>();
      service.saveDocument.and.returnValue(save);
      component.onDocumentChange(doc('typed'));

      let result: boolean | undefined;
      component.canLeave().subscribe((ok) => (result = ok));
      TestBed.tick();
      expect(service.saveDocument).toHaveBeenCalledOnceWith('c1', doc('typed'), 4);
      expect(result).toBeUndefined();

      save.next({ document: doc('typed'), documentRevision: 5 });
      TestBed.tick();
      expect(result).toBeTrue();
      expect(confirm).not.toHaveBeenCalled();
    });

    it('asks before leaving when the last edit could not be saved', () => {
      create('DRAFT');
      service.saveDocument.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      component.onDocumentChange(doc('typed'));

      expect(leave()).toBeFalse();
      expect(confirm).toHaveBeenCalledTimes(1);
    });

    it('asks once from the Back button: the guard lets that Back through, and asks for any other way out', () => {
      create('DRAFT');
      service.saveDocument.and.returnValue(throwError(() => new HttpErrorResponse({ status: 500 })));
      component.onDocumentChange(doc('typed'));
      const back = () => {
        let result: boolean | undefined;
        component.canGoBack().subscribe((ok) => (result = ok));
        TestBed.tick();
        return result;
      };

      expect(back()).toBeFalse();
      confirm.and.returnValue(of(true));
      expect(back()).toBeTrue();
      expect(confirm).toHaveBeenCalledTimes(2);

      const isGoingBack = spyOnProperty(TestBed.inject(BackNavigationService), 'isGoingBack').and.returnValue(true);
      expect(leave()).toBeTrue();
      expect(confirm).toHaveBeenCalledTimes(2);

      // That Back came to nothing: the edit is still unsaved, so the next way out must ask.
      isGoingBack.and.returnValue(false);
      confirm.and.returnValue(of(false));
      expect(leave()).toBeFalse();
      expect(confirm).toHaveBeenCalledTimes(3);
    });
  });

  it('blocks Generate on a conflict until the page is reloaded', fakeAsync(() => {
    create('DRAFT');
    service.saveDocument.and.returnValue(throwError(() => new HttpErrorResponse({ status: 409 })));

    component.onDocumentChange(doc('x'));
    tick(2000);

    expect(component.canGenerate()).toBeFalse();
    expect(component.generateHint()).toBe('Reload to see the latest version first');
  }));

  it('is editable as a draft (opened with Generate OM) and straight after Generate OM', () => {
    create('DRAFT');
    expect(component.editable()).toBeTrue();
    dialog.open.and.returnValue({ afterClosed: () => of('generate') } as never);
    service.generate.and.returnValue(of(view('GENERATED')));

    component.confirmGenerate();

    expect(component.editable()).toBeTrue();
    expect(component.document()).toEqual(doc('System OM'));
  });

  it('is read-only when a generated or signed OM is opened with View OM', () => {
    create('GENERATED');
    expect(component.editable()).toBeFalse();

    create('SIGNED_UPLOADED');
    expect(component.editable()).toBeFalse();
  });

  it('shows the boxes in the text as typed, and saves a picked date as that calendar day', () => {
    create('DRAFT');
    service.saveDraft.and.returnValue(of(view('DRAFT')));
    const omDate = new FormControl<unknown>(new Date(2026, 11, 9));
    component.editor.set({ fields: {}, controls: { omNumber: new FormControl('F-9'), omDate } } as never);

    expect(component.chipValues()).toEqual({ omNumber: 'F-9', omDate: '2026-12-09T00:00:00.000Z' });

    component.onFieldCommitted('omDate');
    expect(service.saveDraft).toHaveBeenCalledWith('c1', { omDate: '2026-12-09T00:00:00.000Z' });
  });
});
