import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { callEngineFn } from '../../engine/optimizerBridge';
import { attachSvgTouchBridge } from '../../engine/touchBridge';
import type { OptimizationTarget } from '../../types/cutlist';
import { EngineExtras } from './EngineExtras';

type MobileWorkspaceTab = 'input' | 'preview';

export interface CuttingWorkspaceProps {
  optimizationTarget: OptimizationTarget | string;
  edgeThicknessMm: number;
  affectedEdgeGroupsCount: number;
  onChangeTarget: (target: OptimizationTarget | string) => void;
  onChangeEdgeThickness: (mm: number) => void;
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
                aria-label="Długość płyty w mm"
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
                aria-label="Szerokość płyty w mm"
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
                aria-label="Ilość płyt"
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
          <div className="summary-row" id="cycleTimeRow" style={{ display: 'none' }}>
            <span className="text-muted">Szac. czas cięcia:</span>
            <span id="cycleTimeVal" className="font-semibold">
              —
            </span>
          </div>
          <div className="summary-row" id="largestRemnantRow" style={{ display: 'none' }}>
            <span className="text-muted">Najw. resztka:</span>
            <span id="largestRemnantVal" className="font-semibold">
              —
            </span>
          </div>
          <div className="summary-row" id="economicCostRow" style={{ display: 'none' }}>
            <span className="text-muted">Szac. koszt:</span>
            <span id="economicCostVal" className="font-semibold">
              —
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

const ZOOM_STEPS = [1, 1.5, 2, 2.75, 3.5];

export function CuttingWorkspace({
  optimizationTarget,
  edgeThicknessMm,
  affectedEdgeGroupsCount,
  onChangeTarget,
  onChangeEdgeThickness,
  onExportLabelsPdf,
}: CuttingWorkspaceProps) {
  const mainSvgRef = useRef<SVGSVGElement | null>(null);
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const previewCardRef = useRef<HTMLDivElement | null>(null);
  const [mobileTab, setMobileTab] = useState<MobileWorkspaceTab>('input');
  const [previewZoom, setPreviewZoom] = useState<number>(1);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [isCalcBusy, setIsCalcBusy] = useState<boolean>(false);
  const [hasSkippedWarning, setHasSkippedWarning] = useState<boolean>(false);
  const [hasCutPlan, setHasCutPlan] = useState<boolean>(false);
  const [hasSheets, setHasSheets] = useState<boolean>(false);

  useEffect(() => {
    return attachSvgTouchBridge(mainSvgRef.current);
  }, []);

  // Sync svg zoomed flag so touchBridge allows single-finger pan scrolling when zoomed in
  useEffect(() => {
    if (!mainSvgRef.current) return;
    mainSvgRef.current.dataset.zoomed = previewZoom > 1.01 ? '1' : '0';
  }, [previewZoom]);

  // Close fullscreen on Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
        setPreviewZoom(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  // Redraw SVG once the preview container becomes visible (mobile tab switch / fullscreen toggle)
  useEffect(() => {
    if (mobileTab !== 'preview' && !isFullscreen) return;
    let innerRaf = 0;
    const outerRaf = requestAnimationFrame(() => {
      innerRaf = requestAnimationFrame(() => {
        window.dispatchEvent(new Event('resize'));
      });
    });
    return () => {
      cancelAnimationFrame(outerRaf);
      if (innerRaf) cancelAnimationFrame(innerRaf);
    };
  }, [mobileTab, isFullscreen]);

  // On mobile, tapping a cut step scrolls the preview card smoothly into view if off-screen
  // so the user immediately sees the highlighted cut line on the sheet.
  useEffect(() => {
    const cutListEl = document.getElementById('cutList');
    if (!cutListEl) return;
    const onCutClick = (e: MouseEvent) => {
      if (window.innerWidth > 768) return;
      const target = e.target as HTMLElement | null;
      if (!target || !target.closest('.cut-step')) return;
      const cardEl = previewCardRef.current;
      const targetEl = canvasContainerRef.current || cardEl;
      if (!cardEl || !targetEl) return;
      const tabsEl = document.querySelector('.mobile-workspace-tabs') as HTMLElement | null;
      const stickyBottom = tabsEl ? tabsEl.getBoundingClientRect().bottom + 8 : 8;
      const rect = targetEl.getBoundingClientRect();
      if (rect.top < stickyBottom || rect.bottom > window.innerHeight) {
        const cardRect = cardEl.getBoundingClientRect();
        const targetTop = Math.max(0, window.scrollY + cardRect.top - stickyBottom);
        window.scrollTo({ top: targetTop, behavior: 'smooth' });
      }
    };
    cutListEl.addEventListener('click', onCutClick);
    return () => cutListEl.removeEventListener('click', onCutClick);
  }, []);

  // Mirror engine DOM state (aspect ratio, busy button, skipped warning, cut list visibility)
  useEffect(() => {
    const observers: MutationObserver[] = [];

    const svgEl = mainSvgRef.current;
    const containerEl = canvasContainerRef.current;
    const syncAspect = () => {
      if (!svgEl || !containerEl) return;
      const vb = svgEl.getAttribute('viewBox');
      if (!vb) return;
      const parts = vb.trim().split(/[\s,]+/).map(Number);
      if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
        const ratio = Math.max(0.65, Math.min(2.6, parts[2] / parts[3]));
        containerEl.style.setProperty('--sheet-aspect', ratio.toFixed(4));
      }
    };
    if (svgEl) {
      syncAspect();
      const mo = new MutationObserver(syncAspect);
      mo.observe(svgEl, { attributes: true, attributeFilter: ['viewBox'] });
      observers.push(mo);
    }

    const btnCalc = document.getElementById('btnCalculate');
    if (btnCalc) {
      const syncBusy = () => setIsCalcBusy(btnCalc.classList.contains('is-busy'));
      syncBusy();
      const mo = new MutationObserver(syncBusy);
      mo.observe(btnCalc, { attributes: true, attributeFilter: ['class', 'disabled'] });
      observers.push(mo);
    }

    const skippedEl = document.getElementById('skippedInfo');
    if (skippedEl) {
      const syncSkip = () => setHasSkippedWarning(skippedEl.style.display !== 'none');
      syncSkip();
      const mo = new MutationObserver(syncSkip);
      mo.observe(skippedEl, { attributes: true, attributeFilter: ['style'] });
      observers.push(mo);
    }

    const cutWrap = document.getElementById('cutListWrap');
    if (cutWrap) {
      const syncCut = () => setHasCutPlan(cutWrap.style.display !== 'none');
      syncCut();
      const mo = new MutationObserver(syncCut);
      mo.observe(cutWrap, { attributes: true, attributeFilter: ['style'] });
      observers.push(mo);
    }

    const tabsWrap = document.getElementById('sheetTabsWrap');
    if (tabsWrap) {
      const syncTabs = () => setHasSheets(tabsWrap.style.display !== 'none');
      syncTabs();
      const mo = new MutationObserver(syncTabs);
      mo.observe(tabsWrap, { attributes: true, attributeFilter: ['style'] });
      observers.push(mo);
    }

    return () => {
      observers.forEach((mo) => mo.disconnect());
    };
  }, []);

  const handleCalculate = useCallback(() => {
    setMobileTab('preview');
    callEngineFn('calculate');
  }, []);

  const handleZoomIn = useCallback(() => {
    setPreviewZoom((cur) => {
      const next = ZOOM_STEPS.find((z) => z > cur + 0.05);
      return next ?? ZOOM_STEPS[ZOOM_STEPS.length - 1];
    });
  }, []);

  const handleZoomOut = useCallback(() => {
    setPreviewZoom((cur) => {
      for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
        if (ZOOM_STEPS[i] < cur - 0.05) return ZOOM_STEPS[i];
      }
      return 1;
    });
  }, []);

