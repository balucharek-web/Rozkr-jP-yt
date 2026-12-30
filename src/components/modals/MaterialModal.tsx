import { useEffect, useRef, useState } from 'react';
import type { Material } from '../../types/project';

export interface MaterialModalProps {
  mode: 'add' | 'edit' | null;
  activeMaterial: Material | null;
  canDelete: boolean;
  onClose: () => void;
  onSave: (name: string, thicknessMm: number) => void;
  onDelete: () => void;
  onError: (msg: string) => void;
}

export function MaterialModal({
  mode,
  activeMaterial,
  canDelete,
  onClose,
  onSave,
  onDelete,
  onError,
}: MaterialModalProps) {
  const [name, setName] = useState('');
  const [thickness, setThickness] = useState('18');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!mode) return;
    if (mode === 'edit' && activeMaterial) {
      setName(activeMaterial.name);
      setThickness(String(activeMaterial.thicknessMm || 18));
    } else {
      setName('');
      setThickness('18');
    }
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mode, activeMaterial, onClose]);

  if (!mode) return null;

  const handleSave = () => {
    const trimmed = name.trim();
    if (!trimmed) {
      onError('Podaj nazwę materiału.');
      return;
    }
    const thickNum = Math.max(1, Number(thickness) || 18);
    onSave(trimmed, thickNum);
    onClose();
  };

  return (
    <div
      className="billing-modal-overlay"
      id="proMaterialModal"
      style={{ display: 'flex' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="billing-modal-box" role="dialog" aria-modal="true">
        <button type="button" className="billing-modal-close" onClick={onClose} aria-label="Zamknij">
          &times;
        </button>
        <h2 id="proMaterialModalTitle">{mode === 'edit' ? 'Edytuj materiał' : 'Dodaj materiał'}</h2>
        <div className="billing-auth-form">
          <input
            ref={inputRef}
            type="text"
            className="billing-input"
            placeholder="Np. HDF 3 mm biały lub Dąb artisan 18 mm"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') handleSave();
            }}
          />
          <input
            type="number"
            className="billing-input"
            min="1"
            step="0.5"
            placeholder="Grubość (mm)"
            value={thickness}
            onChange={(e) => setThickness(e.target.value)}
          />
          <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '8px' }}>
            {mode === 'edit' && canDelete && (
              <button
                type="button"
                className="btn btn-outline"
                style={{ marginRight: 'auto', color: '#dc2626', borderColor: '#fecaca' }}
                onClick={() => {
                  onDelete();
                  onClose();
                }}
              >
                Usuń materiał
              </button>
            )}
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Anuluj
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              Zapisz
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
