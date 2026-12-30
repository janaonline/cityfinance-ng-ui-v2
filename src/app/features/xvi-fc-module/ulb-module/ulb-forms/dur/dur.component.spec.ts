import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { AuthPermissionService } from '../../../../../core/auth/auth-permission.service';
import { UtilityService } from '../../../../../core/services/utility.service';
import { FileService } from '../../../../../shared/dynamic-form/components/file/file.service';
import { DurComponent, LOCKED_BANNER_MESSAGE, durEffectiveDecision } from './dur.component';

describe('DurComponent LOCKED_BANNER_MESSAGE', () => {
  it('shows an exemption-specific message for EXEMPTED_ACKNOWLEDGED (12)', () => {
    expect(LOCKED_BANNER_MESSAGE[12]).toBe(
      'Your ULB has been exempted from this requirement. No submission is needed.',
    );
  });

  it('still has the pre-existing messages for the other locked statuses', () => {
    expect(LOCKED_BANNER_MESSAGE[3]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[5]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[7]).toBeDefined();
    expect(LOCKED_BANNER_MESSAGE[8]).toBeDefined();
  });
});

describe('durEffectiveDecision', () => {
  const approved = { status: 'APPROVED' as const, note: null };

  it('treats every returned status as RETURNED, though stateDecision stays APPROVED after a MoHUA, PMU or SO return', () => {
    for (const status of [4, 6, 14, 16]) {
      expect(durEffectiveDecision(status, approved)?.status).withContext(String(status)).toBe('RETURNED');
    }
  });

  it("keeps the State's decision on any other status", () => {
    expect(durEffectiveDecision(8, approved)).toBe(approved);
    expect(durEffectiveDecision(15, approved)).toBe(approved);
    expect(durEffectiveDecision(2, null)).toBeNull();
  });

  it('locks 15 with the MoHUA wording, as 5', () => {
    expect(LOCKED_BANNER_MESSAGE[15]).toBe(LOCKED_BANNER_MESSAGE[5]);
  });
});

