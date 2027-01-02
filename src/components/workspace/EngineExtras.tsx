import { useEffect, useState } from 'react';
import { EDGE_THICKNESS_OPTIONS, OPTIMIZATION_TARGET_OPTIONS } from '../../config/constants';
import { getEngineBridge } from '../../engine/optimizerBridge';
import type { OptimizationTarget } from '../../types/cutlist';

const LS_REMNANT_THRESHOLDS_KEY = 'krp_pro_remnant_thresholds_v1';

interface RemnantThresholdSettings {
  minRemnantW: number;
  minRemnantH: number;
}

const DEFAULT_THRESHOLDS: RemnantThresholdSettings = {
  minRemnantW: 80,
  minRemnantH: 300,
};

function loadSavedThresholds(): RemnantThresholdSettings {
  try {
    const raw = window.localStorage.getItem(LS_REMNANT_THRESHOLDS_KEY);
    if (!raw) return DEFAULT_THRESHOLDS;
    const parsed = JSON.parse(raw) as Partial<RemnantThresholdSettings>;
    return {
      minRemnantW:
        Number.isFinite(Number(parsed.minRemnantW)) && Number(parsed.minRemnantW) > 0
          ? Number(parsed.minRemnantW)
          : DEFAULT_THRESHOLDS.minRemnantW,
      minRemnantH:
        Number.isFinite(Number(parsed.minRemnantH)) && Number(parsed.minRemnantH) > 0
          ? Number(parsed.minRemnantH)
          : DEFAULT_THRESHOLDS.minRemnantH,
    };
  } catch {
    return DEFAULT_THRESHOLDS;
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
  const [thresholds, setThresholds] = useState<RemnantThresholdSettings>(() => loadSavedThresholds());

  // Sync minimum reusable remnant threshold into window + engine bridge
  useEffect(() => {
    try {
      window.localStorage.setItem(LS_REMNANT_THRESHOLDS_KEY, JSON.stringify(thresholds));
    } catch {
      // Ignore storage quota errors
    }

    const payload = {
      usableWasteMinW: Math.max(10, Number(thresholds.minRemnantW) || 80),
      usableWasteMinH: Math.max(10, Number(thresholds.minRemnantH) || 300),
      autoWorkshopThresholds: true,
    };

    window.__usableWasteMinW = payload.usableWasteMinW;
    window.__usableWasteMinH = payload.usableWasteMinH;
    window.__autoWorkshopThresholds = true;

    const syncToBridge = () => {
      const bridge = getEngineBridge();
      if (!bridge) return;
      bridge.setWorkshopThresholds?.(payload);
    };
    syncToBridge();
    const timer = window.setTimeout(syncToBridge, 350);
    return () => window.clearTimeout(timer);
  }, [thresholds]);

  const hasCustomThresholds =
    thresholds.minRemnantW !== DEFAULT_THRESHOLDS.minRemnantW ||
    thresholds.minRemnantH !== DEFAULT_THRESHOLDS.minRemnantH;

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
          <span>
            {hasCustomThresholds
              ? `Próg resztki: ${thresholds.minRemnantW}×${thresholds.minRemnantH} mm`
              : 'Próg resztek użytkowych'}
          </span>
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
                  value={thresholds.minRemnantW}
                  onChange={(e) =>
                    setThresholds((prev) => ({
                      ...prev,
                      minRemnantW: Math.max(10, Number(e.target.value) || 80),
                    }))
                  }
                />
              </label>
              <label>
                Min. resztka wys. (mm)
                <input
                  type="number"
                  min="10"
                  step="10"
                  value={thresholds.minRemnantH}
                  onChange={(e) =>
                    setThresholds((prev) => ({
                      ...prev,
                      minRemnantH: Math.max(10, Number(e.target.value) || 300),
                    }))
                  }
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
