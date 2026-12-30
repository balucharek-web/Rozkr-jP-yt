import { useEffect, useState, type ChangeEvent } from 'react';
import { countProjectItems } from '../../services/projectStorage';
import type { Project } from '../../types/project';

export interface ProjectsModalProps {
  open: boolean;
  currentProject: Project;
  projectsList: Project[];
  onClose: () => void;
  onSave: (name: string) => void;
  onCreateNew: () => Project;
  onOpen: (projectId: string) => Project | null;
  onDuplicate: (projectId: string) => void;
  onDelete: (projectId: string) => void;
  onExportJson: () => void;
  onImportJson: (rawJson: string) => Project;
  onError: (msg: string) => void;
}

export function ProjectsModal({
  open,
  currentProject,
  projectsList,
  onClose,
  onSave,
  onCreateNew,
  onOpen,
  onDuplicate,
  onDelete,
  onExportJson,
  onImportJson,
  onError,
}: ProjectsModalProps) {
  const [nameInput, setNameInput] = useState(currentProject.name);

  useEffect(() => {
    if (open) {
      setNameInput(currentProject.name);
    }
  }, [open, currentProject.name, currentProject.id]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const sorted = [...projectsList].sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
  );

  const handleImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const imported = onImportJson(String(reader.result || ''));
        setNameInput(imported.name);
      } catch (err) {
        onError(`Nie udało się wczytać pliku JSON: ${(err as Error)?.message || err}`);
      }
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  return (
    <div
      className="billing-modal-overlay"
      id="proProjectsModal"
      style={{ display: 'flex' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="billing-modal-box billing-modal-box-wide" role="dialog" aria-modal="true">
        <button type="button" className="billing-modal-close" onClick={onClose} aria-label="Zamknij">
          &times;
        </button>
        <h2>Projekty</h2>
        <p className="billing-modal-hint">
          Projekty zapisują się lokalnie w przeglądarce, a po zalogowaniu kontem Google są automatycznie
          synchronizowane z dedykowaną bazą Firebase. Możesz je również pobrać lub wczytać jako plik JSON.
        </p>

        <div className="pro-project-toolbar">
          <input
            type="text"
            id="proProjectNameInput"
            className="billing-input"
            placeholder="Nazwa bieżącego projektu…"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => onSave(nameInput)}
          >
            Zapisz
          </button>
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              const fresh = onCreateNew();
              setNameInput(fresh.name);
            }}
          >
            Nowy
          </button>
          <button type="button" className="btn btn-outline" onClick={onExportJson}>
            Eksport JSON
          </button>
          <label className="btn btn-outline" style={{ margin: 0, cursor: 'pointer' }}>
            Import JSON
            <input
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={handleImportFile}
            />
          </label>
        </div>

        <div id="proProjectsList" className="pro-projects-list">
          {!sorted.length ? (
            <div className="billing-modal-message">Brak zapisanych projektów.</div>
          ) : (
            sorted.map((p) => {
              const isCurrent = p.id === currentProject.id;
              const matCount = Array.isArray(p.materials) ? p.materials.length : 1;
              const qtyCount = countProjectItems(p);
              const dateStr = p.updatedAt
                ? new Date(p.updatedAt).toLocaleString('pl-PL', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })
                : '';

              return (
                <div key={p.id} className={`pro-project-row${isCurrent ? ' is-current' : ''}`}>
                  <div className="pro-project-meta">
                    <strong>
                      {p.name}
                      {isCurrent && (
                        <>
                          {' '}
                          <span className="pro-badge-active">aktywny</span>
                        </>
                      )}
                    </strong>
                    <span>
                      {matCount} mat. • {qtyCount} szt. • {dateStr}
                      {p.source === 'cloud' ? ' • w chmurze' : ''}
                    </span>
                  </div>
                  <div className="pro-project-btns">
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => {
                        const opened = onOpen(p.id);
                        if (opened) onClose();
                      }}
                    >
                      Otwórz
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => onDuplicate(p.id)}
                    >
                      Kopiuj
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ color: '#dc2626' }}
                      onClick={() => onDelete(p.id)}
                    >
                      Usuń
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
