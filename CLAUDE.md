# CLAUDE.md — AI Study Sidekick Development Guide

> Rules and context for Claude Code working on this project.

---

## Project Identity

**Plugin name:** AI Study Sidekick
**Plugin ID:** `ai-study-sidekick`
**Obsidian version:** 1.8.10
**Language:** TypeScript
**Build tool:** esbuild

This is an Obsidian plugin (not a standalone web app). All code runs inside Electron via Obsidian's plugin sandbox.

---

## Build & Reload Workflow

```bash
# Build
npm run build

# The plugin is symlinked — no manual copy needed
# Reload in Obsidian: Settings → Community Plugins → disable → enable "AI Study Sidekick"
# Check for errors: Ctrl+Shift+I in Obsidian → Console tab
```

**Plugin symlink location:**
`C:\Users\AMiN\Documents\AMiND\.obsidian\plugins\ai-study-sidekick\`

**Source directory:**
`C:\Development\Obsidian-LearningPDF\`

---

## Critical esbuild Constraints

| Constraint | Value | Reason |
|---|---|---|
| `format` | `"cjs"` | Obsidian plugin loader requires CommonJS |
| `target` | `"es2022"` | pdfjs v5 private class fields (`#field`) break below es2022 |
| Worker bundle | **None** | Obsidian provides its own pdfjs worker internally |
| Output | Single `main.js` | No separate iframe or worker files |

**Never lower `target` below `es2022`** — this was a root cause of past crashes.

---

## Obsidian API Rules

1. **Always use `requestUrl` from `obsidian`** for HTTP calls, never native `fetch`.
   - Reason: Electron's CSP blocks `fetch` to external domains; `requestUrl` bypasses it.

2. **Never use `file:///` URLs in iframes** — cross-origin in Obsidian (`app://obsidian.md`).

3. **Always use `MarkdownRenderer.render()`** for rendering AI responses — handles markdown + MathJax correctly.

4. **PDF document access:** Via `child.pdfViewer.pdfLoadingTask.promise` — never try to load PDFs independently; use Obsidian's native viewer.

5. **Workspace event refs:** `workspace.on(...)` returns `EventRef`; unsubscribe with `workspace.offref(ref)`.

---

## Architecture Rules

### Do Not Modify Without Reason
- `src/store.ts` — the event bus is stable; only add new events, never remove existing ones
- `esbuild.config.mjs` — the single-output build is correct; do not re-add worker bundles

### Source of Truth for Highlights
- All highlight state lives in `HighlightManager` — `src/highlight-manager.ts`
- Sidecar format is version 2 (`{ version: 2, sourcePdfPath, highlights }`)
- Highlight coordinates are **fractional** (0.0–1.0 of page div size), never pixels

### Math Rendering
- Always run `normalizeMath()` before rendering AI responses
- `normalizeMath()` is in `src/chat-view.ts` — convert `\[...\]` → `$$...$$`, `\(...\)` → `$...$`
- `MarkdownRenderer.render()` handles the actual typesetting — no custom MathJax calls

### String.replace() Safety
- **Never use `String.replace(pattern, largeString)` with content that might contain `$`**
- `$&`, `$1`, `$'` in replacement strings are special — they corrupt output
- Always use replacer function: `.replace(pattern, () => content)`

---

## LM Studio Configuration

- Endpoint: `http://192.168.18.111:1234`
- Current model: `qwen/qwen3-vl-4b`
- This model emits `\[...\]` for block math and `\(...\)` for inline math — `normalizeMath()` handles this

---

## File Responsibilities (Quick Reference)

| File | What it owns |
|---|---|
| `src/main.ts` | Plugin lifecycle, store init, PdfHooks wiring, ChatView registration |
| `src/store.ts` | Shared state + typed event bus |
| `src/pdf-hooks.ts` | Native PDF viewer hooks, selection tooltip, highlight events, Alt+drag capture |
| `src/highlight-manager.ts` | Highlight CRUD, overlay rendering, sidecar R/W |
| `src/chat-view.ts` | Chat UI, message rendering, math normalization, Add-to-Notes |
| `src/ai-service.ts` | AI provider abstraction, chat, two-pass summarization, text extraction |
| `src/note-edit-modal.ts` | Highlight note editing modal |
| `src/settings.ts` | Settings interface + tab |
| `styles.css` | All plugin CSS |

---

## Documentation Maintenance

These three files must be kept up to date as the project evolves:

| File | Update when... |
|---|---|
| `System Architecture.md` | Architecture changes, new files added, key decisions made |
| `Project Plan.md` | Tasks completed (move to ✅), new tasks identified, bugs found |
| `CLAUDE.md` | New constraints discovered, workflow changes, rules added |

**Always update these files at the end of each session or after any significant change.**

---

## How We Develop This Plugin

1. **Read before editing** — always read the relevant file(s) before making changes
2. **Build after changes** — run `npm run build` and confirm exit 0 before ending a session
3. **One concern per file** — don't spread responsibilities; each file has a single owner (see table above)
4. **No premature abstractions** — only create helpers when used in 2+ places
5. **Verify in Obsidian** — build success ≠ runtime success; always test by reloading the plugin
6. **Check console** — `Ctrl+Shift+I` → Console tab is the only place plugin runtime errors appear

---

## Common Pitfalls

| Pitfall | Prevention |
|---|---|
| `$` in replacement strings corrupts content | Use replacer function `() => content` |
| `file:///` iframe blocked by CSP | Use blob URLs or avoid iframes entirely |
| `requestUrl` vs `fetch` | Always use Obsidian's `requestUrl` for external HTTP |
| `workspace.off(callback)` doesn't work | Store `EventRef`, use `workspace.offref(ref)` |
| Highlight positions wrong after zoom | Store as fractions (0–1), not pixels |
| Math shows as raw text | Run `normalizeMath()` before `MarkdownRenderer.render()` |
| Build target too low | Keep `target: "es2022"` — pdfjs v5 requires it |
