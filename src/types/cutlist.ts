export type GrainDirection = 'horizontal' | 'vertical';
export type ItemGrainDirection = 'any' | GrainDirection;
export type OptimizationMode = 'auto' | 'fast' | 'standard' | 'deep';
export type OptimizationTarget = 'production' | 'waste' | 'sheets' | 'remnants';

export interface Edges {
  l: boolean;
  r: boolean;
  t: boolean;
  b: boolean;
}

export interface TrimPerEdge {
  l: number;
  r: number;
  t: number;
  b: number;
}

export interface ItemGroup {
  id?: string;
  w: number;
  h: number;
  qty: number;
  edges: Partial<Edges> & {
    left?: boolean;
    right?: boolean;
    top?: boolean;
    bottom?: boolean;
  };
  grain?: ItemGrainDirection | string;
  name?: string;
  colorIndex?: number;
}

export interface AvailableSheet {
  id?: string;
  w: number;
  h: number;
  name?: string;
  type?: string;
  qty?: number;
  grainEnabled?: boolean;
  grainDir?: GrainDirection;
}

export interface CutlistSnapshot {
  kerf: number;
  sheetTrim: number;
  sheetGrainEnabled: boolean;
  sheetGrainDirection: GrainDirection;
  optimizationMode: OptimizationMode | string;
  optimizationTarget: OptimizationTarget | string;
  availableSheets: AvailableSheet[];
  itemGroups: ItemGroup[];
  items: Record<string, unknown>[];
  sheets: Record<string, unknown>[];
  skipped: number;
  edgeThicknessMm: number;
  trimPerEdge: TrimPerEdge;
}

export interface SummaryStats {
  sheetsCount: number;
  sheetAreaM2: number;
  usedAreaM2: number;
  wasteAreaM2: number;
  utilizationPct: number;
  cutsCount: number;
  cutLengthM: number;
  edgeMm: number;
  edgeM: number;
  totalQty: number;
  skipped: number;
}

export interface CutDims {
  finW: number;
  finH: number;
  cutW: number;
  cutH: number;
  edges: Edges;
  edgeThicknessMm: number;
}

export interface CsvImportRow {
  w: number;
  h: number;
  qty: number;
  name: string;
  edges: Edges;
  grain: ItemGrainDirection;
}

export interface CutlistEngineBridge {
  getStateSnapshot: () => CutlistSnapshot;
  applyStateSnapshot: (snap: CutlistSnapshot) => void;
  setOptimizationTarget: (target: OptimizationTarget | string) => string;
  addImportedItems: (rows: CsvImportRow[], replaceExisting: boolean) => number;
  setAvailableSheetsList: (sheetRows: AvailableSheet[]) => void;
  ensurePdfUnicodeFont: (pdf: JsPdfInstance) => Promise<boolean>;
  getJsPdfConstructor: () => JsPdfConstructor;
  getSummaryStats: () => SummaryStats;
  getCutDims: (groupOrRect: Partial<ItemGroup>) => CutDims;
  getSheets: () => Record<string, unknown>[];
  getItemGroups: () => ItemGroup[];
  getAvailableSheets: () => AvailableSheet[];
  formatCutlistEdges: (edges: Partial<Edges>) => string;
  formatCutlistGrainLabel: (grain: string) => string;
  clearAll: () => void;
  calculate: (options?: Record<string, unknown>) => Promise<unknown> | unknown;
  setWorkshopThresholds?: (thresholds: { usableWasteMinW?: number; usableWasteMinH?: number; autoWorkshopThresholds?: boolean }) => void;
  setSolverCosts?: (costs: { sheetPriceMode?: 'sheet' | 'm2'; sheetPrice?: number; cutPriceMode?: 'cut_m' | 'sheet'; cutPrice?: number; remnantValuePct?: number; sawHourlyRate?: number; currency?: string } | null) => void;
}

export interface JsPdfInstance {
  __hasUnicodeFont?: boolean;
  addPage: () => void;
  setDrawColor: (r: number, g: number, b: number) => void;
  setFillColor: (r: number, g: number, b: number) => void;
  setTextColor: (r: number, g: number, b: number) => void;
  setLineWidth: (w: number) => void;
  setFont: (name: string, style?: string) => void;
  setFontSize: (size: number) => void;
  roundedRect: (x: number, y: number, w: number, h: number, rx: number, ry: number, style?: string) => void;
  rect: (x: number, y: number, w: number, h: number, style?: string) => void;
  line: (x1: number, y1: number, x2: number, y2: number) => void;
  text: (text: string, x: number, y: number, options?: { align?: 'left' | 'center' | 'right' }) => void;
  save: (filename: string) => void;
}

export type JsPdfConstructor = new (options: {
  orientation: 'portrait' | 'landscape';
  unit: 'mm' | 'pt' | 'px';
  format: string;
  compress?: boolean;
}) => JsPdfInstance;
