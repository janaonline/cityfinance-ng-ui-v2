import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { formatDate } from '../../forum-date';
import { ForumAdminComment } from '../../forum.models';

/** Soft-delete / restore table for one thread's comments (replies follow their parent). */
@Component({
  selector: 'app-forum-admin-comment-table',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="admin-panel">
      @if (error()) {
        <p class="form-alert" role="alert">{{ error() }}</p>
      }
      <div class="admin-table-wrap">
        <table class="admin-table comment-admin-table">
          <thead>
            <tr>
              <th>Comment</th>
              <th>Author</th>
              <th>Status</th>
              <th>Updated</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            @for (comment of comments(); track comment.id) {
              <tr [class.deleted-row]="!!comment.deletedAt">
                <td>
                  <div class="comment-excerpt">{{ comment.body }}</div>
                </td>
                <td>
                  {{ comment.user.name }}<small>{{ comment.user.role }}</small>
                </td>
                <td>
                  <span
                    class="status"
                    [class.deleted]="!!comment.deletedAt"
                    [class.published]="!comment.deletedAt"
                    >{{ comment.deletedAt ? 'Deleted' : 'Visible' }}</span
                  >
                </td>
                <td>{{ date(comment.updatedAt) }}</td>
                <td>
                  <div class="admin-actions">
                    @if (comment.deletedAt) {
                      <button
                        type="button"
                        class="btn btn-sm btn-outline-cfPrimary"
                        [disabled]="isPending(comment.id)"
                        (click)="update(comment, false)"
                      >
                        Restore
                      </button>
                    } @else {
                      <button
                        type="button"
                        class="btn btn-sm btn-outline-danger"
                        [disabled]="isPending(comment.id)"
                        (click)="update(comment, true)"
                      >
                        Soft delete
                      </button>
                    }
                  </div>
                </td>
              </tr>
            } @empty {
              <tr>
                <td colspan="5">No comments on this thread.</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    </div>
  `,
})
export class AdminCommentTableComponent {
  /**
   * One thread's comments, owned by the parent page, which also makes the moderation requests.
   * The request therefore survives this panel closing or switching to another thread.
   */
  readonly comments = input.required<ForumAdminComment[]>();
  /** Comments with a request in flight (disabled until it finishes). */
  readonly pendingIds = input<ReadonlySet<string>>(new Set());
  readonly error = input('');
  /** Asks the parent to soft-delete (`isDeleted: true`) or restore a comment. */
  readonly moderate = output<CommentModerationRequest>();

  protected date(value: string): string {
    return formatDate(value);
  }

  protected isPending(commentId: string): boolean {
    return this.pendingIds().has(commentId);
  }

  protected update(comment: ForumAdminComment, isDeleted: boolean): void {
    if (this.isPending(comment.id)) return;
    this.moderate.emit({ comment, isDeleted });
  }
}

export interface CommentModerationRequest {
  comment: ForumAdminComment;
  isDeleted: boolean;
}
