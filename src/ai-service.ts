import { requestUrl } from 'obsidian';
import type { StudySidekickSettings } from './settings';

/**
 * Obsidian's requestUrl can throw "Cannot read properties of null (reading
 * 'sendWithPromise')" when the Electron IPC renderer reference goes stale after
 * a plugin hot-reload.  We wrap it so we can:
 *  a) Fall back to native fetch (works for local HTTP endpoints).
 *  b) Give the user a clear message for remote endpoints (Anthropic).
 */
async function safeRequestUrl(options: Parameters<typeof requestUrl>[0], allowFetchFallback = false): Promise<ReturnType<typeof requestUrl>> {
  try {
    return await requestUrl(options);
  } catch (err: any) {
    const isIpcError = err?.message?.includes('sendWithPromise') || err?.message?.includes('ipcRenderer');
    if (!isIpcError) throw err;

    if (allowFetchFallback) {
      // Native fetch fallback for local (http://) endpoints
      const url    = typeof options === 'string' ? options : options.url;
      const method = (typeof options !== 'string' && options.method) ? options.method : 'GET';
      const body   = typeof options !== 'string' ? options.body : undefined;
      const headers = typeof options !== 'string' ? (options.headers as Record<string, string> | undefined) : undefined;

      const res = await fetch(url, { method, headers, body });
      const text = await res.text();
      let json: any;
      try { json = JSON.parse(text); } catch { json = null; }
      return { status: res.status, text, json, headers: {} } as any;
    }

    throw new Error(
      'Obsidian internal IPC error — this happens after a plugin hot-reload.\n' +
      'Fix: fully restart Obsidian (close the window and reopen it), then try again.'
    );
  }
}

export class AiService {
  constructor(private settings: StudySidekickSettings) {}

  updateSettings(settings: StudySidekickSettings): void {
    this.settings = settings;
  }

  // ── Core chat ─────────────────────────────────────────────────────────────

  /**
   * Always append a math-formatting instruction so every model (local or cloud)
   * outputs proper LaTeX rather than Unicode symbols like ∇, ∂, ∑.
   */
  private withMathInstruction(systemPrompt?: string): string {
    const base = systemPrompt ?? this.settings.systemPrompt;
    const math =
      '\n\nMATH FORMATTING RULE: When writing any mathematical expression, ' +
      'equation, or formula, you MUST use LaTeX notation:\n' +
      '  • Inline math:  $formula$           (e.g.  $E = mc^2$)\n' +
      '  • Display math: $$\\nformula\\n$$  on its own line  (e.g.  $$\\n\\\\nabla \\\\cdot u = 0\\n$$)\n' +
      'Use LaTeX commands (\\\\nabla, \\\\partial, \\\\frac{}{}, \\\\int, \\\\sum, \\\\pm, etc.).\n' +
      'NEVER use Unicode math symbols (∇ ∂ ∑ ∫ ± ∞ ≤ ≥ → ∈ ∉ etc.) — write their LaTeX equivalents.';
    return base + math;
  }

  async chat(
    messages: { role: 'user' | 'assistant'; content: string }[],
    systemPrompt?: string
  ): Promise<string> {
    const prompt = this.withMathInstruction(systemPrompt);
    return this.settings.provider === 'anthropic'
      ? this.chatAnthropic(messages, prompt)
      : this.chatLocal(messages, prompt);
  }

  // Use Obsidian's requestUrl instead of the Anthropic SDK or native fetch.
  // Native fetch is blocked by Electron's content security policy in some contexts;
  // requestUrl bypasses those restrictions and handles CORS correctly.
  private async chatAnthropic(
    messages: { role: 'user' | 'assistant'; content: string }[],
    systemPrompt?: string
  ): Promise<string> {
    if (!this.settings.anthropicApiKey) {
      throw new Error('Anthropic API key is not set. Add it in Settings → AI Study Sidekick.');
    }

    const res = await safeRequestUrl({
      url:    'https://api.anthropic.com/v1/messages',
      method: 'POST',
      headers: {
        'x-api-key':         this.settings.anthropicApiKey,
        'anthropic-version': '2023-06-01',
        'content-type':      'application/json',
      },
      body: JSON.stringify({
        model:      this.settings.anthropicModel,
        max_tokens: 4096,
        system:     systemPrompt ?? this.settings.systemPrompt,
        messages,
      }),
      throw: false,
    }, /* allowFetchFallback */ false);

    if (res.status !== 200) {
      const msg = res.json?.error?.message ?? `HTTP ${res.status}`;
      throw new Error(`Anthropic API error: ${msg}`);
    }

    return res.json.content[0].text as string;
  }

