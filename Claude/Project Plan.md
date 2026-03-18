# AI Study Sidekick — Project Plan

> Last updated: 2026-03-17

---

## ✅ Completed Tasks

### Phase 1 — Initial Plugin Setup
- [x] `package.json`, `manifest.json`, `tsconfig.json` scaffolding
- [x] `StudyStore` event bus (`store.ts`)
- [x] Plugin settings (`settings.ts`) — provider toggle, API keys, system prompt
- [x] AI service (`ai-service.ts`) — Anthropic + OpenAI-compatible local LLM
- [x] Chat view (`chat-view.ts`) — message thread, Enter-to-send
- [x] Right-click "Open with AI Study Sidekick" command on PDF files

### Phase 2 — PDF Rendering (iframe approach, now superseded)
- [x] Bundled `pdfjs-dist` with custom canvas renderer
- [x] Fixed `SyntaxError: Unexpected token '<'` — `$` poisoning in `String.replace()` (use replacer fn)
- [x] Fixed `No GlobalWorkerOptions.workerSrc` — restored `initWorker()` call in `onOpen()`
- [x] Fixed circular READY/INIT postMessage loop in iframe
- [x] Fixed canvas never rendering (set `.width`/`.height` attributes, correct `canvasContext`)
- [x] Fixed PDF page cropping (scrollbar gutter, padding math)
- [x] Virtual page lazy loading with `IntersectionObserver`
- [x] Zoom controls (+/−/Fit)

### Phase 3 — Architecture Redesign (Native PDF Viewer)
- [x] Researched obsidian-pdf-plus as reference architecture
- [x] Deleted `pdf-view.ts`, `pdf-iframe.ts`, `pdf-viewer.html`
- [x] Rewrote `esbuild.config.mjs` — single `main.js` output, no pdfjs bundle
- [x] `pdf-hooks.ts` — hooks into `leaf.view.viewer` via `PDFViewerComponent.then(child)`
- [x] Page tracking via `eventBus.on('pagechanging')`
- [x] PDF document handle via `pdfViewer.pdfLoadingTask.promise`
- [x] Chapter detection — parse PDF outline via `pdfDoc.getOutline()` + `getDestination()`
- [x] `highlight-manager.ts` — zoom-independent fractional highlight positions
- [x] Sidecar persistence format v2 (`{pdfName}.highlights.json`)
- [x] Highlight re-render on `eventBus.on('pagerendered')`
- [x] Updated `main.ts` — uses `PdfHooks` instead of `PdfView`

### Phase 4 — Selection & Annotation UI
- [x] Text selection tooltip (5 color swatches + "✦ Ask AI" + "⎘ Quote")
- [x] Clicking highlight → `NoteEditModal` with save/delete callbacks
- [x] "Ask AI" in NoteEditModal — generates note for highlighted text
- [x] `ASK_ABOUT_SELECTION` event → ChatView pre-fills and sends

### Phase 5 — AI Chat Enhancements
- [x] Two-pass chunked chapter takeaways (Pass 1: per-page parallel, Pass 2: synthesis)
- [x] Progress indicator during takeaway generation
- [x] Chapter context capped at 20 pages
- [x] "📝 Add to Notes" button on each AI message → appends to `{pdfName}-Notes.md`
- [x] "⎘ Copy" button on each AI message (clipboard)
- [x] `notesFolder` setting — configurable vault-relative folder for Notes files
- [x] `normalizeMath()` — converts LLM math delimiters to Obsidian format
- [x] Math rendering via `MarkdownRenderer.render()` (official Obsidian API)

### Phase 6 — Rectangular Region Capture (original Alt+drag approach)
- [x] Alt+drag on any page → captures rectangular region from page canvas
- [x] Saves PNG to vault (`{pdfName}-captures/{timestamp}.png`)
- [x] Copies `![[{filename}]]` embed to clipboard
- [x] Visual drag overlay during selection

