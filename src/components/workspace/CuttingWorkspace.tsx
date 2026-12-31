import { memo, useEffect, useRef } from 'react';
import { callEngineFn } from '../../engine/optimizerBridge';
import { attachSvgTouchBridge } from '../../engine/touchBridge';
import type { OptimizationTarget, SummaryStats, TrimPerEdge } from '../../types/cutlist';
import type { MaterialCosts } from '../../types/project';
import { CostCalculator } from './CostCalculator';
import { EngineExtras } from './EngineExtras';

export interface CuttingWorkspaceProps {
  optimizationTarget: OptimizationTarget | string;
  edgeThicknessMm: number;
  trimPerEdge: TrimPerEdge;
  affectedEdgeGroupsCount: number;
  summaryStats: SummaryStats;
  costs: MaterialCosts;
  onChangeTarget: (target: OptimizationTarget | string) => void;
  onChangeEdgeThickness: (mm: number) => void;
  onChangeTrimPerEdge: (trim: TrimPerEdge) => void;
  onChangeCosts: (patch: Partial<MaterialCosts>) => void;
  onOpenCsvImport: () => void;
  onExportCsv: () => void;
  onExportLabelsPdf: () => void;
}

/**
 * Engine-owned DOM fragments rendered once and never reconciled over by React,
 * so public/js/optimizer-engine.js can freely update innerHTML/attributes.
 */
const SheetDraftRowsStatic = memo(
  function SheetDraftRowsStatic() {
    return (
      <tbody id="sheetEntryRows">
        <tr className="draft-table-row" data-sheet-draft-id="sheet-draft-initial">
          <td>
            <div className="draft-cell">
              <input
                type="number"
                className="draft-cell-input"
                data-draft-field="w"
                min="100"
                defaultValue=""
                onInput={(e) =>
                  callEngineFn('updateSheetDraftField', 'sheet-draft-initial', 'w', e.currentTarget.value)
                }
                onBlur={() => callEngineFn('finalizeSheetDraftRow', 'sheet-draft-initial')}
                onKeyDown={(e) =>
                  callEngineFn('handleSheetDraftKeydown', e.nativeEvent, 'sheet-draft-initial')
                }
              />
            </div>
          </td>
          <td>
            <div className="draft-cell">
              <input
                type="number"
                className="draft-cell-input"
                data-draft-field="h"
                min="100"
                defaultValue=""
                onInput={(e) =>
                  callEngineFn('updateSheetDraftField', 'sheet-draft-initial', 'h', e.currentTarget.value)
                }
                onBlur={() => callEngineFn('finalizeSheetDraftRow', 'sheet-draft-initial')}
                onKeyDown={(e) =>
                  callEngineFn('handleSheetDraftKeydown', e.nativeEvent, 'sheet-draft-initial')
                }
              />
            </div>
          </td>
          <td>
            <div className="draft-cell">
              <input
                type="number"
                className="draft-cell-input"
                data-draft-field="qty"
                min="1"
                defaultValue="1"
                onInput={(e) =>
                  callEngineFn('updateSheetDraftField', 'sheet-draft-initial', 'qty', e.currentTarget.value)
                }
                onBlur={() => callEngineFn('finalizeSheetDraftRow', 'sheet-draft-initial')}
                onKeyDown={(e) =>
                  callEngineFn('handleSheetDraftKeydown', e.nativeEvent, 'sheet-draft-initial')
                }
              />
            </div>
          </td>
          <td className="draft-state-cell" />
        </tr>
      </tbody>
    );
  },
  () => true,
);

const ItemEntryRowsStatic = memo(
  function ItemEntryRowsStatic() {
    return <tbody id="itemEntryRows" />;
  },
  () => true,
);

