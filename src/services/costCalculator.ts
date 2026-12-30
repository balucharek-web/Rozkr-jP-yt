import type { SummaryStats } from '../types/cutlist';
import type { CostBreakdown, MaterialCosts } from '../types/project';

export function formatPln(value: number): string {
  return `${(Number(value) || 0).toLocaleString('pl-PL', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} zł`;
}

export function calculateOrderCosts(stats: SummaryStats, costs: MaterialCosts): CostBreakdown {
  const materialCost =
    costs.sheetPriceMode === 'm2'
      ? stats.sheetAreaM2 * costs.sheetPrice
      : stats.sheetsCount * costs.sheetPrice;

  const cutCost =
    costs.cutPriceMode === 'sheet'
      ? stats.sheetsCount * costs.cutPrice
      : stats.cutLengthM * costs.cutPrice;

  const edgeCost = stats.edgeM * costs.edgePricePerM;
  const subtotal = materialCost + cutCost + edgeCost;
  const total = subtotal * (1 + Math.max(0, costs.marginPct) / 100);

  return {
    materialCost,
    cutCost,
    edgeCost,
    subtotal,
    marginAmount: Math.max(0, total - subtotal),
    total,
  };
}
