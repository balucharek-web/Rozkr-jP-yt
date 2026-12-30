import { useState } from 'react';
import { EDGE_THICKNESS_OPTIONS, OPTIMIZATION_TARGET_OPTIONS } from '../../config/constants';
import type { OptimizationTarget, TrimPerEdge } from '../../types/cutlist';

export interface EngineExtrasProps {
  optimizationTarget: OptimizationTarget | string;
  edgeThicknessMm: number;
  trimPerEdge: TrimPerEdge;
  affectedEdgeGroupsCount: number;
  onChangeTarget: (target: OptimizationTarget | string) => void;
  onChangeEdgeThickness: (mm: number) => void;
  onChangeTrimPerEdge: (trim: TrimPerEdge) => void;
}

export function EngineExtras({
  optimizationTarget,
  edgeThicknessMm,
  trimPerEdge,
  affectedEdgeGroupsCount,
  onChangeTarget,
  onChangeEdgeThickness,
  onChangeTrimPerEdge,
}: EngineExtrasProps) {
  const [trimOpen, setTrimOpen] = useState(false);

  const updateEdge = (side: keyof TrimPerEdge, raw: string) => {
    const val = Math.max(0, Number(raw) || 0);
    onChangeTrimPerEdge({ ...trimPerEdge, [side]: val });
  };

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

        <div className="compact-inline-field pro-trim-toggle-wrap">
          <label className="pro-trim-spacer-label" aria-hidden="true">&nbsp;</label>
          <button
            type="button"
            className="btn btn-outline btn-sm pro-trim-toggle-btn"
            id="proTrimToggleBtn"
            onClick={() => setTrimOpen((prev) => !prev)}
          >
            Margines L/P/G/D
          </button>
        </div>
      </div>

      {trimOpen && (
        <div id="proTrimPerEdgePanel" className="pro-trim-panel">
          <div className="pro-trim-grid">
            <div>
              <label htmlFor="trimLeftInput">Lewa (mm)</label>
              <input
                type="number"
                id="trimLeftInput"
                min="0"
                step="0.5"
                placeholder="0"
                className="form-control compact-inline-input"
                value={trimPerEdge.l || ''}
                onChange={(e) => updateEdge('l', e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="trimRightInput">Prawa (mm)</label>
              <input
                type="number"
                id="trimRightInput"
                min="0"
                step="0.5"
                placeholder="0"
                className="form-control compact-inline-input"
                value={trimPerEdge.r || ''}
                onChange={(e) => updateEdge('r', e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="trimTopInput">Góra (mm)</label>
              <input
                type="number"
                id="trimTopInput"
                min="0"
                step="0.5"
                placeholder="0"
                className="form-control compact-inline-input"
                value={trimPerEdge.t || ''}
                onChange={(e) => updateEdge('t', e.target.value)}
              />
            </div>
            <div>
              <label htmlFor="trimBottomInput">Dół (mm)</label>
              <input
                type="number"
                id="trimBottomInput"
                min="0"
                step="0.5"
                placeholder="0"
                className="form-control compact-inline-input"
                value={trimPerEdge.b || ''}
                onChange={(e) => updateEdge('b', e.target.value)}
              />
            </div>
          </div>
          <small style={{ color: 'var(--muted)', display: 'block', marginTop: '4px' }}>
            Największa wartość synchronizuje się z głównym marginesem płyty podczas cięcia 2-etapowego.
          </small>
        </div>
      )}

      {edgeThicknessMm > 0 && (
        <div id="edgeCompNotice" className="pro-edge-notice">
          {`Kompensacja ${edgeThicknessMm.toFixed(1)} mm aktywna${
            affectedEdgeGroupsCount > 0
              ? ` — ${affectedEdgeGroupsCount} grup ma przeliczony wymiar cięcia (PDF, CSV, etykiety).`
              : ' — oznacz krawędzie do okleinowania.'
          }`}
        </div>
      )}
    </>
  );
}
