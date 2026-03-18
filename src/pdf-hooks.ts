import { App, Notice, WorkspaceLeaf, EventRef, normalizePath } from 'obsidian';
import type { StudyStore } from './store';
import type StudySidekickPlugin from './main';
import { HighlightManager } from './highlight-manager';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface RelativeRect {
  left:   number;
  top:    number;
  width:  number;
  height: number;
}

export interface NativeHighlight {
  id:           string;
  pageNumber:   number;           // 1-based
  rects:        RelativeRect[];
  selectedText: string;
  color:        string;           // rgba(...)
  colorName:    string;
  note?:        string;
  noteSource:   'user' | 'ai' | null;
  createdAt:    string;
}

export const HIGHLIGHT_COLORS: { name: string; color: string; bg: string }[] = [
  { name: 'Yellow', color: 'rgba(255,235,59,0.45)',  bg: '#FFEB3B' },
  { name: 'Green',  color: 'rgba(76,175,80,0.40)',   bg: '#4CAF50' },
  { name: 'Blue',   color: 'rgba(33,150,243,0.40)',  bg: '#2196F3' },
  { name: 'Pink',   color: 'rgba(233,30,99,0.35)',   bg: '#E91E63' },
  { name: 'Orange', color: 'rgba(255,152,0,0.45)',   bg: '#FF9800' },
];

// ── Module-level helpers ───────────────────────────────────────────────────────

function getPageEl(sel: Selection): HTMLElement | null {
  if (!sel.rangeCount) return null;
  const anchor = sel.getRangeAt(0).commonAncestorContainer;
  const node   = anchor.nodeType === Node.ELEMENT_NODE
    ? (anchor as HTMLElement)
    : anchor.parentElement;
  return node ? node.closest('.page') as HTMLElement | null : null;
}

function relativeRects(sel: Selection, pageEl: HTMLElement): RelativeRect[] {
  if (!sel.rangeCount) return [];
  const range    = sel.getRangeAt(0);
  const domRects = Array.from(range.getClientRects()).filter(r => r.width > 0 && r.height > 0);
  if (!domRects.length) return [];

  // Sort by top
  domRects.sort((a, b) => a.top - b.top);

  // Merge rects within 2px on the same line
  const merged: DOMRect[] = [];
  for (const r of domRects) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(r.top - last.top) < 2) {
      // Extend existing rect — create a synthetic merged rect
      const x1 = Math.min(last.left, r.left);
      const y1 = Math.min(last.top,  r.top);
      const x2 = Math.max(last.right, r.right);
      const y2 = Math.max(last.bottom, r.bottom);
      merged[merged.length - 1] = {
        left: x1, top: y1, right: x2, bottom: y2,
        width: x2 - x1, height: y2 - y1,
        x: x1, y: y1,
        toJSON: () => ({}),
      } as DOMRect;
    } else {
      merged.push(r);
    }
  }

  const pageBounds = pageEl.getBoundingClientRect();
  return merged.map(r => ({
    left:   (r.left   - pageBounds.left) / pageBounds.width,
    top:    (r.top    - pageBounds.top)  / pageBounds.height,
    width:  r.width   / pageBounds.width,
    height: r.height  / pageBounds.height,
  }));
}

// ── PdfHooks ───────────────────────────────────────────────────────────────────

export class PdfHooks {
  private _leafRef: EventRef | null = null;
  private _activePdfPath            = '';
  private _currentChild: any        = null;   // current PDFViewerChild — used for page navigation
  private _tooltipEl: HTMLElement | null = null;
  private _pending: {
    text:       string;
    rects:      RelativeRect[];
    pageEl:     HTMLElement;
    pageNumber: number;
  } | null = null;

  readonly highlightManager: HighlightManager;

  private _updateChapterForPage: ((pageIndex: number) => void) | null = null;

  private _pendingTooltipFrame: number | null = null;

  // Bound event handlers — kept so we can remove them later
  private _boundMouseUp:      (e: MouseEvent) => void;
  private _boundMouseDown:    (e: MouseEvent) => void;
  private _boundContextMenu:  (e: MouseEvent) => void;

