import type { CsvImportRow, CutlistEngineBridge, Edges, ItemGrainDirection } from '../types/cutlist';
import { downloadTextFile, slugify } from '../config/constants';

function parseNumberPl(str: string | undefined): number {
  const cleaned = String(str || '').trim().replace(/\s+/g, '').replace(',', '.');
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function parseBoolFlag(str: string | undefined): boolean {
  const s = String(str || '').trim().toLowerCase();
  return s === '1' || s === 'tak' || s === 'yes' || s === 'true' || s === 'x' || s === 't' || s === 'y';
}

function parseGrainFlag(str: string | undefined): ItemGrainDirection {
  const s = String(str || '').trim().toLowerCase();
  if (/^(h|poz|poziom|horizontal|szer)/.test(s)) return 'horizontal';
  if (/^(v|pio|pion|vertical|wys)/.test(s)) return 'vertical';
  return 'any';
}

function parseEdgesCode(str: string | undefined): Edges {
  const s = String(str || '').trim().toUpperCase();
  if (!s || s === '-' || s === '0' || s === 'BRAK') {
    return { l: false, r: false, t: false, b: false };
  }
  if (s === 'ALL' || s === 'WSZ' || s === '4') {
    return { l: true, r: true, t: true, b: true };
  }
  return {
    l: s.includes('L'),
    r: s.includes('P') || s.includes('R'),
    t: s.includes('G') || s.includes('T'),
    b: s.includes('D') || s.includes('B'),
  };
}

export function formatEdgesCode(edges: Partial<Edges>): string {
  return [edges.l ? 'L' : '', edges.r ? 'P' : '', edges.t ? 'G' : '', edges.b ? 'D' : ''].join('') || '-';
}

export function parseCsvText(rawText: string): CsvImportRow[] {
  const lines = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (!lines.length) return [];

  const sample = lines[0];
  const delim = sample.includes('\t')
    ? '\t'
    : sample.split(';').length >= sample.split(',').length
      ? ';'
      : ',';

  const rows = lines.map((line) =>
    line.split(delim).map((cell) => cell.trim().replace(/^"(.*)"$/, '$1')),
  );

  const first = rows[0].map((c) => c.toLowerCase());
  const hasHeader = first.some((c) =>
    /dług|dlug|szer|wys|width|height|length|ilość|ilosc|qty|nazwa|name|oklein|edge|słoj|sloj|grain/.test(c),
  );

  const startIdx = hasHeader ? 1 : 0;
  const map = hasHeader
    ? { w: -1, h: -1, qty: -1, name: -1, edges: -1, grain: -1, l: -1, r: -1, t: -1, b: -1 }
    : { w: 0, h: 1, qty: 2, name: 3, edges: 4, grain: 5, l: -1, r: -1, t: -1, b: -1 };

  if (hasHeader) {
    first.forEach((col, i) => {
      if (map.w === -1 && /dług|dlug|length|width|^w$|^l$/.test(col)) map.w = i;
      else if (map.h === -1 && /szer|wys|height|^h$/.test(col)) map.h = i;
      else if (map.qty === -1 && /ilość|ilosc|qty|szt|count/.test(col)) map.qty = i;
      else if (map.name === -1 && /nazwa|name|opis|etykieta|element/.test(col)) map.name = i;
      else if (map.l === -1 && /^l$|lewa|left/.test(col)) map.l = i;
      else if (map.r === -1 && /^p$|^r$|prawa|right/.test(col)) map.r = i;
      else if (map.t === -1 && /^g$|^t$|góra|gora|top/.test(col)) map.t = i;
      else if (map.b === -1 && /^d$|^b$|dół|dol|bottom/.test(col)) map.b = i;
      else if (map.edges === -1 && /oklein|obrzeż|obrzez|edge/.test(col)) map.edges = i;
      else if (map.grain === -1 && /słoj|sloj|słój|grain|kierunek/.test(col)) map.grain = i;
    });
    if (map.w === -1) map.w = 0;
    if (map.h === -1) map.h = 1;
    if (map.qty === -1) map.qty = 2;
  }

  const parsed: CsvImportRow[] = [];
  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    const w = parseNumberPl(r[map.w]);
    const h = parseNumberPl(r[map.h]);
    const qty = Math.max(1, Math.round(parseNumberPl(map.qty >= 0 ? r[map.qty] : '1') || 1));
    if (w <= 0 || h <= 0) continue;

    const edges: Edges =
      map.l >= 0 || map.r >= 0 || map.t >= 0 || map.b >= 0
        ? {
            l: map.l >= 0 && parseBoolFlag(r[map.l]),
            r: map.r >= 0 && parseBoolFlag(r[map.r]),
            t: map.t >= 0 && parseBoolFlag(r[map.t]),
            b: map.b >= 0 && parseBoolFlag(r[map.b]),
          }
        : parseEdgesCode(map.edges >= 0 ? r[map.edges] : '');

    parsed.push({
      w,
      h,
      qty,
      name: map.name >= 0 ? String(r[map.name] || '').trim() : '',
      edges,
      grain: parseGrainFlag(map.grain >= 0 ? r[map.grain] : ''),
    });
  }
  return parsed;
}

export function exportCutlistCsv(
  bridge: CutlistEngineBridge,
  projectName: string,
  materialName: string,
): number {
  const groups = bridge.getItemGroups();
  if (!groups.length) return 0;

  const lines = [
    'Materiał;Nazwa;Długość netto (mm);Szerokość netto (mm);Długość cięcia (mm);Szerokość cięcia (mm);Ilość;Okleina;Grubość okleiny (mm);Usłojenie',
  ];

  groups.forEach((group, idx) => {
    const dims = bridge.getCutDims(group);
    const edgesCode = formatEdgesCode(dims.edges);
    const grainLabel = bridge.formatCutlistGrainLabel(String(group.grain || 'any'));
    const safeName = String(group.name || `Formatka ${idx + 1}`).replace(/;/g, ',');
    const safeMat = String(materialName || '').replace(/;/g, ',');
    lines.push(
      [safeMat, safeName, dims.finW, dims.finH, dims.cutW, dims.cutH, group.qty, edgesCode, dims.edgeThicknessMm, grainLabel].join(';'),
    );
  });

  downloadTextFile(
    `\uFEFF${lines.join('\r\n')}`,
    `${slugify(`${projectName}-${materialName}`)}.csv`,
    'text/csv;charset=utf-8',
  );
  return groups.length;
}
