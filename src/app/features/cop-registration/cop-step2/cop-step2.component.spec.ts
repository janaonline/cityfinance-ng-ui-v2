import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed, fakeAsync, flush } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Subject, of, throwError } from 'rxjs';

import { CopUlbOption } from '../cop-registration.models';
import { CopRegistrationService } from '../cop-registration.service';
import {
  COP_TEST_KA,
  COP_TEST_MH,
  COP_TEST_OPTIONS as OPTIONS,
  COP_TEST_PROFILE_TOKEN as TOKEN,
  COP_TEST_ULB_BLR,
  COP_TEST_ULB_PUNE,
} from '../testing/cop-test-data';
import { CopStep2Component } from './cop-step2.component';

describe('CopStep2Component', () => {
  let fixture: ComponentFixture<CopStep2Component>;
  let component: CopStep2Component;
  let api: jasmine.SpyObj<CopRegistrationService>;

  /** The ULB lookup: Pune for Maharashtra, Bengaluru for Karnataka. */
  const ulbsOf = (ids: string[]) =>
    of(
      [
        { _id: COP_TEST_ULB_PUNE, name: 'Pune Municipal Corporation', state: COP_TEST_MH },
        { _id: COP_TEST_ULB_BLR, name: 'Bruhat Bengaluru Mahanagara Palike', state: COP_TEST_KA },
      ].filter((u) => ids.includes(u.state)),
    );

  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const text = (): string => el().textContent ?? '';

  function fillState1(): void {
    component.blocks.STATE_1.patchValue({
      stateIds: [COP_TEST_MH],
      ulbIds: [COP_TEST_ULB_PUNE],
      areas: ['Municipal Budgeting'],
      description: 'Prepared the budget.',
    });
  }

  beforeEach(async () => {
    api = jasmine.createSpyObj('CopRegistrationService', ['getUlbs', 'completeProfile']);
    api.getUlbs.and.callFake(ulbsOf);
    api.completeProfile.and.returnValue(of({ email: 'asha@example.com', replyDays: 15 }));

    await TestBed.configureTestingModule({
      imports: [CopStep2Component],
      providers: [provideNoopAnimations(), { provide: CopRegistrationService, useValue: api }],
    }).compileComponents();

    fixture = TestBed.createComponent(CopStep2Component);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('options', OPTIONS);
    fixture.componentRef.setInput('token', TOKEN);
    fixture.componentRef.setInput('holder', { name: 'Asha Rao', email: 'asha@example.com' });
    fixture.detectChanges();
  });

  it('greets the person and opens only State 1', () => {
    expect(text()).toContain('Registered as Asha Rao (asha@example.com).');
    expect(el().querySelectorAll('app-cop-work-block').length).toBe(1);
    expect(text()).toContain('Add State 2');
  });

  it('names only States in work blocks, not Union Territories', () => {
    expect(component.workStates().map((s) => s.code)).toEqual(['MH', 'KA']);
  });

  it('opens State 2, State 3, then Others, and removing one empties it', fakeAsync(() => {
    component.addBlock();
    component.addBlock();
    component.addBlock();
    fixture.detectChanges();
    flush();
    expect(component.open()).toEqual(['STATE_1', 'STATE_2', 'STATE_3', 'OTHERS']);
    expect(text()).not.toContain('Add ');

    component.blocks.STATE_2.patchValue({ description: 'x' });
    component.removeBlock('STATE_2');
    fixture.detectChanges();
    flush();
    expect(component.open()).toEqual(['STATE_1', 'STATE_3', 'OTHERS']);
    expect(component.blocks.STATE_2.controls.description.value).toBe('');
    expect(text()).toContain('Add State 2');
  }));

  it('requires State 1 in full', fakeAsync(() => {
    component.submit();
    fixture.detectChanges();
    flush();

    expect(component.errors()).toEqual({
      'workBlocks.STATE_1.stateIds': 'Choose a State.',
      'workBlocks.STATE_1.ulbIds': 'Select at least one ULB.',
      'workBlocks.STATE_1.areas': 'Select at least one area of work.',
      'workBlocks.STATE_1.description': 'Describe your work with the ULBs.',
    });
    expect(component.attention()).toBe('4 answers need attention. Each one is marked in red.');
    expect(api.completeProfile).not.toHaveBeenCalled();
  }));

  it('skips a blank optional block but checks a partly filled one', fakeAsync(() => {
    fillState1();
    component.addBlock();
    component.addBlock();
    component.blocks.STATE_3.patchValue({ stateIds: [COP_TEST_KA] });

    component.submit();
    flush();

    expect(Object.keys(component.errors())).toEqual([
      'workBlocks.STATE_3.ulbIds',
      'workBlocks.STATE_3.areas',
      'workBlocks.STATE_3.description',
    ]);
  }));

  it('needs "Please specify" when Other is ticked, and clears an error when the answer changes', fakeAsync(() => {
    fillState1();
    component.blocks.STATE_1.patchValue({ areas: ['Other'] });
    component.submit();
    flush();
    expect(component.errors()['workBlocks.STATE_1.areasOther']).toBe('Specify the other area of work.');

    component.blocks.STATE_1.controls.areasOther.setValue('Tax mapping');
    expect(component.errors()['workBlocks.STATE_1.areasOther']).toBeUndefined();
  }));

  it('loads the ULBs of the chosen State and drops ticks that no longer apply', () => {
    fillState1();
    fixture.detectChanges();
    expect(api.getUlbs).toHaveBeenCalledWith([COP_TEST_MH]);

    component.blocks.STATE_1.controls.stateIds.setValue([COP_TEST_KA]);
    expect(component.blocks.STATE_1.controls.ulbIds.value).toEqual([]);
  });

  it('takes only a LinkedIn link', fakeAsync(() => {
    fillState1();
    component.linkedin.setValue('https://example.com/asha');
    component.submit();
    flush();
    expect(component.errors()['linkedin']).toContain('Enter a LinkedIn link');
  }));

  it('refuses a CV that is not a PDF or is over 5 MB, and shows a good one with Remove', fakeAsync(() => {
    const pick = (file: File) => {
      const input = { files: [file], value: 'x' } as unknown as HTMLInputElement;
      component.onCvChange({ target: input } as unknown as Event);
      return input;
    };

    expect(pick(new File(['x'], 'cv.docx')).value).toBe('');
    expect(component.errorFor('cv')).toBe('This file is not a PDF. Choose a PDF file.');

    const big = new File(['x'], 'cv.pdf');
    Object.defineProperty(big, 'size', { value: 6 * 1024 * 1024 });
    pick(big);
    expect(component.errorFor('cv')).toBe('This file is larger than 5 MB. Choose a smaller PDF.');

    pick(new File(['%PDF-1.7'], 'cv.pdf'));
    fixture.detectChanges();
    flush();
    expect(component.errorFor('cv')).toBe('');
    expect(text()).toContain('cv.pdf (0.0 MB)');
    expect(el().querySelector('[aria-label="Remove file"]')).not.toBeNull();
  }));

  it('sends the open, filled blocks and the optional answers, then reports it saved', fakeAsync(() => {
    const saved = jasmine.createSpy('saved');
    component.saved.subscribe(saved);
    fillState1();
    component.addBlock(); // State 2 left blank: not sent
    component.addBlock();
    component.addBlock();
    component.blocks.OTHERS.patchValue({
      stateIds: [COP_TEST_MH, COP_TEST_KA],
      ulbIds: [COP_TEST_ULB_BLR],
      areas: ['GIS mapping'],
      description: 'Mapped wards.',
    });
    component.engagement.setValue('Part-time advisory');
    component.linkedin.setValue(' www.linkedin.com/in/asha ');

    component.submit();
    flush();

    const [payload, cv] = api.completeProfile.calls.mostRecent().args;
    expect(payload).toEqual({
      token: TOKEN,
      workBlocks: [
        {
          slot: 'STATE_1',
          stateIds: [COP_TEST_MH],
          ulbIds: [COP_TEST_ULB_PUNE],
          areas: ['Municipal Budgeting'],
          description: 'Prepared the budget.',
        },
        {
          slot: 'OTHERS',
          stateIds: [COP_TEST_MH, COP_TEST_KA],
          ulbIds: [COP_TEST_ULB_BLR],
          areas: ['GIS mapping'],
          description: 'Mapped wards.',
        },
      ],
      engagement: 'Part-time advisory',
      linkedin: 'www.linkedin.com/in/asha',
    });
    expect(cv).toBeNull();
    expect(saved).toHaveBeenCalledWith({ email: 'asha@example.com', replyDays: 15 });
  }));

  it("shows the API's field errors where they belong", fakeAsync(() => {
    fillState1();
    api.completeProfile.and.returnValue(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 400,
            error: {
              code: 'COP_INVALID_FIELDS',
              message: 'Select ULBs of the chosen State.',
              data: {
                fields: ['workBlocks.STATE_1.ulbIds'],
                errors: { 'workBlocks.STATE_1.ulbIds': 'Select ULBs of the chosen State.' },
              },
            },
          }),
      ),
    );
    component.submit();
    flush();
    expect(component.blockErrors('STATE_1')).toEqual({ ulbIds: 'Select ULBs of the chosen State.' });
  }));

  it('unticks ULBs of a State that is no longer chosen at once, before the new list arrives', () => {
    fillState1();
    const pending = new Subject<CopUlbOption[]>();
    api.getUlbs.and.returnValue(pending);

    component.blocks.STATE_1.controls.stateIds.setValue([COP_TEST_KA]);
    expect(component.blocks.STATE_1.controls.ulbIds.value).toEqual([]);
  });

  it('keeps the ticks when a ULB lookup fails, and Retry loads the list again', fakeAsync(() => {
    component.addBlock();
    component.addBlock();
    component.addBlock();
    fixture.detectChanges();
    flush();
    const others = component.blocks.OTHERS.controls;
    others.stateIds.setValue([COP_TEST_MH]);
    others.ulbIds.setValue([COP_TEST_ULB_PUNE]);

    api.getUlbs.and.returnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
    others.stateIds.setValue([COP_TEST_MH, COP_TEST_KA]);
    fixture.detectChanges();

    // A failure is not an empty list: Pune (Maharashtra is still chosen) stays ticked.
    expect(others.ulbIds.value).toEqual([COP_TEST_ULB_PUNE]);
    expect(text()).toContain('The ULB list could not load.');
    const retry = el().querySelector<HTMLButtonElement>('#cop-wb-others .cop-retry')!;
    expect(retry.textContent?.trim()).toBe('Retry');

    api.getUlbs.and.callFake(ulbsOf);
    retry.click();
    fixture.detectChanges();
    expect(api.getUlbs).toHaveBeenCalledWith([COP_TEST_MH, COP_TEST_KA]);
    expect(text()).not.toContain('The ULB list could not load.');
    expect(others.ulbIds.value).toEqual([COP_TEST_ULB_PUNE]);
    expect(text()).toContain('Bruhat Bengaluru Mahanagara Palike');
  }));

  it('does not add or remove blocks while submitting, and drops errors for a block no longer shown', fakeAsync(() => {
    fillState1();
    component.addBlock();
    fixture.detectChanges();
    flush();
    component.blocks.STATE_2.patchValue({ description: 'Partly filled.' });
    const pending = new Subject<never>();
    api.completeProfile.and.returnValue(pending);
    // Valid enough to send: State 2 is checked by the API here.
    spyOn(component as unknown as { check: () => object }, 'check').and.returnValue({});

    component.submit();
    fixture.detectChanges();
    expect(el().querySelector<HTMLButtonElement>('.cop-add')!.disabled).toBeTrue();
    expect(el().querySelector<HTMLButtonElement>('#cop-wb-state_2 .cop-remove')!.disabled).toBeTrue();
    component.removeBlock('STATE_2');
    component.addBlock();
    expect(component.open()).toEqual(['STATE_1', 'STATE_2']);

    // Should a block still go away meanwhile, its errors from the answer are not kept.
    component.open.set(['STATE_1']);
    pending.error(
      new HttpErrorResponse({
        status: 400,
        error: {
          code: 'COP_INVALID_FIELDS',
          message: 'Check State 2.',
          data: { errors: { 'workBlocks.STATE_2.ulbIds': 'Select at least one ULB.' } },
        },
      }),
    );
    flush();
    expect(component.errors()['workBlocks.STATE_2.ulbIds']).toBeUndefined();
  }));

  it('ties each error to its answer for screen readers', fakeAsync(() => {
    component.linkedin.setValue('https://example.com/asha');
    component.submit();
    fixture.detectChanges();
    flush();
    fixture.detectChanges();

    const linkedin = el().querySelector<HTMLInputElement>('#cop-linkedin')!;
    expect(linkedin.getAttribute('aria-invalid')).toBe('true');
    expect(linkedin.getAttribute('aria-describedby')).toContain('cop-linkedin-err');
    expect(el().querySelector('#cop-linkedin-err')?.textContent).toContain('Enter a LinkedIn link');

    // An empty required box is announced as required (aria-required) rather than invalid, by Material.
    const desc = el().querySelector<HTMLTextAreaElement>('#cop-wb-state_1-desc')!;
    expect(desc.getAttribute('aria-describedby')).toContain('cop-wb-state_1-desc-err');
    const areas = el().querySelector('#cop-wb-state_1 .cop-checks')!;
    expect(areas.getAttribute('aria-invalid')).toBe('true');
    expect(areas.getAttribute('aria-describedby')).toBe('cop-wb-state_1-area-err');
    const ulbList = el().querySelector('#cop-wb-state_1 .cop-pick-list')!;
    expect(ulbList.getAttribute('aria-invalid')).toBe('true');
    expect(ulbList.getAttribute('aria-describedby')).toContain('cop-wb-state_1-ulb-err');
  }));

  it('reports a link that stopped working', fakeAsync(() => {
    const failed = jasmine.createSpy('linkFailed');
    component.linkFailed.subscribe(failed);
    fillState1();
    api.completeProfile.and.returnValue(
      throwError(() => new HttpErrorResponse({ status: 400, error: { code: 'COP_LINK_EXPIRED' } })),
    );
    component.submit();
    flush();
    expect(failed).toHaveBeenCalledWith('COP_LINK_EXPIRED');
  }));
});
