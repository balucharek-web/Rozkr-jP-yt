import type { MaterialCosts } from '../types/project';
import type { CutlistSnapshot, OptimizationTarget } from '../types/cutlist';

export const LS_PROJECTS_KEY = 'krp_pro_projects_v1';
export const LS_CURRENT_PROJECT_ID = 'krp_pro_current_project_id_v1';

export const OPTIMIZATION_TARGET_OPTIONS: ReadonlyArray<{ value: OptimizationTarget; label: string }> = [
  { value: 'production', label: 'Produkcja (cięcie)' },
  { value: 'waste', label: 'Min. odpad' },
  { value: 'sheets', label: 'Min. płyt' },
  { value: 'remnants', label: 'Resztki użytkowe' },
];

export const EDGE_THICKNESS_OPTIONS: ReadonlyArray<{ value: number; label: string }> = [
  { value: 0, label: '0 mm (netto)' },
  { value: 0.4, label: '0,4 mm' },
  { value: 0.8, label: '0,8 mm' },
  { value: 1, label: '1,0 mm' },
  { value: 2, label: '2,0 mm' },
];

export const CSV_SAMPLE_TEXT =
  'Długość;Szerokość;Ilość;Nazwa;Okleina;Usłojenie\n' +
  '720;560;4;Bok szafki;L;pion\n' +
  '564;560;2;Wieniec;P;poz\n' +
  '716;396;2;Front;LPGB;pion\n' +
  '520;380;4;Półka;P;poz';

export function createDefaultCosts(): MaterialCosts {
  return {
    sheetPriceMode: 'sheet',
    sheetPrice: 0,
    cutPriceMode: 'cut_m',
    cutPrice: 0,
    edgePricePerM: 0,
    marginPct: 0,
  };
}

export function createEmptyCutlistState(): CutlistSnapshot {
  return {
    kerf: 3,
    sheetTrim: 0,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    optimizationMode: 'auto',
    optimizationTarget: 'production',
    availableSheets: [],
    itemGroups: [],
    items: [],
    sheets: [],
    skipped: 0,
    edgeThicknessMm: 0,
    trimPerEdge: { l: 0, r: 0, t: 0, b: 0 },
  };
}

export function generateId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function slugify(input: string): string {
  return (
    String(input || 'projekt')
      .toLowerCase()
      .replace(/[ą]/g, 'a')
      .replace(/[ć]/g, 'c')
      .replace(/[ę]/g, 'e')
      .replace(/[ł]/g, 'l')
      .replace(/[ń]/g, 'n')
      .replace(/[ó]/g, 'o')
      .replace(/[ś]/g, 's')
      .replace(/[źż]/g, 'z')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'projekt'
  );
}

export function downloadTextFile(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
