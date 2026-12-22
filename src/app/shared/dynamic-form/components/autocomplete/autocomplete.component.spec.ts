import { ComponentFixture, TestBed, fakeAsync, tick } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatAutocompleteSelectedEvent } from '@angular/material/autocomplete';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { environment } from '../../../../../environments/environment';
import { FieldConfig } from '../../field.interface';
import { AutocompleteComponent } from './autocomplete.component';

describe('AutocompleteComponent', () => {
  let component: AutocompleteComponent;
  let fixture: ComponentFixture<AutocompleteComponent>;
  let httpMock: HttpTestingController;

  function createField(overrides: Partial<FieldConfig> = {}): FieldConfig {
    return {
      key: 'ulb',
      label: 'ULB',
      formFieldType: 'autocomplete',
      validations: [],
      remoteSearch: { endpoint: 'master/ulb', extraParams: { isActive: true } },
      ...overrides,
    } as FieldConfig;
  }

  function createGroup(key = 'ulb', value: string | null = null): FormGroup {
    return new FormGroup({ [key]: new FormControl(value) });
  }

  function setup(field: FieldConfig, group: FormGroup): void {
    fixture = TestBed.createComponent(AutocompleteComponent);
    component = fixture.componentInstance;
    component.field = field;
    component.group = group;
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AutocompleteComponent, ReactiveFormsModule, NoopAnimationsModule, HttpClientTestingModule],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('makes no HTTP call below the minLength threshold', fakeAsync(() => {
    setup(createField(), createGroup());

    component.searchCtrl.setValue('a');
    tick(300);

    httpMock.expectNone(() => true);
    expect(component.results()).toEqual([]);
  }));

  it('debounces and fires exactly one call once the user pauses typing', fakeAsync(() => {
    setup(createField(), createGroup());

    component.searchCtrl.setValue('ag');
    tick(100);
    component.searchCtrl.setValue('agr');
    tick(100);
    component.searchCtrl.setValue('agra');
    tick(300);

    const req = httpMock.expectOne(
      (r) => r.url === `${environment.api.url2}master/ulb` && r.params.get('search') === 'agra',
    );
    expect(req.request.params.get('isActive')).toBe('true');
    expect(req.request.params.get('limit')).toBe('10');
    req.flush({
      success: true,
      data: { data: [{ _id: 'ulb-1', name: 'Agra' }], page: 1, limit: 10, total: 1, pages: 1 },
    });
    tick();

    expect(component.results()).toEqual([{ id: 'ulb-1', label: 'Agra' }]);
  }));

  it('selecting an option sets the real control to the plain id, not an object', fakeAsync(() => {
    const group = createGroup();
    setup(createField(), group);

    component.searchCtrl.setValue('agra');
    tick(300);
    httpMock
      .expectOne(() => true)
      .flush({
        success: true,
        data: { data: [{ _id: 'ulb-1', name: 'Agra' }], page: 1, limit: 10, total: 1, pages: 1 },
      });
    tick();

    component.onOptionSelected({ option: { value: 'ulb-1' } } as any);

    expect(group.controls['ulb'].value).toBe('ulb-1');
    expect(component.searchCtrl.value).toBe('Agra');
  }));

  it('a failed search yields an empty result list, not a thrown error', fakeAsync(() => {
    setup(createField(), createGroup());

    component.searchCtrl.setValue('agra');
    tick(300);
    httpMock.expectOne(() => true).error(new ProgressEvent('network error'));
    tick();

    expect(component.results()).toEqual([]);
    expect(component.loading()).toBeFalse();
  }));

  it('blur without a matching selection clears both the text and the control', fakeAsync(() => {
    const group = createGroup('ulb', 'stale-id');
    setup(createField(), group);

    component.searchCtrl.setValue('something typed but never picked', { emitEvent: false });
    component.onBlur();

    expect(group.controls['ulb'].value).toBeNull();
    expect(component.searchCtrl.value).toBe('');
  }));

  it('blur after a genuine selection leaves the control untouched', fakeAsync(() => {
    const group = createGroup();
    setup(createField(), group);

    component.searchCtrl.setValue('agra');
    tick(300);
    httpMock
      .expectOne(() => true)
      .flush({
        success: true,
        data: { data: [{ _id: 'ulb-1', name: 'Agra' }], page: 1, limit: 10, total: 1, pages: 1 },
      });
    tick();
    component.onOptionSelected({ option: { value: 'ulb-1' } } as any);

    component.onBlur();

    expect(group.controls['ulb'].value).toBe('ulb-1');
    expect(component.searchCtrl.value).toBe('Agra');
  }));

  it('makes no HTTP calls for a field without a remoteSearch config', fakeAsync(() => {
    setup(createField({ remoteSearch: undefined }), createGroup());

    component.searchCtrl.setValue('agra');
    tick(300);

    httpMock.expectNone(() => true);
    expect(component.results()).toEqual([]);
  }));

  it('shows the mat-error once the real control is invalid and touched, even though searchCtrl itself has no validators', () => {
    const group = new FormGroup({ ulb: new FormControl(null, Validators.required) });
    setup(createField({ validations: [{ name: 'required', message: 'ULB is required.' }] as any }), group);

    group.controls['ulb'].markAsTouched();
    fixture.detectChanges();

    const matError: HTMLElement = fixture.nativeElement.querySelector('mat-error');
    expect(matError?.textContent?.trim()).toBe('ULB is required.');
  });

  it('shows no mat-error while the real control is untouched', () => {
    const group = new FormGroup({ ulb: new FormControl(null, Validators.required) });
    setup(createField({ validations: [{ name: 'required', message: 'ULB is required.' }] as any }), group);

    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('mat-error')).toBeNull();
  });

  describe('multiple', () => {
    const page = [
      { _id: 'ulb-1', name: 'Agra' },
      { _id: 'ulb-2', name: 'Agartala' },
      { _id: 'ulb-3', name: 'Agroha' },
    ];

    function search(term = 'ag'): void {
      component.searchCtrl.setValue(term);
      tick(300);
      httpMock
        .expectOne(() => true)
        .flush({ success: true, data: { data: page, page: 1, limit: 10, total: 3, pages: 1 } });
      tick();
    }

    // A pick clears the search text and the result list, so each further pick needs its own search.
    function pick(id: string): void {
      component.onOptionSelected({
        option: { value: id, deselect: () => undefined },
      } as unknown as MatAutocompleteSelectedEvent);
      tick(300);
    }

    it('collects picked ids into an array and clears the search text', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true }), group);

      search();
      pick('ulb-1');
      search();
      pick('ulb-2');

      expect(group.controls['ulb'].value).toEqual(['ulb-1', 'ulb-2']);
      expect(component.results()).toEqual([]);
      expect(component.selected().map((o) => o.label)).toEqual(['Agra', 'Agartala']);
      expect(component.searchCtrl.value).toBe('');
    }));

    it('searches again when the same term is typed after a pick', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true }), group);

      search('ag');
      pick('ulb-1');
      search('ag');

      expect(component.unselectedResults().map((o) => o.id)).toEqual(['ulb-2', 'ulb-3']);
    }));

    it('hides already-picked options from the results and ignores a repeat pick', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true }), group);

      search();
      pick('ulb-1');
      search();
      pick('ulb-1');
      search();

      expect(group.controls['ulb'].value).toEqual(['ulb-1']);
      expect(component.unselectedResults().map((o) => o.id)).toEqual(['ulb-2', 'ulb-3']);
    }));

    it('stops adding at maxItems', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true, maxItems: 2 }), group);

      search();
      pick('ulb-1');
      search();
      pick('ulb-2');
      search();
      pick('ulb-3');

      expect(group.controls['ulb'].value).toEqual(['ulb-1', 'ulb-2']);
      expect(component.isAtMax()).toBeTrue();
    }));

    it('removing a chip updates the control, and removing the last one sets it back to null', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true }), group);

      search();
      pick('ulb-1');
      search();
      pick('ulb-2');
      component.removeSelected('ulb-1');
      expect(group.controls['ulb'].value).toEqual(['ulb-2']);

      component.removeSelected('ulb-2');
      expect(group.controls['ulb'].value).toBeNull();
      expect(group.controls['ulb'].touched).toBeTrue();
    }));

    it('blur discards typed text but keeps the picks', fakeAsync(() => {
      const group = createGroup();
      setup(createField({ multiple: true }), group);

      search();
      pick('ulb-1');
      component.searchCtrl.setValue('typed, not picked', { emitEvent: false });
      component.onBlur();

      expect(group.controls['ulb'].value).toEqual(['ulb-1']);
      expect(component.searchCtrl.value).toBe('');
    }));

    it('renders one chip per pick and the count against maxItems', fakeAsync(() => {
      setup(createField({ multiple: true, maxItems: 50 }), createGroup());

      search();
      pick('ulb-1');
      search();
      pick('ulb-3');
      fixture.detectChanges();

      const chips = Array.from(fixture.nativeElement.querySelectorAll('mat-chip-row')) as HTMLElement[];
      expect(chips.map((chip) => chip.textContent?.replace('cancel', '').trim())).toEqual(['Agra', 'Agroha']);
      expect(fixture.nativeElement.querySelector('mat-hint')?.textContent?.trim()).toBe('2 / 50 selected');
    }));
  });
});
