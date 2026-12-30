import { useState } from 'react';
import { calculateOrderCosts, formatPln } from '../../services/costCalculator';
import type { SummaryStats } from '../../types/cutlist';
import type { CutPriceMode, MaterialCosts, SheetPriceMode } from '../../types/project';

export interface CostCalculatorProps {
  stats: SummaryStats;
  costs: MaterialCosts;
  onChangeCosts: (patch: Partial<MaterialCosts>) => void;
}

function parseNonNegative(raw: string): number {
  const num = Number(String(raw).replace(',', '.'));
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

export function CostCalculator({ stats, costs, onChangeCosts }: CostCalculatorProps) {
  const [expanded, setExpanded] = useState(false);
  const breakdown = calculateOrderCosts(stats, costs);

  return (
    <div id="proCostSection" className="pro-cost-section">
      <button
        type="button"
        className="pro-cost-toggle"
        id="proCostToggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
      >
        <span>Kalkulator kosztów zlecenia</span>
        <span id="proCostTotalValue">{formatPln(breakdown.total)}</span>
      </button>

      {expanded && (
        <div className="pro-cost-body" id="proCostBody">
          <div className="pro-cost-grid">
            <label>
              Płyta (zł)
              <select
                id="costSheetMode"
                value={costs.sheetPriceMode}
                onChange={(e) => onChangeCosts({ sheetPriceMode: e.target.value as SheetPriceMode })}
              >
                <option value="sheet">/ szt.</option>
                <option value="m2">/ m²</option>
              </select>
              <input
                type="number"
                id="costSheetPrice"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={costs.sheetPrice || ''}
                onChange={(e) => onChangeCosts({ sheetPrice: parseNonNegative(e.target.value) })}
              />
            </label>

            <label>
              Cięcie (zł)
              <select
                id="costCutMode"
                value={costs.cutPriceMode}
                onChange={(e) => onChangeCosts({ cutPriceMode: e.target.value as CutPriceMode })}
              >
                <option value="cut_m">/ mb</option>
                <option value="sheet">/ płyta</option>
              </select>
              <input
                type="number"
                id="costCutPrice"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={costs.cutPrice || ''}
                onChange={(e) => onChangeCosts({ cutPrice: parseNonNegative(e.target.value) })}
              />
            </label>

            <label>
              Okleina (zł/mb)
              <input
                type="number"
                id="costEdgePrice"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={costs.edgePricePerM || ''}
                onChange={(e) => onChangeCosts({ edgePricePerM: parseNonNegative(e.target.value) })}
              />
            </label>

            <label>
              Narzut / marża (%)
              <input
                type="number"
                id="costMarginPct"
                min="0"
                step="1"
                placeholder="0"
                value={costs.marginPct || ''}
                onChange={(e) => onChangeCosts({ marginPct: parseNonNegative(e.target.value) })}
              />
            </label>
          </div>

          <div id="proCostBreakdown" className="pro-cost-breakdown">
            <div className="pro-cost-line">
              <span>
                Płyty (
                {costs.sheetPriceMode === 'm2'
                  ? `${stats.sheetAreaM2.toFixed(2)} m²`
                  : `${stats.sheetsCount} szt.`}
                ):
              </span>
              <b>{formatPln(breakdown.materialCost)}</b>
            </div>
            <div className="pro-cost-line">
              <span>
                Cięcie (
                {costs.cutPriceMode === 'sheet'
                  ? `${stats.sheetsCount} szt.`
                  : `${stats.cutLengthM.toFixed(1)} mb`}
                ):
              </span>
              <b>{formatPln(breakdown.cutCost)}</b>
            </div>
            <div className="pro-cost-line">
              <span>Okleinowanie ({stats.edgeM.toFixed(2)} mb):</span>
              <b>{formatPln(breakdown.edgeCost)}</b>
            </div>
            {costs.marginPct > 0 && (
              <div className="pro-cost-line">
                <span>Narzut / marża ({costs.marginPct}%):</span>
                <b>{formatPln(breakdown.marginAmount)}</b>
              </div>
            )}
            <div className="pro-cost-line pro-cost-line-total">
              <span>Razem (szacunek):</span>
              <b>{formatPln(breakdown.total)}</b>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