### Phase 7 — Polish & Token Counter (2026-03-17)
- [x] `normalizeMath()` — added handling for double-escaped `\\[...\\]` and `\\(...\\)` (JSON artifacts from some LLMs)
- [x] `normalizeMath()` — added unwrapping of backtick-wrapped math: `` `$...$` `` → `$...$`
- [x] Selection tooltip — capture selection synchronously in mouseup before setTimeout (prevents selection loss)
- [x] Alt+drag rect capture — added `stopImmediatePropagation()` to prevent Obsidian intercepting Alt+click
- [x] Token counter display near Send button — shows `~1.2k tokens · $0.004`
- [x] `tokenCostPerMillion` setting (default $3.00) — configurable in plugin settings
- [x] Token display updates in real-time on every keypress
- [x] Created `Roadmap.md` — 5-phase product roadmap aligned with learning mission

### Phase 8 — Math, UX Polish & Capture Folder (2026-03-17)
- [x] AI always outputs LaTeX (not Unicode ∇,∂,∑) — `withMathInstruction()` appended to every AI call
- [x] Highlight tooltip now triggered by **right-click** (`contextmenu` event) — appears at cursor position
- [x] Tooltip vanishes immediately after choosing any option (highlight color / Ask AI / Quote)
- [x] Alt+drag restricted to **left mouse button** only (`e.button === 0`)
- [x] `capturesFolder` setting — vault-relative folder for rect-capture PNGs (e.g. `Captures`)
- [x] Captures folder auto-created if it doesn't exist
- [x] `safeRequestUrl()` wrapper — fallback to native `fetch` for local LLM; helpful restart message for Anthropic

### Phase 9 — Phase 1 Roadmap Completion (2026-03-17)
- [x] Fixed `$ formula $` spacing — Obsidian MathJax rejects spaces inside `$…$`, now stripped in `normalizeMath()`
- [x] Rewrote `pdf-exporter.ts` for `NativeHighlight` — fractional coords → PDF pts, QuadPoints, color parsing
- [x] `JUMP_TO_PAGE` store event added — `PdfHooks` handles it via `pdfViewer.scrollPageIntoView()`
- [x] Highlights sidebar panel — Chat / Highlights tab bar in ChatView
- [x] Highlights panel: grouped by page, color swatch, text excerpt, note preview
- [x] Highlights panel: ↗ jump to page, ✎ edit note (NoteEditModal), ✕ delete with sidecar save
- [x] Export PDF button in tab bar — calls `pdf-exporter.ts` with all `NativeHighlight[]`
- [x] `highlight-manager.ts` — `openNoteForHighlight(id)` and `exportToPdf()` public methods
- [x] **Phase 1 of Roadmap.md complete** ✅

### Phase 10 — UX Simplification & Bug Fixes (2026-03-17)
- [x] Removed Active Page / Chapter Context toggle — chat always uses current page (simpler UX)
- [x] Renamed "Generate Chapter Takeaways" → "📋 Summarize Chapter"
- [x] Removed `contextMode` from `StudyStore` and `CONTEXT_MODE_CHANGE` from store events
- [x] Removed `buildContextText()` chapter branch — now a single-line current-page fetch
- [x] **Fixed tooltip not appearing on mouseup**: switched from synchronous capture (ran before PDF.js finalized selection in capture phase) to `requestAnimationFrame` defer — reads selection after all mouseup handlers complete
- [x] `_pendingTooltipFrame` — cancels pending rAF if user clicks again before frame fires
- [x] **Replaced Alt+drag capture** with button-activated full-screen overlay (`cursor:crosshair`, `z-index:99998`) — avoids Electron key-modifier interception
- [x] **✂ Capture button in selection tooltip** — activate capture mode without moving cursor to tab bar
- [x] **Rect capture output** now copies image embed + PDF++ compatible back-reference:
      `![[image.png]]` + `[[source.pdf#page=5&rect=x1,y1,x2,y2]]`