describe('DurComponent replacing a passed file', () => {
  const GATES = ['upload', 'reupload', 'retry', 'delete'].map((action) => ({
    docKey: null,
    scope: 'document',
    role: 'ULB',
    action,
    statusIds: [1, 2, 4, 6, 14, 16],
  }));
  let dialogResult: string;
  let dialog: { open: jasmine.Spy };
  let snackbar: jasmine.Spy;
  let post: jasmine.Spy;
  let get: jasmine.Spy;

  const savedDoc = (docId: string, left: number, versionLabel = 'v2') => ({
    docId,
    processingStatus: 'PASSED',
    manualReviewDecision: null,
    passedReplacementsLeft: left,
    currentUpload: {
      uploadId: `${docId}-${versionLabel}`,
      versionLabel,
      uploadedAt: '2026-12-22T14:17:00.000Z',
      file: { originalName: `${docId}.pdf`, sizeKb: 268, fileUrl: 'https://files.example.com/x.pdf' },
      ocrInfo: { validationStatus: 'PASS', failedChecks: [] },
    },
  });

  const returnedForm = (...documents: ReturnType<typeof savedDoc>[]) => ({
    id: 'dur1',
    currentFormStatus: 4,
    stateDecision: { status: 'RETURNED', note: null },
    mohuaDecision: null,
    passedReplacementsLimit: 3,
    documents,
  });

  /** Both files passed; the tied file has `left` replacements left and the untied file has none. */
  async function render(status: number, left: number, tiedVersion = 'v2') {
    const form = {
      id: 'dur1',
      currentFormStatus: status,
      currentFormStatusLabel: '',
      stateDecision: { status: status === 4 ? 'RETURNED' : 'APPROVED', note: null },
      mohuaDecision: null,
      passedReplacementsLimit: 3,
      documents: [savedDoc('tiedGrant', left, tiedVersion), savedDoc('untiedGrant', 0)],
    };
    get.and.callFake((url: string) =>
      of({ data: url.includes('action-gates') ? GATES : url.includes('form-config') ? { data: [] } : form }),
    );
    const params = convertToParamMap({ yearId: 'y1', entityId: 'u1' });
    TestBed.configureTestingModule({
      imports: [DurComponent],
      providers: [
        { provide: HttpClient, useValue: { get, post } },
        { provide: Router, useValue: { navigate: () => undefined } },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: params }, parent: null } },
        {
          provide: AuthPermissionService,
          useValue: { canUploadDocuments: () => true, canSubmitToStateDma: () => true },
        },
        { provide: UtilityService, useValue: { triggerSnackbar: snackbar } },
        { provide: FileService, useValue: { getSignedUrls: () => of([{ url: 'https://s3.example.com', path: 'k' }]) } },
      ],
    }).overrideProvider(MatDialog, { useValue: dialog });
    const fixture = TestBed.createComponent(DurComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const component = fixture.componentInstance;
    const card = () => fixture.nativeElement.querySelector('.dur-upload-row') as HTMLElement;
    const picker = spyOn(fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement, 'click');
    return {
      fixture,
      component,
      card,
      picker,
      note: () => card().querySelector('.attempts-remaining-note')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      reupload: () => card().querySelector<HTMLButtonElement>('.doc-action-btn--reupload'),
      setTied: (change: Partial<ReturnType<DurComponent['documents']>[number]>) => {
        component.documents.update((docs) => docs.map((d) => (d.id === 'tiedGrant' ? { ...d, ...change } : d)));
        fixture.detectChanges();
      },
      /** Confirms the popup, then picks `file` for the tied grant. */
      replaceWith: async (file: File) => {
        card().querySelector<HTMLButtonElement>('.doc-action-btn--reupload')!.click();
        await fixture.whenStable();
        await component.onFileSelected({ target: { files: [file] } } as unknown as Event);
        fixture.detectChanges();
      },
    };
  }

  const pdf = () => new File(['%PDF-'], 'new.pdf', { type: 'application/pdf' });
  const passFileCheck = (component: DurComponent) =>
    spyOn(component as unknown as { checkFileValidity: () => Promise<null> }, 'checkFileValidity').and.resolveTo(null);

  beforeEach(() => {
    dialogResult = 'replace';
    dialog = { open: jasmine.createSpy('open').and.callFake(() => ({ afterClosed: () => of(dialogResult) })) };
    snackbar = jasmine.createSpy('triggerSnackbar');
    post = jasmine.createSpy('post');
    get = jasmine.createSpy('get');
    spyOn(localStorage, 'getItem').and.callFake((key) => (key === 'userData' ? '{"state":"s1","ulb":"u1"}' : null));
    spyOn(console, 'error');
  });

  for (const [left, text] of [
    [3, 'You can replace this file up to 3 times before you submit.'],
    [2, 'You can replace this file 2 more times before you submit.'],
    [1, 'You can replace this file 1 more time before you submit.'],
  ] as const) {
    it(`shows Re-upload and how many replacements are left: ${left}`, async () => {
      const page = await render(4, left);

      expect(page.note()).toBe(text);
      expect(page.reupload()).not.toBeNull();
      expect(page.card().classList).toContain('dur-upload-row--needs-reupload');
    });
  }

  for (const status of [4, 6, 14, 16]) {
    it(`at ${status}, hides Re-upload and the highlight once the limit is used up`, async () => {
      const page = await render(status, 0);

      expect(page.note()).toBe(
        'You have replaced this file 3 times, which is the limit. If the file is correct, submit the form. ' +
          'If it still needs to change, email 16fc.grant@cityfinance.in.',
      );
      expect(page.reupload()).toBeNull();
      expect(page.card().classList).not.toContain('dur-upload-row--needs-reupload');
      expect(page.component.allPassed()).toBeTrue();
    });
  }

  it('keeps the locked note on a form that is not returned', async () => {
    const page = await render(2, 0);

    expect(page.note()).toBe(
      'This document has passed validation and is locked. Email 16fc.grant@cityfinance.in if it needs to change.',
    );
    expect(page.reupload()).toBeNull();
  });

  for (const [left, text] of [
    [3, 'After this, you can replace it 2 more times before you submit.'],
    [2, 'After this, you can replace it 1 more time before you submit.'],
    [1, 'This is the last time you can replace it. After this, the file is locked.'],
  ] as const) {
    it(`asks before replacing, with ${left} left`, async () => {
      const page = await render(4, left);
      page.reupload()!.click();
      await page.fixture.whenStable();

      expect(dialog.open.calls.mostRecent().args[1].data.description).toContain(text);
      expect(page.picker).toHaveBeenCalledTimes(1);
    });
  }

  it('does not open the file picker on Cancel', async () => {
    dialogResult = 'cancel';
    const page = await render(4, 3);
    page.reupload()!.click();
    await page.fixture.whenStable();

    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(page.picker).not.toHaveBeenCalled();
  });

  it('keeps the passed file when the new file fails the file check', async () => {
    const page = await render(4, 3);
    await page.replaceWith(new File(['x'], 'notes.txt', { type: 'text/plain' }));

    expect(snackbar.calls.mostRecent().args[0]).toBe('Please upload a PDF file only.');
    expect(page.card().textContent).toContain('tiedGrant.pdf');
    expect(page.component.allPassed()).toBeTrue();
  });

  it('locks the card while the new file is being checked, so a second file cannot be picked', async () => {
    const page = await render(4, 3);
    let finishCheck!: (message: string | null) => void;
    const checkStarted = new Promise<void>((started) =>
      spyOn(
        page.component as unknown as { checkFileValidity: () => Promise<string | null> },
        'checkFileValidity',
      ).and.callFake(() => {
        started();
        return new Promise((resolve) => (finishCheck = resolve));
      }),
    );

    const replacing = page.replaceWith(pdf());
    await checkStarted;
    page.fixture.detectChanges();
    expect(page.component.documents()[0].status).toBe('uploading');
    expect(page.reupload()).toBeNull();
    expect(page.component.canConfirmSubmit()).toBeFalse();

    finishCheck('This PDF appears to be blank.');
    await replacing;
    expect(snackbar.calls.mostRecent().args[0]).toBe('This PDF appears to be blank.');
    expect(page.card().textContent).toContain('tiedGrant.pdf');
    expect(page.component.canConfirmSubmit()).toBeTrue();
  });

  it('keeps the details of a failed file when the new file fails the file check', async () => {
    const page = await render(4, 3);
    page.setTied({ status: 'failed', failedChecks: ['Signature missing'] });
    page.component.triggerUpload('tiedGrant');
    await page.component.onFileSelected({
      target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] },
    } as unknown as Event);

    const [tied] = page.component.documents();
    expect([tied.status, tied.validationError]).toEqual(['error', 'Please upload a PDF file only.']);
    expect([tied.uploadId, tied.failedChecks]).toEqual(['tiedGrant-v2', ['Signature missing']]);
  });

  it('frees the old preview once the new file is saved', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    page.setTied({ localPreviewUrl: 'blob:old' });
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 200 }));
    spyOn(URL, 'createObjectURL').and.returnValue('blob:new');
    const revoke = spyOn(URL, 'revokeObjectURL');
    const saved = { durId: 'dur1', uploadId: 'n', version: 3, versionLabel: 'v3', uploadedAt: '2026-12-30T00:00:00Z' };
    post.and.returnValue(of({ data: saved }));
    await page.replaceWith(pdf());

    expect(revoke).toHaveBeenCalledOnceWith('blob:old');
    expect(page.component.documents()[0].localPreviewUrl).toBe('blob:new');
  });

  it('keeps the preview when a re-read finds the same upload, and frees it when the upload differs', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    page.setTied({ localPreviewUrl: 'blob:old' });
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 500 }));
    const revoke = spyOn(URL, 'revokeObjectURL');

    await page.replaceWith(pdf());
    expect(revoke).not.toHaveBeenCalled();
    expect(page.component.documents()[0].localPreviewUrl).toBe('blob:old');

    // Another tab replaced the file meanwhile.
    get.and.returnValue(of({ data: returnedForm(savedDoc('tiedGrant', 2, 'v3'), savedDoc('untiedGrant', 0)) }));
    await page.replaceWith(pdf());
    expect(revoke).toHaveBeenCalledOnceWith('blob:old');
    expect(page.component.documents()[0].localPreviewUrl).toBeNull();
  });

  it('keeps the passed file when the S3 upload fails', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 500 }));
    await page.replaceWith(pdf());

    expect(snackbar.calls.mostRecent().args[0]).toBe('Upload failed. Your earlier file is unchanged.');
    expect(post).not.toHaveBeenCalled();
    expect(page.card().textContent).toContain('tiedGrant.pdf');
    expect(page.component.allPassed()).toBeTrue();
  });

  it('keeps Submit off while the other file is still uploading, when a replacement fails', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    page.component.documents.update((docs) =>
      docs.map((d) => (d.id === 'untiedGrant' ? { ...d, status: 'uploading' as const } : d)),
    );
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 500 }));
    await page.replaceWith(pdf());

    expect(page.component.documents().map((d) => d.status)).toEqual(['passed', 'uploading']);
    expect(page.component.canConfirmSubmit()).toBeFalse();
    expect(page.component.hasProcessingDocs()).toBeTrue();
    expect(page.card().textContent).toContain('tiedGrant.pdf');
  });

  it('keeps an upload that was confirmed while the form was being re-read', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    const setUntied = (change: { status: 'uploading' | 'processing'; versionLabel?: string; uploadId?: string }) =>
      page.component.documents.update((docs) => docs.map((d) => (d.id === 'untiedGrant' ? { ...d, ...change } : d)));
    const response = new Subject<unknown>();
    const reReadSent = new Promise<void>((resolve) =>
      get.and.callFake(() => {
        resolve();
        return response;
      }),
    );
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 500 }));

    setUntied({ status: 'uploading' });
    const failedReplacement = page.replaceWith(pdf());
    await reReadSent;
    setUntied({ status: 'processing', versionLabel: 'v3', uploadId: 'untiedGrant-v3' });
    // Read before the untied upload was saved, so it still has that card's old file.
    response.next({ data: returnedForm(savedDoc('tiedGrant', 2), savedDoc('untiedGrant', 0)) });
    response.complete();
    await failedReplacement;

    const [tied, untied] = page.component.documents();
    expect([untied.status, untied.versionLabel, untied.uploadId]).toEqual(['processing', 'v3', 'untiedGrant-v3']);
    expect(page.component.canConfirmSubmit()).toBeFalse();
    // The card that did not change still takes the response.
    expect([tied.status, tied.passedReplacementsLeft]).toEqual(['passed', 2]);
  });

  it('re-reads the form after an API refusal, and leaves the message to the interceptor', async () => {
    const page = await render(4, 1);
    passFileCheck(page.component);
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 200 }));
    // Another tab used the last replacement meanwhile.
    post.and.callFake(() => {
      get.and.returnValue(of({ data: returnedForm(savedDoc('tiedGrant', 0, 'v5'), savedDoc('untiedGrant', 0)) }));
      return throwError(() => new HttpErrorResponse({ status: 409 }));
    });
    await page.replaceWith(pdf());

    expect(snackbar).not.toHaveBeenCalled();
    expect(page.card().textContent).toContain('v5');
    expect(page.reupload()).toBeNull();
    expect(page.component.allPassed()).toBeTrue();
  });

  it('shows the connection message when the request never reached the server', async () => {
    const page = await render(4, 3);
    passFileCheck(page.component);
    spyOn(window, 'fetch').and.resolveTo(new Response(null, { status: 200 }));
    // The interceptor turns a lost connection into this plain object and shows nothing itself.
    post.and.returnValue(throwError(() => ({ error: { message: 'Failed to connect with Server' } })));
    await page.replaceWith(pdf());

    expect(snackbar.calls.mostRecent().args[0]).toBe('Failed to connect with Server');
    expect(page.component.allPassed()).toBeTrue();
  });
});
