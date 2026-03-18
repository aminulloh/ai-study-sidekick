import { App, FuzzySuggestModal, TFile } from 'obsidian';

export class PdfPickerModal extends FuzzySuggestModal<TFile> {
  constructor(app: App, private onChoose: (file: TFile) => void) {
    super(app);
    this.setPlaceholder('Type to search PDFs in your vault…');
  }

  getItems(): TFile[] {
    return this.app.vault.getFiles().filter(f => f.extension.toLowerCase() === 'pdf');
  }

  getItemText(file: TFile): string {
    return file.path;
  }

  onChooseItem(file: TFile): void {
    this.onChoose(file);
  }
}
