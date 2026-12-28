import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, ElementRef, computed, inject, input, output, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, FormControl, ReactiveFormsModule } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';
import { finalize } from 'rxjs';

import { MaterialModule } from '../../../material.module';
import {
  COP_ENGAGEMENT_HINTS,
  COP_ERROR_CODES,
  COP_LIMITS as L,
  COP_WORK_BLOCKS,
  CopApiError,
  CopOptions,
  CopProfileHolder,
  CopProfileResult,
  CopWorkBlockPayload,
  CopWorkBlockSlot,
  copAttentionMessage,
} from '../cop-registration.models';
import { CopRegistrationService } from '../cop-registration.service';
import {
  CopWorkBlockComponent,
  CopWorkBlockField,
  CopWorkBlockForm,
  createWorkBlockForm,
} from '../cop-work-block/cop-work-block.component';

/** Same rule as the API: a link that contains linkedin.com/. */
const LINKEDIN_REGEX = /^(https?:\/\/)?([a-z0-9-]+\.)*linkedin\.com\/\S+$/i;
const LINKEDIN_MESSAGE = 'Enter a LinkedIn link, for example https://www.linkedin.com/in/your-name';
const BLOCK_FIELDS: CopWorkBlockField[] = ['stateIds', 'ulbIds', 'areas', 'areasOther', 'description'];

/** Errors by field: `workBlocks.<SLOT>.<field>` (the API's keys too), `linkedin`, `note`, `cv`. */
type ErrorMap = Record<string, string>;

/**
 * Step 2 of the registration ("Complete your profile"), opened right after Step 1 or from the emailed link.
 * Work with ULBs is told in blocks: State 1 is required; State 2, State 3 and Others are optional and checked
 * only when something in them is filled in. Saving moves the application into MoHUA's review.
 */
