import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { JSONContent } from '@tiptap/core';
import { OmRichEditorComponent } from './om-rich-editor.component';

const doc: JSONContent = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [
        { type: 'text', text: 'No. ' },
        { type: 'omField', attrs: { key: 'omNumber' } },
      ],
    },
    { type: 'paragraph', content: [{ type: 'text', text: 'Office Memorandum' }] },
  ],
};

describe('OmRichEditorComponent', () => {
  let fixture: ComponentFixture<OmRichEditorComponent>;
  let host: HTMLElement;

  async function create(editable: boolean): Promise<void> {
    fixture = TestBed.createComponent(OmRichEditorComponent);
    fixture.componentRef.setInput('document', doc);
    fixture.componentRef.setInput('values', { omNumber: 'F-1/2026', omDate: '2026-11-04' });
    fixture.componentRef.setInput('editable', editable);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    host = fixture.nativeElement as HTMLElement;
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [OmRichEditorComponent] }).compileComponents();
  });

  afterEach(() => fixture.destroy());

  it('shows the OM with the No. box as a locked chip carrying its value', async () => {
    await create(true);

    expect(host.querySelector('.om-rich__page')?.textContent).toContain('Office Memorandum');
    const chip = host.querySelector('[data-om-field="omNumber"]');
    expect(chip?.textContent).toBe('F-1/2026');
    expect(chip?.getAttribute('contenteditable')).toBe('false');
  });

  it('updates the chip when the No. box changes, without touching the document', async () => {
    await create(true);
    const emitted: JSONContent[] = [];
    fixture.componentInstance.documentChange.subscribe((d) => emitted.push(d));

    fixture.componentRef.setInput('values', { omNumber: 'F-2/2026', omDate: '2026-11-04' });
    fixture.detectChanges();

    expect(host.querySelector('[data-om-field="omNumber"]')?.textContent).toBe('F-2/2026');
    expect(emitted).toEqual([]);
  });

  it('applies a toolbar command and emits the changed document', async () => {
    await create(true);
    const emitted: JSONContent[] = [];
    fixture.componentInstance.documentChange.subscribe((d) => emitted.push(d));

    host.querySelector<HTMLButtonElement>('button[aria-label="Insert table"]')?.click();
    fixture.detectChanges();

    expect(emitted.length).toBeGreaterThan(0);
    expect(JSON.stringify(emitted.at(-1))).toContain('"table"');
    // The cursor is now in the table: its row and column controls appear.
    expect(host.querySelector('button[aria-label="Add row below"]')).not.toBeNull();
  });

  it('is read-only without a toolbar once the signed OM is uploaded', async () => {
    await create(false);

    expect(host.querySelector('[role="toolbar"]')).toBeNull();
    expect(host.querySelector('.om-rich__page')?.getAttribute('contenteditable')).toBe('false');
  });
});
