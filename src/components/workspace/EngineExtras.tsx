import { useEffect, useState } from 'react';
import { EDGE_THICKNESS_OPTIONS, OPTIMIZATION_TARGET_OPTIONS } from '../../config/constants';
import { getEngineBridge } from '../../engine/optimizerBridge';
import type { OptimizationTarget } from '../../types/cutlist';

const LS_WORKSHOP_COSTS_KEY = 'krp_pro_workshop_costs_v1';

interface WorkshopCostSettings {
  minRemnantW: number;
  minRemnantH: number;
  sheetPriceMode: 'sheet' | 'm2';
  sheetPrice: number;
  remnantValuePct: number;
  cutPrice: number;
  sawHourlyRate: number;
}

const DEFAULT_SETTINGS: WorkshopCostSettings = {
  minRemnantW: 80,
  minRemnantH: 300,
  sheetPriceMode: 'sheet',
  sheetPrice: 0,
  remnantValuePct: 0,
  cutPrice: 0,
  sawHourlyRate: 0,
};

function loadSavedSettings(): WorkshopCostSettings {
  try {
    const raw = window.localStorage.getItem(LS_WORKSHOP_COSTS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<WorkshopCostSettings>;
    return {
      minRemnantW: Number.isFinite(Number(parsed.minRemnantW)) && Number(parsed.minRemnantW) > 0 ? Number(parsed.minRemnantW) : DEFAULT_SETTINGS.minRemnantW,
      minRemnantH: Number.isFinite(Number(parsed.minRemnantH)) && Number(parsed.minRemnantH) > 0 ? Number(parsed.minRemnantH) : DEFAULT_SETTINGS.minRemnantH,
      sheetPriceMode: parsed.sheetPriceMode === 'm2' ? 'm2' : 'sheet',
      sheetPrice: Number.isFinite(Number(parsed.sheetPrice)) && Number(parsed.sheetPrice) >= 0 ? Number(parsed.sheetPrice) : 0,
      remnantValuePct: Number.isFinite(Number(parsed.remnantValuePct)) ? Math.max(0, Math.min(100, Number(parsed.remnantValuePct))) : 0,
      cutPrice: Number.isFinite(Number(parsed.cutPrice)) && Number(parsed.cutPrice) >= 0 ? Number(parsed.cutPrice) : 0,
      sawHourlyRate: Number.isFinite(Number(parsed.sawHourlyRate)) && Number(parsed.sawHourlyRate) >= 0 ? Number(parsed.sawHourlyRate) : 0,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface EngineExtrasProps {
  optimizationTarget: OptimizationTarget | string;
  edgeThicknessMm: number;
  affectedEdgeGroupsCount: number;
  onChangeTarget: (target: OptimizationTarget | string) => void;
  onChangeEdgeThickness: (mm: number) => void;
}

export function EngineExtras({
  optimizationTarget,
  edgeThicknessMm,
  affectedEdgeGroupsCount,
  onChangeTarget,
  onChangeEdgeThickness,
}: EngineExtrasProps) {
  const [panelOpen, setPanelOpen] = useState(false);
  const [settings, setSettings] = useState<WorkshopCostSettings>(() => loadSavedSettings());

  // Sync remnant threshold and optional economic costs into window + engine bridge
  useEffect(() => {
    try {
      window.localStorage.setItem(LS_WORKSHOP_COSTS_KEY, JSON.stringify(settings));
    } catch {
      // Ignore storage quota errors
    }

    const thresholds = {
      usableWasteMinW: Math.max(10, Number(settings.minRemnantW) || 80),
      usableWasteMinH: Math.max(10, Number(settings.minRemnantH) || 300),
      autoWorkshopThresholds: true,
    };

    const hasCosts =
      settings.sheetPrice > 0 ||
      settings.cutPrice > 0 ||
      settings.remnantValuePct > 0 ||
      settings.sawHourlyRate > 0;

    const costsPayload = hasCosts
      ? {
          sheetPriceMode: settings.sheetPriceMode,
          sheetPrice: Math.max(0, Number(settings.sheetPrice) || 0),
          cutPriceMode: 'cut_m' as const,
          cutPrice: Math.max(0, Number(settings.cutPrice) || 0),
          remnantValuePct: Math.max(0, Math.min(100, Number(settings.remnantValuePct) || 0)),
          sawHourlyRate: Math.max(0, Number(settings.sawHourlyRate) || 0),
          currency: 'PLN',
        }
      : null;

    window.__usableWasteMinW = thresholds.usableWasteMinW;
    window.__usableWasteMinH = thresholds.usableWasteMinH;
    window.__autoWorkshopThresholds = true;
    window.__solverCosts = costsPayload;

    const syncToBridge = () => {
      const bridge = getEngineBridge();
      if (!bridge) return;
      bridge.setWorkshopThresholds?.(thresholds);
      bridge.setSolverCosts?.(costsPayload);
    };
    syncToBridge();
    const timer = window.setTimeout(syncToBridge, 350);
    return () => window.clearTimeout(timer);
  }, [settings]);

  const updateField = <K extends keyof WorkshopCostSettings>(key: K, value: WorkshopCostSettings[K]) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  };

  const hasCustomActive =
    settings.sheetPrice > 0 ||
    settings.cutPrice > 0 ||
    settings.sawHourlyRate > 0 ||
    settings.minRemnantW !== DEFAULT_SETTINGS.minRemnantW ||
    settings.minRemnantH !== DEFAULT_SETTINGS.minRemnantH;

  return (
    <>
      <div className="pro-inline-options">
        <div className="compact-inline-field">
          <label htmlFor="optimizationTargetSelect">Cel optymalizacji</label>
          <select
            id="optimizationTargetSelect"
            className="form-control compact-inline-input"
            value={optimizationTarget}
            onChange={(e) => onChangeTarget(e.target.value)}
          >
            {OPTIMIZATION_TARGET_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="compact-inline-field">
          <label htmlFor="edgeThicknessSelect">Grubość okleiny</label>
          <select
            id="edgeThicknessSelect"
            className="form-control compact-inline-input"
            value={String(edgeThicknessMm)}
            onChange={(e) => onChangeEdgeThickness(Number(e.target.value) || 0)}
          >
            {EDGE_THICKNESS_OPTIONS.map((opt) => (
              <option key={opt.value} value={String(opt.value)}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {edgeThicknessMm > 0 && (
        <div id="edgeCompNotice" className="pro-edge-notice">
          {`Kompensacja ${edgeThicknessMm.toFixed(1)} mm aktywna${
            affectedEdgeGroupsCount > 0
              ? ` — ${affectedEdgeGroupsCount} grup ma przeliczony wymiar cięcia (PDF, etykiety).`
              : ' — oznacz krawędzie do okleinowania.'
          }`}
        </div>
      )}

      <div className="pro-cost-section">
        <button
          type="button"
          className="pro-cost-toggle"
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((prev) => !prev)}
        >
          <span>{hasCustomActive ? 'Resztki i koszty (aktywne)' : 'Próg resztek i koszty cięcia'}</span>
          <span aria-hidden="true">{panelOpen ? '−' : '+'}</span>
        </button>

        {panelOpen && (
          <div className="pro-cost-body">
            <div className="pro-cost-grid">
              <label>
                Min. resztka szer. (mm)
                <input
                  type="number"
                  min="10"
                  step="10"
                  value={settings.minRemnantW}
                  onChange={(e) => updateField('minRemnantW', Math.max(10, Number(e.target.value) || 80))}
                />
              </label>
              <label>
                Min. resztka wys. (mm)
                <input
                  type="number"
                  min="10"
                  step="10"
                  value={settings.minRemnantH}
                  onChange={(e) => updateField('minRemnantH', Math.max(10, Number(e.target.value) || 300))}
                />
              </label>
              <label>
                Rozliczenie płyty
                <select
                  value={settings.sheetPriceMode}
                  onChange={(e) => updateField('sheetPriceMode', e.target.value === 'm2' ? 'm2' : 'sheet')}
                >
                  <option value="sheet">Za płytę (PLN)</option>
                  <option value="m2">Za m² (PLN)</option>
                </select>
              </label>
              <label>
                Cena płyty (PLN)
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={settings.sheetPrice}
                  onChange={(e) => updateField('sheetPrice', Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label>
                Wartość resztki (% ceny)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="5"
                  value={settings.remnantValuePct}
                  onChange={(e) => updateField('remnantValuePct', Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                />
              </label>
              <label>
                Stawka piły (PLN/godz.)
                <input
                  type="number"
                  min="0"
                  step="5"
                  value={settings.sawHourlyRate}
                  onChange={(e) => updateField('sawHourlyRate', Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
              <label>
                Cena cięcia (PLN/mb)
                <input
                  type="number"
                  min="0"
                  step="0.5"
                  value={settings.cutPrice}
                  onChange={(e) => updateField('cutPrice', Math.max(0, Number(e.target.value) || 0))}
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
