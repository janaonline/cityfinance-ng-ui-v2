import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NearEndDirective } from './near-end.directive';

@Component({
  imports: [NearEndDirective],
  template: `
    <div class="pane" style="height: 300px; overflow-y: auto">
      <div [style.height.px]="rows() * 100"></div>
      @if (canLoad()) {
        <div (appNearEnd)="loads = loads + 1"></div>
      }
    </div>
  `,
})
class ListComponent {
  readonly rows = signal(20);
  readonly canLoad = signal(true);
  loads = 0;
}

describe('NearEndDirective', () => {
  let fixture: ComponentFixture<ListComponent>;
  let list: ListComponent;
  const pane = () => (fixture.nativeElement as HTMLElement).querySelector('.pane') as HTMLElement;
  const settle = async () => {
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 80));
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(ListComponent);
    list = fixture.componentInstance;
  });

  it('emits before the end is in view, once, and not while it is still far away', async () => {
    await settle();
    expect(list.loads).toBe(0); // the end is 1700 px below the pane

    pane().scrollTop = 1000; // now 700 px
    await settle();
    expect(list.loads).toBe(1);

    pane().scrollTop = 0;
    await settle();
    pane().scrollTop = 1700;
    await settle();
    expect(list.loads).toBe(1);
  });

  it('emits again after each load, without scrolling, until the rows reach past the screen', async () => {
    list.rows.set(4);
    await settle();
    expect(list.loads).toBe(1);

    for (const [rows, loads] of [
      [8, 2],
      [12, 2],
    ]) {
      list.canLoad.set(false);
      await settle();
      list.rows.set(rows);
      list.canLoad.set(true);
      await settle();
      expect(list.loads).toBe(loads);
    }
  });

  it('does not emit once it is removed', async () => {
    await settle();
    list.canLoad.set(false);
    await settle();
    pane().scrollTop = 1700;
    await settle();
    expect(list.loads).toBe(0);
  });
});
