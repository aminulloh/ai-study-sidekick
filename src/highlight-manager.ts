import { App, normalizePath } from 'obsidian';
import type { StudyStore } from './store';
import type StudySidekickPlugin from './main';
import type { NativeHighlight, RelativeRect } from './pdf-hooks';

export class HighlightManager {
  private highlights: NativeHighlight[] = [];
  private currentPdfPath = '';

  constructor(
    private app:    App,
    private store:  StudyStore,
    private plugin: StudySidekickPlugin,
  ) {}

  // ── CRUD ──────────────────────────────────────────────────────────────────

  create(
    pageNumber:   number,
    rects:        RelativeRect[],
    selectedText: string,
    color:        string,
    colorName:    string,
  ): NativeHighlight {
    const hl: NativeHighlight = {
      id:           crypto.randomUUID(),
      pageNumber,
      rects,
      selectedText,
      color,
      colorName,
      noteSource:   null,
      createdAt:    new Date().toISOString(),
    };
    this.highlights.push(hl);
    return hl;
  }

  getAll(): NativeHighlight[] {
    return [...this.highlights];
  }

  removeHighlight(id: string): void {
    this.highlights = this.highlights.filter(h => h.id !== id);
    document.querySelectorAll(`[data-hlid="${id}"]`).forEach(el => el.remove());
  }

  updateNote(id: string, note: string, source: 'user' | 'ai'): void {
    const hl = this.highlights.find(h => h.id === id);
    if (!hl) return;
    hl.note       = note;
    hl.noteSource = source;
    // Update title on rendered divs
    document.querySelectorAll(`[data-hlid="${id}"]`).forEach(el => {
      (el as HTMLElement).title = note || hl.selectedText;
    });
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  renderForPage(pageNumber: number, pageElOrNull: HTMLElement | null): void {
    // Try to find page element if not provided
    const pageEl: HTMLElement | null = pageElOrNull
      ?? (document.querySelector(`.page[data-page-number="${pageNumber}"]`) as HTMLElement | null);

    if (!pageEl) return;

    // Remove old highlight layer for this page
    pageEl.querySelectorAll('.study-hl-layer').forEach(el => el.remove());

    const pageHighlights = this.highlights.filter(h => h.pageNumber === pageNumber);
    if (!pageHighlights.length) return;

    const layer = document.createElement('div');
    layer.className = 'study-hl-layer';
    Object.assign(layer.style, {
      position:      'absolute',
      left:          '0',
      top:           '0',
      width:         '100%',
      height:        '100%',
      pointerEvents: 'none',
      zIndex:        '5',
    });

    for (const hl of pageHighlights) {
      for (const rect of hl.rects) {
        const div = document.createElement('div');
        div.dataset['hlid'] = hl.id;
        Object.assign(div.style, {
          position:      'absolute',
          left:          `${rect.left   * 100}%`,
          top:           `${rect.top    * 100}%`,
          width:         `${rect.width  * 100}%`,
          height:        `${rect.height * 100}%`,
          background:    hl.color,
          mixBlendMode:  'multiply',
          borderRadius:  '2px',
          pointerEvents: 'auto',
          cursor:        'pointer',
        });
        div.title = hl.note || hl.selectedText;

        div.addEventListener('click', (e) => {
          e.stopPropagation();
          this._openNote(hl);
        });

        layer.appendChild(div);
      }
    }

    // Insert before textLayer if present, else append
    const textLayer = pageEl.querySelector('.textLayer');
    if (textLayer) {
      pageEl.insertBefore(layer, textLayer);
    } else {
      pageEl.appendChild(layer);
    }
  }

  renderAll(): void {
    setTimeout(() => {
      const pages = [...new Set(this.highlights.map(h => h.pageNumber))];
      for (const num of pages) {
        this.renderForPage(num, null);
      }
    }, 300);
  }

  // ── Persistence ────────────────────────────────────────────────────────────

  async loadForFile(pdfPath: string): Promise<void> {
    this.currentPdfPath = pdfPath;
    this.highlights     = [];

    try {
      const sidecarPath = this._sidecarPath(pdfPath);
      const exists      = await this.app.vault.adapter.exists(sidecarPath);
      if (!exists) return;

      const raw  = await this.app.vault.adapter.read(sidecarPath);
      const data = JSON.parse(raw);
      if (data && data.version === 2 && Array.isArray(data.highlights)) {
        this.highlights = data.highlights as NativeHighlight[];
      }
    } catch {
      // Ignore parse or IO errors
    }

    // Schedule render after pages are ready
    setTimeout(() => this.renderAll(), 300);
  }

  async saveForFile(pdfPath: string): Promise<void> {
    const sidecarPath = this._sidecarPath(pdfPath);
    const data = {
      version:       2,
      sourcePdfPath: pdfPath,
      highlights:    this.highlights,
    };
    await this.app.vault.adapter.write(sidecarPath, JSON.stringify(data, null, 2));
  }

  private _sidecarPath(pdfPath: string): string {
    // Remove .pdf extension, add .highlights.json
    const lastDot = pdfPath.lastIndexOf('.');
    const base    = lastDot >= 0 ? pdfPath.slice(0, lastDot) : pdfPath;
    return normalizePath(`${base}.highlights.json`);
  }

  // ── Public helpers for sidebar ─────────────────────────────────────────────

  async openNoteForHighlight(id: string): Promise<void> {
    const hl = this.highlights.find(h => h.id === id);
    if (hl) await this._openNote(hl);
  }

  async exportToPdf(pdfPath: string, highlights: NativeHighlight[]): Promise<void> {
    const { PdfExporter } = await import('./pdf-exporter');
    const exporter = new PdfExporter(this.app, this.plugin.settings);
    await exporter.exportAnnotatedPdf(pdfPath, highlights);
  }

  // ── Note modal ─────────────────────────────────────────────────────────────

  private async _openNote(hl: NativeHighlight): Promise<void> {
    const { NoteEditModal } = await import('./note-edit-modal');

    const adapted = {
      id:           hl.id,
      selectedText: hl.selectedText,
      note:         hl.note,
      pageIndex:    hl.pageNumber - 1,
    };

    const modal = new NoteEditModal(
      this.app,
      adapted as any,
      this.store,
      this.plugin.aiService,
      {
        onSave: (note: string, source: 'user') => {
          this.updateNote(hl.id, note, source);
          this.saveForFile(this.currentPdfPath);
        },
        onDelete: () => {
          this.removeHighlight(hl.id);
          this.saveForFile(this.currentPdfPath);
        },
      },
    );
    modal.open();
  }
}
