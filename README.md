# AI Study Sidekick

An Obsidian plugin that turns any PDF into a fully interactive study environment.

**Left side:** A PDF viewer with text highlighting and native annotation export.
**Right side:** A persistent AI chat with page-level Q&A and chapter-level takeaways.

---

## Features

- **PDF Viewer** — Render any PDF from your vault using PDF.js.
- **Text Highlighting** — Select text to highlight it; highlights are saved to a `.highlights.json` sidecar.
- **Ask AI** — Select any text and send it directly to the AI chat with one click.
- **AI Chat** — Two context modes: Active Page (current page text) or Chapter Context (full chapter text).
- **Chapter Takeaways** — Two-pass chunked summarization: per-page summaries then a final synthesis. Works on any chapter length without hitting token limits.
- **Save Annotated PDF** — Bake all highlights into a self-contained PDF (native `/Highlight` annotations) viewable in Adobe Reader, browsers, iOS/Android.
- **Provider Toggle** — Use Anthropic Claude or any local LLM (LM Studio, Ollama, Jan…).

---

## Requirements

- Obsidian **1.4.0** or later (desktop only)
- Node.js **18+** and npm (for building from source)

---

## Installation

### Option A — Manual install (recommended for development)

1. **Clone the repository** into your vault's plugins folder:
   ```bash
   cd /path/to/your/vault/.obsidian/plugins
   git clone https://github.com/yourname/ai-study-sidekick
   cd ai-study-sidekick
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Build the plugin:**
   ```bash
   npm run build
   ```
   This produces `main.js` and copies `pdf.worker.min.js` to the plugin folder.

4. **Enable in Obsidian:**
   - Open Obsidian → Settings → Community Plugins
   - Disable **Safe Mode** if prompted
   - Click **Reload plugins**
   - Find **AI Study Sidekick** in the list and enable it

### Option B — BRAT (Beta Reviewers Auto-update Tester)

If you have the [BRAT plugin](https://github.com/TfTHacker/obsidian42-brat) installed:

1. Open BRAT settings → **Add Beta Plugin**
2. Enter the GitHub repository URL
3. Click **Add Plugin** — BRAT will install and keep it updated

---

## Setup

1. Open **Settings → AI Study Sidekick**
2. Choose your AI provider:
   - **Anthropic Claude** — paste your API key (starts with `sk-ant-`)
   - **Local LLM** — set the endpoint (e.g. `http://localhost:1234/v1`) and model ID
3. Optionally customize the **System Prompt** to change how takeaways are written

---

## Usage

### Opening the Study Workspace

1. Open any PDF file in Obsidian (click it in the file explorer)
2. Run the command **AI Study Sidekick: Open Study Workspace**
   - Or click the book icon in the left ribbon

The workspace splits into a PDF viewer (left) and chat panel (right).
You can drag the divider between the two panes to resize.

### Highlighting Text

1. Click and drag to select text in the PDF
2. A tooltip appears with two buttons:
   - **Highlight** — saves the highlight (yellow by default)
   - **Ask AI** — highlights the text AND sends it to chat
3. Click an existing highlight to open the **Note Editor** where you can write a manual note or generate an AI note

### AI Chat

- **Active Page** mode: the chat uses only the current visible page as context
- **Chapter Context** mode: the chat uses the full chapter (detected from PDF outline) as context
- Press **Ctrl+Enter** (or **Cmd+Enter** on Mac) to send a message

### Chapter Takeaways

Click **✦ Generate Chapter Takeaways** in the chat panel.
The AI will:
1. Summarize each page in the chapter in parallel (batches of 5)
2. Synthesize everything into Key Lessons, Technical Specs, and Strategic Insights

Progress is shown as `"Summarizing page 3 of 12…"`.

### Saving an Annotated PDF

Run the command **AI Study Sidekick: Save Annotated PDF**, or click **Save Annotated PDF** in the PDF toolbar.

By default, this creates `<filename>-annotated.pdf` in the same folder as the original.
The output is a fully self-contained PDF with native `/Highlight` annotations readable in:
- Adobe Acrobat / Reader
- macOS Preview
- Browser PDF viewers (Chrome, Firefox, Edge)
- iOS Books, Android PDF readers

To overwrite the original instead, enable **Overwrite original PDF** in Settings.

---

## File Structure

```
YourVault/
└── Books/
    ├── deeplearning.pdf                ← original (never modified by default)
    ├── deeplearning.highlights.json    ← working highlight state (auto-managed)
    └── deeplearning-annotated.pdf      ← exported PDF with baked annotations
```

The `.highlights.json` sidecar is the working state and is auto-saved on every change.
Only the exported annotated PDF needs to be shared — the sidecar stays local.

---

## Development

```bash
# Start dev build with watch mode
npm run dev

# Production build (minified, no source maps)
npm run build
```

The build output is `main.js` at the project root. Symlink the entire plugin folder into your vault's `.obsidian/plugins/` directory for the fastest dev loop:

```bash
# macOS / Linux
ln -s /path/to/ai-study-sidekick /path/to/vault/.obsidian/plugins/ai-study-sidekick

# Windows (run as Administrator)
mklink /D "C:\vault\.obsidian\plugins\ai-study-sidekick" "C:\Development\Obsidian-LearningPDF"
```

Then reload Obsidian after each build (`Ctrl+R` or reopen the app).

---

## Architecture

See [System Architecture.md](System%20Architecture.md) for the full design document including:
- Inter-view event bus design (`StudyStore`)
- Coordinate mapping from canvas selection to PDF user space
- Two-pass chunked summarization algorithm
- Sidecar relocation detection
- `pdf-lib` annotation baking logic

---

## Troubleshooting

| Problem | Solution |
|---|---|
| PDF doesn't load | Make sure the file is in your vault (not linked externally) |
| AI returns an error | Check your API key or local LLM endpoint in Settings |
| Highlights appear offset | The PDF may have unusual page rotation or transforms; try zooming the page |
| `pdf.worker.min.js` not found | Run `npm run build` again — the worker is copied automatically |
| Plugin not visible after build | Reload Obsidian plugins: Settings → Community Plugins → Reload |

---

## License

MIT