  const handleResetZoom = useCallback(() => {
    setPreviewZoom(1);
    if (canvasContainerRef.current) {
      canvasContainerRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  }, []);

  const handleToggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => {
      if (prev) setPreviewZoom(1);
      return !prev;
    });
  }, []);

  const zoomPct = Math.round(previewZoom * 100);

  return (
    <main className="container" data-mobile-tab={mobileTab}>
      <nav className="mobile-workspace-tabs" aria-label="Widoki robocze">
        <button
          type="button"
          className={`mobile-ws-tab${mobileTab === 'input' ? ' is-active' : ''}`}
          onClick={() => setMobileTab('input')}
        >
          Dane
        </button>
        <button
          type="button"
          className={`mobile-ws-tab${mobileTab === 'preview' ? ' is-active' : ''}`}
          onClick={() => setMobileTab('preview')}
        >
          Rozkrój
          {hasSkippedWarning && <span className="mobile-ws-dot" aria-label="Uwaga: pominięte formatki" />}
        </button>
      </nav>

      <div className="panel-left" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
        <div className="card panel-sheet-management-card">
          <div className="card-header card-header-split">
            <h3>Zarządzanie płytami</h3>
            <span id="sheetDimsLabel" className="header-pill-badge">
              Wielu płyt
            </span>
          </div>
          <div className="card-content">
            <div className="compact-inline-fields">
              <div className="compact-inline-field">
                <label htmlFor="kerf">Kerf (mm)</label>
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
              affectedEdgeGroupsCount={affectedEdgeGroupsCount}
              onChangeTarget={onChangeTarget}
              onChangeEdgeThickness={onChangeEdgeThickness}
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
                    <th aria-label="Stan" />
                  </tr>
                </thead>
                <SheetDraftRowsStatic />
              </table>
            </div>

            <div style={{ marginTop: '14px' }}>
              <div className="sheet-grain-inline">
                <label htmlFor="sheetGrainSwitch" className="sheet-grain-label">
                  Usłojenie płyt
                </label>
                <button
                  type="button"
                  id="sheetGrainSwitch"
                  className="switch"
                  role="switch"
                  aria-checked="false"
                  aria-label="Usłojenie płyt"
                  onClick={() => callEngineFn('toggleSheetGrainUI')}
                >
                  <span className="knob" />
                </button>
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
          <div className="card-header card-header-split">
            <span>Dodaj formatkę</span>
            <span id="itemEntryCount" className="header-pill-badge" style={{ display: 'none' }} />
          </div>
          <div className="card-content">
            <div className="draft-table-wrap panel-item-entry-scroll">
              <table className="draft-table">
                <colgroup>
                  <col style={{ width: '26%' }} />
                  <col style={{ width: '26%' }} />
                  <col style={{ width: '20%' }} />
                  <col style={{ width: '28%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th>Długość</th>
                    <th>Szerokość</th>
                    <th>Ilość</th>
                    <th style={{ textAlign: 'center' }} aria-label="Opcje i usuwanie formatki" title="Opcje i usuwanie formatki">
                      Akcje
                    </th>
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
        <div
          ref={previewCardRef}
          className={`card panel-preview-card${isFullscreen ? ' is-preview-fullscreen' : ''}`}
        >
          <div className="card-header preview-card-header">
            <div className="preview-card-header-top">
              <span>Podgląd rozkroju</span>
              {hasSkippedWarning && (
                <span className="preview-warning-pill" title="Część formatek nie zmieściła się na dostępnych płytach">
                  Pominięte!
                </span>
              )}
            </div>
            <div id="sheetTabsWrap" className="sheet-tabs-wrap" style={{ display: 'none' }}>
              <div className="thumbs" id="thumbsContainer" />
            </div>
            <div className="preview-zoom-controls" aria-label="Powiększenie podglądu">
              <button
                type="button"
                className="preview-tool-btn"
                onClick={handleZoomOut}
                disabled={previewZoom <= 1.01}
                aria-label="Pomniejsz podgląd"
                title="Pomniejsz"
              >
                −
              </button>
              <button
                type="button"
                className="preview-tool-btn preview-tool-pct"
                onClick={handleResetZoom}
                disabled={previewZoom <= 1.01}
                aria-label="Dopasuj podgląd do okna"
                title="Dopasuj do okna"
              >
                {zoomPct}%
              </button>
              <button
                type="button"
                className="preview-tool-btn"
                onClick={handleZoomIn}
                disabled={previewZoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1] - 0.01}
                aria-label="Powiększ podgląd"
                title="Powiększ"
              >
                +
              </button>
              <button
                type="button"
                className={`preview-tool-btn preview-tool-fs${isFullscreen ? ' is-active' : ''}`}
                onClick={handleToggleFullscreen}
                aria-label={isFullscreen ? 'Zamknij pełny ekran' : 'Pełny ekran'}
                title={isFullscreen ? 'Zamknij pełny ekran (Esc)' : 'Pełny ekran'}
              >
                {isFullscreen ? (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M18 6 6 18" />
                    <path d="m6 6 12 12" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M15 3h6v6" />
                    <path d="M9 21H3v-6" />
                    <path d="m21 3-7 7" />
                    <path d="m3 21 7-7" />
                  </svg>
                )}
              </button>
            </div>
          </div>
          <div className="card-content">
            <div
              ref={canvasContainerRef}
              className={`canvas-container${previewZoom > 1.01 ? ' is-zoomed' : ''}${hasSheets ? ' has-sheets' : ''}`}
            >
              <div
                className="canvas-svg-stage"
                style={
                  previewZoom > 1.01
                    ? { width: `${zoomPct}%`, height: `${zoomPct}%` }
                    : undefined
                }
              >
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
                    cursor: previewZoom > 1.01 ? 'grab' : 'grab',
                  }}
                />
              </div>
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
            </div>
            <div className="canvas-hint" id="canvasHint" style={{ display: 'none' }}>
              <span className="hint-desktop">
                Przeciągnij formatkę | Kliknij dwukrotnie aby obrócić (tylko bez usłojenia)
              </span>
              <span className="hint-mobile">
                Przeciągnij formatkę | Użyj + lub pełnego ekranu, aby przybliżyć małe wymiary
              </span>
            </div>

            <div className="preview-actions-grid">
              <button
                type="button"
                className="btn btn-primary"
                id="btnCalculate"
                onClick={handleCalculate}
              >
                Oblicz rozkrój
              </button>
              <button
                type="button"
                className="btn btn-outline btn-output-primary"
                onClick={() => callEngineFn('printSheet')}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M6 9V2h12v7" />
                  <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
                  <rect x="6" y="14" width="12" height="8" />
                </svg>
                <span>Drukuj</span>
              </button>
              <button
                type="button"
                className="btn btn-outline btn-output-primary"
                onClick={() => callEngineFn('exportPDF')}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                  <path d="M14 2v6h6" />
                  <path d="M12 18v-6" />
                  <path d="m9 15 3 3 3-3" />
                </svg>
                <span>PDF</span>
              </button>
              <button type="button" className="btn btn-outline" onClick={() => callEngineFn('exportPNG')}>
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="18" height="18" rx="2" />
                  <circle cx="8.5" cy="8.5" r="1.5" />
                  <path d="m21 15-5-5L5 21" />
                </svg>
                <span>PNG</span>
              </button>
              <button
                type="button"
                id="proLabelsPdfBtn"
                className="btn btn-outline"
                title="Drukuj etykiety samoprzylepne A4 z polskimi znakami i kodem kreskowym"
                onClick={onExportLabelsPdf}
              >
                <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
                  <line x1="7" y1="7" x2="7.01" y2="7" />
                </svg>
                <span>Etykiety</span>
              </button>
            </div>
          </div>
        </div>

        <div className="panel-right-sidebar">
          <div className="card panel-summary-card">
            <div className="card-header">Legenda i podsumowanie</div>
            <div className="card-content">
              <SummaryEngineReadoutsStatic />
            </div>
          </div>

          {!hasCutPlan && (
            <div className="card mobile-empty-cuts-card">
              <div className="card-header">Lista cięć</div>
              <div className="card-content">
                <div className="mobile-empty-cuts-text">
                  Brak wygenerowanego planu cięć. Wpisz płyty i formatki, a następnie kliknij <strong>Oblicz rozkrój</strong>.
                </div>
              </div>
            </div>
          )}

          <div id="cutListWrap" className="panel-cut-sidebar card" style={{ display: 'none' }}>
            <div
              className="card-header"
              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}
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

      {mobileTab === 'input' && (
        <div className="mobile-calc-bar">
          <button
            type="button"
            className={`btn btn-primary mobile-calc-bar-btn${isCalcBusy ? ' is-busy' : ''}`}
            disabled={isCalcBusy}
            onClick={handleCalculate}
          >
            {isCalcBusy ? (
              <span className="btn-loading-label">
                <span className="btn-spinner" />
                <span>Trwa obliczanie</span>
              </span>
            ) : (
              'Oblicz rozkrój'
            )}
          </button>
        </div>
      )}
    </main>
  );
}
