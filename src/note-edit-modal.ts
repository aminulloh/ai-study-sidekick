import { App, Modal } from 'obsidian';
import type { StudyStore } from './store';
import type { AiService } from './ai-service';

// Accept either the full Highlight shape or the minimal shape used by HighlightManager
type HighlightLike = {
  id:            string;
  selectedText?: string;
  note?:         string;
  pageIndex:     number;
};

export interface NoteEditCallbacks {
  onSave?:   (note: string, source: 'user') => void;
  onDelete?: () => void;
}

export class NoteEditModal extends Modal {
  private noteText: string;
  private saving = false;

  constructor(
    app:       App,
    private highlight:  HighlightLike,
    private store:      StudyStore,
    private aiService:  AiService,
    private callbacks?: NoteEditCallbacks,
  ) {
    super(app);
    this.noteText = highlight.note ?? '';
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass('note-edit-modal');

    contentEl.createEl('h3', { text: 'Highlight Note' });

    // Show the selected text as a quote
    if (this.highlight.selectedText) {
      const preview = contentEl.createDiv('highlight-preview');
      preview.createEl('blockquote', { text: `"${this.highlight.selectedText}"` });
      preview.createEl('small', { text: `Page ${this.highlight.pageIndex + 1}` });
    }

    // Note textarea
    const textarea = contentEl.createEl('textarea', { cls: 'note-textarea' });
    textarea.value       = this.noteText;
    textarea.rows        = 6;
    textarea.placeholder = 'Add a note to this highlight…';
    textarea.addEventListener('input', () => { this.noteText = textarea.value; });

    // Buttons row
    const row = contentEl.createDiv('note-modal-buttons');

    const askAiBtn = row.createEl('button', { text: 'Ask AI to fill this', cls: 'mod-secondary' });
    askAiBtn.addEventListener('click', async () => {
      if (this.saving) return;
      this.saving = true;
      askAiBtn.textContent = 'Generating…';
      askAiBtn.disabled    = true;
      try {
        const prompt = this.highlight.selectedText
          ? `Briefly explain the significance of this highlighted text in 2-3 sentences: "${this.highlight.selectedText}"`
          : `Write a brief study note for a highlight on page ${this.highlight.pageIndex + 1}`;

        const note = await this.aiService.chat([{ role: 'user', content: prompt }]);
        textarea.value  = note;
        this.noteText   = note;
      } catch (err: any) {
        textarea.value = `Error: ${err.message}`;
      } finally {
        askAiBtn.textContent = 'Ask AI to fill this';
        askAiBtn.disabled    = false;
        this.saving          = false;
      }
    });

    const deleteBtn = row.createEl('button', { text: 'Delete Highlight', cls: 'mod-warning' });
    deleteBtn.addEventListener('click', () => {
      if (this.callbacks?.onDelete) {
        this.callbacks.onDelete();
      } else {
        this.store.emit('HIGHLIGHT_REMOVED', { id: this.highlight.id });
      }
      this.close();
    });

    const saveBtn = row.createEl('button', { text: 'Save', cls: 'mod-cta' });
    saveBtn.addEventListener('click', () => {
      if (this.callbacks?.onSave) {
        this.callbacks.onSave(this.noteText, 'user');
      } else {
        this.store.emit('HIGHLIGHT_NOTE_UPDATED', {
          id:     this.highlight.id,
          note:   this.noteText,
          source: 'user',
        });
      }
      this.close();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
