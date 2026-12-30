import type { CutlistSnapshot } from './cutlist';

export type SheetPriceMode = 'sheet' | 'm2';
export type CutPriceMode = 'cut_m' | 'sheet';

export interface MaterialCosts {
  sheetPriceMode: SheetPriceMode;
  sheetPrice: number;
  cutPriceMode: CutPriceMode;
  cutPrice: number;
  edgePricePerM: number;
  marginPct: number;
}

export interface CostBreakdown {
  materialCost: number;
  cutCost: number;
  edgeCost: number;
  subtotal: number;
  marginAmount: number;
  total: number;
}

export interface Material {
  id: string;
  name: string;
  thicknessMm: number;
  costs: MaterialCosts;
  state: CutlistSnapshot;
}

export interface Project {
  id: string;
  name: string;
  activeMaterialId: string;
  materials: Material[];
  createdAt?: string;
  updatedAt: string;
  source?: 'local' | 'cloud';
}
