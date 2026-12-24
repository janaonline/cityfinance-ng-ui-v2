import { ComponentFixture, TestBed } from '@angular/core/testing';

import { CopPickListComponent } from './cop-pick-list.component';

describe('CopPickListComponent', () => {
  let fixture: ComponentFixture<CopPickListComponent>;
  let component: CopPickListComponent;
  const el = (): HTMLElement => fixture.nativeElement as HTMLElement;
  const items = ['Akola', 'Amravati', 'Mumbai', 'Nagpur', 'Nashik', 'Pune', 'Thane'].map((n) => ({
    value: n.toLowerCase(),
    label: n,
  }));

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [CopPickListComponent] }).compileComponents();
    fixture = TestBed.createComponent(CopPickListComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('noun', 'ULBs');
  });

  it('says to choose a State first while the list is empty', () => {
    fixture.detectChanges();
    expect(el().textContent).toContain('Choose a State first.');
    expect(el().querySelector<HTMLInputElement>('.cop-pick-q')!.placeholder).toBe('Search ULBs');
  });

  it('filters by the search text and says when nothing matches', () => {
    fixture.componentRef.setInput('items', items);
    fixture.detectChanges();

    component.query.set('na');
    fixture.detectChanges();
    expect(el().querySelectorAll('label').length).toBe(2); // Nagpur, Nashik

    component.query.set('xyz');
    fixture.detectChanges();
    expect(el().textContent).toContain('No matches. Check the spelling.');
  });

  it('lists up to 5 ticked names, then "and N more"', () => {
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('selected', []);
    expect(component.summary()).toBe('None selected');

    fixture.componentRef.setInput(
      'selected',
      items.map((i) => i.value),
    );
    expect(component.summary()).toBe('7 selected: Akola, Amravati, Mumbai, Nagpur, Nashik and 2 more');
  });

  it('emits the new selection when a box is ticked or unticked', () => {
    const changes: string[][] = [];
    component.selectedChange.subscribe((v) => changes.push(v));
    fixture.componentRef.setInput('items', items);
    fixture.componentRef.setInput('selected', ['pune']);

    component.toggle('thane', true);
    component.toggle('pune', false);
    expect(changes).toEqual([['pune', 'thane'], []]);
  });
});