@Component({
  selector: 'app-cop-step2',
  standalone: true,
  imports: [ReactiveFormsModule, MaterialModule, CopWorkBlockComponent],
  templateUrl: './cop-step2.component.html',
  styleUrl: './cop-step2.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CopStep2Component {
  private readonly api = inject(CopRegistrationService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  readonly options = input.required<CopOptions>();
  /** The Step 2 link token (from Step 1, or from the emailed link). */
  readonly token = input.required<string>();
  readonly holder = input<CopProfileHolder | null>(null);
  readonly saved = output<CopProfileResult>();
  /** The link was used, replaced or has expired while the page was open. */
  readonly linkFailed = output<string>();

  readonly limits = L;
  readonly blockDefs = COP_WORK_BLOCKS;
  readonly engagementHints = COP_ENGAGEMENT_HINTS;

  readonly blocks: Record<CopWorkBlockSlot, CopWorkBlockForm> = {
    STATE_1: createWorkBlockForm(),
    STATE_2: createWorkBlockForm(),
    STATE_3: createWorkBlockForm(),
    OTHERS: createWorkBlockForm(),
  };
  /** Open blocks; State 1 is always open. */
  readonly open = signal<CopWorkBlockSlot[]>(['STATE_1']);
  readonly nextBlock = computed(() => COP_WORK_BLOCKS.find((b) => !this.open().includes(b.slot)) ?? null);

  readonly engagement = new FormControl('', { nonNullable: true });
  readonly linkedin = new FormControl('', { nonNullable: true });
  readonly note = new FormControl('', { nonNullable: true });
  readonly cv = signal<File | null>(null);

  readonly errors = signal<ErrorMap>({});
  readonly attention = signal('');
  readonly formError = signal('');
  readonly submitting = signal(false);
  private failedOnce = false;

  /** Work blocks name States only: we hold no ULB data for Union Territories. */
  readonly workStates = computed(() => this.options().states.filter((s) => !s.isUT));

  constructor() {
    // An error goes away as soon as the person changes that answer.
    for (const def of COP_WORK_BLOCKS) {
      const c = this.blocks[def.slot].controls;
      for (const field of BLOCK_FIELDS) {
        (c[field] as AbstractControl).valueChanges.pipe(takeUntilDestroyed()).subscribe(() => {
          const keys = [this.key(def.slot, field)];
          // "Please specify" and the tick boxes share one message.
          if (field === 'areasOther' || field === 'areas')
            keys.push(this.key(def.slot, field === 'areas' ? 'areasOther' : 'areas'));
          this.clearErrors(keys);
        });
      }
    }
    this.linkedin.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.clearErrors(['linkedin']));
    this.note.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.clearErrors(['note']));
  }

  blockErrors(slot: CopWorkBlockSlot): Partial<Record<CopWorkBlockField, string>> {
    const all = this.errors();
    const out: Partial<Record<CopWorkBlockField, string>> = {};
    for (const f of BLOCK_FIELDS) {
      const m = all[this.key(slot, f)];
      if (m) out[f] = m;
    }
    return out;
  }

  errorFor(key: 'linkedin' | 'note' | 'cv'): string {
    return this.errors()[key] ?? '';
  }

  /** Marks the LinkedIn and note boxes invalid (red, aria-invalid) while they show an error. */
  readonly linkedinMatcher: ErrorStateMatcher = { isErrorState: () => !!this.errorFor('linkedin') };
  readonly noteMatcher: ErrorStateMatcher = { isErrorState: () => !!this.errorFor('note') };

  // ─── Optional blocks ─────────────────────────────────────────────────────────

  /** "Add State 2" opens the next closed block (State 2, State 3, then Others). */
  addBlock(): void {
    const next = this.nextBlock();
    // Blocks do not change while a submit is on its way: its answer refers to the blocks that were sent.
    if (!next || this.submitting()) return;
    this.open.update((o) => [...o, next.slot]);
    setTimeout(() =>
      this.host.nativeElement
        .querySelector<HTMLElement>(
          `#cop-wb-${next.slot.toLowerCase()} mat-select, #cop-wb-${next.slot.toLowerCase()} input`,
        )
        ?.focus(),
    );
  }

  /** Closes and empties a block. */
  removeBlock(slot: CopWorkBlockSlot): void {
    if (this.submitting()) return;
    this.blocks[slot].reset();
    this.clearErrors(BLOCK_FIELDS.map((f) => this.key(slot, f)));
    this.open.update((o) => o.filter((s) => s !== slot));
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.cop-add')?.focus());
  }

  isOpen(slot: CopWorkBlockSlot): boolean {
    return this.open().includes(slot);
  }

  clearEngagement(): void {
    this.engagement.setValue('');
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.cop-engage input')?.focus());
  }

  // ─── CV ──────────────────────────────────────────────────────────────────────

  /** A wrong file is refused at once; a good one shows its name with a Remove button. */
  onCvChange(event: Event): void {
    const inputEl = event.target as HTMLInputElement;
    const file = inputEl.files?.[0];
    if (!file) return;
    const error = !/\.pdf$/i.test(file.name)
      ? 'This file is not a PDF. Choose a PDF file.'
      : file.size > L.cvBytes
        ? 'This file is larger than 5 MB. Choose a smaller PDF.'
        : '';
    if (error) {
      inputEl.value = '';
      this.setErrors({ cv: error });
      return;
    }
    this.clearErrors(['cv']);
    this.cv.set(file);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('.cop-file-del')?.focus());
  }

  removeCv(): void {
    this.cv.set(null);
    this.clearErrors(['cv']);
    setTimeout(() => this.host.nativeElement.querySelector<HTMLElement>('#cop-cv')?.focus());
  }

  cvLabel(file: File): string {
    return `${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB)`;
  }

  // ─── Submit ──────────────────────────────────────────────────────────────────

  submit(): void {
    this.formError.set('');
    const errors: ErrorMap = { ...this.serverOnly(), ...this.check() };
    this.errors.set(errors);
    if (Object.keys(errors).length) {
      this.fail();
      return;
    }

    this.submitting.set(true);
    this.api
      .completeProfile(
        {
          token: this.token(),
          workBlocks: this.payloadBlocks(),
          ...(this.engagement.value ? { engagement: this.engagement.value } : {}),
          ...(this.linkedin.value.trim() ? { linkedin: this.linkedin.value.trim() } : {}),
          ...(this.note.value.trim() ? { note: this.note.value.trim() } : {}),
        },
        this.cv(),
      )
      .pipe(finalize(() => this.submitting.set(false)))
      .subscribe({
        next: (res) => this.saved.emit(res),
        error: (err: HttpErrorResponse) => this.onSubmitError(err),
      });
  }

  private onSubmitError(err: HttpErrorResponse): void {
    const body = (err.error ?? {}) as CopApiError;
    const message = (Array.isArray(body.message) ? body.message[0] : body.message) ?? '';
    if (body.code === COP_ERROR_CODES.LINK_INVALID || body.code === COP_ERROR_CODES.LINK_EXPIRED) {
      this.linkFailed.emit(body.code);
      return;
    }
    const fieldErrors = this.currentFieldErrors(body.data?.errors);
    if (Object.keys(fieldErrors).length) {
      this.setErrors(fieldErrors);
      this.fail();
      return;
    }
    this.formError.set(message || 'Your profile could not be submitted. Try again.');
    this.scrollToFirstError();
  }

  /** The API's field errors, without those for a work block that is no longer on the page. */
  private currentFieldErrors(errors: Record<string, string> | undefined): ErrorMap {
    const out: ErrorMap = {};
    for (const [key, message] of Object.entries(errors ?? {})) {
      const slot = /^workBlocks\.([A-Z_0-9]+)\./.exec(key)?.[1] as CopWorkBlockSlot | undefined;
      if (slot && !this.isOpen(slot)) continue;
      out[key] = message;
    }
    return out;
  }

  /** The same checks as the API, so most mistakes are shown without a round trip. */
  private check(): ErrorMap {
    const errors: ErrorMap = {};
    for (const def of COP_WORK_BLOCKS) {
      const required = def.slot === 'STATE_1';
      if (!required && !this.isOpen(def.slot)) continue;
      const v = this.blocks[def.slot].getRawValue();
      const blank = !v.stateIds.length && !v.ulbIds.length && !v.areas.length && !v.description.trim();
      if (blank && !required) continue;
      const k = (f: CopWorkBlockField) => this.key(def.slot, f);
      if (!v.stateIds.length)
        errors[k('stateIds')] = def.slot === 'OTHERS' ? 'Choose at least one State.' : 'Choose a State.';
      if (!v.ulbIds.length) errors[k('ulbIds')] = 'Select at least one ULB.';
      if (!v.areas.length) errors[k('areas')] = 'Select at least one area of work.';
      else if (v.areas.includes(this.options().otherArea) && !v.areasOther.trim()) {
        errors[k('areasOther')] = 'Specify the other area of work.';
      }
      if (!v.description.trim()) errors[k('description')] = 'Describe your work with the ULBs.';
    }
    const linkedin = this.linkedin.value.trim();
    if (linkedin && !LINKEDIN_REGEX.test(linkedin)) errors['linkedin'] = LINKEDIN_MESSAGE;
    return errors;
  }

  /** A CV error stays until the file is changed (the check above cannot see it). */
  private serverOnly(): ErrorMap {
    const cv = this.errors()['cv'];
    return cv && !this.cv() ? {} : cv ? { cv } : {};
  }

  private payloadBlocks(): CopWorkBlockPayload[] {
    return COP_WORK_BLOCKS.filter((d) => this.isOpen(d.slot))
      .map((d) => ({ slot: d.slot, v: this.blocks[d.slot].getRawValue() }))
      .filter(
        ({ slot, v }) =>
          slot === 'STATE_1' || v.stateIds.length || v.ulbIds.length || v.areas.length || v.description.trim(),
      )
      .map(({ slot, v }) => ({
        slot,
        stateIds: v.stateIds,
        ulbIds: v.ulbIds,
        areas: v.areas,
        ...(v.areas.includes(this.options().otherArea) ? { areasOther: v.areasOther.trim() } : {}),
        description: v.description.trim(),
      }));
  }

  private fail(): void {
    this.failedOnce = true;
    this.refreshAttention();
    this.scrollToFirstError();
  }

  private refreshAttention(): void {
    if (!this.failedOnce) return;
    const n = Object.keys(this.errors()).length;
    this.attention.set(n ? copAttentionMessage(n) : '');
  }

  private setErrors(patch: ErrorMap): void {
    this.errors.update((e) => ({ ...e, ...patch }));
    this.refreshAttention();
  }

  private clearErrors(keys: string[]): void {
    const current = this.errors();
    if (!keys.some((k) => current[k])) return;
    const next = { ...current };
    keys.forEach((k) => delete next[k]);
    this.errors.set(next);
    this.refreshAttention();
  }

  private key(slot: CopWorkBlockSlot, field: CopWorkBlockField): string {
    return `workBlocks.${slot}.${field}`;
  }

  /** Scrolls to, and focuses, the first answer showing an error (after the errors render). */
  private scrollToFirstError(): void {
    setTimeout(() => {
      const first = this.host.nativeElement.querySelector<HTMLElement>('.cop-error, .cop-form-error');
      if (!first) return;
      const field = first.closest<HTMLElement>('.cop-field') ?? first;
      field.scrollIntoView({ block: 'center', behavior: 'smooth' });
      field
        .querySelector<HTMLElement>('input:not(.cop-pick-q):not([type=checkbox]), textarea, mat-select, input')
        ?.focus({ preventScroll: true });
    });
  }
}
