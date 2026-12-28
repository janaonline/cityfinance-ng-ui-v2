import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { Subject, catchError, distinctUntilChanged, map, of, startWith, switchMap, tap } from 'rxjs';

import { MaterialModule } from '../../../material.module';
import { CopPickItem, CopPickListComponent } from '../cop-pick-list/cop-pick-list.component';
import { COP_LIMITS, CopStateOption, CopUlbOption, CopWorkBlockSlot } from '../cop-registration.models';
import { CopRegistrationService } from '../cop-registration.service';

/** The answers of one work block. */
export type CopWorkBlockForm = FormGroup<{
  stateIds: FormControl<string[]>;
  ulbIds: FormControl<string[]>;
  areas: FormControl<string[]>;
  areasOther: FormControl<string>;
  description: FormControl<string>;
}>;

export type CopWorkBlockField = 'stateIds' | 'ulbIds' | 'areas' | 'areasOther' | 'description';

export function createWorkBlockForm(): CopWorkBlockForm {
  return new FormGroup({
    stateIds: new FormControl<string[]>([], { nonNullable: true }),
    ulbIds: new FormControl<string[]>([], { nonNullable: true }),
    areas: new FormControl<string[]>([], { nonNullable: true }),
    areasOther: new FormControl('', { nonNullable: true }),
    description: new FormControl('', { nonNullable: true }),
  });
}

/**
 * One "Details of Work with ULBs" block of Step 2: State 1 (required), State 2 / State 3 (optional, one State
 * each) or Others (optional, several States). Its ULB list follows the chosen State(s); ticks that still apply
 * are kept when the States change.
 */
@Component({
  selector: 'app-cop-work-block',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, CopPickListComponent],
  templateUrl: './cop-work-block.component.html',
  styleUrl: './cop-work-block.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopWorkBlockComponent implements OnInit {
  private readonly api = inject(CopRegistrationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly slot = input.required<CopWorkBlockSlot>();
  readonly title = input.required<string>();
  readonly required = input(false);
  readonly form = input.required<CopWorkBlockForm>();
  /** States a work block can name (no Union Territories: we hold no ULB data for them). */
  readonly states = input<CopStateOption[]>([]);
  readonly areaOptions = input<string[]>([]);
  readonly otherArea = input('Other');
  readonly errors = input<Partial<Record<CopWorkBlockField, string>>>({});
  /** True while Step 2 is being submitted: the block cannot be removed then. */
  readonly locked = input(false);
  readonly remove = output<void>();

  readonly limits = COP_LIMITS;
  readonly ulbs = signal<CopPickItem[]>([]);
  readonly ulbsLoading = signal(false);
  readonly ulbsError = signal('');

  readonly isOthers = computed(() => this.slot() === 'OTHERS');
  readonly stateItems = computed<CopPickItem[]>(() => this.states().map((s) => ({ value: s._id, label: s.name })));
  readonly idBase = computed(() => `cop-wb-${this.slot().toLowerCase()}`);

  /** Marks the State select, "Please specify" and the description invalid while they show an error. */
  readonly stateMatcher: ErrorStateMatcher = { isErrorState: () => !!this.errors().stateIds };
  readonly otherMatcher: ErrorStateMatcher = { isErrorState: () => !!this.errors().areasOther };
  readonly descMatcher: ErrorStateMatcher = { isErrorState: () => !!this.errors().description };

  /** The State of each ULB seen so far, so ticks can be checked against the States the moment they change. */
  private readonly ulbState = new Map<string, string>();
  /** State selections to look up: a change of State(s), or "Retry" after a failed lookup. */
  private readonly lookups = new Subject<string[]>();

  ngOnInit(): void {
    const c = this.form().controls;

    this.lookups
      .pipe(
        tap(() => this.ulbsError.set('')),
        switchMap((stateIds) => {
          if (!stateIds.length) return of<CopUlbOption[] | null>([]);
          this.ulbsLoading.set(true);
          // A failed lookup is null, not an empty list: it must not untick anything.
          return this.api.getUlbs(stateIds).pipe(
            map((list): CopUlbOption[] | null => list),
            catchError(() => of(null)),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((list) => {
        this.ulbsLoading.set(false);
        if (!list) {
          this.ulbsError.set('The ULB list could not load. Check your connection and choose Retry.');
          return;
        }
        list.forEach((u) => this.ulbState.set(u._id, u.state));
        const items = list.map((u) => ({ value: u._id, label: u.name }));
        this.ulbs.set(items);
        // Keep only the ticked ULBs that belong to the State(s) now chosen.
        const still = new Set(items.map((i) => i.value));
        const kept = c.ulbIds.value.filter((id) => still.has(id));
        if (kept.length !== c.ulbIds.value.length) c.ulbIds.setValue(kept);
      });

    c.stateIds.valueChanges
      .pipe(
        startWith(c.stateIds.value),
        distinctUntilChanged((a, b) => a.join() === b.join()),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((stateIds) => {
        // Untick ULBs of a State that is no longer chosen at once, not when the new list arrives: until then
        // the answers could be sent with ULBs from the previous State.
        this.keepUlbsOf(stateIds);
        this.lookups.next(stateIds);
      });
  }

  /** "Retry" after a failed ULB lookup: looks up the State(s) chosen now. */
  retryUlbs(): void {
    this.lookups.next(this.form().controls.stateIds.value);
  }

  private keepUlbsOf(stateIds: string[]): void {
    const chosen = new Set(stateIds);
    const belongs = (ulbId: string) => chosen.has(this.ulbState.get(ulbId) ?? '');
    this.ulbs.update((items) => items.filter((i) => belongs(i.value)));
    const ulbIds = this.form().controls.ulbIds;
    const kept = ulbIds.value.filter(belongs);
    if (kept.length !== ulbIds.value.length) ulbIds.setValue(kept);
  }

  /** State 1, 2 or 3: exactly one State, from a select. */
  onSingleState(stateId: string): void {
    this.form().controls.stateIds.setValue(stateId ? [stateId] : []);
  }

  setList(field: 'stateIds' | 'ulbIds', values: string[]): void {
    this.form().controls[field].setValue(values);
  }

  isAreaChecked(area: string): boolean {
    return this.form().controls.areas.value.includes(area);
  }

  toggleArea(area: string, checked: boolean): void {
    const c = this.form().controls;
    const rest = c.areas.value.filter((a) => a !== area);
    c.areas.setValue(checked ? [...rest, area] : rest);
    if (area === this.otherArea() && !checked) c.areasOther.setValue('');
  }

  otherTicked(): boolean {
    return this.isAreaChecked(this.otherArea());
  }

  descriptionLength(): number {
    return this.form().controls.description.value.trim().length;
  }
}
