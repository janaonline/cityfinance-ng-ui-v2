import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { OmGenerationService } from './om-generation.service';

describe('OmGenerationService', () => {
  let service: OmGenerationService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(OmGenerationService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('lists verified letters for the year and installment 1, unwrapping the envelope', () => {
    let result: unknown;
    service.getStates('y1').subscribe((r) => (result = r));

    http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/y1/1')).flush({ success: true, data: { states: [] } });

    expect(result).toEqual({ states: [] });
  });

  it('PATCHes only the boxes that changed', () => {
    service.saveDraft('c1', { omNumber: 'F-1/2026' }).subscribe();

    const req = http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/letter/c1/draft'));
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ omNumber: 'F-1/2026' });
    req.flush({ success: true, data: {} });
  });

  it('generates and returns the editor view', () => {
    let result: unknown;
    service.generate('c1').subscribe((v) => (result = v));

    const req = http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/letter/c1/generate'));
    expect(req.request.method).toBe('POST');
    req.flush({ success: true, data: { omId: 'o1', documentRevision: 0 } });

    expect(result).toEqual({ omId: 'o1', documentRevision: 0 });
  });

  it('PUTs the edited document with the revision it was edited from, and POSTs a reset', () => {
    const document = { type: 'doc', content: [] };
    service.saveDocument('c1', document, 2).subscribe();
    const save = http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/letter/c1/document'));
    expect(save.request.method).toBe('PUT');
    expect(save.request.body).toEqual({ document, revision: 2 });
    save.flush({ success: true, data: { document, documentRevision: 3 } });

    service.resetDocument('c1', 3).subscribe();
    const reset = http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/letter/c1/document/reset'));
    expect(reset.request.method).toBe('POST');
    expect(reset.request.body).toEqual({ revision: 3 });
    reset.flush({ success: true, data: { document, documentRevision: 4 } });
  });

  it('PUTs the signed OM file reference', () => {
    const file = {
      originalName: 'om.pdf',
      path: 'mohua/om/om.pdf',
      mimeType: 'application/pdf',
      sizeKb: 120,
      pageCount: 3,
    };
    service.uploadSignedFile('o1', file, 3).subscribe();

    const req = http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/o1/signed-file'));
    expect(req.request.method).toBe('PUT');
    expect(req.request.params.get('documentRevision')).toBe('3');
    expect(req.request.body).toEqual(file);
    req.flush({ success: true, data: {} });
  });

  it('remembers the revision of the downloaded PDF for the signed upload, else falls back', () => {
    localStorage.removeItem('xvifc-om-downloaded-revision:o9');
    expect(service.downloadedRevision('o9', 7)).toBe(7);

    service.downloadPdf('o9', 4).subscribe();
    http.expectOne((r) => r.url.endsWith('xvi-fc/mohua/om/o9/pdf')).flush(new Blob(['%PDF']));

    expect(service.downloadedRevision('o9', 7)).toBe(4);
    localStorage.removeItem('xvifc-om-downloaded-revision:o9');
  });
});
