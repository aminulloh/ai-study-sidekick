export interface Highlight {
  id: string;
  pageIndex: number;          // 0-based
  quadPoints: number[];       // [x1,y1, x2,y2, x3,y3, x4,y4] per rect, PDF user space (pts)
  rect: { x1: number; y1: number; x2: number; y2: number }; // bounding box in PDF pts
  rects?: { x1: number; y1: number; x2: number; y2: number }[]; // per-line rects in PDF pts
  pdfPageSize: { width: number; height: number };             // PDF page dimensions in pts
  color: [number, number, number];  // RGB 0–1
  selectedText?: string;
  note?: string;
  noteSource: 'user' | 'ai' | null;
  createdAt: string;          // ISO 8601
}

export interface HighlightStore {
  version: 1;
  sourcePdfPath: string;      // vault-relative — used to detect PDF relocation
  highlights: Highlight[];
}

export type StoreEventPayload = {
  PAGE_CHANGE:             { pageIndex: number };
  CHAPTER_CHANGE:          { range: { start: number; end: number } | null };
  HIGHLIGHT_ADDED:         { highlight: Highlight };
  HIGHLIGHT_NOTE_UPDATED:  { id: string; note: string; source: 'user' | 'ai' };
  HIGHLIGHT_REMOVED:       { id: string };
  PDF_OPENED:              { path: string };
  ASK_ABOUT_SELECTION:     { text: string; pageIndex: number };
  JUMP_TO_PAGE:            { pageNumber: number };  // 1-based
};

export type StoreEventType = keyof StoreEventPayload;

type Listener<T extends StoreEventType> = (payload: StoreEventPayload[T]) => void;

export class StudyStore {
  currentPageIndex  = 0;
  currentChapterRange: { start: number; end: number } | null = null;
  openedPdfPath     = '';
  highlights: Highlight[] = [];
  pageSummaryCache  = new Map<number, string>();
  totalPages        = 0;
  pdfDoc: any       = null; // PDFDocumentProxy — set by PdfView after load

  private listeners = new Map<string, Set<Function>>();

  on<T extends StoreEventType>(event: T, listener: Listener<T>): () => void {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set());
    this.listeners.get(event)!.add(listener);
    return () => this.listeners.get(event)?.delete(listener);
  }

  emit<T extends StoreEventType>(event: T, payload: StoreEventPayload[T]): void {
    // Update internal state
    switch (event) {
      case 'PAGE_CHANGE':
        this.currentPageIndex = (payload as StoreEventPayload['PAGE_CHANGE']).pageIndex;
        break;
      case 'CHAPTER_CHANGE':
        this.currentChapterRange = (payload as StoreEventPayload['CHAPTER_CHANGE']).range;
        break;
      case 'HIGHLIGHT_ADDED':
        this.highlights.push((payload as StoreEventPayload['HIGHLIGHT_ADDED']).highlight);
        break;
      case 'HIGHLIGHT_NOTE_UPDATED': {
        const p = payload as StoreEventPayload['HIGHLIGHT_NOTE_UPDATED'];
        const hl = this.highlights.find(h => h.id === p.id);
        if (hl) { hl.note = p.note; hl.noteSource = p.source; }
        break;
      }
      case 'HIGHLIGHT_REMOVED':
        this.highlights = this.highlights.filter(
          h => h.id !== (payload as StoreEventPayload['HIGHLIGHT_REMOVED']).id
        );
        break;
      case 'PDF_OPENED':
        this.openedPdfPath = (payload as StoreEventPayload['PDF_OPENED']).path;
        this.highlights = [];
        this.pageSummaryCache.clear();
        this.pdfDoc = null;
        break;
    }
    this.listeners.get(event)?.forEach(fn => fn(payload));
  }

  destroy(): void {
    this.listeners.clear();
  }
}
