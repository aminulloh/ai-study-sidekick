import { Notice, Plugin, TFile } from 'obsidian';
import { StudyStore } from './store';
import { AiService } from './ai-service';
import { PdfExporter } from './pdf-exporter';
import { PdfHooks } from './pdf-hooks';
import { ChatView, CHAT_VIEW_TYPE } from './chat-view';
import { PdfPickerModal } from './pdf-picker-modal';
import { StudySidekickSettingTab, DEFAULT_SETTINGS } from './settings';
import type { StudySidekickSettings } from './settings';

export default class StudySidekickPlugin extends Plugin {
  settings!:  StudySidekickSettings;
  store!:     StudyStore;
  aiService!: AiService;
  pdfHooks!:  PdfHooks;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.store     = new StudyStore();
    this.aiService = new AiService(this.settings);
    this.pdfHooks  = new PdfHooks(this.app, this.store, this);

    // Register views
    this.registerView(CHAT_VIEW_TYPE, leaf => new ChatView(leaf, this.store, this.aiService, this));

    // Activate PDF hooks (attaches workspace + document listeners)
    this.pdfHooks.activate();

    // Commands
    this.addCommand({
      id:       'open-study-workspace',
      name:     'Open Study Workspace',
      callback: () => this.openStudyWorkspace(),
    });

    this.addCommand({
      id:       'save-annotated-pdf',
      name:     'Save Annotated PDF',
      callback: () => this.saveAnnotatedPdf(),
    });

    // Right-click on any PDF in the file explorer → open with this plugin
    this.registerEvent(
      this.app.workspace.on('file-menu', (menu, file) => {
        if (file instanceof TFile && file.extension.toLowerCase() === 'pdf') {
          menu.addItem(item =>
            item
              .setTitle('Open with AI Study Sidekick')
              .setIcon('book-open')
              .onClick(() => this.openWithPdf(file))
          );
        }
      })
    );

    // Ribbon icon
    this.addRibbonIcon('book-open', 'Open Study Workspace', () => this.openStudyWorkspace());

    // Settings tab
    this.addSettingTab(new StudySidekickSettingTab(this.app, this));

    console.log('AI Study Sidekick loaded');
  }

  onunload(): void {
    this.pdfHooks?.deactivate();
    this.store?.destroy();
    this.app.workspace.detachLeavesOfType(CHAT_VIEW_TYPE);
  }

  // ── Open with PDF (native viewer + chat split) ────────────────────────────

  async openWithPdf(file: TFile): Promise<void> {
    // Open the PDF in the native Obsidian PDF viewer
    const leaf = this.app.workspace.getLeaf(false);
    await (leaf as any).openFile(file);

    // If no chat panel exists, split one to the right
    const existing = this.app.workspace.getLeavesOfType(CHAT_VIEW_TYPE);
    if (existing.length === 0) {
      const chatLeaf = this.app.workspace.createLeafBySplit(leaf, 'vertical', false);
      await chatLeaf.setViewState({ type: CHAT_VIEW_TYPE });
    }
  }

  // ── Open study workspace ──────────────────────────────────────────────────

  async openStudyWorkspace(): Promise<void> {
    const activeFile = this.app.workspace.getActiveFile();

    if (activeFile && activeFile.extension.toLowerCase() === 'pdf') {
      await this.openWithPdf(activeFile);
    } else {
      new PdfPickerModal(this.app, file => this.openWithPdf(file)).open();
    }
  }

  // ── Save annotated PDF ────────────────────────────────────────────────────

  async saveAnnotatedPdf(): Promise<void> {
    if (!this.store.openedPdfPath) {
      new Notice('No PDF is open in the Study Workspace.');
      return;
    }
    const highlights = this.pdfHooks.highlightManager.getAll();
    if (!highlights.length) {
      new Notice('No highlights to export.');
      return;
    }
    const exporter = new PdfExporter(this.app, this.settings);
    await exporter.exportAnnotatedPdf(this.store.openedPdfPath, highlights);
  }

  // ── Settings ──────────────────────────────────────────────────────────────

  async loadSettings(): Promise<void> {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
    this.aiService?.updateSettings(this.settings);
  }
}
