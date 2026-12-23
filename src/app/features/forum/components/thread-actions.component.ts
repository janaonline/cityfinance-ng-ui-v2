import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { toFormError } from '../forum-errors';
import { TITLE_MAX, TITLE_TOO_LONG_MESSAGE } from '../forum.constants';
import { ForumThread } from '../forum.models';
import { ForumService } from '../forum.service';
import { RichTextEditorComponent } from './rich-text-editor.component';

/** Edit / remove controls for a thread (shown to its author and ADMINs). */
@Component({
  selector: 'app-forum-thread-actions',
  standalone: true,
  imports: [RichTextEditorComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="moderation-actions">
      <!-- Locked while a save or removal is in flight, so the draft cannot change under it. -->
      <button type="button" [disabled]="pending()" (click)="toggleEdit()">
        {{ editing() ? 'Cancel edit' : 'Edit post' }}
      </button>
      @if (canDelete()) {
        <button type="button" [disabled]="pending()" (click)="remove()">Remove post</button>
      }
      @if (error()) {
        <p class="field-error">{{ error() }}</p>
      }
      @if (editing()) {
        <form class="forum-form compact edit-form" (submit)="save($event)">
          <label
            >Title
            <input
              name="title"
              [value]="title()"
              (input)="title.set($any($event.target).value)"
              [disabled]="pending()"
              minlength="5"
              required
              [attr.aria-invalid]="titleTooLong()"
              aria-describedby="edit-thread-title-count"
            />
            <small id="edit-thread-title-count" class="field-count" [class.over]="titleTooLong()"
              >{{ titleLength() }} / {{ titleMax }}</small
            >
          </label>
          @if (titleTooLong()) {
            <span class="field-error" role="alert">{{ titleTooLongMessage }}</span>
          } @else if (titleError()) {
            <span class="field-error">{{ titleError() }}</span>
          }
          <div class="field">
            <span class="field-label">Body</span>
            <app-forum-rich-text-editor
              [(value)]="body"
              [minLength]="20"
              [maxLength]="20000"
              [rows]="7"
              [disabled]="pending()"
              ariaLabel="Body"
            />
          </div>
          @if (bodyError()) {
            <span class="field-error">{{ bodyError() }}</span>
          }
          <button
            class="btn btn-cfPrimary fw-bold"
            type="submit"
            [disabled]="pending() || titleTooLong()"
          >
            {{ pending() ? 'Saving…' : 'Save changes' }}
          </button>
        </form>
      }
    </div>
  `,
})
export class ThreadActionsComponent {
  private readonly forum = inject(ForumService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly thread = input.required<ForumThread>();
  readonly canDelete = input(false);
  readonly saved = output<void>();

  protected readonly editing = signal(false);
  protected readonly pending = signal(false);
  protected readonly error = signal('');
  protected readonly titleError = signal('');
  protected readonly bodyError = signal('');
  protected readonly title = signal('');
  protected readonly titleMax = TITLE_MAX;
  protected readonly titleTooLongMessage = TITLE_TOO_LONG_MESSAGE;
  // The trimmed length: the value that is validated and saved, so the counter and the limit agree.
  protected readonly titleLength = computed(() => this.title().trim().length);
  protected readonly titleTooLong = computed(() => this.titleLength() > TITLE_MAX);
  protected readonly body = signal('');

  protected toggleEdit(): void {
    if (this.pending()) return;
    if (!this.editing()) {
      this.title.set(this.thread().title);
      this.body.set(this.thread().body);
    }
    this.error.set('');
    this.editing.update((v) => !v);
  }

  protected save(event: Event): void {
    event.preventDefault();
    if (this.pending() || this.titleTooLong()) return;
    this.pending.set(true);
    this.error.set('');
    this.titleError.set('');
    this.bodyError.set('');
    this.forum
      .updateThread(this.thread().id, { title: this.title().trim(), body: this.body().trim() })
      // If the user leaves the page first, drop the reply: never redirect a page they abandoned.
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.pending.set(false);
          this.editing.set(false);
          if (updated.slug !== this.thread().slug) {
            void this.router.navigate(['/forum/threads', updated.slug]);
          } else {
            this.saved.emit();
          }
        },
        error: (err: unknown) => {
          const e = toFormError(err, 'Could not edit thread.');
          this.titleError.set(e.fields['title'] ?? '');
          this.bodyError.set(e.fields['body'] ?? '');
          this.error.set(e.message);
          this.pending.set(false);
        },
      });
  }

  protected remove(): void {
    if (
      !window.confirm('Remove this thread from the forum? An administrator can restore it later.')
    ) {
      return;
    }
    if (this.pending()) return;
    this.pending.set(true);
    this.error.set('');
    this.forum
      .deleteThread(this.thread().id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.pending.set(false);
          void this.router.navigate(['/forum']);
        },
        error: (err: unknown) => {
          this.error.set(toFormError(err, 'Could not delete thread.').message);
          this.pending.set(false);
        },
      });
  }
}
