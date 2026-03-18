# AI Study Sidekick — System Architecture

> Last updated: 2026-03-17

---

## Project Objective

A side-by-side study environment inside Obsidian:
- **Left (main leaf)**: Obsidian's native PDF viewer (no custom rendering)
- **Right (split leaf, ~30%)**: AI Chat + Highlights sidebar in a tabbed panel
- Highlights stored in a JSON sidecar; annotations can be baked into the PDF on export
- Notes saved to `{pdfName}-Notes.md` in a configurable vault folder

---

## Technical Stack

| Concern | Library / Mechanism |
|---|---|
| Plugin runtime | Obsidian API (TypeScript) |
| PDF rendering | Obsidian's built-in PDF.js viewer (no bundled pdfjs) |
| PDF text extraction | `pdfDoc.getPage(i).getTextContent()` via native pdfDoc handle |
| PDF annotation write | `pdf-lib` (for PDF export only) |
| AI (cloud) | Anthropic API via `safeRequestUrl()` wrapper around Obsidian `requestUrl` |
| AI (local) | OpenAI-compatible `requestUrl` with native `fetch` fallback (LM Studio, Ollama) |
| Build | esbuild — `format: "cjs"`, `target: "es2022"` |

---

## Architecture Overview

```
┌────────────────────────────────────────────────────────────────────┐
│  Obsidian Workspace                                                │
│                                                                    │
│  ┌─────────────────────────┐    ┌──────────────────────────────┐  │
│  │  Native PDF Viewer Leaf  │    │   ChatView (30%)             │  │
│  │  (Obsidian built-in)     │    │   chat-view.ts               │  │
│  │                          │    │                              │  │
│  │  leaf.view.viewer        │    │  [Tab bar]                   │  │
│  │    └─ PDFViewerChild     │    │  💬 Chat | 🖊 Highlights      │  │
│  │         └─ pdfViewer     │    │  ✂ Capture | ⬇ Export PDF   │  │
│  │              └─ eventBus │    │                              │  │
│  │                          │    │  [📋 Summarize Chapter btn]  │  │
│  │  ← hooked by PdfHooks →  │    │  [Message Thread]            │  │
│  └─────────────────────────┘    │  [Add to Notes / Copy]       │  │
│                │                └──────────────────────────────┘  │
│                └──────────────────────────┐                        │
│                                           │                        │
│                    ┌──────────────────────▼──────┐                 │
│                    │       StudyStore             │  store.ts       │
│                    │       (EventEmitter)         │                 │
│                    │                             │                 │
│                    │  currentPageIndex           │                 │
│                    │  currentChapterRange        │                 │
│                    │  pdfDoc (handle)            │                 │
│                    │  totalPages                 │                 │
│                    │  openedPdfPath              │                 │
│                    └──────────────┬──────────────┘                 │
│                                   │                                │
│          ┌────────────────────────┼──────────────────┐            │
│          │                        │                  │            │
│  ┌───────▼──────┐  ┌──────────────▼──┐  ┌───────────▼──────┐    │
│  │  PdfHooks    │  │  AiService       │  │  HighlightMgr    │    │
│  │  pdf-hooks.ts│  │  ai-service.ts   │  │  highlight-      │    │
│  │              │  │                  │  │  manager.ts      │    │
│  │ Hooks native │  │ Anthropic /      │  │                  │    │
│  │ PDF events   │  │ Local LLM        │  │ CRUD + render    │    │
│  │ Selection UI │  │ Two-pass         │  │ Sidecar R/W      │    │
│  │ Capture mode │  │ summarizer       │  │ NoteEditModal    │    │
│  └──────────────┘  └──────────────────┘  └──────────────────┘    │
│                                                                    │
└────────────────────────────────────────────────────────────────────┘

File System:
  Books/
  ├── deeplearning.pdf                 ← native viewer opens this directly
  ├── deeplearning.highlights.json     ← sidecar (version 2 format)
  └── deeplearning-annotated.pdf       ← export output (pdf-lib)

  Captures/
  └── deeplearning-p5-1234567890.png   ← rect capture PNG (configurable folder)

Study Notes/
  └── deeplearning-Notes.md            ← "Add to Notes" target (configurable folder)
```

---

## Key Architectural Decisions

### 1. No Custom PDF Rendering

**Old approach (abandoned):** Bundle `pdfjs-dist`, render to canvas in an iframe, communicate via postMessage.

**Problems encountered:**
- `file:///` iframes are cross-origin in Obsidian (`app://obsidian.md`) — blocked
- `$` characters in the 455KB pdfjs bundle corrupted `String.replace()` injection
- Worker blob URL cross-context issues
- Canvas sizing bugs (scrollbar gutter, DPR, viewport scale drift)