  /** Ensure the endpoint ends with /v1 when the user provides only host:port */
  private normalizeEndpoint(raw: string): string {
    const trimmed = raw.trim().replace(/\/$/, '');
    try {
      const url = new URL(trimmed);
      // pathname is '/' when user typed just http://host:port
      if (url.pathname === '/') return `${trimmed}/v1`;
    } catch { /* invalid URL — pass through as-is */ }
    return trimmed;
  }

  private async chatLocal(
    messages: { role: 'user' | 'assistant'; content: string }[],
    systemPrompt?: string
  ): Promise<string> {
    if (!this.settings.localEndpoint) {
      throw new Error('Local LLM endpoint is not set. Add it in Settings → AI Study Sidekick.');
    }

    const base = this.normalizeEndpoint(this.settings.localEndpoint);

    const res = await safeRequestUrl({
      url:    `${base}/chat/completions`,
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model:      this.settings.localModel,
        messages:   [
          { role: 'system', content: systemPrompt ?? this.settings.systemPrompt },
          ...messages,
        ],
        max_tokens: 4096,
      }),
      throw: false,
    }, /* allowFetchFallback */ true); // local endpoint — native fetch is fine as fallback

    if (res.status !== 200) {
      throw new Error(`Local LLM error ${res.status}: ${res.text.slice(0, 200)}`);
    }

    return res.json.choices?.[0]?.message?.content ?? '';
  }

  // ── Chapter takeaways — two-pass chunked summarization ───────────────────

  async generateChapterTakeaways(
    pdfDoc: any,
    chapterRange: { start: number; end: number },
    chapterTitle: string | undefined,
    onProgress: (msg: string) => void
  ): Promise<string> {
    const totalPages = chapterRange.end - chapterRange.start + 1;
    const batchSize  = 5;
    const summaries: string[] = [];

    for (let batchStart = chapterRange.start; batchStart <= chapterRange.end; batchStart += batchSize) {
      const batchEnd   = Math.min(batchStart + batchSize - 1, chapterRange.end);
      const batchPages = Array.from(
        { length: batchEnd - batchStart + 1 },
        (_, i) => batchStart + i
      );

      const batchSummaries = await Promise.all(
        batchPages.map(async pageIndex => {
          const relPage = pageIndex - chapterRange.start + 1;
          onProgress(`Summarizing page ${relPage} of ${totalPages}…`);
          const text = await this.extractPageText(pdfDoc, pageIndex);
          return text.trim() ? this.summarizePage(text, pageIndex) : '';
        })
      );
      summaries.push(...batchSummaries);
    }

    onProgress('Generating chapter takeaways…');
    return this.synthesizeSummaries(summaries, chapterTitle);
  }

  async summarizePage(pageText: string, pageIndex: number): Promise<string> {
    return this.chat(
      [{
        role:    'user',
        content: `Summarize the content from page ${pageIndex + 1} in 3–5 concise bullet points:\n\n${pageText.slice(0, 3000)}`,
      }],
      'You are a precise technical summarizer. Be concise. Use bullet points only.'
    );
  }

  private async synthesizeSummaries(summaries: string[], chapterTitle?: string): Promise<string> {
    const summaryBlock = summaries
      .filter(s => s.trim())
      .map((s, i) => `**Page ${i + 1}:**\n${s}`)
      .join('\n\n');

    return this.chat(
      [{
        role:    'user',
        content: `Based on these page summaries${chapterTitle ? ` for "${chapterTitle}"` : ''}, generate comprehensive chapter takeaways:\n\n${summaryBlock}\n\nRespond in this exact format:\n\n## Key Lessons\n- …\n\n## Technical Specifications\n- …\n\n## Strategic Insights\n- …`,
      }],
      this.settings.systemPrompt
    );
  }

  // ── Helpers ───────────────────────────────────────────────────────────────

  async extractPageText(pdfDoc: any, pageIndex: number): Promise<string> {
    const page        = await pdfDoc.getPage(pageIndex + 1);
    const textContent = await page.getTextContent();
    return (textContent.items as any[])
      .map((item: any) => item.str)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
}
