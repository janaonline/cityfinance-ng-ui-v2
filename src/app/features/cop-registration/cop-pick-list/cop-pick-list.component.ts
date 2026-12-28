import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';

export interface CopPickItem {
  value: string;
  label: string;
}

let nextId = 0;

/**
 * A search box over a list of tick boxes, with a line saying what is ticked (so ticks scrolled out of view
 * are not lost). Used for the ULBs of a work block and for the States of the "Others" block.
 */
@Component({
  selector: 'app-cop-pick-list',
  standalone: true,
  template: `
    <div class="cop-pick" [class.is-invalid]="invalid()">
      <input
        class="cop-pick-q"
        type="search"
        [id]="id + '-q'"
        [placeholder]="'Search ' + noun()"
        [attr.aria-label]="'Search ' + noun()"
        [attr.aria-controls]="id + '-list'"
        [attr.aria-invalid]="invalid() ? 'true' : null"
        [attr.aria-describedby]="describedBy() || null"
        [value]="query()"
        (input)="query.set($any($event.target).value)"
        (keydown.enter)="$event.preventDefault()"
        [disabled]="!items().length"
      />
      <div
        class="cop-pick-list"
        role="group"
        [id]="id + '-list'"
        [attr.aria-labelledby]="labelledBy() || null"
        [attr.aria-describedby]="describedBy() || null"
        [attr.aria-invalid]="invalid() ? 'true' : null"
      >
        @if (loading()) {
          <div class="cop-pick-empty">Loading…</div>
        } @else if (!items().length) {
          <div class="cop-pick-empty">{{ emptyText() }}</div>
        } @else {
          @for (item of shown(); track item.value) {
            <label>
              <input
                type="checkbox"
                [checked]="isChecked(item.value)"
                (change)="toggle(item.value, $any($event.target).checked)"
              />
              {{ item.label }}
            </label>
          } @empty {
            <div class="cop-pick-empty">No matches. Check the spelling.</div>
          }
        }
      </div>
      <div class="cop-pick-sel" aria-live="polite">{{ summary() }}</div>
    </div>
  `,
  styleUrl: './cop-pick-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopPickListComponent {
  readonly items = input<CopPickItem[]>([]);
  readonly selected = input<string[]>([]);
  /** Plural noun for the search box: "Search ULBs". */
  readonly noun = input('items');
  readonly emptyText = input('Choose a State first.');
  readonly loading = input(false);
  readonly invalid = input(false);
  readonly labelledBy = input('');
  readonly describedBy = input('');
  readonly selectedChange = output<string[]>();

  readonly id = `cop-pick-${nextId++}`;
  readonly query = signal('');

  readonly shown = computed(() => {
    const q = this.query().trim().toLowerCase();
    return q ? this.items().filter((i) => i.label.toLowerCase().includes(q)) : this.items();
  });

  readonly summary = computed(() => {
    const labels = new Map(this.items().map((i) => [i.value, i.label]));
    const names = this.selected()
      .map((v) => labels.get(v))
      .filter((n): n is string => !!n);
    if (!names.length) return 'None selected';
    const more = names.length > 5 ? ` and ${names.length - 5} more` : '';
    return `${names.length} selected: ${names.slice(0, 5).join(', ')}${more}`;
  });

  isChecked(value: string): boolean {
    return this.selected().includes(value);
  }

  toggle(value: string, checked: boolean): void {
    const current = this.selected().filter((v) => v !== value);
    this.selectedChange.emit(checked ? [...current, value] : current);
  }

  /** Empties the search box (when the list itself changes). */
  clearSearch(): void {
    this.query.set('');
  }
}