**Current approach:** Hook into Obsidian's native PDF viewer. We access the document handle and event bus without rendering anything ourselves.

---

### 2. Native PDF Viewer Hooks (`pdf-hooks.ts`)

`PdfHooks.activate()` listens to `workspace.on('active-leaf-change')`. When a PDF leaf opens:

```
leaf.view.viewer                          ← PDFViewerComponent
  .then(child => _hookChild(child))       ← async, fires when child is ready
    child.pdfViewer.eventBus
      .on('pagechanging', ...)            ← track current page → store
      .on('pagerendered', ...)            ← re-render highlight layer
    child.pdfViewer.pdfLoadingTask
      .promise.then(doc => ...)           ← store pdfDoc handle + load sidecar
```

`_currentChild` is stored on the instance for use by `JUMP_TO_PAGE` navigation (sets `pdfViewer.currentPageNumber`).

---

### 3. Highlight System — Zoom-Independent Positioning

Highlights are stored as **fractional page coordinates** (0.0–1.0 of page div dimensions), not pixel coordinates. This means highlights remain correct at any zoom level without recomputation.

```typescript
interface RelativeRect {
  left:   number;  // fraction of page width
  top:    number;  // fraction of page height
  width:  number;
  height: number;
}

interface NativeHighlight {
  id:           string;
  pageNumber:   number;          // 1-based (matches pdfjs convention)
  rects:        RelativeRect[];
  selectedText: string;
  color:        string;          // rgba(...)
  colorName:    string;
  note?:        string;
  noteSource:   'user' | 'ai' | null;
  createdAt:    string;          // ISO 8601
}
```

**Sidecar format** (`{pdfName}.highlights.json`):
```json
{
  "version": 2,
  "sourcePdfPath": "Books/deeplearning.pdf",
  "highlights": [...]
}
```

Rendering: `HighlightManager.renderForPage(pageNumber, pageEl)` creates a `.study-hl-layer` div with percentage-positioned children, inserted before `.textLayer`.

---

### 4. Text Selection Tooltip

**Trigger:** `mouseup` (left button) on any PDF page element. The handler uses `requestAnimationFrame` to defer reading the selection until after PDF.js's own `mouseup` handler has finalized it (we register in capture phase, so we run before PDF.js — rAF ensures the selection is stable before we read it).

**Right-click** (`contextmenu`) also shows the tooltip, allowing re-triggering and suppressing the OS context menu on PDF pages.

Tooltip contents:
- 5 color swatches → creates `NativeHighlight`, renders immediately
- **✦ Ask AI** → emits `ASK_ABOUT_SELECTION` → ChatView pre-fills and sends
- **⎘ Quote** → copies `> selected text — [[pdf#page=N]]` to clipboard
- **✂** → opens capture mode overlay (see §5)

---

### 5. Rectangular Region Capture

Activated by clicking **✂ Capture** in the chat tab bar OR the **✂** button in the selection tooltip.

**Mechanism:** Injects a full-screen transparent overlay (`position:fixed; z-index:99998; cursor:crosshair`) over the entire document. This avoids all key-modifier conflicts (the old Alt+drag approach was intercepted by Electron before our handlers).

**On drag completion:**
1. Removes overlay, calls `document.elementsFromPoint(startX, startY)` to find the PDF page element under the drag origin
2. Crops the page `<canvas>` to the selection rect (accounts for `devicePixelRatio` via `canvas.width / pageBB.width`)
3. Converts selection to PDF coordinate space via `pdfDoc.getPage(N).getViewport({scale:1})` (origin: bottom-left, Y increases up)
4. Saves PNG to vault (`{capturesFolder}/{pdfName}-p{N}-{timestamp}.png`)
5. Copies to clipboard:
   ```
   ![[imagename.png]]
   [[source.pdf#page=5&rect=103,433,509,552]]
   ```
   The rect link is **PDF++ compatible** — clicking it in Obsidian opens the PDF at the exact location. With PDF++ installed, it renders the region inline.

---

### 6. AI Chat — Simplified Context

Chat always uses the **current page** text as context. No mode switching required.

**📋 Summarize Chapter** button triggers a two-pass summarization of the current chapter (detected from PDF outline, or ±10 page window if no outline):

```
Pass 1 (parallel, batched 5 pages at a time):
  For each page in chapter range:
    prompt → "Summarize this page in 3-5 bullet points"
    → pageSummary[i]

Pass 2 (single call):
  prompt → "Synthesize these page summaries into key lessons and insights"
  → final takeaway markdown
```

