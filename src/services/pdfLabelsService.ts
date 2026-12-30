import type { CutlistEngineBridge, JsPdfInstance } from '../types/cutlist';
import { slugify } from '../config/constants';

function drawDeterministicBarcode(
  pdf: JsPdfInstance,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: string,
): void {
  let hash = 2166136261;
  const str = String(seed || 'KRP');
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  pdf.setFillColor(15, 23, 42);
  const bars = 26;
  const step = w / bars;
  pdf.rect(x, y, step * 0.7, h, 'F');
  pdf.rect(x + w - step * 0.7, y, step * 0.7, h, 'F');
  for (let b = 1; b < bars - 1; b++) {
    hash = (hash * 1664525 + 1013904223) >>> 0;
    if ((hash & 3) !== 0) {
      const bw = (hash >>> 4) & 1 ? step * 0.72 : step * 0.42;
      pdf.rect(x + b * step, y, bw, h, 'F');
    }
  }
}

export async function exportLabelsPdf(
  bridge: CutlistEngineBridge,
  projectName: string,
  materialName: string,
): Promise<number> {
  const groups = bridge.getItemGroups();
  if (!groups.length) return 0;

  const JsPDF = bridge.getJsPdfConstructor();
  const pdf = new JsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  await bridge.ensurePdfUnicodeFont(pdf);
  const fontName = pdf.__hasUnicodeFont ? 'DejaVuSans' : 'helvetica';

  const labels = groups.flatMap((group, gi) => {
    const qty = Math.max(1, Math.round(Number(group.qty) || 1));
    const dims = bridge.getCutDims(group);
    return Array.from({ length: qty }, (_, idx) => {
      const pieceIndex = idx + 1;
      return {
        title: group.name || `Formatka ${gi + 1}`,
        pieceNo: `${pieceIndex}/${qty}`,
        dims,
        grain: String(group.grain || 'any'),
        code: `${gi + 1}-${pieceIndex}-${Math.round(dims.cutW)}x${Math.round(dims.cutH)}`,
      };
    });
  });

  const cols = 3;
  const rows = 8;
  const marginX = 6;
  const marginY = 8;
  const gapX = 3;
  const gapY = 2.5;
  const cardW = (210 - marginX * 2 - gapX * (cols - 1)) / cols;
  const cardH = (297 - marginY * 2 - gapY * (rows - 1)) / rows;
  const perPage = cols * rows;

  labels.forEach((lbl, idx) => {
    if (idx > 0 && idx % perPage === 0) pdf.addPage();
    const pos = idx % perPage;
    const col = pos % cols;
    const row = Math.floor(pos / cols);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);

    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(x, y, cardW, cardH, 1.5, 1.5, 'S');

    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(6);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`${projectName} • ${materialName}`.slice(0, 42), x + 2.5, y + 4);

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(8.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(lbl.title.slice(0, 24), x + 2.5, y + 8.5);
    pdf.setFontSize(6.5);
    pdf.setTextColor(71, 85, 105);
    pdf.text(lbl.pieceNo, x + cardW - 2.5, y + 8.5, { align: 'right' });

    pdf.setFont(fontName, 'bold');
    pdf.setFontSize(9.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(`${lbl.dims.cutW} × ${lbl.dims.cutH} mm`, x + 2.5, y + 14);

    pdf.setFont(fontName, 'normal');
    pdf.setFontSize(6);
    pdf.setTextColor(71, 85, 105);
    const hasEdgeOffset =
      lbl.dims.edgeThicknessMm > 0 &&
      (lbl.dims.cutW !== lbl.dims.finW || lbl.dims.cutH !== lbl.dims.finH);
    const subLine = hasEdgeOffset
      ? `Cięcie (netto: ${lbl.dims.finW}×${lbl.dims.finH}, okleina ${lbl.dims.edgeThicknessMm} mm)`
      : 'Wymiar gotowy = cięcie';
    pdf.text(subLine, x + 2.5, y + 17.5);

    const bx = x + cardW - 15.5;
    const by = y + 11.5;
    const bw = 13;
    const bh = 8.5;
    pdf.setDrawColor(148, 163, 184);
    pdf.setLineWidth(0.25);
    pdf.rect(bx, by, bw, bh, 'S');
    pdf.setDrawColor(15, 23, 42);
    pdf.setLineWidth(0.95);
    if (lbl.dims.edges.t) pdf.line(bx, by, bx + bw, by);
    if (lbl.dims.edges.b) pdf.line(bx, by + bh, bx + bw, by + bh);
    if (lbl.dims.edges.l) pdf.line(bx, by, bx, by + bh);
    if (lbl.dims.edges.r) pdf.line(bx + bw, by, bx + bw, by + bh);

    const edgeTags =
      [
        lbl.dims.edges.l ? 'L' : '',
        lbl.dims.edges.r ? 'P' : '',
        lbl.dims.edges.t ? 'G' : '',
        lbl.dims.edges.b ? 'D' : '',
      ]
        .filter(Boolean)
        .join(', ') || 'brak';
    const grainTag =
      lbl.grain === 'horizontal' ? '→ poz.' : lbl.grain === 'vertical' ? '↓ pion.' : '⟲ dowolne';

    pdf.setFontSize(6);
    pdf.setTextColor(51, 65, 85);
    pdf.text(`Okleina: ${edgeTags}  |  Słój: ${grainTag}`, x + 2.5, y + 22.5);

    drawDeterministicBarcode(pdf, x + 2.5, y + 24.5, cardW - 19, 5.5, lbl.code);
    pdf.setFontSize(5.5);
    pdf.setTextColor(100, 116, 139);
    pdf.text(lbl.code, x + cardW - 2.5, y + 28.5, { align: 'right' });
  });

  pdf.save(`etykiety-${slugify(projectName)}.pdf`);
  return labels.length;
}