  constructor(
    private app:     App,
    private store:   StudyStore,
    private plugin:  StudySidekickPlugin,
  ) {
    this.highlightManager  = new HighlightManager(app, store, plugin);
    this._boundMouseUp     = this._onMouseUp.bind(this);
    this._boundMouseDown   = this._onMouseDown.bind(this);
    this._boundContextMenu = this._onContextMenu.bind(this);
  }

  // ── Lifecycle ──────────────────────────────────────────────────────────────

  activate(): void {
    this._leafRef = this.app.workspace.on('active-leaf-change', leaf => this._onLeafChange(leaf));

    // Check current active leaf immediately
    const current = this.app.workspace.getActiveViewOfType(Object as any);
    if (current) this._onLeafChange((current as any).leaf ?? null);

    document.addEventListener('mouseup',      this._boundMouseUp,      true);
    document.addEventListener('mousedown',    this._boundMouseDown,    true);
    document.addEventListener('contextmenu',  this._boundContextMenu,  true);

    // Jump to page from highlight sidebar
    this.store.on('JUMP_TO_PAGE', ({ pageNumber }) => {
      try {
        const pv = this._currentChild?.pdfViewer;
        if (!pv) return;
        // Try direct property setter first (reliable for already-rendered pages)
        try { pv.currentPageNumber = pageNumber; } catch { /* ignore */ }
        try { pv.scrollPageIntoView({ pageNumber }); } catch { /* ignore */ }
      } catch { /* ignore */ }
    });
  }

  deactivate(): void {
    if (this._leafRef) {
      this.app.workspace.offref(this._leafRef);
      this._leafRef = null;
    }
    document.removeEventListener('mouseup',     this._boundMouseUp,      true);
    document.removeEventListener('mousedown',   this._boundMouseDown,    true);
    document.removeEventListener('contextmenu', this._boundContextMenu,  true);
    this._removeTooltip();
  }

  // ── Leaf change ────────────────────────────────────────────────────────────

  private _onLeafChange(leaf: WorkspaceLeaf | null): void {
    if (!leaf) return;
    const view = leaf.view as any;
    if (!view || typeof view.getViewType !== 'function') return;
    if (view.getViewType() !== 'pdf') return;

    const file = view.file;
    if (!file) return;
    if (file.path === this._activePdfPath) return;

    this._activePdfPath = file.path;
    this.store.emit('PDF_OPENED', { path: file.path });

    const viewer = view.viewer;
    if (viewer && typeof viewer.then === 'function') {
      viewer.then((child: any) => this._hookChild(child));
    }
  }

  // ── Hook pdfjs child ───────────────────────────────────────────────────────

  private _hookChild(child: any): void {
    if (!child) return;
    const pdfViewer = child.pdfViewer;
    if (!pdfViewer) return;
    this._currentChild = child;

    const eventBus = pdfViewer.eventBus;
    if (!eventBus) return;

    eventBus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => {
      const pageIndex = pageNumber - 1;
      this.store.emit('PAGE_CHANGE', { pageIndex });
      if (this._updateChapterForPage) this._updateChapterForPage(pageIndex);
    });

    eventBus.on('pagerendered', ({ pageNumber, source }: { pageNumber: number; source: any }) => {
      const pageEl = source?.div ?? null;
      this.highlightManager.renderForPage(pageNumber, pageEl);
    });

