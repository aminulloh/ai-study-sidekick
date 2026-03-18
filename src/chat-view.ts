import { ItemView, MarkdownRenderer, Notice, WorkspaceLeaf, normalizePath } from 'obsidian';

/**
 * Convert common LLM math delimiters to Obsidian-compatible $...$ / $$...$$ format.
 *
 * Handles:
 *   \[...\]     → $$...$$ (block math)
 *   \(...\)     → $...$   (inline math)
 *   \\[...\\]   → $$...$$ (double-escaped, JSON artifacts / some LLMs)
 *   \\(...\\)   → $...$   (double-escaped inline)
 *   `$...$`     → $...$   (backtick-wrapped, unwrap)
 *   `$$...$$`   → $$...$$ (backtick-wrapped block, unwrap)
 *   [\n...\n]   → $$...$$ (bare bracket variant, only if body contains LaTeX)
 */
function normalizeMath(text: string): string {
  let out = text;

  // 1. Unwrap backtick-wrapped math  ← LLMs sometimes emit `$x^2$` or `$$E=mc^2$$`
  out = out.replace(/`(\$\$[\s\S]+?\$\$)`/g, (_, m) => m);
  out = out.replace(/`(\$[^`$\n]+?\$)`/g, (_, m) => m);

  // 2. Remove spaces adjacent to single $ (Obsidian's MathJax rejects "$ formula $")
  //    Matches: $ formula $ or $  formula  $ but NOT $$...$$
  //    Uses negative lookahead/lookbehind to avoid touching $$
  out = out.replace(/(?<!\$)\$\s+([^$\n]+?)\s+\$(?!\$)/g, (_, m) => `$${m.trim()}$`);

  // 3. Double-escaped variants  \\[...\\]  and  \\(...\\)
  out = out.replace(/\\\\\[([\s\S]*?)\\\\\]/g, (_, m) => `$$\n${m.trim()}\n$$`);
  out = out.replace(/\\\\\((.+?)\\\\\)/g, (_, m) => `$${m.trim()}$`);

  // 4. Standard LLM delimiters  \[...\]  and  \(...\)
  out = out.replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => `$$\n${m.trim()}\n$$`);
  out = out.replace(/\\\((.+?)\\\)/g, (_, m) => `$${m.trim()}$`);

  // 5. Bare-bracket block: lone "[" line / LaTeX body / lone "]" line
  out = out.replace(/(^|\n)\[\n([\s\S]*?)\n\](\n|$)/g, (match, pre, body, post) => {
    if (/\\[a-zA-Z{(]/.test(body)) return `${pre}$$\n${body.trim()}\n$$${post}`;
    return match;
  });

  return out;
}
import type { StudyStore } from './store';
import type { AiService } from './ai-service';
import type StudySidekickPlugin from './main';

export const CHAT_VIEW_TYPE = 'study-sidekick-chat';

interface Message {
  role: 'user' | 'assistant';
  content: string;
}

export class ChatView extends ItemView {
  private messages: Message[]          = [];
  private messageListEl!: HTMLElement;
  private highlightsEl!: HTMLElement;
  private inputAreaEl!: HTMLElement;
  private inputEl!: HTMLTextAreaElement;
  private sendBtn!: HTMLButtonElement;
  private tokenCountEl!: HTMLElement;
  private progressEl!: HTMLElement;
  private chatTabBtnEl!: HTMLButtonElement;
  private highlightsBtnEl!: HTMLButtonElement;
  private activePanel: 'chat' | 'highlights' = 'chat';
  private busy = false;
  private unsubs: Array<() => void>    = [];

  constructor(
    leaf: WorkspaceLeaf,
    private store: StudyStore,
    private aiService: AiService,
    private plugin: StudySidekickPlugin
  ) {
    super(leaf);
  }

  getViewType():    string { return CHAT_VIEW_TYPE; }
  getDisplayText(): string { return 'Study Chat'; }
  getIcon():        string { return 'message-square'; }

  async onOpen(): Promise<void> {
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass('study-chat-view');

    // ── Top tab bar: Chat | Highlights ────────────────────────────────────
    const tabBar = root.createDiv('chat-tab-bar');
    const chatTabBtn = this.chatTabBtnEl = tabBar.createEl('button', { text: '💬 Chat', cls: 'chat-tab active' });
    this.highlightsBtnEl = tabBar.createEl('button', { text: '🖊 Highlights', cls: 'chat-tab' });
    const captureBtn = tabBar.createEl('button', { text: '✂ Capture', cls: 'chat-tab chat-export-btn' });
    const exportBtn  = tabBar.createEl('button', { text: '⬇ Export PDF', cls: 'chat-tab chat-export-btn' });

    chatTabBtn.addEventListener('click', () => {
      this.activePanel = 'chat';
      chatTabBtn.addClass('active');
      this.highlightsBtnEl.removeClass('active');
      this.messageListEl.style.display = '';
      this.highlightsEl.style.display  = 'none';
      this.inputAreaEl.style.display   = '';
    });
    this.highlightsBtnEl.addEventListener('click', () => {
      this.activePanel = 'highlights';
      this.highlightsBtnEl.addClass('active');
      chatTabBtn.removeClass('active');
      this.messageListEl.style.display = 'none';
      this.highlightsEl.style.display  = '';
      this.inputAreaEl.style.display   = 'none';
      this.renderHighlights();
    });
    captureBtn.addEventListener('click', () => this.plugin.pdfHooks.activateCaptureMode());
    exportBtn.addEventListener('click', () => this.exportPdf());

    // ── Summarize Chapter button ───────────────────────────────────────────
    const takeawaysBtn = root.createEl('button', {
      text: '📋 Summarize Chapter',
      cls:  'generate-takeaways-btn',
    });
    takeawaysBtn.addEventListener('click', () => this.generateTakeaways());

    // ── Progress indicator ─────────────────────────────────────────────────
    this.progressEl = root.createDiv('chat-progress');
    this.progressEl.style.display = 'none';

    // ── Message list (Chat panel) ──────────────────────────────────────────
    this.messageListEl = root.createDiv('chat-messages');

    // ── Highlights panel ───────────────────────────────────────────────────
    this.highlightsEl = root.createDiv('highlights-panel');
    this.highlightsEl.style.display = 'none';

    // ── Input area ─────────────────────────────────────────────────────────
    this.inputAreaEl = root.createDiv('chat-input-area');
    this.inputEl = this.inputAreaEl.createEl('textarea', {
      cls:   'chat-input',
      attr:  { rows: '3', placeholder: 'Ask about this page… (Enter to send, Shift+Enter for new line)' },
    });

    // Bottom row: token counter (left) + Send button (right)
    const inputBottom = this.inputAreaEl.createDiv('chat-input-bottom');
    this.tokenCountEl = inputBottom.createDiv('chat-token-count');
    this.sendBtn = inputBottom.createEl('button', { text: 'Send', cls: 'chat-send-btn mod-cta' });
    this.updateTokenDisplay();

    this.sendBtn.addEventListener('click', () => this.sendMessage());
    this.inputEl.addEventListener('input', () => this.updateTokenDisplay());
    this.inputEl.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();   // Shift+Enter falls through → default textarea newline
        this.sendMessage();
      }
    });

    // ── Store subscriptions ────────────────────────────────────────────────
    this.unsubs.push(
      this.store.on('PAGE_CHANGE', ({ pageIndex }) => {
        this.inputEl.placeholder = `Ask about page ${pageIndex + 1}… (Enter to send, Shift+Enter for new line)`;
      }),
      this.store.on('PDF_OPENED', () => {
        this.messages = [];
        this.renderMessages();
        if (this.activePanel === 'highlights') this.renderHighlights();
      }),
      this.store.on('ASK_ABOUT_SELECTION', ({ text }) => {
        // Switch to chat panel first
        chatTabBtn.click();
        this.inputEl.value = `What does this mean: "${text}"`;
        this.sendMessage();
      })
    );
  }

  async onClose(): Promise<void> {
    this.unsubs.forEach(fn => fn());
    this.unsubs = [];
  }

  // ── Send a chat message ───────────────────────────────────────────────────

  private async sendMessage(): Promise<void> {
    const text = this.inputEl.value.trim();
    if (!text || this.busy) return;

    this.messages.push({ role: 'user', content: text });
    this.inputEl.value = '';
    this.renderMessages();
    this.setLoading(true);

    try {
      const context    = await this.buildContextText();
      const sysPrompt  = context
        ? `You are a study assistant. Use this content to answer questions:\n\n${context.slice(0, 8000)}\n\n${this.plugin.settings.systemPrompt}`
        : this.plugin.settings.systemPrompt;

      const reply = await this.aiService.chat(
        this.messages.map(m => ({ role: m.role, content: m.content })),
        sysPrompt
      );
      this.messages.push({ role: 'assistant', content: reply });
    } catch (err: any) {
      this.messages.push({ role: 'assistant', content: `**Error:** ${err.message}` });
    } finally {
      this.renderMessages();
      this.setLoading(false);
    }
  }

  // ── Generate chapter takeaways ────────────────────────────────────────────

  private async generateTakeaways(): Promise<void> {
    if (!this.store.pdfDoc || this.busy) return;

    // Fall back to a 10-page window around the current page if no outline detected
    const range = this.store.currentChapterRange ?? {
      start: Math.max(0, this.store.currentPageIndex - 2),
      end:   Math.min(this.store.totalPages - 1, this.store.currentPageIndex + 7),
    };

    this.setLoading(true);
    this.progressEl.style.display = 'block';

    try {
      const takeaways = await this.aiService.generateChapterTakeaways(
        this.store.pdfDoc,
        range,
        undefined,
        msg => { this.progressEl.textContent = msg; }
      );
      this.messages.push({
        role:    'assistant',
        content: `**Chapter Takeaways — Pages ${range.start + 1}–${range.end + 1}**\n\n${takeaways}`,
      });
    } catch (err: any) {
      this.messages.push({ role: 'assistant', content: `**Error:** ${err.message}` });
    } finally {
      this.renderMessages();
      this.setLoading(false);
      this.progressEl.style.display = 'none';
    }
  }

  // ── Build context text (always uses the current page) ────────────────────

  private async buildContextText(): Promise<string> {
    if (!this.store.pdfDoc) return '';
    return this.aiService.extractPageText(this.store.pdfDoc, this.store.currentPageIndex);
  }

  // ── Render helpers ────────────────────────────────────────────────────────

  private async renderMessages(): Promise<void> {
    this.messageListEl.empty();
    for (const msg of this.messages) {
      const el = this.messageListEl.createDiv(`chat-message chat-message-${msg.role}`);
      el.createDiv('message-label').textContent = msg.role === 'user' ? 'You' : 'AI';
      const rendered = msg.role === 'assistant' ? normalizeMath(msg.content) : msg.content;
      await MarkdownRenderer.render(this.app, rendered, el.createDiv('message-content'), '', this);

      if (msg.role === 'assistant') {
        const actions = el.createDiv('message-actions');

        const notesBtn = actions.createEl('button', { text: '📝 Add to Notes', cls: 'msg-action-btn' });
        notesBtn.addEventListener('click', () => this.appendToNotes(msg.content));

        const copyBtn = actions.createEl('button', { text: '⎘ Copy', cls: 'msg-action-btn' });
        copyBtn.addEventListener('click', () => {
          navigator.clipboard.writeText(msg.content).catch(console.error);
          copyBtn.textContent = '✓ Copied';
          setTimeout(() => { copyBtn.textContent = '⎘ Copy'; }, 2000);
        });
      }
    }
    this.messageListEl.scrollTop = this.messageListEl.scrollHeight;
    this.updateTokenDisplay();
  }

  // ── Append AI response to notes file ─────────────────────────────────────

  private async appendToNotes(content: string): Promise<void> {
    const pdfPath = this.store.openedPdfPath;
    if (!pdfPath) { new Notice('No PDF open — open a PDF first.'); return; }

    const pdfName  = pdfPath.replace(/^.*\//, '').replace(/\.pdf$/i, '');
    const pdfDir   = pdfPath.includes('/') ? pdfPath.substring(0, pdfPath.lastIndexOf('/')) : '';
    const folder   = this.plugin.settings.notesFolder?.trim() || pdfDir;
    const notesPath = normalizePath(folder ? `${folder}/${pdfName}-Notes.md` : `${pdfName}-Notes.md`);

    const page    = this.store.currentPageIndex + 1;
    const date    = new Date().toLocaleDateString();
    const section = `\n---\n\n## Page ${page} — ${date}\n\n${normalizeMath(content)}\n`;

    try {
      const exists = await this.app.vault.adapter.exists(notesPath);
      if (exists) {
        const current = await this.app.vault.adapter.read(notesPath);
        await this.app.vault.adapter.write(notesPath, current + section);
      } else {
        // Ensure folder exists
        if (folder) await this.app.vault.adapter.mkdir(normalizePath(folder)).catch(() => {});
        await this.app.vault.adapter.write(notesPath, `# Notes: ${pdfName}\n` + section);
      }
      new Notice(`Saved to ${pdfName}-Notes.md`);
    } catch (err: any) {
      new Notice(`Failed to save notes: ${err.message}`);
    }
  }

  // ── PDF Export ────────────────────────────────────────────────────────────

  private async exportPdf(): Promise<void> {
    const pdfPath = this.store.openedPdfPath;
    if (!pdfPath) { new Notice('No PDF open — open a PDF first.'); return; }
    const highlights = this.plugin.pdfHooks.highlightManager.getAll();
    if (!highlights.length) { new Notice('No highlights to export.'); return; }
    try {
      await this.plugin.pdfHooks.highlightManager.exportToPdf(pdfPath, highlights);
    } catch (err: any) {
      new Notice(`Export failed: ${err.message}`);
    }
  }

  // ── Highlights panel ──────────────────────────────────────────────────────

  private renderHighlights(): void {
    this.highlightsEl.empty();
    const highlights = this.plugin.pdfHooks.highlightManager.getAll();

    if (!highlights.length) {
      this.highlightsEl.createDiv('highlights-empty').textContent =
        'No highlights yet.\nSelect text on the PDF and right-click to highlight.';
      return;
    }

    // Group by page number
    const byPage = new Map<number, typeof highlights>();
    for (const hl of highlights) {
      if (!byPage.has(hl.pageNumber)) byPage.set(hl.pageNumber, []);
      byPage.get(hl.pageNumber)!.push(hl);
    }

    const sorted = [...byPage.entries()].sort((a, b) => a[0] - b[0]);

    for (const [pageNum, pageHighlights] of sorted) {
      const group = this.highlightsEl.createDiv('hl-group');
      group.createDiv('hl-group-header').textContent = `Page ${pageNum}`;

      for (const hl of pageHighlights) {
        const row = group.createDiv('hl-row');

        // Color swatch
        const swatch = row.createDiv('hl-swatch');
        swatch.style.background = hl.color;

        // Text + note
        const body = row.createDiv('hl-body');
        body.createDiv('hl-text').textContent =
          hl.selectedText.length > 80 ? hl.selectedText.slice(0, 80) + '…' : hl.selectedText;
        if (hl.note) {
          body.createDiv('hl-note').textContent = hl.note;
        }

        // Actions
        const acts = row.createDiv('hl-actions');

        const jumpBtn = acts.createEl('button', { text: '↗', cls: 'hl-action-btn' });
        jumpBtn.title = `Go to page ${pageNum}`;
        jumpBtn.addEventListener('click', () => {
          this.store.emit('JUMP_TO_PAGE', { pageNumber: pageNum });
          this.chatTabBtnEl.click(); // switch to chat panel so PDF leaf is visible
        });

        const editBtn = acts.createEl('button', { text: '✎', cls: 'hl-action-btn' });
        editBtn.title = 'Edit note';
        editBtn.addEventListener('click', async () => {
          await this.plugin.pdfHooks.highlightManager.openNoteForHighlight(hl.id);
        });

        const delBtn = acts.createEl('button', { text: '✕', cls: 'hl-action-btn hl-action-delete' });
        delBtn.title = 'Delete highlight';
        delBtn.addEventListener('click', () => {
          this.plugin.pdfHooks.highlightManager.removeHighlight(hl.id);
          this.plugin.pdfHooks.highlightManager.saveForFile(this.store.openedPdfPath);
          this.renderHighlights();
        });
      }
    }
  }

  private setLoading(on: boolean): void {
    this.busy                = on;
    this.sendBtn.disabled    = on;
    this.sendBtn.textContent = on ? 'Thinking…' : 'Send';
    this.inputEl.disabled    = on;
    if (!on) this.updateTokenDisplay();
  }

  // ── Token counter ─────────────────────────────────────────────────────────

  /** Rough token estimate: ~4 chars per token (English/technical text heuristic). */
  private estimateTokens(): number {
    const history = this.messages.map(m => m.content).join(' ');
    const draft   = this.inputEl?.value ?? '';
    return Math.ceil((history.length + draft.length) / 4);
  }

  private updateTokenDisplay(): void {
    if (!this.tokenCountEl) return;
    const tokens  = this.estimateTokens();
    const cost    = (tokens / 1_000_000) * (this.plugin.settings.tokenCostPerMillion ?? 3);
    const tokStr  = tokens >= 1000
      ? `${(tokens / 1000).toFixed(1)}k`
      : `${tokens}`;
    const costStr = cost < 0.0005
      ? '<$0.001'
      : `$${cost.toFixed(3)}`;
    this.tokenCountEl.textContent = `~${tokStr} tokens · ${costStr}`;
  }
}
