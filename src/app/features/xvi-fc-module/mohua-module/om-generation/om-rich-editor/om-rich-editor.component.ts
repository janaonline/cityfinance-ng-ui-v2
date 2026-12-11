import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { Editor, Node, mergeAttributes, type JSONContent } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import TextAlign from '@tiptap/extension-text-align';
import { BackgroundColor, Color, FontSize, TextStyle } from '@tiptap/extension-text-style';
import { EditorState } from '@tiptap/pm/state';
import type { OmEditorValues } from '../om-generation.models';

type Align = 'left' | 'center' | 'right' | 'justify';

/** The colours the PDF prints; the API keeps only #rrggbb. */
export const OM_TEXT_COLORS = ['#000000', '#404040', '#c00000', '#e36c09', '#00703c', '#1f4e79', '#7030a0'];
export const OM_HIGHLIGHT_COLORS = ['#ffff00', '#c6efce', '#ddebf7', '#fce4d6', '#e7d9f3'];
/** Points, as the PDF prints them (the API accepts 6-36pt). */
export const OM_FONT_SIZES = [9, 10, 11, 12, 14, 16, 18, 24];
const BLANK_FIELD = '________';
/** The only links kept, typed or pasted (the API drops any other). */
const ALLOWED_LINK = /^(https?:\/\/|mailto:)\S+$/i;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface FieldChip {
  key: string;
  dom: HTMLElement;
}

/**
 * The "No." and "Dated" boxes (filled in the boxes above a draft, frozen with the OM): a locked chip the SO can move or
 * delete but not type into. The PDF prints the value. Each rendered chip is kept in `chips` so its text can follow
 * the boxes.
 */
function omFieldNode(label: (key: string) => string, chips: Set<FieldChip>) {
  return Node.create({
    name: 'omField',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: true,
    addAttributes: () => ({ key: { default: null } }),
    parseHTML: () => [{ tag: 'span[data-om-field]', getAttrs: (el) => ({ key: el.getAttribute('data-om-field') }) }],
    renderHTML: ({ node, HTMLAttributes }) => [
      'span',
      mergeAttributes(HTMLAttributes, {
        'data-om-field': node.attrs['key'],
        class: 'om-rich__field',
        contenteditable: 'false',
      }),
      label(String(node.attrs['key'])),
    ],
    addNodeView:
      () =>
      ({ node }) => {
        const key = String(node.attrs['key']);
        const dom = document.createElement('span');
        dom.className = 'om-rich__field';
        dom.contentEditable = 'false';
        dom.dataset['omField'] = key;
        dom.textContent = label(key);
        const chip = { key, dom };
        chips.add(chip);
        return { dom, destroy: () => chips.delete(chip) };
      },
  });
}

/**
 * A Word-like editor for a generated OM (TipTap). It holds the whole OM as TipTap JSON and emits it on every change;
 * the parent saves it. `document` is applied when it changes from outside (load, reset), never echoed back.
 */