const SummaryEngineReadoutsStatic = memo(
  function SummaryEngineReadoutsStatic() {
    return (
      <div className="summary-layout">
        <div>
          <div className="legend-row">
            <div className="legend-item">
              <div
                className="legend-color"
                style={{
                  background: 'repeating-linear-gradient(45deg,#000,#000 2px,#fff 2px,#fff 4px)',
                  border: '1px solid #000',
                }}
              />
              <div>Krawędź do okleinowania</div>
            </div>
            <div className="legend-item">
              <div style={{ width: '12px', height: '12px', background: '#7c3aed', borderRadius: '3px' }} />
              <div>90° — obrócona</div>
            </div>
            <div className="legend-item">
              <div
                style={{
                  width: '12px',
                  height: '12px',
                  background: 'rgba(251,191,36,0.4)',
                  border: '1px dashed #f59e0b',
                  borderRadius: '3px',
                }}
              />
              <div>Odpad (z wymiarami)</div>
            </div>
            <div className="legend-item">
              <div
                style={{
                  width: '16px',
                  height: '8px',
                  background: 'repeating-linear-gradient(90deg,#059669 0,#059669 3px,transparent 3px,transparent 6px)',
                }}
              />
              <div style={{ color: '#059669' }}>Kierunek usłojenia (paski)</div>
            </div>
          </div>
        </div>
        <div>
          <div className="summary-row">
            <span className="text-muted">Potrzebne płyty:</span>
            <span id="sheetsCount" className="font-semibold">
              0
            </span>
          </div>
          <div className="summary-row" id="utilizationRow" style={{ display: 'none' }}>
            <span className="text-muted">Wykorzystanie:</span>
            <span id="utilization" className="font-semibold">
              0%
            </span>
          </div>
          <div className="summary-row">
            <span className="text-muted">Liczba cięć:</span>
            <span id="cutsCount" className="font-semibold">
              0
            </span>
          </div>
          <div className="summary-row">
            <span className="text-muted">Odpady:</span>
            <span id="wasteCount" className="font-semibold">
              0 szt
            </span>
          </div>

          <div
            id="skippedInfo"
            style={{
              display: 'none',
              marginTop: '12px',
              padding: '8px',
              background: '#fef3c7',
              borderRadius: '6px',
              border: '1px solid #f59e0b',
            }}
          >
            <div style={{ fontWeight: 600, color: '#92400e', marginBottom: '4px' }}>
              ⚠️ Formatki które się nie zmieściły:
            </div>
            <div id="skippedList" style={{ fontSize: '12px', color: '#78350f' }} />
          </div>

          <div
            id="efficiencyInfo"
            style={{
              display: 'none',
              marginTop: '12px',
              padding: '8px',
              background: '#dcfce7',
              borderRadius: '6px',
              border: '1px solid #22c55e',
            }}
          >
            <div style={{ fontWeight: 600, color: '#166534', marginBottom: '4px' }}>
              ✅ Oszczędność materiału:
            </div>
            <div id="efficiencyList" style={{ fontSize: '12px', color: '#15803d' }} />
          </div>

          <div style={{ height: '1px', background: 'var(--border)', margin: '8px 0' }} />
          <div className="summary-row">
            <span className="text-muted">Okleina łącznie:</span>
            <span id="totalEdge" className="font-semibold">
              0 mm (0.00 m)
            </span>
          </div>
        </div>
      </div>
    );
  },
  () => true,
);

