# AI Study Sidekick — Product Roadmap

> Mission: **Get the most out of every book.** The best study environment for technical and academic reading — inside Obsidian.

---

## Guiding Philosophy

Every feature we build answers one of these questions:
1. **Capture** — did I mark what matters?
2. **Understand** — did AI help me grasp the hard parts?
3. **Retain** — will I remember this in a week? A month?
4. **Connect** — how does this relate to what I already know?

---

## Phase 1 — Foundation Polish ✅ COMPLETE

| # | Feature | Status |
|---|---|---|
| 1.1 | Math rendering — `\[...\]`, `\(...\)`, backtick-wrapped LaTeX, `$ formula $` spacing | ✅ Done |
| 1.2 | Selection tooltip on mouseup — appears immediately, no right-click required | ✅ Done |
| 1.3 | Rect capture — button-activated full-screen overlay, crosshair cursor, no key conflicts | ✅ Done |
| 1.4 | Rect capture clipboard output — image embed + PDF++ compatible back-reference link | ✅ Done |
| 1.5 | Token counter + cost estimate near Send button | ✅ Done |
| 1.6 | Configurable cost-per-million-tokens in settings | ✅ Done |
| 1.7 | PDF export — bake highlights into PDF as standard `Highlight` annotations (pdf-lib) | ✅ Done |
| 1.8 | Highlight sidebar — Chat / Highlights tabs, jump to page, edit note, delete, Export PDF button | ✅ Done |
| 1.9 | Simplified chat context — always current page, no mode toggle | ✅ Done |
| 1.10 | Jump to page fixed — `currentPageNumber` setter + auto-switch chat panel | ✅ Done |
| 1.11 | ✂ Capture button in selection tooltip — quick capture without moving cursor to tab bar | ✅ Done |

---

## Phase 2 — Deeper Reading Tools *(current — Q2 2026)*

Make active reading a first-class workflow.

### 2.1 Highlight Sidebar Enhancements *(Phase 1 shipped basics)*
Building on the Phase 1 highlights panel:
- Filter by color
- Export all highlights as Markdown (grouped by page)
- Inline note editing (type directly in the row, no modal)
- Count badge on Highlights tab button

### 2.2 Smart Quote Linking
When the "⎘ Quote" button is used:
- Create a proper Obsidian block reference (`^block-id`)
- Link the quote back to the PDF page in the note
- Format: `> "quoted text" — [[PDF Name#page=12]]`

### 2.3 Reading Progress Tracker
- Track which pages have been viewed in each session
- Show a progress bar in the chat panel ("Page 42 of 210 — 20%")
- Mark pages as "reviewed" manually
- Persist progress in the sidecar JSON

### 2.4 In-PDF Text Annotations
Beyond highlights — click any spot on the PDF and add a sticky note:
- Shown as a small icon on the page
- Opens `NoteEditModal` when clicked
- Exported as PDF `Text` annotations on save

---

## Phase 3 — AI-Powered Learning *(Q3 2026)*

Transform passive reading into active learning.

### 3.1 Flash Card Generator
Select any text or chapter → AI generates Anki-style Q&A pairs:
- Format: `Question: ... / Answer: ...`
- Exports to an Obsidian note with a `flashcard` tag
- Future: integrate with Obsidian Spaced Repetition plugin

### 3.2 Quiz Mode
After reading a chapter → "Quiz me":
- AI generates 5 multiple-choice questions from the chapter content
- User answers interactively in the chat panel
- AI gives explanations for wrong answers
- Score shown at the end

### 3.3 Concept Explainer
Right-click any technical term → "Explain this concept":
- AI explains it at adjustable depth (ELI5 / Standard / Expert)
- Connects to related concepts in the same chapter
- Option to save explanation as a note linked to the PDF

### 3.4 AI Chapter Summary — Streaming
Replace batch summaries with streamed output:
- Token-by-token streaming via Anthropic's streaming API
- Progress shown in real time as words appear
- Cancel button to stop mid-stream

### 3.5 Multi-PDF Context
Open multiple PDFs → ask AI questions that draw from all of them:
- "Compare how Chapter 3 in Book A and Chapter 5 in Book B approach gradient descent"
- Requires a context selector in the chat panel

---

## Phase 4 — Knowledge Graph & Connection *(Q4 2026)*

Link your reading to your existing knowledge base.

### 4.1 Concept Linker
When you highlight a term that appears in your vault:
- Suggest existing notes that define or discuss it
- One-click to add a `[[wikilink]]` in the highlight note
- Auto-detect the most relevant note using fuzzy search

### 4.2 Reading Journal
Automatically maintain a journal file per book:
- `{pdfName}-Journal.md` created on first open
- Each session appends: date, pages read, highlights added
- AI-generated "session summary" available on demand

### 4.3 Knowledge Map (Excalidraw Integration)
Generate a visual concept map from a chapter:
- AI identifies key concepts and their relationships
- Outputs an Excalidraw diagram
- Saved to the vault and linked from the Notes file

### 4.4 Citation & Reference Extractor
AI reads the references section and:
- Extracts all citations into a structured list
- Links to any referenced PDFs already in your vault
- Optionally formats as BibTeX or Markdown footnotes

---

## Phase 5 — Publication-Ready *(2027)*

Prepare the plugin for the Obsidian community.

### 5.1 Obsidian Community Plugin Submission
- Full README with screenshots and GIFs
- Proper `manifest.json` versioning
- BRAT-compatible beta channel
- MIT license

### 5.2 Localization
- English (current)
- Bahasa Indonesia (user's native language — first target)

### 5.3 Performance Optimization
- Lazy-load AI service (don't initialize until first use)
- Cache page text extractions in memory (avoid re-extracting on every chat)
- Debounce token counter updates

### 5.4 Accessibility
- Keyboard navigation for the highlight tooltip (Tab through swatches)
- ARIA labels on all custom UI elements
- High-contrast highlight color preset

---

## Feature Backlog (No Fixed Phase)

These are good ideas that need more design work before scheduling:

| Idea | Notes |
|---|---|
| Spaced repetition integration | Hook into Obsidian SR plugin's API when it's available |
| PDF comparison mode | Side-by-side two PDFs with shared chat context |
| Voice input | Dictate questions instead of typing |
| Drag highlights to Obsidian canvas | Visual study board |
| Highlight statistics | Time spent, pages annotated, words highlighted |
| Auto-translate selected text | Useful for papers in foreign languages |
| "Summarize from here" | Summarize from current page to end, not just chapter |
| Smart search within PDF | Full-text search across all pages with AI ranking |
| PDF++ rect embed rendering | Native inline rendering of `[[pdf#page=N&rect=...]]` without requiring PDF++ plugin |

---

## Success Metrics

We'll know Phase 2 is complete when:
- A user can open a 300-page textbook, highlight 50 passages, generate chapter summaries, and export everything to a single annotated PDF + Markdown notes file — all without leaving Obsidian.

We'll know Phase 3 is complete when:
- A user can open a chapter, generate flash cards, take a quiz, and see their score — then export the cards to their spaced repetition deck.

---

*Last updated: 2026-03-17*