Progress indicator updates: "Summarizing page 4 of 12…"

---

### 7. Math Rendering

Local LLMs (Qwen, etc.) emit non-standard math delimiters. `normalizeMath()` in `chat-view.ts` preprocesses AI responses before `MarkdownRenderer.render()`:

| LLM output | Converted to |
|---|---|
| `\[...\]` | `$$\n...\n$$` |
| `\(...\)` | `$...$` |
| `\\[...\\]`, `\\(...\\)` | same (double-escaped JSON artifacts) |
| `` `$...$` `` | `$...$` (unwrap backticks) |
| `$ formula $` (spaces) | `$formula$` (MathJax rejects adjacent spaces) |
| bare `[\n...\n]` (if LaTeX body) | `$$\n...\n$$` |

`withMathInstruction()` is appended to every AI system prompt, instructing the model to always use LaTeX (`$...$`, `$$...$$`) and never Unicode math symbols (∇, ∂, ∑).

---

### 8. Notes System

**"Add to Notes" button** (each AI message):
- Target file: `{notesFolder}/{pdfName}-Notes.md` (configurable in settings)
- If file doesn't exist: creates it with heading `# Notes: {pdfName}`
- If file exists: appends `---\n\n## Page {N} — {date}\n\n{content}`
- Math delimiters normalized via `normalizeMath()` before writing

**Highlight notes** (click any highlight → `NoteEditModal`):
- Edit note text manually
- "Ask AI to fill this" — AI generates a note for the highlighted text
- Saved to sidecar JSON, not the Notes file

---

## File Structure

| File | Responsibility |
|---|---|
| `src/main.ts` | Plugin entry, `StudyStore` init, `PdfHooks` activate/deactivate, ChatView registration, right-click command |
| `src/store.ts` | `StudyStore` — typed state + EventEmitter bus |
| `src/pdf-hooks.ts` | Hooks into native PDF viewer: events, selection tooltip, highlight rendering, capture mode, chapter detection, page navigation |
| `src/highlight-manager.ts` | `NativeHighlight` CRUD, percentage-based overlay rendering, sidecar persistence, NoteEditModal bridge |
| `src/chat-view.ts` | Chat UI, tab bar (Chat/Highlights/Capture/Export), message rendering with math, chapter summary trigger |
| `src/ai-service.ts` | Provider switching (Anthropic / local), chat, two-pass chunked summarization, text extraction, `safeRequestUrl()` |
| `src/note-edit-modal.ts` | Modal for viewing/editing highlight notes |
| `src/settings.ts` | `StudySidekickSettings` interface + `SettingTab` |
| `src/pdf-exporter.ts` | Bakes `NativeHighlight[]` into PDF annotations using `pdf-lib`; converts fractional coords to PDF pts |
| `src/pdf-picker-modal.ts` | File picker modal for opening PDFs |
| `styles.css` | All plugin CSS |
| `esbuild.config.mjs` | Single `main.js` output; no pdfjs worker bundled |

---

## Store Events

| Event | Emitted by | Consumed by |
|---|---|---|
| `PAGE_CHANGE` | `PdfHooks` (pagechanging) | `ChatView` (update placeholder) |
| `CHAPTER_CHANGE` | `PdfHooks` (outline detection) | `ChatView` (chapter summary range) |
| `PDF_OPENED` | `PdfHooks` (leaf change) | `ChatView` (clear messages, re-render highlights) |
| `ASK_ABOUT_SELECTION` | `PdfHooks` (tooltip "Ask AI") | `ChatView` (pre-fill + send) |
| `JUMP_TO_PAGE` | `ChatView` (highlights sidebar ↗) | `PdfHooks` (scroll PDF viewer to page) |

---

## Developer Workflow

- **Build:** `npm run build` in `c:\Development\Obsidian-LearningPDF`
- **Plugin symlinked to:** `C:\Users\AMiN\Documents\AMiND\.obsidian\plugins\ai-study-sidekick\`
- **Reload:** Settings → Community Plugins → disable then enable "AI Study Sidekick"
- **DevTools:** `Ctrl+Shift+I` in Obsidian → Console tab
- **LM Studio config:** endpoint `http://192.168.18.111:1234`, model `qwen/qwen3-vl-4b`
- **esbuild constraints:**
  - `format: "cjs"` — required by Obsidian plugin loader
  - `target: "es2022"` — required for pdfjs v5 private class fields
  - No worker bundle — Obsidian provides its own pdfjs worker
- **Anthropic API:** Uses `safeRequestUrl()` wrapper — native `fetch` fallback for local LLMs; clear restart message for Anthropic IPC errors
