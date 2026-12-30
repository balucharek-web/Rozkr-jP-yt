import type { Material } from '../../types/project';

export interface MaterialBarProps {
  materials: Material[];
  activeMaterialId: string;
  activeMaterialItemCount: number;
  onSelectMaterial: (materialId: string) => void;
  onAddMaterial: () => void;
  onEditMaterial: () => void;
}

export function MaterialBar({
  materials,
  activeMaterialId,
  activeMaterialItemCount,
  onSelectMaterial,
  onAddMaterial,
  onEditMaterial,
}: MaterialBarProps) {
  return (
    <div id="proMaterialBar" className="pro-material-bar">
      <div className="pro-material-label">Materiał:</div>
      <div className="pro-material-tabs" id="proMaterialTabs">
        {materials.map((mat) => {
          const isActive = mat.id === activeMaterialId;
          const count = isActive
            ? activeMaterialItemCount
            : (mat.state?.itemGroups || []).reduce(
                (sum, group) => sum + Math.max(1, Number(group.qty) || 1),
                0,
              );

          return (
            <button
              key={mat.id}
              type="button"
              className={`pro-mat-tab${isActive ? ' active' : ''}`}
              title={mat.name}
              onClick={() => onSelectMaterial(mat.id)}
            >
              <span>{mat.name}</span>
              {count > 0 && <span className="pro-mat-count">{count}</span>}
            </button>
          );
        })}

        <button
          type="button"
          className="pro-mat-tab pro-mat-add"
          id="proAddMaterialBtn"
          title="Dodaj kolejny materiał / grubość"
          onClick={onAddMaterial}
        >
          + Materiał
        </button>

        {materials.length > 1 && (
          <button
            type="button"
            className="pro-mat-tab pro-mat-edit"
            id="proManageMaterialBtn"
            title="Zmień nazwę lub usuń aktywny materiał"
            onClick={onEditMaterial}
          >
            ✎
          </button>
        )}
      </div>
    </div>
  );
}