    const task = pdfViewer.pdfLoadingTask;
    if (task && task.promise) {
      task.promise.then((doc: any) => {
        this.store.pdfDoc    = doc;
        this.store.totalPages = doc.numPages;
        this.highlightManager.loadForFile(this._activePdfPath);
        this._loadOutline(doc);
      }).catch(() => { /* ignore */ });
    }
  }

  // ── PDF outline / chapter detection ───────────────────────────────────────

  private async _loadOutline(doc: any): Promise<void> {
    try {
      const outline = await doc.getOutline();
      if (!outline || !outline.length) {
        this._updateChapterForPage = null;
        return;
      }

      // Flatten recursively
      interface FlatEntry { title: string; pageIndex: number }
      const flat: FlatEntry[] = [];

      const flatten = async (items: any[]): Promise<void> => {
        for (const item of items) {
          try {
            let pageIndex = 0;
            if (item.dest) {
              const dest = typeof item.dest === 'string'
                ? await doc.getDestination(item.dest)
                : item.dest;
              if (dest && dest[0]) {
                pageIndex = await doc.getPageIndex(dest[0]);
              }
            }
            flat.push({ title: item.title ?? '', pageIndex });
          } catch { /* skip bad entry */ }
          if (item.items && item.items.length) {
            await flatten(item.items);
          }
        }
      };

      await flatten(outline);
      flat.sort((a, b) => a.pageIndex - b.pageIndex);

      this._updateChapterForPage = (pageIndex: number): void => {
        if (!flat.length) {
          this.store.emit('CHAPTER_CHANGE', { range: null });
          return;
        }
        // Find the last chapter that starts at or before this page
        let chapterIdx = 0;
        for (let i = 0; i < flat.length; i++) {
          if (flat[i].pageIndex <= pageIndex) chapterIdx = i;
          else break;
        }
        const start = flat[chapterIdx].pageIndex;
        const end   = chapterIdx + 1 < flat.length
          ? flat[chapterIdx + 1].pageIndex - 1
          : (this.store.totalPages || 9999) - 1;

        this.store.emit('CHAPTER_CHANGE', { range: { start, end } });
      };
    } catch {
      this._updateChapterForPage = null;
    }
  }

  // ── Mouse events ───────────────────────────────────────────────────────────

  private _onMouseDown(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;
    // Cancel any pending tooltip and hide current one when clicking outside it
    if (!target.closest('#study-tooltip')) {
      if (this._pendingTooltipFrame !== null) {
        cancelAnimationFrame(this._pendingTooltipFrame);
        this._pendingTooltipFrame = null;
      }
      this._hideTooltip();
    }
  }

  private _onMouseUp(e: MouseEvent): void {
    if (e.button !== 0) return;
    const clientX = e.clientX, clientY = e.clientY;

    // Defer to requestAnimationFrame so PDF.js textLayer can finalize the selection
    // first (we run in capture phase, before PDF.js's own mouseup handler)
    this._pendingTooltipFrame = requestAnimationFrame(() => {
      this._pendingTooltipFrame = null;
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed) return;
      const text = sel.toString().trim();
      if (!text) return;
      const selPageEl = getPageEl(sel);
      if (!selPageEl) return;
      const rects      = relativeRects(sel, selPageEl);
      const pageNumber = parseInt(selPageEl.dataset['pageNumber'] ?? '1', 10);
      this._pending    = { text, rects, pageEl: selPageEl, pageNumber };
      this._showTooltip(clientX, clientY, false);
    });
  }

  // ── Right-click → annotation tooltip (secondary trigger) ──────────────────

  private _onContextMenu(e: MouseEvent): void {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    // Only intercept on PDF page elements
    const pageEl = (
      target.closest('.page[data-page-number]') ??
      target.closest('.page') ??
      target.closest('[data-page-number]')
    ) as HTMLElement | null;
    if (!pageEl) return;

    // Always suppress the OS context menu on PDF pages (it's not useful there)
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    // Re-show tooltip at right-click position if text is selected
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed) return;
    const text = sel.toString().trim();
    if (!text) return;
    const selPageEl = getPageEl(sel);
    if (!selPageEl) return;

    const rects      = relativeRects(sel, selPageEl);
    const pageNumber = parseInt(selPageEl.dataset['pageNumber'] ?? '1', 10);
    this._pending    = { text, rects, pageEl: selPageEl, pageNumber };
    this._showTooltip(e.clientX, e.clientY, true);
  }

  // ── Region capture — activated by button, uses full-screen overlay ─────────

  activateCaptureMode(): void {
    if (!this._activePdfPath) {
      new Notice('Open a PDF first.');
      return;
    }

    new Notice('Drag on the PDF to capture a region  ·  Esc to cancel', 4000);

    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;cursor:crosshair;z-index:99998;background:transparent;';

    let startX = 0, startY = 0;
    let dragBox: HTMLDivElement | null = null;
    let dragging = false;

    const abort = () => {
      overlay.remove();
      dragBox?.remove();
      document.removeEventListener('keydown', onKey, true);
    };

    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') abort(); };
    document.addEventListener('keydown', onKey, true);

    overlay.addEventListener('mousedown', (e) => {
      if (e.button !== 0) { abort(); return; }
      e.preventDefault();
      e.stopImmediatePropagation();
      startX = e.clientX; startY = e.clientY;
      dragging = true;
      dragBox = document.createElement('div');
      dragBox.style.cssText = 'position:fixed;pointer-events:none;z-index:99999;border:2px dashed var(--interactive-accent);background:rgba(108,99,255,0.10);left:' + startX + 'px;top:' + startY + 'px;width:0;height:0;';
      document.body.appendChild(dragBox);
    });

    overlay.addEventListener('mousemove', (e) => {
      if (!dragging || !dragBox) return;
      const x = Math.min(startX, e.clientX), y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX),  h = Math.abs(e.clientY - startY);
      Object.assign(dragBox.style, { left: x+'px', top: y+'px', width: w+'px', height: h+'px' });
    });

    overlay.addEventListener('mouseup', async (e) => {
      if (!dragging) { abort(); return; }
      dragging = false;
      const endX = e.clientX, endY = e.clientY;
      dragBox?.remove(); dragBox = null;
      overlay.remove();
      document.removeEventListener('keydown', onKey, true);

      const selW = Math.abs(endX - startX), selH = Math.abs(endY - startY);
      if (selW < 10 || selH < 10) return;

      // Find the PDF page element that was under the drag start
      const elements = document.elementsFromPoint(startX, startY);
      let pageEl: HTMLElement | null = null;
      for (const el of elements) {
        const p = (el as HTMLElement).closest?.('.page') as HTMLElement | null;
        if (p) { pageEl = p; break; }
      }
      if (!pageEl) { new Notice('Selection did not start on a PDF page.'); return; }

      const canvas = pageEl.querySelector('canvas') as HTMLCanvasElement | null;
      if (!canvas) { new Notice('Page not yet rendered — scroll to it first.'); return; }

      const pageBB = pageEl.getBoundingClientRect();
      const rx = Math.min(startX, endX) - pageBB.left;
      const ry = Math.min(startY, endY) - pageBB.top;
      const scaleX = canvas.width  / pageBB.width;
      const scaleY = canvas.height / pageBB.height;
      const cx = Math.round(rx * scaleX), cy = Math.round(ry * scaleY);
      const cw = Math.round(selW * scaleX), ch = Math.round(selH * scaleY);
      if (cw < 4 || ch < 4) return;

      const crop = document.createElement('canvas');
      crop.width = cw; crop.height = ch;
      crop.getContext('2d')!.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);

      // Compute PDF rect coordinates for the back-reference link
      // PDF coordinate space: origin bottom-left, Y increases upward
      const pageNumber = parseInt(pageEl!.dataset['pageNumber'] ?? '1', 10);
      let rectSuffix = `#page=${pageNumber}`;
      try {
        const pdfDoc = this.store.pdfDoc;
        if (pdfDoc) {
          const page = await pdfDoc.getPage(pageNumber);
          const vp   = page.getViewport({ scale: 1 });
          const sx   = vp.width  / pageBB.width;
          const sy   = vp.height / pageBB.height;
          const px1  = Math.round(rx * sx);
          const py1  = Math.round(vp.height - (ry + selH) * sy);  // flip Y
          const px2  = Math.round((rx + selW) * sx);
          const py2  = Math.round(vp.height - ry * sy);            // flip Y
          rectSuffix = `#page=${pageNumber}&rect=${px1},${py1},${px2},${py2}`;
        }
      } catch { /* use page-only fallback */ }

      crop.toBlob(async (blob) => {
        if (!blob) return;
        const pdfName    = this._activePdfPath.replace(/^.*\//, '').replace(/\.pdf$/i, '');
        const imgName    = `${pdfName}-p${pageNumber}-${Date.now()}.png`;
        const settingFolder = this.plugin.settings.capturesFolder?.trim();
        const pdfDir = this._activePdfPath.includes('/')
          ? this._activePdfPath.substring(0, this._activePdfPath.lastIndexOf('/'))
          : '';
        const imgDir  = settingFolder || pdfDir;
        const imgPath = normalizePath(imgDir ? `${imgDir}/${imgName}` : imgName);
        try {
          if (imgDir) await this.app.vault.adapter.mkdir(normalizePath(imgDir)).catch(() => {});
          await this.app.vault.adapter.writeBinary(imgPath, await blob.arrayBuffer());
          const pdfBaseName = this._activePdfPath.replace(/^.*\//, '');
          // Image embed + back-reference link (PDF++ compatible rect when available)
          const embed = `![[${imgName}]]\n[[${pdfBaseName}${rectSuffix}]]`;
          await navigator.clipboard.writeText(embed);
          new Notice(`📋 Copied — paste into any note: ${imgName}`);
        } catch (err: any) {
          new Notice(`Failed to save image: ${err.message}`);
        }
      }, 'image/png');
    });

    document.body.appendChild(overlay);
  }

  // ── Tooltip ────────────────────────────────────────────────────────────────

  /**
   * @param menuStyle  true → context-menu style (appears below-right of cursor);
   *                   false → selection style (appears above the selection midpoint).
   */
  private _showTooltip(x: number, y: number, menuStyle = false): void {
    if (!this._tooltipEl) this._buildTooltip();
    const el = this._tooltipEl!;
    el.style.display = 'flex';

    // Read dimensions after display:flex (may be 0 first render — use fallback)
    const tw = el.offsetWidth  || 260;
    const th = el.offsetHeight || 40;
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left: number;
    let top:  number;

    if (menuStyle) {
      // Context-menu: starts at cursor, shifts left/up if it would overflow
      left = x + 4;
      top  = y + 4;
      if (left + tw > vw - 4) left = x - tw - 4;
      if (top  + th > vh - 4) top  = y - th - 4;
    } else {
      // Selection: centered above the midpoint, flips below if too close to top
      left = x - tw / 2;
      top  = y - th - 4;
      if (top < 4) top = y + 20;
    }

    left = Math.max(4, Math.min(left, vw - tw - 4));
    top  = Math.max(4, Math.min(top,  vh - th - 4));

    el.style.left = `${left}px`;
    el.style.top  = `${top}px`;
  }

  private _hideTooltip(): void {
    if (this._tooltipEl) this._tooltipEl.style.display = 'none';
    this._pending = null;
  }

  private _removeTooltip(): void {
    if (this._tooltipEl) {
      this._tooltipEl.remove();
      this._tooltipEl = null;
    }
    this._pending = null;
  }

  private _buildTooltip(): void {
    const el = document.createElement('div');
    el.id = 'study-tooltip';
    Object.assign(el.style, {
      position:       'fixed',
      display:        'none',
      flexDirection:  'row',
      alignItems:     'center',
      gap:            '4px',
      zIndex:         '99999',
      background:     'var(--background-primary)',
      border:         '1px solid var(--background-modifier-border)',
      borderRadius:   '8px',
      padding:        '5px 8px',
      boxShadow:      '0 4px 16px rgba(0,0,0,0.25)',
      userSelect:     'none',
    });

    // Color swatches
    for (const colorDef of HIGHLIGHT_COLORS) {
      const swatch = document.createElement('div');
      Object.assign(swatch.style, {
        width:        '18px',
        height:       '18px',
        borderRadius: '50%',
        background:   colorDef.bg,
        cursor:       'pointer',
        flexShrink:   '0',
        border:       '1px solid rgba(0,0,0,0.15)',
      });
      swatch.title = colorDef.name;
      swatch.addEventListener('mousedown', (e) => {
        e.preventDefault(); // prevent losing selection
      });
      swatch.addEventListener('click', () => {
        if (!this._pending) return;
        const { text, rects, pageEl, pageNumber } = this._pending;
        this.highlightManager.create(pageNumber, rects, text, colorDef.color, colorDef.name);
        window.getSelection()?.removeAllRanges();
        this._hideTooltip();
        this.highlightManager.renderForPage(pageNumber, pageEl);
        this.highlightManager.saveForFile(this._activePdfPath);
      });
      el.appendChild(swatch);
    }

    // Separator
    const sep = document.createElement('div');
    Object.assign(sep.style, {
      width:      '1px',
      height:     '20px',
      background: 'var(--background-modifier-border)',
      margin:     '0 2px',
      flexShrink: '0',
    });
    el.appendChild(sep);

    // Ask AI button
    const askBtn = document.createElement('button');
    askBtn.textContent = '✦ Ask AI';
    Object.assign(askBtn.style, {
      fontSize:     '12px',
      padding:      '3px 9px',
      borderRadius: '4px',
      cursor:       'pointer',
      background:   'var(--interactive-accent)',
      color:        'var(--text-on-accent)',
      border:       'none',
      fontWeight:   '500',
      whiteSpace:   'nowrap',
    });
    askBtn.addEventListener('mousedown', e => e.preventDefault());
    askBtn.addEventListener('click', () => {
      if (!this._pending) return;
      const { text, pageNumber } = this._pending;
      this.store.emit('ASK_ABOUT_SELECTION', { text, pageIndex: pageNumber - 1 });
      window.getSelection()?.removeAllRanges();
      this._hideTooltip();
    });
    el.appendChild(askBtn);

    // Quote button
    const quoteBtn = document.createElement('button');
    quoteBtn.textContent = '⎘ Quote';
    Object.assign(quoteBtn.style, {
      fontSize:     '12px',
      padding:      '3px 9px',
      borderRadius: '4px',
      cursor:       'pointer',
      background:   'var(--interactive-normal)',
      color:        'var(--text-normal)',
      border:       '1px solid var(--background-modifier-border)',
      whiteSpace:   'nowrap',
    });
    quoteBtn.addEventListener('mousedown', e => e.preventDefault());
    quoteBtn.addEventListener('click', () => {
      if (!this._pending) return;
      const { text, pageNumber } = this._pending;
      const pdfBaseName = this._activePdfPath.replace(/^.*\//, '');
      navigator.clipboard.writeText(`> ${text}\n> — [[${pdfBaseName}#page=${pageNumber}]]`);
      window.getSelection()?.removeAllRanges();
      this._hideTooltip();
    });
    el.appendChild(quoteBtn);

    // Capture button — opens region-capture mode without leaving the selection area
    const captureBtn = document.createElement('button');
    captureBtn.textContent = '✂';
    captureBtn.title = 'Capture a region from the PDF';
    Object.assign(captureBtn.style, {
      fontSize:     '14px',
      padding:      '3px 8px',
      borderRadius: '4px',
      cursor:       'pointer',
      background:   'var(--interactive-normal)',
      color:        'var(--text-normal)',
      border:       '1px solid var(--background-modifier-border)',
      whiteSpace:   'nowrap',
    });
    captureBtn.addEventListener('mousedown', e => e.preventDefault());
    captureBtn.addEventListener('click', () => {
      this._hideTooltip();
      window.getSelection()?.removeAllRanges();
      // Small delay so tooltip finishes hiding before crosshair overlay appears
      setTimeout(() => this.activateCaptureMode(), 50);
    });
    el.appendChild(captureBtn);

    document.body.appendChild(el);
    this._tooltipEl = el;
  }
}
