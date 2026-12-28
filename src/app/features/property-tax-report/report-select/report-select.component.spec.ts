import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ReportSelectComponent } from './report-select.component';

describe('ReportSelectComponent', () => {
  let fixture: ComponentFixture<ReportSelectComponent>;
  let component: ReportSelectComponent;
  let emitted: string[][];

  function create(inputs: { options?: string[]; multiple?: boolean; value?: string[]; disabled?: boolean }): void {
    TestBed.configureTestingModule({ imports: [ReportSelectComponent] });
    fixture = TestBed.createComponent(ReportSelectComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('options', inputs.options ?? ['Andhra Pradesh', 'Kerala', 'Telangana']);
    fixture.componentRef.setInput('multiple', inputs.multiple ?? false);
    fixture.componentRef.setInput('value', inputs.value ?? []);
    fixture.componentRef.setInput('disabled', inputs.disabled ?? false);
    emitted = [];
    component.valueChange.subscribe((v) => emitted.push(v));
    fixture.detectChanges();
  }

  const triggerText = () => (fixture.nativeElement.querySelector('.ds-trigger') as HTMLElement).textContent!.trim();

  it('shows the placeholder text when nothing is picked, else "N options"', () => {
    create({});
    expect(triggerText()).toBe('3 options');

    fixture.componentRef.setInput('placeholderText', 'All States');
    fixture.detectChanges();
    expect(triggerText()).toBe('All States');
  });

  it('shows the pick, or how many are picked, for a multi-select, and the value for a single select', () => {
    create({ multiple: true, value: ['Kerala', 'Telangana'] });
    expect(triggerText()).toBe('2 selected');

    fixture.componentRef.setInput('value', ['Kerala']);
    fixture.detectChanges();
    expect(triggerText()).toBe('Kerala');

    fixture.componentRef.setInput('multiple', false);
    fixture.componentRef.setInput('value', ['Kerala']);
    fixture.detectChanges();
    expect(triggerText()).toBe('Kerala');
  });

  it('lists a "Select All (N)" row first for a multi-select', () => {
    create({ multiple: true });
    expect(component.rows().map((r) => r.label)).toEqual(['Select All (3)', 'Andhra Pradesh', 'Kerala', 'Telangana']);
    expect(component.rows()[0].kind).toBe('all');
  });

  it('filters options by the search text, case-insensitively', () => {
    create({ multiple: true });
    component.onSearch('ker');
    expect(component.rows().map((r) => r.label)).toEqual(['Select All (1)', 'Kerala']);
  });

  it('toggles a value in a multi-select and keeps the list open', () => {
    create({ multiple: true, value: ['Kerala'] });
    component.show();

    component.pick({ kind: 'option', label: 'Telangana' });
    component.pick({ kind: 'option', label: 'Kerala' });

    expect(emitted).toEqual([['Kerala', 'Telangana'], []]);
    expect(component.open()).toBeTrue();
  });

  it('Select All picks every matching option, and clears them when all are picked', () => {
    create({ multiple: true, value: ['Andhra Pradesh'] });
    component.onSearch('a'); // every option contains "a"
    component.pick({ kind: 'all', label: '' });
    expect(emitted.at(-1)).toEqual(['Andhra Pradesh', 'Kerala', 'Telangana']);

    fixture.componentRef.setInput('value', ['Andhra Pradesh', 'Kerala', 'Telangana']);
    component.pick({ kind: 'all', label: '' });
    expect(emitted.at(-1)).toEqual([]);
  });

  it('picks one value in a single select and closes', () => {
    create({});
    component.show();
    component.pick({ kind: 'option', label: 'Kerala' });
    expect(emitted).toEqual([['Kerala']]);
    expect(component.open()).toBeFalse();
  });

  it('closes on an outside click without a backdrop, so that click still reaches the page', () => {
    create({});
    component.show();
    fixture.detectChanges();
    expect(document.querySelector('.cdk-overlay-backdrop')).toBeNull();

    const button = document.createElement('button');
    document.body.appendChild(button);
    const clicked = jasmine.createSpy('clicked');
    button.addEventListener('click', clicked);
    button.click();
    fixture.detectChanges();
    expect(component.open()).toBeFalse();
    expect(clicked).toHaveBeenCalledTimes(1);
    button.remove();
  });

  it('leaves a click on its own field to the toggle', () => {
    create({});
    component.show();
    component.onOutsideClick({ target: fixture.nativeElement.querySelector('.ds-trigger') } as unknown as MouseEvent);
    expect(component.open()).toBeTrue();
  });

  it('shows what is picked in the search box while the list is open, not the placeholder', () => {
    create({ multiple: true, value: ['Kerala', 'Telangana'] });
    component.show();
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('.ds-trigger__search') as HTMLInputElement).placeholder).toBe(
      '2 selected',
    );
  });

  it('ticks every picked option while the list is open', async () => {
    create({ multiple: true, value: ['Kerala'] });
    component.show();
    fixture.detectChanges();
    // The virtual-scroll list draws its rows after it has measured itself.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await fixture.whenStable();
    fixture.detectChanges();
    const ticked = Array.from(document.querySelectorAll('.ds-option'))
      .filter((o) => o.querySelector('.ds-option__tick'))
      .map((o) => o.textContent!.trim());
    expect(ticked).toEqual(['Kerala']);
  });

  it('does not open while disabled', () => {
    create({ disabled: true });
    component.show();
    expect(component.open()).toBeFalse();
  });

  it('the clear button empties the selection without opening the list', () => {
    create({ multiple: true, value: ['Kerala'] });
    (fixture.nativeElement.querySelector('.ds-trigger__clear') as HTMLButtonElement).click();
    expect(emitted).toEqual([[]]);
    expect(component.open()).toBeFalse();
  });

  it('supports the keyboard: arrows move, Enter picks, Escape closes', () => {
    create({});
    const key = (k: string) => component.onKeydown(new KeyboardEvent('keydown', { key: k }));
    key('ArrowDown'); // opens
    expect(component.open()).toBeTrue();
    key('ArrowDown');
    key('Enter');
    expect(emitted).toEqual([['Kerala']]);

    key('ArrowDown'); // reopen
    key('Escape');
    expect(component.open()).toBeFalse();
  });

  it('the field toggles the list open and closed', () => {
    create({});
    component.toggle();
    expect(component.open()).toBeTrue();
    component.toggle();
    expect(component.open()).toBeFalse();
  });

  it('ArrowUp moves up but not past the first row; Enter opens a closed list; Tab closes it', () => {
    create({ multiple: true });
    const key = (k: string) => component.onKeydown(new KeyboardEvent('keydown', { key: k }));
    key('Enter'); // opens
    expect(component.open()).toBeTrue();
    key('ArrowDown');
    key('ArrowDown');
    expect(component.activeIndex()).toBe(2);
    key('ArrowUp');
    expect(component.activeIndex()).toBe(1);
    key('ArrowUp');
    key('ArrowUp');
    expect(component.activeIndex()).toBe(0);
    key('Tab');
    expect(component.open()).toBeFalse();
  });

  it('Escape on a closed list and Enter with no matching row do nothing', () => {
    create({});
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    component.onKeydown(escape);
    expect(escape.defaultPrevented).toBeFalse();

    component.show();
    component.onSearch('no such state');
    component.onKeydown(new KeyboardEvent('keydown', { key: 'Enter' }));
    expect(emitted).toEqual([]);
    expect(component.open()).toBeTrue();
  });

  it('other keys are left alone', () => {
    create({});
    const other = new KeyboardEvent('keydown', { key: 'a', cancelable: true });
    component.onKeydown(other);
    expect(other.defaultPrevented).toBeFalse();
    expect(component.open()).toBeFalse();
  });
});
