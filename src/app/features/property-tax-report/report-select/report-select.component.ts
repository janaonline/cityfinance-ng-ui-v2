import { CdkConnectedOverlay, CdkOverlayOrigin, ConnectedPosition } from '@angular/cdk/overlay';
import { CdkFixedSizeVirtualScroll, CdkVirtualForOf, CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

/** Row height of the option list (22px line + 5px padding top and bottom). */
export const REPORT_SELECT_ROW_PX = 32;
const MAX_VISIBLE_ROWS = 8;

let nextId = 0;

/**
 * Searchable single/multi select for the Report filters: type-to-search while open, a "Select All (N)"
 * row for multi-select, a virtual-scrolled list (a state can have hundreds of ULBs) and keyboard support.
 */
@Component({
  selector: 'app-report-select',
  imports: [
    CdkOverlayOrigin,
    CdkConnectedOverlay,
    CdkVirtualScrollViewport,
    CdkFixedSizeVirtualScroll,
    CdkVirtualForOf,
  ],
  templateUrl: './report-select.component.html',
  styleUrl: './report-select.component.scss',
  host: { class: 'report-select' },
})
export class ReportSelectComponent {
  readonly options = input<readonly string[]>([]);
  readonly multiple = input(false);
  /** Selected values (multi) or a one-item list / empty list (single). */
  readonly value = input<readonly string[]>([]);
  readonly ariaLabel = input('');
  /** Shown when nothing is picked (e.g. "All States"); defaults to "N options". */
  readonly placeholderText = input('');
  readonly disabled = input(false);
  readonly valueChange = output<string[]>();

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');
  readonly listId = `report-select-list-${nextId++}`;

  readonly open = signal(false);
  readonly search = signal('');
  readonly activeIndex = signal(0);
  readonly panelWidth = signal(200);

  readonly placeholder = computed(() => this.placeholderText() || `${this.options().length} options`);
  /** What the closed field shows for a multi-select with picks. */
  readonly summary = computed(() => {
    const picked = this.value();
    return picked.length === 1 ? picked[0] : `${picked.length} selected`;
  });
  readonly selected = computed(() => new Set(this.value()));
  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    return term ? this.options().filter((o) => o.toLowerCase().includes(term)) : [...this.options()];
  });
  /** Rows shown in the list: a "Select All" row (multi only) followed by the matching options. */
  readonly rows = computed(() => {
    const options = this.filtered().map((label) => ({ kind: 'option' as const, label }));
    return this.multiple() && options.length
      ? [{ kind: 'all' as const, label: `Select All (${options.length})` }, ...options]
      : options;
  });
  readonly allFilteredSelected = computed(() => {
    const picked = this.selected();
    return this.filtered().length > 0 && this.filtered().every((o) => picked.has(o));
  });
  readonly listHeight = computed(
    () => Math.max(1, Math.min(this.rows().length, MAX_VISIBLE_ROWS)) * REPORT_SELECT_ROW_PX,
  );

  readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top', offsetY: 4 },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom', offsetY: -4 },
  ];

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  constructor() {
    // Focus the search box as soon as the dropdown opens (it replaces the placeholder).
    effect(() => {
      if (!this.open()) return;
      untracked(() => queueMicrotask(() => this.searchInput()?.nativeElement.focus()));
    });
  }

  toggle(): void {
    if (this.open()) this.close();
    else this.show();
  }

  show(): void {
    if (this.disabled() || this.open()) return;
    this.panelWidth.set(Math.max(200, this.host.nativeElement.getBoundingClientRect().width));
    this.search.set('');
    this.activeIndex.set(0);
    this.open.set(true);
  }

  /**
   * Closes on a click outside the panel. No backdrop: a backdrop would swallow that click, so the
   * button the user aimed at (e.g. Run report) would need a second click. Clicks on this field's own
   * trigger are left to toggle().
   */
  onOutsideClick(event: MouseEvent): void {
    if (this.host.nativeElement.contains(event.target as Node)) return;
    this.close();
  }

  close(): void {
    this.open.set(false);
    this.search.set('');
  }

  clear(event: Event): void {
    event.stopPropagation();
    this.valueChange.emit([]);
  }

  onSearch(term: string): void {
    this.search.set(term);
    this.activeIndex.set(0);
  }

  pick(row: { kind: 'all' | 'option'; label: string }): void {
    if (row.kind === 'all') {
      const filtered = this.filtered();
      if (this.allFilteredSelected()) {
        const drop = new Set(filtered);
        this.valueChange.emit(this.value().filter((v) => !drop.has(v)));
      } else {
        this.valueChange.emit([...new Set([...this.value(), ...filtered])]);
      }
      return;
    }
    if (!this.multiple()) {
      this.valueChange.emit([row.label]);
      this.close();
      return;
    }
    const picked = this.selected();
    this.valueChange.emit(
      picked.has(row.label) ? this.value().filter((v) => v !== row.label) : [...this.value(), row.label],
    );
  }

  isSelected(row: { kind: 'all' | 'option'; label: string }): boolean {
    return row.kind === 'all' ? this.allFilteredSelected() : this.selected().has(row.label);
  }

  onKeydown(event: KeyboardEvent): void {
    const rows = this.rows();
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        if (!this.open()) this.show();
        else this.activeIndex.set(Math.min(this.activeIndex() + 1, rows.length - 1));
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeIndex.set(Math.max(this.activeIndex() - 1, 0));
        break;
      case 'Enter':
        event.preventDefault();
        if (!this.open()) this.show();
        else if (rows[this.activeIndex()]) this.pick(rows[this.activeIndex()]);
        break;
      case 'Escape':
        if (this.open()) {
          event.preventDefault();
          this.close();
        }
        break;
      case 'Tab':
        this.close();
        break;
    }
  }
}