export function CuttingWorkspace({
  optimizationTarget,
  edgeThicknessMm,
  trimPerEdge,
  affectedEdgeGroupsCount,
  summaryStats,
  costs,
  onChangeTarget,
  onChangeEdgeThickness,
  onChangeTrimPerEdge,
  onChangeCosts,
  onOpenCsvImport,
  onExportCsv,
  onExportLabelsPdf,
}: CuttingWorkspaceProps) {
  const mainSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    return attachSvgTouchBridge(mainSvgRef.current);
  }, []);

  return (
    <main className="container">
      <div className="panel-left" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="card panel-sheet-management-card">
          <div className="card-header">
            <h3>Zarządzanie płytami</h3>
          </div>
          <div className="card-content">
            <div className="compact-inline-fields">
              <div className="compact-inline-field">
                <label htmlFor="kerf">Kerf</label>
                <input
                  type="number"
                  id="kerf"
                  defaultValue="3"
                  min="0"
                  step="0.1"
                  className="form-control compact-inline-input"
                />
              </div>
              <div className="compact-inline-field">
                <label htmlFor="sheetTrim">Margines płyty</label>
                <input
                  type="number"
                  id="sheetTrim"
                  defaultValue="0"
                  min="0"
                  step="0.1"
                  className="form-control compact-inline-input"
                />
              </div>
            </div>

            <EngineExtras
              optimizationTarget={optimizationTarget}
              edgeThicknessMm={edgeThicknessMm}
              trimPerEdge={trimPerEdge}
              affectedEdgeGroupsCount={affectedEdgeGroupsCount}
              onChangeTarget={onChangeTarget}
              onChangeEdgeThickness={onChangeEdgeThickness}
              onChangeTrimPerEdge={onChangeTrimPerEdge}
            />

            <div className="draft-table-wrap">
              <table className="draft-table">
                <colgroup>
                  <col style={{ width: '30%' }} />
                  <col style={{ width: '30%' }} />
                  <col style={{ width: '24%' }} />
                  <col style={{ width: '16%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Długość</th>
                    <th>Szerokość</th>
                    <th>Ilość</th>
                    <th />
                  </tr>
                </thead>
                <SheetDraftRowsStatic />
              </table>
            </div>

            <div style={{ marginTop: '16px' }}>
              <label>Usłojenie płyt</label>
              <div className="sheet-grain-inline">
                <div
                  id="sheetGrainSwitch"
                  className="switch"
                  onClick={() => callEngineFn('toggleSheetGrainUI')}
                >
                  <div className="knob" />
                </div>
                <div className="sheet-dims-status">
                  <span id="sheetDimsLabel">Wielu płyt</span>
                </div>
              </div>

              <div id="sheetGrainOptions" style={{ display: 'none', marginTop: '10px' }}>
                <label>Kierunek usłojenia płyt</label>
                <div className="grain-selector" id="sheetGrainSelector">
                  <button
                    type="button"
                    className="grain-btn active"
                    id="sheetGrainH"
                    onClick={() => callEngineFn('setSheetGrain', 'horizontal')}
                  >
                    → Poziome
                  </button>
                  <button
                    type="button"
                    className="grain-btn"
                    id="sheetGrainV"
                    onClick={() => callEngineFn('setSheetGrain', 'vertical')}
                  >
                    ↓ Pionowe
                  </button>
                </div>
                <small style={{ color: 'var(--muted)', display: 'block', marginTop: '6px' }}>
                  Poziome = słoje wzdłuż szerokości płyty, Pionowe = wzdłuż wysokości.
                </small>
              </div>

              <div id="grainInfoBox" className="grain-info" style={{ display: 'none' }}>
                <strong>Usłojenie płyt:</strong> <span id="grainDirectionText">→ Poziome</span>
                <br />
                <small>Formatki zostaną automatycznie obrócone aby dopasować kierunek słojów do płyty.</small>
              </div>
            </div>

            <div className="form-group" style={{ display: 'none' }}>
              <label>Lista płyt:</label>
              <div id="sheetsList" />
            </div>
          </div>
        </div>

        <div className="card panel-item-entry-card">
          <div
            className="card-header"
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
          >
            Dodaj formatkę
            <span
              id="itemEntryCount"
              style={{
                fontWeight: 500,
                fontSize: '12px',
                color: 'var(--muted)',
                background: '#f1f5f9',
                padding: '2px 8px',
                borderRadius: '999px',
                display: 'none',
              }}
            />
          </div>
          <div className="card-content">
            <div className="draft-table-wrap panel-item-entry-scroll">
              <table className="draft-table">
                <colgroup>
                  <col style={{ width: '27%' }} />
                  <col style={{ width: '27%' }} />
                  <col style={{ width: '22%' }} />
                  <col style={{ width: '24%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Długość</th>
                    <th>Szerokość</th>
                    <th>Ilość</th>
                    <th style={{ textAlign: 'center' }}>☰</th>
                  </tr>
                </thead>
                <ItemEntryRowsStatic />
              </table>
            </div>

            <div className="panel-left-actions">
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('loadSample')}>
                Przykład
              </button>
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('clearAll')}>
                Wyczyść
              </button>
              <button
                type="button"
                id="proCsvImportBtn"
                className="btn btn-outline"
                onClick={onOpenCsvImport}
              >
                Import CSV
              </button>
              <button
                type="button"
                id="proCsvExportBtn"
                className="btn btn-outline"
                onClick={onExportCsv}
              >
                Eksport CSV
              </button>
            </div>
          </div>
        </div>

        <div id="itemOptionsWrap" className="panel-item-options-wrap">
          <div id="itemOptionsHost" className="item-options-host" />
        </div>

        <div className="card" style={{ display: 'none' }}>
          <div className="card-header">
            Lista formatek (<span id="itemCount">0</span> szt. w <span id="groupCount">0</span> grupach)
          </div>
          <div className="card-content">
            <div id="itemList" className="list">
              <div className="empty-state" style={{ padding: '18px', color: 'var(--muted)' }}>
                Brak formatek. Dodaj formatki powyżej.
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="panel-right">
        <div className="card panel-preview-card">
          <div className="card-header preview-card-header">
            <div className="preview-card-header-top">
              <span>Podgląd rozkroju</span>
            </div>
            <div id="sheetTabsWrap" className="sheet-tabs-wrap" style={{ display: 'none' }}>
              <div className="thumbs" id="thumbsContainer" />
            </div>
          </div>
          <div className="card-content">
            <div className="canvas-container">
              <svg
                ref={mainSvgRef}
                id="mainSvg"
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: '6px',
                  border: '1px solid var(--border)',
                  background: '#fff',
                  display: 'block',
                  cursor: 'grab',
                }}
              />
              <div className="canvas-loading-overlay" id="canvasLoadingOverlay" aria-hidden="true">
                <div className="canvas-loading-card" role="status" aria-live="polite">
                  <div className="canvas-loading-spinner" />
                  <div className="canvas-loading-text">
                    <div className="canvas-loading-title">Trwa obliczanie rozkroju</div>
                    <div className="canvas-loading-subtitle" id="loadingSubtitle">
                      Przygotowuję najlepszy układ formatek na dostępnych płytach.
                    </div>
                  </div>
                </div>
              </div>
              <div className="canvas-hint" id="canvasHint" style={{ display: 'none' }}>
                Przeciągnij formatkę | Kliknij dwukrotnie aby obrócić (tylko bez usłojenia)
              </div>
            </div>

            <div className="preview-actions-grid">
              <button
                type="button"
                className="btn btn-primary"
                id="btnCalculate"
                onClick={() => callEngineFn('calculate')}
              >
                Oblicz rozkrój
              </button>
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('exportPDF')}>
                PDF
              </button>
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('exportPNG')}>
                PNG
              </button>
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('printSheet')}>
                Drukuj
              </button>
              <button
                type="button"
                id="proLabelsPdfBtn"
                className="btn btn-outline"
                title="Drukuj etykiety samoprzylepne A4 z polskimi znakami i kodem kreskowym"
                onClick={onExportLabelsPdf}
              >
                Etykiety PDF
              </button>
            </div>
          </div>
        </div>

        <div className="panel-right-sidebar">
          <div className="card panel-summary-card">
            <div className="card-header">Legenda i podsumowanie</div>
            <div className="card-content">
              <SummaryEngineReadoutsStatic />
              <CostCalculator stats={summaryStats} costs={costs} onChangeCosts={onChangeCosts} />
            </div>
          </div>

          <div id="cutListWrap" className="panel-cut-sidebar card" style={{ display: 'none' }}>
            <div
              className="card-header"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}
            >
              <span>Lista cięć</span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  id="btnDisableCutPlan"
                  onClick={() => callEngineFn('toggleDisableCutPlan')}
                  style={{ display: 'none', borderRadius: '999px', padding: '4px 10px', fontSize: '11px' }}
                >
                  Wyłącz plan
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  id="btnAcceptManualCutPlan"
                  onClick={() => callEngineFn('acceptManualCutPlanEdit')}
                  style={{ display: 'none', borderRadius: '999px', padding: '4px 10px', fontSize: '11px' }}
                >
                  Akceptuj plan
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  id="btnManualCutPlan"
                  onClick={() => callEngineFn('startManualCutPlanEdit')}
                  style={{ borderRadius: '999px', padding: '4px 10px', fontSize: '11px' }}
                >
                  Zmień plan
                </button>
              </div>
            </div>
            <div className="card-content">
              <div id="cutList" className="cut-list-scroll" />
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
