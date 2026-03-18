import { App, normalizePath, Notice, TFile } from 'obsidian';
import { PDFDocument, PDFName, PDFArray } from 'pdf-lib';
import type { NativeHighlight, RelativeRect } from './pdf-hooks';
import type { StudySidekickSettings } from './settings';

// ── Helpers ────────────────────────────────────────────────────────────────────

/** Parse "rgba(R,G,B,A)" or "rgb(R,G,B)" → [r,g,b] in 0–1 range. */
function parseRgba(css: string): [number, number, number] {
  const m = css.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/);
  if (!m) return [1, 0.9, 0.2];
  return [parseInt(m[1]) / 255, parseInt(m[2]) / 255, parseInt(m[3]) / 255];
}

/**
 * Convert one fractional rect + page PDF dimensions to:
 *   rect       – PDF bounding box  [x1, y1, x2, y2]  (bottom-left origin)
 *   quadPoints – [ul, ur, ll, lr] * 2 coordinates each (required for Highlight annots)
 */
function toPdfCoords(
  r: RelativeRect,
  W: number,  // page width  in PDF pts
  H: number,  // page height in PDF pts
): { rect: number[]; quad: number[] } {
  const x1 =  r.left              * W;
  const x2 = (r.left + r.width)   * W;
  const y1 = (1 - r.top - r.height) * H;  // PDF Y from bottom
  const y2 = (1 - r.top)            * H;

  return {
    rect: [x1, y1, x2, y2],
    // QuadPoints: upper-left, upper-right, lower-left, lower-right
    quad: [x1, y2, x2, y2, x1, y1, x2, y1],
  };
}

// ── PdfExporter ────────────────────────────────────────────────────────────────

export class PdfExporter {
  constructor(private app: App, private settings: StudySidekickSettings) {}

  updateSettings(s: StudySidekickSettings): void { this.settings = s; }

  async exportAnnotatedPdf(pdfPath: string, highlights: NativeHighlight[]): Promise<void> {
    if (!highlights.length) {
      new Notice('No highlights to export — annotate some text first.');
      return;
    }

    const file = this.app.vault.getAbstractFileByPath(pdfPath) as TFile | null;
    if (!file) throw new Error(`PDF not found in vault: ${pdfPath}`);

    new Notice('Exporting annotated PDF…');

    const originalBytes  = await this.app.vault.readBinary(file);
    const annotatedBytes = await this._bakeHighlights(originalBytes, highlights);

    if (this.settings.overwriteOriginalPdf) {
      await this.app.vault.modifyBinary(file, annotatedBytes);
      new Notice(`Annotations saved → ${file.name}`);
    } else {
      const dir        = pdfPath.includes('/')
        ? pdfPath.substring(0, pdfPath.lastIndexOf('/'))
        : '';
      const exportPath = normalizePath(
        dir ? `${dir}/${file.basename}-annotated.pdf` : `${file.basename}-annotated.pdf`
      );
      const existing = this.app.vault.getAbstractFileByPath(exportPath);
      if (existing) {
        await this.app.vault.modifyBinary(existing as TFile, annotatedBytes);
      } else {
        await this.app.vault.createBinary(exportPath, annotatedBytes);
      }
      new Notice(`Annotated PDF saved → ${file.basename}-annotated.pdf`);
    }
  }

  private async _bakeHighlights(
    originalBytes: ArrayBuffer,
    highlights: NativeHighlight[],
  ): Promise<ArrayBuffer> {
    const pdfDoc = await PDFDocument.load(originalBytes);
    const pages  = pdfDoc.getPages();

    for (const hl of highlights) {
      const pageIdx = hl.pageNumber - 1;  // NativeHighlight is 1-based
      if (pageIdx < 0 || pageIdx >= pages.length) continue;

      const page = pages[pageIdx];
      const W    = page.getWidth();
      const H    = page.getHeight();
      const [r, g, b] = parseRgba(hl.color);

      // Build one Rect + QuadPoints covering all rects of this highlight
      const allCoords = hl.rects.map(r => toPdfCoords(r, W, H));
      const allQuads  = allCoords.flatMap(c => c.quad);

      // Bounding box = union of all individual rects
      const xs1 = allCoords.map(c => c.rect[0]);
      const ys1 = allCoords.map(c => c.rect[1]);
      const xs2 = allCoords.map(c => c.rect[2]);
      const ys2 = allCoords.map(c => c.rect[3]);
      const bbox = [
        Math.min(...xs1), Math.min(...ys1),
        Math.max(...xs2), Math.max(...ys2),
      ];

      const annot = pdfDoc.context.obj({
        Type:       'Annot',
        Subtype:    'Highlight',
        Rect:       bbox,
        QuadPoints: allQuads,
        C:          [r, g, b],
        CA:         0.45,
        Contents:   hl.note ?? hl.selectedText ?? '',
        T:          'AI Study Sidekick',
        CreationDate: hl.createdAt,
      });

      const annotRef = pdfDoc.context.register(annot);
      const existing = page.node.get(PDFName.of('Annots'));

      if (existing instanceof PDFArray) {
        existing.push(annotRef);
      } else {
        page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([annotRef]));
      }
    }

    const bytes = await pdfDoc.save();
    const ab = new ArrayBuffer(bytes.byteLength);
    new Uint8Array(ab).set(bytes);
    return ab;
  }
}
