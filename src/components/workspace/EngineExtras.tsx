import { EDGE_THICKNESS_OPTIONS, OPTIMIZATION_TARGET_OPTIONS } from '../../config/constants';
import type { OptimizationTarget } from '../../types/cutlist';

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
    </>
  );
}
