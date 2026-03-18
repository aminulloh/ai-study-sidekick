import { App, PluginSettingTab, Setting } from 'obsidian';
import type StudySidekickPlugin from './main';

export interface StudySidekickSettings {
  provider: 'anthropic' | 'local';
  anthropicApiKey: string;
  anthropicModel: string;
  localEndpoint: string;
  localModel: string;
  systemPrompt: string;
  overwriteOriginalPdf: boolean;
  highlightColor: [number, number, number];
  notesFolder: string;           // vault-relative folder for *-Notes.md files; '' = same folder as PDF
  tokenCostPerMillion: number;   // USD per 1 million tokens (for the token counter display)
  capturesFolder: string;        // vault-relative folder for rect-region PNG captures; '' = same folder as PDF
}

export const DEFAULT_SETTINGS: StudySidekickSettings = {
  provider: 'anthropic',
  anthropicApiKey: '',
  anthropicModel: 'claude-opus-4-6',
  localEndpoint: 'http://localhost:1234/v1',
  localModel: 'local-model',
  systemPrompt:
    'You are an expert study assistant. Extract key lessons, technical specifications, and strategic insights from academic and technical content.',
  overwriteOriginalPdf: false,
  highlightColor: [1, 0.9, 0.2],
  notesFolder: '',
  tokenCostPerMillion: 3.0,
  capturesFolder: '',
};

export class StudySidekickSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: StudySidekickPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl('h2', { text: 'AI Study Sidekick' });

    new Setting(containerEl)
      .setName('AI Provider')
      .setDesc('Anthropic Claude or a local OpenAI-compatible LLM (LM Studio, Ollama…)')
      .addDropdown(drop =>
        drop
          .addOption('anthropic', 'Anthropic Claude')
          .addOption('local', 'Local LLM (OpenAI-compatible)')
          .setValue(this.plugin.settings.provider)
          .onChange(async value => {
            this.plugin.settings.provider = value as 'anthropic' | 'local';
            await this.plugin.saveSettings();
            this.display();
          })
      );

    if (this.plugin.settings.provider === 'anthropic') {
      new Setting(containerEl)
        .setName('Anthropic API Key')
        .setDesc('Your API key (starts with sk-ant-)')
        .addText(text =>
          text
            .setPlaceholder('sk-ant-...')
            .setValue(this.plugin.settings.anthropicApiKey)
            .onChange(async value => {
              this.plugin.settings.anthropicApiKey = value.trim();
              await this.plugin.saveSettings();
            })
        );

      new Setting(containerEl)
        .setName('Model')
        .setDesc('Claude model ID to use')
        .addText(text =>
          text
            .setPlaceholder('claude-opus-4-6')
            .setValue(this.plugin.settings.anthropicModel)
            .onChange(async value => {
              this.plugin.settings.anthropicModel = value.trim();
              await this.plugin.saveSettings();
            })
        );
    } else {
      new Setting(containerEl)
        .setName('Local LLM Endpoint')
        .setDesc('OpenAI-compatible base URL')
        .addText(text =>
          text
            .setPlaceholder('http://localhost:1234/v1')
            .setValue(this.plugin.settings.localEndpoint)
            .onChange(async value => {
              this.plugin.settings.localEndpoint = value.trim();
              await this.plugin.saveSettings();
            })
        );

      new Setting(containerEl)
        .setName('Local Model ID')
        .setDesc('Model identifier to pass to the local endpoint')
        .addText(text =>
          text
            .setPlaceholder('local-model')
            .setValue(this.plugin.settings.localModel)
            .onChange(async value => {
              this.plugin.settings.localModel = value.trim();
              await this.plugin.saveSettings();
            })
        );
    }

    containerEl.createEl('h3', { text: 'Takeaway Style' });

    new Setting(containerEl)
      .setName('System Prompt')
      .setDesc('Customize how chapter takeaways are generated')
      .addTextArea(text => {
        text
          .setPlaceholder('You are an expert study assistant…')
          .setValue(this.plugin.settings.systemPrompt)
          .onChange(async value => {
            this.plugin.settings.systemPrompt = value;
            await this.plugin.saveSettings();
          });
        text.inputEl.rows = 5;
        text.inputEl.style.width = '100%';
      });

    containerEl.createEl('h3', { text: 'Notes' });

    new Setting(containerEl)
      .setName('Notes folder')
      .setDesc('Vault-relative folder for {PDF name}-Notes.md files. Leave empty to save next to each PDF.')
      .addText(text =>
        text
          .setPlaceholder('e.g. Study Notes')
          .setValue(this.plugin.settings.notesFolder)
          .onChange(async value => {
            this.plugin.settings.notesFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    new Setting(containerEl)
      .setName('Captures folder')
      .setDesc('Vault-relative folder for PNG screenshots saved by the Alt+drag region capture. Leave empty to save in the same folder as the PDF.')
      .addText(text =>
        text
          .setPlaceholder('e.g. Captures')
          .setValue(this.plugin.settings.capturesFolder)
          .onChange(async value => {
            this.plugin.settings.capturesFolder = value.trim();
            await this.plugin.saveSettings();
          })
      );

    containerEl.createEl('h3', { text: 'Token Cost' });

    new Setting(containerEl)
      .setName('Cost per million tokens (USD)')
      .setDesc('Used for the real-time cost estimate in the chat input. Check your provider\'s pricing page. Claude Opus: $15 input / $75 output; Claude Sonnet: $3 input; local LLMs: $0.')
      .addText(text =>
        text
          .setPlaceholder('3.00')
          .setValue(String(this.plugin.settings.tokenCostPerMillion))
          .onChange(async value => {
            const num = parseFloat(value);
            if (!isNaN(num) && num >= 0) {
              this.plugin.settings.tokenCostPerMillion = num;
              await this.plugin.saveSettings();
            }
          })
      );

    containerEl.createEl('h3', { text: 'PDF Export' });

    new Setting(containerEl)
      .setName('Overwrite original PDF')
      .setDesc(
        'When saving annotations, overwrite the original instead of creating a -annotated copy (off by default)'
      )
      .addToggle(toggle =>
        toggle.setValue(this.plugin.settings.overwriteOriginalPdf).onChange(async value => {
          this.plugin.settings.overwriteOriginalPdf = value;
          await this.plugin.saveSettings();
        })
      );
  }
}