@Component({
  selector: 'app-om-rich-editor',
  imports: [FormsModule, MatMenuModule, MatTooltipModule],
  templateUrl: './om-rich-editor.component.html',
  styleUrl: './om-rich-editor.component.scss',
  // ProseMirror renders the content outside Angular's view: its styles must reach it (all scoped under .om-rich).
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OmRichEditorComponent {
  readonly document = input.required<JSONContent>();
  readonly values = input<OmEditorValues>({ omNumber: null, omDate: null });
  readonly editable = input(true);
  readonly documentChange = output<JSONContent>();
  readonly blurred = output<void>();

  readonly textColors = OM_TEXT_COLORS;
  readonly highlightColors = OM_HIGHLIGHT_COLORS;
  readonly fontSizes = OM_FONT_SIZES;
  readonly aligns: { value: Align; label: string; icon: string }[] = [
    { value: 'left', label: 'Align left', icon: 'bi-text-left' },
    { value: 'center', label: 'Centre', icon: 'bi-text-center' },
    { value: 'right', label: 'Align right', icon: 'bi-text-right' },
    { value: 'justify', label: 'Justify', icon: 'bi-justify' },
  ];

  private readonly host = viewChild.required<ElementRef<HTMLElement>>('content');
  private editor: Editor | null = null;
  private applied: JSONContent | null = null;
  /** Bumped on every editor transaction so the toolbar's active states follow the cursor. */
  private readonly tick = signal(0);
  private readonly chips = new Set<FieldChip>();
  readonly linkOpen = signal(false);
  readonly linkError = signal(false);
  linkHref = '';

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.editor = new Editor({
        element: this.host().nativeElement,
        editable: this.editable(),
        content: this.document(),
        extensions: [
          StarterKit.configure({
            heading: { levels: [1, 2, 3] },
            link: {
              openOnClick: false,
              autolink: true,
              protocols: ['http', 'https', 'mailto'],
              // Replaces TipTap's default list, which also admits ftp, tel, sms...
              isAllowedUri: (url) => ALLOWED_LINK.test(url),
            },
          }),
          TextStyle,
          Color,
          BackgroundColor,
          FontSize,
          TextAlign.configure({ types: ['heading', 'paragraph'] }),
          TableKit.configure({ table: { resizable: false } }),
          omFieldNode((key) => this.fieldLabel(key), this.chips),
        ],
        editorProps: {
          attributes: { class: 'om-rich__page', 'aria-label': 'Office Memorandum text', role: 'textbox' },
        },
        onTransaction: () => this.tick.update((n) => n + 1),
        // A read-only OM can still change itself (e.g. a trailing paragraph added on select): never saved.
        onUpdate: ({ editor }) => {
          if (this.editable()) this.documentChange.emit(editor.getJSON());
        },
        onBlur: () => this.blurred.emit(),
      });
      this.applied = this.document();
      this.tick.update((n) => n + 1);
    });
    destroyRef.onDestroy(() => this.editor?.destroy());

    effect(() => {
      const doc = this.document();
      if (this.editor && doc !== this.applied) {
        this.applied = doc;
        this.editor.commands.setContent(doc, { emitUpdate: false });
        // A document from the server (load, Generate, reset) starts a fresh undo history, so Undo can never bring
        // back text a reset dropped.
        const { doc: current, plugins } = this.editor.state;
        this.editor.view.updateState(EditorState.create({ doc: current, plugins }));
      }
    });
    effect(() => {
      this.values();
      for (const chip of this.chips) chip.dom.textContent = this.fieldLabel(chip.key);
    });
    effect(() => {
      const editable = this.editable();
      this.editor?.setEditable(editable, false);
    });
  }

  isActive(name: string, attrs?: Record<string, unknown>): boolean {
    this.tick();
    return this.editor?.isActive(name, attrs) ?? false;
  }

  isAligned(align: Align): boolean {
    this.tick();
    return this.editor?.isActive({ textAlign: align }) ?? false;
  }

  inTable(): boolean {
    return this.isActive('table');
  }

  can(command: 'undo' | 'redo'): boolean {
    this.tick();
    return this.editor?.can()[command]() ?? false;
  }

  undo(): void {
    this.chain().undo().run();
  }
  redo(): void {
    this.chain().redo().run();
  }
  toggleBold(): void {
    this.chain().toggleBold().run();
  }
  toggleItalic(): void {
    this.chain().toggleItalic().run();
  }
  toggleUnderline(): void {
    this.chain().toggleUnderline().run();
  }
  toggleStrike(): void {
    this.chain().toggleStrike().run();
  }
  toggleCode(): void {
    this.chain().toggleCode().run();
  }
  toggleBulletList(): void {
    this.chain().toggleBulletList().run();
  }
  toggleOrderedList(): void {
    this.chain().toggleOrderedList().run();
  }
  toggleQuote(): void {
    this.chain().toggleBlockquote().run();
  }
  align(align: Align): void {
    this.chain().setTextAlign(align).run();
  }
  setColor(color: string | null): void {
    if (color) this.chain().setColor(color).run();
    else this.chain().unsetColor().run();
  }
  setHighlight(color: string | null): void {
    if (color) this.chain().setBackgroundColor(color).run();
    else this.chain().unsetBackgroundColor().run();
  }
  setFontSize(pt: number | null): void {
    if (pt) this.chain().setFontSize(`${pt}pt`).run();
    else this.chain().unsetFontSize().run();
  }

  insertTable(): void {
    this.chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
  }
  addRowAfter(): void {
    this.chain().addRowAfter().run();
  }
  deleteRow(): void {
    this.chain().deleteRow().run();
  }
  addColumnAfter(): void {
    this.chain().addColumnAfter().run();
  }
  deleteColumn(): void {
    this.chain().deleteColumn().run();
  }
  deleteTable(): void {
    this.chain().deleteTable().run();
  }

  toggleLink(): void {
    this.linkHref = (this.editor?.getAttributes('link')['href'] as string | undefined) ?? 'https://';
    this.linkError.set(false);
    this.linkOpen.update((open) => !open);
  }

  /** Only http(s) and mailto links are kept (the API drops any other). */
  applyLink(): void {
    const href = this.linkHref.trim();
    if (ALLOWED_LINK.test(href)) {
      this.chain().extendMarkRange('link').setLink({ href }).run();
      this.linkOpen.set(false);
      return;
    }
    this.linkError.set(true);
  }

  removeLink(): void {
    this.chain().extendMarkRange('link').unsetLink().run();
    this.linkOpen.set(false);
  }

  private chain() {
    if (!this.editor) throw new Error('The OM editor is not ready.');
    return this.editor.chain().focus();
  }

  private fieldLabel(key: string): string {
    const value = this.values()[key as keyof OmEditorValues];
    if (!value) return BLANK_FIELD;
    return key === 'omDate' ? formatDate(value) : value;
  }
}

/** ISO date -> "04 Nov 2026" in UTC, as the PDF prints it (date pickers store the day at UTC midnight). */
function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return `${String(date.getUTCDate()).padStart(2, '0')} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}
