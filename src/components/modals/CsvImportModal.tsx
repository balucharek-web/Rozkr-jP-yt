import { useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { CSV_SAMPLE_TEXT } from '../../config/constants';
import { formatEdgesCode, parseCsvText } from '../../services/csvService';
import type { CsvImportRow } from '../../types/cutlist';

export interface CsvImportModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmImport: (rows: CsvImportRow[], replaceExisting: boolean) => void;
  onError: (msg: string) => void;
}

export function CsvImportModal({ open, onClose, onConfirmImport, onError }: CsvImportModalProps) {
  const [text, setText] = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);

  const previewRows = useMemo(() => parseCsvText(text), [text]);
  const totalQty = useMemo(
    () => previewRows.reduce((sum, row) => sum + row.qty, 0),
    [previewRows],
  );

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setText(String(reader.result || ''));
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleConfirm = () => {
    if (!previewRows.length) {
      onError('Brak poprawnych wierszy do importu.');
      return;
    }
    onConfirmImport(previewRows, replaceExisting);
    onClose();
  };

  return (
    <div
      className="billing-modal-overlay"
      id="proCsvModal"
      style={{ display: 'flex' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="billing-modal-box billing-modal-box-wide" role="dialog" aria-modal="true">
        <button type="button" className="billing-modal-close" onClick={onClose} aria-label="Zamknij">
          &times;
        </button>
        <h2>Import formatek z CSV / Excela</h2>
        <p className="billing-modal-hint">
          Wklej wiersze prosto z Excela albo wybierz plik <code>.csv</code>. Kolejność kolumn (nagłówek
          opcjonalny): <b>Długość; Szerokość; Ilość; Nazwa; Okleina (L/P/G/D); Usłojenie (poz/pion)</b>.
        </p>

        <div className="pro-csv-actions">
          <label className="btn btn-outline btn-sm" style={{ margin: 0, cursor: 'pointer' }}>
            Wybierz plik CSV
            <input
              type="file"
              accept=".csv,.txt,text/csv"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
          </label>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setText(CSV_SAMPLE_TEXT)}
          >
            Wstaw przykład
          </button>
          <label className="pro-csv-replace">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
            />{' '}
            Zastąp obecne formatki
          </label>
        </div>

        <textarea
          id="proCsvTextarea"
          className="pro-csv-textarea"
          rows={6}
          placeholder={'720;560;4;Bok korpusu;L;pion\n564;560;2;Wieniec;P;poz\n716;396;2;Front;LPGB;pion'}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />

        <div id="proCsvPreview" className="pro-csv-preview">
          {!previewRows.length ? (
            <div style={{ fontSize: '12px', color: 'var(--muted)' }}>Brak rozpoznanych formatek.</div>
          ) : (
            <>
              <div style={{ fontSize: '12px', marginBottom: '6px' }}>
                Rozpoznano <b>{previewRows.length}</b> pozycji (<b>{totalQty} szt.</b>):
              </div>
              <div className="pro-csv-table-wrap">
                <table className="pro-csv-table">
                  <thead>
                    <tr>
                      <th>Nazwa</th>
                      <th>Wymiar (mm)</th>
                      <th>Ilość</th>
                      <th>Okleina</th>
                      <th>Usłojenie</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewRows.slice(0, 12).map((row, idx) => (
                      <tr key={`${row.name}-${row.w}x${row.h}-${idx}`}>
                        <td>{row.name || '—'}</td>
                        <td>
                          {row.w} × {row.h}
                        </td>
                        <td>{row.qty}</td>
                        <td>{formatEdgesCode(row.edges)}</td>
                        <td>
                          {row.grain === 'horizontal'
                            ? 'poz.'
                            : row.grain === 'vertical'
                              ? 'pion.'
                              : 'dow.'}
                        </td>
                      </tr>
                    ))}
                    {previewRows.length > 12 && (
                      <tr>
                        <td colSpan={5} style={{ color: 'var(--muted)' }}>
                          … oraz {previewRows.length - 12} kolejnych pozycji
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <div className="pro-csv-footer">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Anuluj
          </button>
          <button type="button" className="btn btn-primary" onClick={handleConfirm}>
            Importuj formatki
          </button>
        </div>
      </div>
    </div>
  );
}