- [x] PDF rect coordinates computed from `pdfDoc.getPage(N).getViewport({scale:1})` with Y-axis flip
- [x] **Fixed jump-to-page** — uses `pdfViewer.currentPageNumber = N` setter (more reliable than `scrollPageIntoView` for rendered pages)
- [x] Jump button (↗) in highlights sidebar now also switches chat panel back to Chat tab (so PDF leaf is visible)

---

## ⏳ Pending Tasks

### High Priority
- [ ] **Verify tooltip on mouseup** — select text → release → tooltip should appear immediately
- [ ] **Verify rect capture via button** — click ✂ in tooltip or tab bar → crosshair cursor → drag → PNG saved + embed+link copied
- [ ] **Verify PDF back-reference link** — paste clipboard into a note → image + `[[pdf#page=N&rect=...]]` link → click link → PDF opens at page
- [ ] **Verify jump to page** — open highlights panel → click ↗ → panel switches to chat, PDF scrolls to that page
- [ ] **Verify math rendering** — ask AI for Navier-Stokes or integral equation, confirm typeset LaTeX renders
- [ ] **Verify highlights render** — test colored overlay at different zoom levels

### Medium Priority
- [ ] **PDF Export verification** — test that `pdf-lib` export bakes highlights correctly
- [ ] **Highlight color picker in sidebar** — filter by color
- [ ] **Search within highlights** — filter highlight list by text content or note
- [ ] **Keyboard shortcuts** — `Ctrl+H` to highlight, `Ctrl+Shift+A` to ask AI about selection

### Low Priority / Future Ideas
- [ ] **Flash card generation** — AI generates Q&A pairs from highlighted text or chapter
- [ ] **Export chat to notes** — "Export full chat" button writes entire conversation to Notes file
- [ ] **Multi-PDF context** — allow AI to reference multiple open PDFs simultaneously
- [ ] **Annotation sync** — detect if sidecar `sourcePdfPath` doesn't match current path, offer re-link
- [ ] **Dark mode highlight colors** — auto-adjust rgba opacity for dark vs light themes
- [ ] **Hover preview of highlight notes** — tooltip on hover showing note text without opening modal

---

## Known Issues

| ID | Description | Status |
|---|---|---|
| — | Chapter detection falls back to ±10 page window if PDF has no outline | Implemented, not verified |
| — | `notesFolder` setting creates folder correctly | Not verified |
| — | PDF++ rect link requires PDF++ plugin for inline rendering; native Obsidian falls back to page-only navigation | By design |

---

## Architecture Change Log

| Date | Change |
|---|---|
| 2026-03-17 | Replaced custom iframe/canvas PDF renderer with Obsidian native PDF viewer hooks |
| 2026-03-17 | Added `normalizeMath()` — fixes raw LaTeX in chat for local LLMs |
| 2026-03-17 | Added "Add to Notes" + "⎘ Copy" buttons on AI messages |
| 2026-03-17 | Added rectangular region capture (Alt+drag → PNG → `![[embed]]`) |
| 2026-03-17 | Added `notesFolder` and `capturesFolder` settings |
| 2026-03-17 | `highlight-manager.ts` — sidecar version bumped to 2 (fractional coords) |
| 2026-03-17 | `normalizeMath()` extended — double-escaped, backtick-wrapped, space-adjacent `$` |
| 2026-03-17 | Token counter + `tokenCostPerMillion` setting |
| 2026-03-17 | `withMathInstruction()` appended to every AI system prompt |
| 2026-03-17 | Highlights sidebar + Export PDF + JUMP_TO_PAGE (Phase 1 complete) |
| 2026-03-17 | Removed context toggle — chat always uses current page |
| 2026-03-17 | Tooltip trigger: synchronous mouseup → `requestAnimationFrame` (PDF.js timing fix) |
| 2026-03-17 | Alt+drag replaced by button-activated full-screen capture overlay |
| 2026-03-17 | ✂ Capture button added to selection tooltip |
| 2026-03-17 | Rect capture clipboard output: image embed + PDF++ rect back-reference link |
| 2026-03-17 | Jump-to-page: `currentPageNumber` setter + chat tab switch on jump |
