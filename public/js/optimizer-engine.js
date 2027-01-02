const COLORS = ['#3b82f6','#22c55e','#f59e0b','#ef4444','#8b5cf6','#ec4899','#14b8a6','#f97316','#06b6d4','#84cc16'];
const SNAP_MM = 20;
const DIM_ROUND_FACTOR = 100;
const DIM_EPS = 1 / DIM_ROUND_FACTOR;
const GEOM_TOL = 0.6;
let itemGroups = [];
let items = [];
let sheets = [];
let selectedSheet = 0;
let skipped = 0;
let calculateRunToken = 0;
let pendingPreserveLayoutOnNextCalculate = false;
let lastCalculatedItemGroupsSignature = '';
let newGrain = 'any';
let sheetGrainEnabled = false;
let sheetGrainDirection = 'horizontal';
let lastGrainSkippedAlertToken = 0;
let draggedRect = null;
let dragOffset = {x:0,y:0};

// Draft row state
let itemDraftRows = [];
let sheetDraftRows = [{ id: 'sheet-draft-initial', w: '', h: '', qty: '1' }];

// Global state for old UI compatibility
let newEdges = { l: false, r: false, t: false, b: false };
let availableSheets = [];
let svgScale = 1, svgPadding = 90;
let lastClickTime = 0, lastClickRect = null;
let draggedRectData = null; // Dodane dla drag & drop między płytami
let isDraggingBetweenSheets = false;
let expertVerticalFirst = true;
let panelSawStrict2Stage = false;
let lastStrict2StageValidationErrors = [];
const STRICT_2_STAGE_PORTFOLIO_DEBUG_LOGS = false;
const SOLVER_DIAGNOSTICS_LIMIT = 50;
const solverDiagnostics = [];
function recordSolverDiagnostic(scope, error) {
  try {
    const message = error && typeof error === 'object' && error.message
      ? String(error.message)
      : String(error || 'unknown error');
    solverDiagnostics.push({
      scope: String(scope || 'solver'),
      message,
      at: Date.now()
    });
    if (solverDiagnostics.length > SOLVER_DIAGNOSTICS_LIMIT) {
      solverDiagnostics.splice(0, solverDiagnostics.length - SOLVER_DIAGNOSTICS_LIMIT);
    }
  } catch (_) {
    // Celowo ignorowane: rejestr diagnostyczny nie może nigdy przerwać pracy silnika
  }
}
function getSolverDiagnostics() {
  return solverDiagnostics.slice();
}
function clearSolverDiagnostics() {
  solverDiagnostics.length = 0;
}
let hoveredCutStepIndex = null;
let cutStepClickedIndex = null; // trwały wybór przez kliknięcie w SVG
let manualCutPlanEditToken = 0;
let solverWorkerRequestSeq = 0;
let solverWorkerWarmupRequestSeq = 0;
let solverWorkerCachedAppSource = '';
let solverWorkerCachedBootstrapSource = '';
let solverWorkerCachedBootstrapUrl = '';
let solverWorkerBootstrapCleanupBound = false;
let solverWorkerWarmupWarningShown = false;
let solverWorkerReusableInstance = null;
let solverWorkerReusableBusy = false;
let solverWorkerReusableWarmupPromise = null;
let lastSolverExecutionInfo = null;
const cutPlanCache = new Map(); // klucz: układ formatek → plan cięć

let suggestedSheetSize = null;
const PANEL_SAW_WORKSHOP_PRESETS = Object.freeze({
  standard: Object.freeze({
    sheetTrimMm: 0,
    sheetTrimPerEdge: Object.freeze({ l: 0, r: 0, t: 0, b: 0 }),
    sheetEdgeThicknessMm: 0,
    minStripMm: 80,
    minSubStripMm: 80,
    usableWasteMinW: 80,
    usableWasteMinH: 300,
    autoWorkshopThresholds: true
  })
});
let panelSawWorkshopProfileName = 'standard';
let panelSawWorkshopConfig = { ...PANEL_SAW_WORKSHOP_PRESETS.standard, sheetTrimPerEdge: { l: 0, r: 0, t: 0, b: 0 } };
let sheetTrimMm = panelSawWorkshopConfig.sheetTrimMm;
let sheetTrimPerEdge = { l: 0, r: 0, t: 0, b: 0 };
let sheetEdgeThicknessMm = 0;
let minStripMm = panelSawWorkshopConfig.minStripMm;
let minSubStripMm = panelSawWorkshopConfig.minSubStripMm;
let usableWasteMinW = panelSawWorkshopConfig.usableWasteMinW;
let usableWasteMinH = panelSawWorkshopConfig.usableWasteMinH;
let autoWorkshopThresholds = panelSawWorkshopConfig.autoWorkshopThresholds;

function normalizeTrimPerEdge(raw, fallbackScalar = 0) {
  const fb = clamp0Dim(fallbackScalar);
  const src = (raw && typeof raw === 'object') ? raw : null;
  if (!src) return { l: fb, r: fb, t: fb, b: fb };
  const hasAnyKey = ['l', 'r', 't', 'b'].some(k => Object.prototype.hasOwnProperty.call(src, k));
  if (!hasAnyKey) return { l: fb, r: fb, t: fb, b: fb };
  const l = src.l != null && Number.isFinite(Number(src.l)) ? clamp0Dim(src.l) : fb;
  const r = src.r != null && Number.isFinite(Number(src.r)) ? clamp0Dim(src.r) : fb;
  const t = src.t != null && Number.isFinite(Number(src.t)) ? clamp0Dim(src.t) : fb;
  const b = src.b != null && Number.isFinite(Number(src.b)) ? clamp0Dim(src.b) : fb;
  const anyPositive = l > DIM_EPS || r > DIM_EPS || t > DIM_EPS || b > DIM_EPS;
  if (!anyPositive && fb > DIM_EPS) return { l: fb, r: fb, t: fb, b: fb };
  return { l, r, t, b };
}

function isAsymmetricTrimPerEdge(trimObj) {
  if (!trimObj || typeof trimObj !== 'object') return false;
  const l = clamp0Dim(trimObj.l);
  const r = clamp0Dim(trimObj.r);
  const t = clamp0Dim(trimObj.t);
  const b = clamp0Dim(trimObj.b);
  return Math.abs(l - r) > DIM_EPS || Math.abs(l - t) > DIM_EPS || Math.abs(l - b) > DIM_EPS;
}

function getEffectiveEdgeThicknessMm() {
  if (typeof window !== 'undefined' && window && Number.isFinite(Number(window.__edgeThicknessMm))) {
    return Math.max(0, Number(window.__edgeThicknessMm) || 0);
  }
  return Math.max(0, Number(typeof sheetEdgeThicknessMm !== 'undefined' ? sheetEdgeThicknessMm : 0) || 0);
}

function getEffectiveTrimPerEdge(uniformFallback = null) {
  const scalar = uniformFallback != null
    ? clamp0Dim(uniformFallback)
    : clamp0Dim(typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0);
  const winTrim = (typeof window !== 'undefined' && window && window.__trimPerEdge && typeof window.__trimPerEdge === 'object')
    ? window.__trimPerEdge
    : null;
  const cfgTrim = (typeof sheetTrimPerEdge !== 'undefined' && sheetTrimPerEdge && typeof sheetTrimPerEdge === 'object')
    ? sheetTrimPerEdge
    : null;
  const candidate = winTrim && (Number(winTrim.l) > 0 || Number(winTrim.r) > 0 || Number(winTrim.t) > 0 || Number(winTrim.b) > 0)
    ? winTrim
    : cfgTrim;
  return normalizeTrimPerEdge(candidate, scalar);
}

function applyEdgeCompensationToItems(sourceItems, edgeThicknessMm) {
  const list = Array.isArray(sourceItems) ? sourceItems : [];
  const t = Math.max(0, Number(edgeThicknessMm) || 0);
  if (t <= DIM_EPS) return list;
  return list.map((item) => {
    if (!item || typeof item !== 'object' || item.edgeCompApplied) return item;
    const e = item.edges && typeof item.edges === 'object' ? item.edges : {};
    const decW = (e.l ? t : 0) + (e.r ? t : 0);
    const decH = (e.t ? t : 0) + (e.b ? t : 0);
    if (decW <= DIM_EPS && decH <= DIM_EPS) return item;
    const finW = (typeof item.finW === 'number' && item.finW > 0) ? item.finW : Number(item.w) || 0;
    const finH = (typeof item.finH === 'number' && item.finH > 0) ? item.finH : Number(item.h) || 0;
    const cutW = Math.max(1, Math.round((finW - decW) * 10) / 10);
    const cutH = Math.max(1, Math.round((finH - decH) * 10) / 10);
    return {
      ...item,
      w: cutW,
      h: cutH,
      origW: cutW,
      origH: cutH,
      finW,
      finH,
      edgeCompApplied: true,
      edgeThicknessMm: t
    };
  });
}

function translatePlacedSheetByTrimOffset(sheet, origSw, origSh, trimObj) {
  if (!sheet || !trimObj) return sheet;
  const l = roundDim(clamp0Dim(trimObj.l));
  const r = roundDim(clamp0Dim(trimObj.r));
  const t = roundDim(clamp0Dim(trimObj.t));
  const b = roundDim(clamp0Dim(trimObj.b));
  const sw = roundDim(origSw);
  const sh = roundDim(origSh);
  const shiftRectList = (list) => {
    if (!Array.isArray(list)) return;
    for (const rc of list) {
      if (!rc || typeof rc !== 'object') continue;
      if (typeof rc.x === 'number') rc.x = roundDim(rc.x + l);
      if (typeof rc.y === 'number') rc.y = roundDim(rc.y + t);
    }
  };
  shiftRectList(sheet.rects);
  shiftRectList(sheet.wastes);
  shiftRectList(sheet.freeRects);
  if (sheet.cutPlan && typeof sheet.cutPlan === 'object') {
    shiftRectList(sheet.cutPlan.wasteRects);
    const innerSteps = Array.isArray(sheet.cutPlan.steps) ? sheet.cutPlan.steps : [];
    const shiftedSteps = innerSteps.filter(s => s && !s.isTrim && s.stage !== 0).map(s => {
      const next = { ...s };
      if (s.direction === 'vertical') {
        if (typeof s.position === 'number') next.position = roundDim(s.position + l);
        if (typeof s.startMm === 'number') next.startMm = roundDim(s.startMm + t);
        if (typeof s.endMm === 'number') next.endMm = roundDim(s.endMm + t);
      } else if (s.direction === 'horizontal') {
        if (typeof s.position === 'number') next.position = roundDim(s.position + t);
        if (typeof s.startMm === 'number') next.startMm = roundDim(s.startMm + l);
        if (typeof s.endMm === 'number') next.endMm = roundDim(s.endMm + l);
      }
      if (typeof s.regionX === 'number') next.regionX = roundDim(s.regionX + l);
      if (typeof s.regionY === 'number') next.regionY = roundDim(s.regionY + t);
      return next;
    });
    const trimSteps = buildSheetTrimSteps(sw, sh, 0, { l, r, t, b });
    sheet.cutPlan = { ...sheet.cutPlan, steps: trimSteps.concat(shiftedSteps) };
  }
  sheet.sheetW = sw;
  sheet.sheetH = sh;
  sheet.trimPerEdge = { l, r, t, b };
  sheet.trimMm = Math.max(l, r, t, b);
  return sheet;
}

function normalizePanelSawWorkshopProfileName(profileName) {
  const normalized = String(profileName == null ? '' : profileName).trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(PANEL_SAW_WORKSHOP_PRESETS, normalized) ? normalized : 'standard';
}

function buildPanelSawWorkshopConfig(baseConfig = PANEL_SAW_WORKSHOP_PRESETS.standard, overrides = {}) {
  const base = baseConfig || PANEL_SAW_WORKSHOP_PRESETS.standard;
  const source = overrides || {};
  const nextTrimScalar = Object.prototype.hasOwnProperty.call(source, 'sheetTrimMm') ? clamp0Dim(source.sheetTrimMm) : clamp0Dim(base.sheetTrimMm);
  const rawTrimPerEdge = Object.prototype.hasOwnProperty.call(source, 'sheetTrimPerEdge') ? source.sheetTrimPerEdge : base.sheetTrimPerEdge;
  const nextTrimPerEdge = normalizeTrimPerEdge(rawTrimPerEdge, nextTrimScalar);
  const nextEdgeThicknessMm = Object.prototype.hasOwnProperty.call(source, 'sheetEdgeThicknessMm')
    ? clamp0Dim(source.sheetEdgeThicknessMm)
    : clamp0Dim(base.sheetEdgeThicknessMm || 0);
  return {
    sheetTrimMm: nextTrimScalar,
    sheetTrimPerEdge: nextTrimPerEdge,
    sheetEdgeThicknessMm: nextEdgeThicknessMm,
    minStripMm: Object.prototype.hasOwnProperty.call(source, 'minStripMm') ? clamp0Dim(source.minStripMm) : clamp0Dim(base.minStripMm),
    minSubStripMm: Object.prototype.hasOwnProperty.call(source, 'minSubStripMm') ? clamp0Dim(source.minSubStripMm) : clamp0Dim(base.minSubStripMm),
    usableWasteMinW: Object.prototype.hasOwnProperty.call(source, 'usableWasteMinW') ? clamp0Dim(source.usableWasteMinW) : clamp0Dim(base.usableWasteMinW),
    usableWasteMinH: Object.prototype.hasOwnProperty.call(source, 'usableWasteMinH') ? clamp0Dim(source.usableWasteMinH) : clamp0Dim(base.usableWasteMinH),
    autoWorkshopThresholds: Object.prototype.hasOwnProperty.call(source, 'autoWorkshopThresholds') ? !!source.autoWorkshopThresholds : !!base.autoWorkshopThresholds
  };
}

function syncPanelSawWorkshopGlobals(config = panelSawWorkshopConfig) {
  const source = config || PANEL_SAW_WORKSHOP_PRESETS.standard;
  sheetTrimMm = clamp0Dim(source.sheetTrimMm);
  sheetTrimPerEdge = normalizeTrimPerEdge(source.sheetTrimPerEdge, sheetTrimMm);
  sheetEdgeThicknessMm = clamp0Dim(source.sheetEdgeThicknessMm || 0);
  minStripMm = clamp0Dim(source.minStripMm);
  minSubStripMm = clamp0Dim(source.minSubStripMm);
  usableWasteMinW = clamp0Dim(source.usableWasteMinW);
  usableWasteMinH = clamp0Dim(source.usableWasteMinH);
  autoWorkshopThresholds = !!source.autoWorkshopThresholds;
}

function getPanelSawWorkshopConfig() {
  return {
    profileName: panelSawWorkshopProfileName,
    sheetTrimMm,
    sheetTrimPerEdge: { ...sheetTrimPerEdge },
    sheetEdgeThicknessMm,
    minStripMm,
    minSubStripMm,
    usableWasteMinW,
    usableWasteMinH,
    autoWorkshopThresholds
  };
}

function clonePanelSawWorkshopConfig(source = panelSawWorkshopConfig) {
  return buildPanelSawWorkshopConfig(PANEL_SAW_WORKSHOP_PRESETS[panelSawWorkshopProfileName] || PANEL_SAW_WORKSHOP_PRESETS.standard, source);
}

function extractPanelSawWorkshopOverrides(source = {}) {
  const overrides = {};
  if (Object.prototype.hasOwnProperty.call(source, 'sheetTrimMm')) overrides.sheetTrimMm = clamp0Dim(source.sheetTrimMm);
  if (Object.prototype.hasOwnProperty.call(source, 'sheetTrimPerEdge') && source.sheetTrimPerEdge && typeof source.sheetTrimPerEdge === 'object') {
    overrides.sheetTrimPerEdge = normalizeTrimPerEdge(source.sheetTrimPerEdge, Object.prototype.hasOwnProperty.call(source, 'sheetTrimMm') ? source.sheetTrimMm : sheetTrimMm);
  }
  if (Object.prototype.hasOwnProperty.call(source, 'sheetEdgeThicknessMm')) overrides.sheetEdgeThicknessMm = clamp0Dim(source.sheetEdgeThicknessMm);
  if (Object.prototype.hasOwnProperty.call(source, 'minStripMm')) overrides.minStripMm = clamp0Dim(source.minStripMm);
  if (Object.prototype.hasOwnProperty.call(source, 'minSubStripMm')) overrides.minSubStripMm = clamp0Dim(source.minSubStripMm);
  if (Object.prototype.hasOwnProperty.call(source, 'usableWasteMinW')) overrides.usableWasteMinW = clamp0Dim(source.usableWasteMinW);
  if (Object.prototype.hasOwnProperty.call(source, 'usableWasteMinH')) overrides.usableWasteMinH = clamp0Dim(source.usableWasteMinH);
  if (Object.prototype.hasOwnProperty.call(source, 'autoWorkshopThresholds')) overrides.autoWorkshopThresholds = !!source.autoWorkshopThresholds;
  return overrides;
}

function hasPanelSawWorkshopOverrides(source = {}) {
  return Object.keys(extractPanelSawWorkshopOverrides(source)).length > 0;
}

function resetPanelSawWorkshopConfig(profileName = 'standard', overrides = {}) {
  panelSawWorkshopProfileName = normalizePanelSawWorkshopProfileName(profileName);
  panelSawWorkshopConfig = buildPanelSawWorkshopConfig(PANEL_SAW_WORKSHOP_PRESETS[panelSawWorkshopProfileName], overrides);
  syncPanelSawWorkshopGlobals(panelSawWorkshopConfig);
  return getPanelSawWorkshopConfig();
}

function mergePanelSawWorkshopConfig(overrides = {}) {
  panelSawWorkshopConfig = buildPanelSawWorkshopConfig(panelSawWorkshopConfig, overrides);
  syncPanelSawWorkshopGlobals(panelSawWorkshopConfig);
  return getPanelSawWorkshopConfig();
}

function isUsableWasteDims(w, h) {
  const uw = Math.max(0, parseFloat(usableWasteMinW) || 0);
  const uh = Math.max(0, parseFloat(usableWasteMinH) || 0);
  const ww = Math.max(0, w || 0);
  const hh = Math.max(0, h || 0);
  if (autoWorkshopThresholds) {
    const shortReq = Math.min(uw, uh);
    const longReq = Math.max(uw, uh);
    const shortDim = Math.min(ww, hh);
    const longDim = Math.max(ww, hh);
    return (shortDim + DIM_EPS >= shortReq) && (longDim + DIM_EPS >= longReq);
  }
  return (ww + DIM_EPS >= uw) && (hh + DIM_EPS >= uh);
}

function canUseSolverWorker() {
  return typeof Worker === 'function'
    && typeof Blob === 'function'
    && typeof URL !== 'undefined'
    && typeof URL.createObjectURL === 'function';
}

function getGoogleScriptRunOrNull() {
  return typeof google !== 'undefined' && google.script && google.script.run
    ? google.script.run
    : null;
}

function scheduleClientTask(callback, options = {}) {
  const timeout = Math.max(0, Number(options && options.timeout) || 0);
  if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(callback, timeout > 0 ? { timeout } : undefined);
    return;
  }
  if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
    window.requestAnimationFrame(() => window.setTimeout(callback, 0));
    return;
  }
  setTimeout(callback, 0);
}

function yieldToClient() {
  return new Promise(resolve => {
    if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
      window.requestAnimationFrame(() => window.setTimeout(resolve, 0));
      return;
    }
    setTimeout(resolve, 0);
  });
}

function getJsPdfConstructor() {
  if (typeof window === 'undefined' || !window.jspdf || !window.jspdf.jsPDF) {
    throw new Error('Biblioteka jsPDF nie jest dostępna. Sprawdź połączenie z CDN lub osadź bibliotekę lokalnie.');
  }
  return window.jspdf.jsPDF;
}

const DEFAULT_OPTIMIZATION_SCORE_WEIGHTS = Object.freeze({
  usableBonus: 1.45,
  scrapPenalty: 1.9,
  tailPenalty: 1.4,
  weakestPenalty: 1.15,
  concentrationBonus: 0.62,
  cutLengthPenalty: 0.25,
  stepsPenalty: 0.3,
  setupsPenalty: 0.46,
  directionChangesPenalty: 0.42,
  seriesBonus: 0.16,
  varietyPenalty: 0.22,
  utilizationBonus: 0.55
});

const OPTIMIZATION_PROFILE_PRESETS = Object.freeze({
  fast: Object.freeze({
    name: 'fast',
    largeProblemThreshold: 140,
    maxItemVariantsSmall: 2,
    maxItemVariantsLarge: 1,
    maxSheetVariantsSmall: 2,
    maxSheetVariantsLarge: 1,
    enableLocalSearch: false,
    enableClusterRepack: false,
    localSearchMaxProblemSize: 0,
    localSearchMaxItems: 0,
    clusterRepackMaxProblemSize: 0,
    clusterRepackMaxItems: 0,
    localSearchRoundsSmall: 0,
    localSearchRoundsLarge: 0,
    clusterOnlyRoundsSmall: 0,
    clusterOnlyRoundsLarge: 0,
    scoreWeights: DEFAULT_OPTIMIZATION_SCORE_WEIGHTS
  }),
  standard: Object.freeze({
    name: 'standard',
    largeProblemThreshold: 180,
    maxItemVariantsSmall: 3,
    maxItemVariantsLarge: 2,
    maxSheetVariantsSmall: 3,
    maxSheetVariantsLarge: 2,
    enableLocalSearch: true,
    enableClusterRepack: true,
    localSearchMaxProblemSize: 260,
    localSearchMaxItems: 70,
    clusterRepackMaxProblemSize: 340,
    clusterRepackMaxItems: 90,
    localSearchRoundsSmall: 2,
    localSearchRoundsLarge: 2,
    clusterOnlyRoundsSmall: 1,
    clusterOnlyRoundsLarge: 1,
    scoreWeights: DEFAULT_OPTIMIZATION_SCORE_WEIGHTS
  }),
  deep: Object.freeze({
    name: 'deep',
    largeProblemThreshold: 360,
    maxItemVariantsSmall: 6,
    maxItemVariantsLarge: 4,
    maxSheetVariantsSmall: 5,
    maxSheetVariantsLarge: 3,
    enableLocalSearch: true,
    enableClusterRepack: true,
    localSearchMaxProblemSize: 900,
    localSearchMaxItems: 180,
    clusterRepackMaxProblemSize: 1200,
    clusterRepackMaxItems: 220,
    localSearchRoundsSmall: 5,
    localSearchRoundsLarge: 3,
    clusterOnlyRoundsSmall: 3,
    clusterOnlyRoundsLarge: 2,
    scoreWeights: DEFAULT_OPTIMIZATION_SCORE_WEIGHTS
  })
});
const OPTIMIZATION_MODES = Object.freeze(['auto', 'fast', 'standard', 'deep']);
let optimizationMode = 'auto';
let activeOptimizationProfile = OPTIMIZATION_PROFILE_PRESETS.standard;
const OPTIMIZATION_TARGETS = Object.freeze(['waste', 'sheets', 'production', 'remnants']);
let optimizationTarget = 'waste';
const CUT_ALGORITHM_MODES = Object.freeze(['strict-2stage', 'cutlist-multi']);
let cutAlgorithmMode = 'cutlist-multi';
const FIRST_CUT_DIRECTIONS = Object.freeze(['auto', 'horizontal', 'vertical']);
let firstCutDirection = 'auto';
const AUTO_SAVE_DEFAULT_STATUS = 'Auto zapis PDF i JSON do Google Drive po każdym obliczeniu rozkroju.';
let autoSaveInProgress = false;
let pendingAutoSaveRequest = null;
const PDF_RENDER_PRESETS = Object.freeze({
  download: Object.freeze({
    canvasWidth: 1600,
    canvasHeight: 1200,
    imageMimeType: 'image/png',
    imageFormat: 'PNG',
    imageQuality: 1,
    maxBase64Chars: 0
  }),
  drive: Object.freeze({
    canvasWidth: 960,
    canvasHeight: 720,
    imageMimeType: 'image/jpeg',
    imageFormat: 'JPEG',
    imageQuality: 0.72,
    maxBase64Chars: 7000000
  })
});
const OPTIMIZATION_BENCHMARK_DEFAULT_MODES = Object.freeze(['fast', 'standard', 'deep', 'auto']);
const OPTIMIZATION_BENCHMARK_METRIC_DIRECTIONS = Object.freeze({
  usedSheetsCount: 'lower',
  skipped: 'lower',
  validationErrors: 'lower',
  totalScrapArea: 'lower',
  totalCutSteps: 'lower',
  totalSetups: 'lower',
  totalCutLengthMm: 'lower',
  tailUsedArea: 'lower',
  weakestSheetUsedArea: 'lower',
  utilization: 'higher',
  totalUsableArea: 'higher',
  concentrationScore: 'higher'
});
const OPTIMIZATION_BENCHMARK_DEFAULT_RELATIONS = Object.freeze([
  Object.freeze({ type: 'solver-compare-nondecrease', betterOrEqualMode: 'standard', thanMode: 'fast' }),
  Object.freeze({ type: 'solver-compare-nondecrease', betterOrEqualMode: 'deep', thanMode: 'standard' }),
  Object.freeze({ type: 'time-ratio', slowerMode: 'standard', fasterMode: 'fast', maxRatio: 16 }),
  Object.freeze({ type: 'time-ratio', slowerMode: 'deep', fasterMode: 'fast', maxRatio: 36 })
]);
const OPTIMIZATION_BENCHMARK_CASES = Object.freeze([]);

function ensureCutListInteractionsBound(list) {
  if (!list || list.dataset.interactionsBound === '1') return;
  list.dataset.interactionsBound = '1';
  list.addEventListener('mouseover', event => {
    const row = event.target && typeof event.target.closest === 'function' ? event.target.closest('.cut-step') : null;
    if (!row || !list.contains(row)) return;
    const relatedRow = event.relatedTarget && typeof event.relatedTarget.closest === 'function' ? event.relatedTarget.closest('.cut-step') : null;
    if (relatedRow === row) return;
    const idx = Number(row.getAttribute('data-step-index'));
    setHoveredCutStep(Number.isFinite(idx) ? idx : null);
  });
  list.addEventListener('mouseout', event => {
    const row = event.target && typeof event.target.closest === 'function' ? event.target.closest('.cut-step') : null;
    if (!row || !list.contains(row)) return;
    const relatedRow = event.relatedTarget && typeof event.relatedTarget.closest === 'function' ? event.relatedTarget.closest('.cut-step') : null;
    if (relatedRow === row) return;
    setHoveredCutStep(cutStepClickedIndex);
  });
}

function getCutListRows(list) {
  const container = list || el('cutList');
  return container ? container.querySelectorAll('.cut-step') : [];
}

function getCutListRowByIndex(index) {
  const list = el('cutList');
  if (!list) return null;
  return list.querySelector(`.cut-step[data-step-index='${index}']`) || list.querySelector(`.cut-step[data-cut-display-index='${index}']`);
}

function isCutPlanDisabled(sheet) {
  return !!(sheet && (sheet.cutPlanDisabled || (sheet.cutPlan && sheet.cutPlan.mode === 'disabled')));
}

function getSheetCutPlanSteps(sheet) {
  if (isCutPlanDisabled(sheet)) return [];
  return sheet && sheet.cutPlan && Array.isArray(sheet.cutPlan.steps) ? sheet.cutPlan.steps : [];
}

function isManualCutPlanEditActive(sheet) {
  return !!(sheet && !isCutPlanDisabled(sheet) && sheet.manualCutPlanEditActive && Array.isArray(sheet.manualCutPlanSourceSteps));
}

function isManualCutPlanConfirmed(sheet) {
  return !!(sheet && !isCutPlanDisabled(sheet) && sheet.cutPlan && sheet.cutPlan.mode === 'manual-confirmed');
}

function shouldPreserveManualCutPlan(sheet) {
  return isCutPlanDisabled(sheet) || isManualCutPlanEditActive(sheet) || isManualCutPlanConfirmed(sheet);
}

function getManualCutPlanSourceSteps(sheet) {
  return isManualCutPlanEditActive(sheet) ? sheet.manualCutPlanSourceSteps : [];
}

function rememberManualCutPlanOriginal(sheet, steps, mode) {
  if (!sheet || !Array.isArray(steps) || steps.length === 0) return;
  if (Array.isArray(sheet.manualCutPlanOriginalSteps) && sheet.manualCutPlanOriginalSteps.length > 0) return;
  sheet.manualCutPlanOriginalSteps = deepClonePlainData(steps);
  sheet.manualCutPlanOriginalMode = mode || 'manual-source';
}

function getManualCutPlanOriginalSteps(sheet) {
  return sheet && Array.isArray(sheet.manualCutPlanOriginalSteps) ? sheet.manualCutPlanOriginalSteps : [];
}

function clearManualCutPlanOriginal(sheet) {
  if (!sheet) return;
  delete sheet.manualCutPlanOriginalSteps;
  delete sheet.manualCutPlanOriginalMode;
}

function getCutStepMaxAlong(sheet, direction) {
  return direction === 'vertical' ? sheet.sheetH : sheet.sheetW;
}

function getCutStepMaxAcross(sheet, direction) {
  return direction === 'vertical' ? sheet.sheetW : sheet.sheetH;
}

function getManualFullLineKey(step, sheet) {
  if (!step || !sheet || (step.direction !== 'horizontal' && step.direction !== 'vertical')) return '';
  const pos = Number(step.position);
  if (!Number.isFinite(pos)) return '';
  const maxAcross = getCutStepMaxAcross(sheet, step.direction);
  if (pos <= DIM_EPS || pos >= maxAcross - DIM_EPS) return '';
  return `${step.direction}:${roundDim(pos)}`;
}

function isFullSheetCutStep(step, sheet) {
  if (!step || !sheet || (step.direction !== 'horizontal' && step.direction !== 'vertical')) return false;
  const maxAlong = getCutStepMaxAlong(sheet, step.direction);
  return getCutStepSegments(step, sheet).some(seg => seg.startMm <= 0.5 && seg.endMm >= maxAlong - 0.5);
}

function normalizeManualCutInterval(start, end, maxAlong) {
  const a = Math.max(0, Math.min(maxAlong, Math.min(Number(start), Number(end))));
  const b = Math.max(0, Math.min(maxAlong, Math.max(Number(start), Number(end))));
  if (!Number.isFinite(a) || !Number.isFinite(b) || b - a <= 0.5) return null;
  return { startMm: a, endMm: b };
}

function mergeManualCutIntervals(intervals, maxAlong) {
  const normalized = (Array.isArray(intervals) ? intervals : [])
    .map(seg => normalizeManualCutInterval(seg && seg.startMm, seg && seg.endMm, maxAlong))
    .filter(Boolean)
    .sort((a, b) => a.startMm - b.startMm || a.endMm - b.endMm);
  const merged = [];
  for (const seg of normalized) {
    const last = merged[merged.length - 1];
    if (last && seg.startMm <= last.endMm + 0.5) {
      last.endMm = Math.max(last.endMm, seg.endMm);
    } else {
      merged.push({ startMm: seg.startMm, endMm: seg.endMm });
    }
  }
  return merged;
}

function subtractManualCutIntervals(baseIntervals, blockedIntervals, maxAlong) {
  const blocked = mergeManualCutIntervals(blockedIntervals, maxAlong);
  let safe = mergeManualCutIntervals(baseIntervals, maxAlong);
  for (const block of blocked) {
    const next = [];
    for (const seg of safe) {
      if (block.endMm <= seg.startMm + 0.5 || block.startMm >= seg.endMm - 0.5) {
        next.push(seg);
        continue;
      }
      const left = normalizeManualCutInterval(seg.startMm, Math.min(block.startMm, seg.endMm), maxAlong);
      const right = normalizeManualCutInterval(Math.max(block.endMm, seg.startMm), seg.endMm, maxAlong);
      if (left) next.push(left);
      if (right) next.push(right);
    }
    safe = next;
  }
  return safe;
}

function getManualSafeEdgeCutSegments(step, sheet) {
  if (!step || !sheet || !Array.isArray(sheet.rects)) return [];
  const direction = step.direction;
  if (direction !== 'horizontal' && direction !== 'vertical') return [];
  const pos = Number(step.position);
  if (!Number.isFinite(pos)) return [];
  const maxAlong = getCutStepMaxAlong(sheet, direction);
  const maxAcross = getCutStepMaxAcross(sheet, direction);
  if (pos <= DIM_EPS || pos >= maxAcross - DIM_EPS) return [];
  const tol = Math.max(0.5, DIM_EPS);
  const blocked = [];
  const edgeIntervals = [];
  for (const r of sheet.rects) {
    const x0 = Number(r && r.x);
    const y0 = Number(r && r.y);
    const w = Number(r && r.w);
    const h = Number(r && r.h);
    if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) continue;
    const x1 = x0 + w;
    const y1 = y0 + h;
    if (direction === 'vertical') {
      if (x0 + tol < pos && pos < x1 - tol) blocked.push({ startMm: y0, endMm: y1 });
      if (Math.abs(x0 - pos) <= tol || Math.abs(x1 - pos) <= tol) edgeIntervals.push({ startMm: y0, endMm: y1 });
    } else {
      if (y0 + tol < pos && pos < y1 - tol) blocked.push({ startMm: x0, endMm: x1 });
      if (Math.abs(y0 - pos) <= tol || Math.abs(y1 - pos) <= tol) edgeIntervals.push({ startMm: x0, endMm: x1 });
    }
  }
  const sourceSegments = getCutStepSegments(step, sheet);
  const edges = mergeManualCutIntervals(edgeIntervals, maxAlong);
  return subtractManualCutIntervals([{ startMm: 0, endMm: maxAlong }], blocked, maxAlong)
    .filter(seg => sourceSegments.some(src => cutStepRangesOverlap(seg.startMm, seg.endMm, src.startMm, src.endMm)))
    .filter(seg => edges.some(edge => cutStepRangesOverlap(seg.startMm, seg.endMm, edge.startMm, edge.endMm)));
}

function isManualCutSegmentDuplicate(step, sheet, segment) {
  const sourceSegments = getCutStepSegments(step, sheet);
  return sourceSegments.length === 1
    && Math.abs(sourceSegments[0].startMm - segment.startMm) <= 0.5
    && Math.abs(sourceSegments[0].endMm - segment.endMm) <= 0.5;
}

function createManualSafeEdgeCutStep(step, sheet, segment, displayIndex, baseSourceIndex) {
  const cloned = deepClonePlainData(step);
  const maxAlong = getCutStepMaxAlong(sheet, cloned.direction);
  const normalized = normalizeManualCutInterval(segment && segment.startMm, segment && segment.endMm, maxAlong);
  const startMm = roundDim(normalized ? normalized.startMm : 0);
  const endMm = roundDim(normalized ? normalized.endMm : maxAlong);
  cloned.lengthMm = roundDim(endMm - startMm);
  cloned.startMm = startMm;
  cloned.endMm = endMm;
  cloned.segments = [{ startMm, endMm }];
  cloned.manualCutDisplayIndex = displayIndex;
  cloned.manualCutSourceIndex = displayIndex;
  cloned.manualCutBaseSourceIndex = baseSourceIndex;
  cloned.manualCutVariant = startMm <= 0.5 && endMm >= maxAlong - 0.5 ? 'full' : 'edge-group';
  return cloned;
}

function getManualCutPlanDisplaySteps(sheet) {
  const sourceSteps = getManualCutPlanSourceSteps(sheet);
  if (!sheet || sourceSteps.length === 0) return [];
  const safeEdgeSteps = [];
  const seenSafeSegments = new Set();
  sourceSteps.forEach((step, sourceIndex) => {
    const key = getManualFullLineKey(step, sheet);
    if (!key || isFullSheetCutStep(step, sheet)) return;
    getManualSafeEdgeCutSegments(step, sheet).forEach(segment => {
      if (isManualCutSegmentDuplicate(step, sheet, segment)) return;
      const segmentKey = `${key}:${roundDim(segment.startMm)}:${roundDim(segment.endMm)}`;
      if (seenSafeSegments.has(segmentKey)) return;
      seenSafeSegments.add(segmentKey);
      safeEdgeSteps.push(createManualSafeEdgeCutStep(step, sheet, segment, sourceSteps.length + safeEdgeSteps.length, sourceIndex));
    });
  });
  const originalSteps = sourceSteps.map((step, sourceIndex) => {
    const cloned = deepClonePlainData(step);
    cloned.manualCutDisplayIndex = sourceIndex;
    cloned.manualCutSourceIndex = sourceIndex;
    return cloned;
  });
  return safeEdgeSteps.concat(originalSteps);
}

function getSheetCutPlanDisplaySteps(sheet) {
  if (isCutPlanDisabled(sheet)) return [];
  const manualSteps = getManualCutPlanDisplaySteps(sheet);
  return manualSteps.length > 0 ? manualSteps : getSheetCutPlanSteps(sheet);
}

function getCutStepDisplayIndex(step, fallbackIndex) {
  const displayIndex = Number(step && step.manualCutDisplayIndex);
  if (Number.isFinite(displayIndex)) return displayIndex;
  const sourceIndex = Number(step && step.manualCutSourceIndex);
  return Number.isFinite(sourceIndex) ? sourceIndex : fallbackIndex;
}

function getManualCutPlanSelectedSourceIndexes(sheet) {
  const selected = new Set();
  if (!isManualCutPlanEditActive(sheet)) return selected;
  getSheetCutPlanSteps(sheet).forEach((step, index) => {
    selected.add(getCutStepDisplayIndex(step, index));
  });
  return selected;
}

function isManualCutPlanStepSelected(sheet, sourceIndex) {
  return getManualCutPlanSelectedSourceIndexes(sheet).has(sourceIndex);
}

function clearManualCutPlanState(sheet) {
  if (!sheet) return false;
  const hadManualState = !!(sheet.cutPlanDisabled || sheet.manualCutPlanEditActive || sheet.manualCutPlanSourceSteps || sheet.manualCutPlanSourceMode || sheet.manualCutPlanOriginalSteps || sheet.manualCutPlanOriginalMode);
  delete sheet.cutPlanDisabled;
  delete sheet.manualCutPlanEditActive;
  delete sheet.manualCutPlanSourceSteps;
  delete sheet.manualCutPlanSourceMode;
  clearManualCutPlanOriginal(sheet);
  if (hadManualState) {
    sheet.cutPlan = null;
    sheet.cutMetrics = null;
    manualCutPlanEditToken++;
    setCutStepClickedIndex(null);
    setHoveredCutStep(null);
  }
  return hadManualState;
}

function syncManualCutPlanButton(sheet = (sheets && sheets.length > 0 ? sheets[selectedSheet] : null)) {
  const button = el('btnManualCutPlan');
  const acceptButton = el('btnAcceptManualCutPlan');
  const disableButton = el('btnDisableCutPlan');
  if (!button) return;
  const hasSheet = !!sheet;
  const disabled = isCutPlanDisabled(sheet);
  const manualActive = isManualCutPlanEditActive(sheet);
  const hasCurrentSteps = getSheetCutPlanSteps(sheet).length > 0;
  const hasSourceSteps = getManualCutPlanSourceSteps(sheet).length > 0;
  button.disabled = !hasSheet || disabled || (!hasCurrentSteps && !hasSourceSteps);
  button.textContent = manualActive ? 'Resetuj plan' : 'Zmień plan';
  if (acceptButton) {
    acceptButton.style.display = manualActive ? '' : 'none';
    acceptButton.disabled = !manualActive || getSheetCutPlanSteps(sheet).length === 0;
  }
  if (disableButton) {
    disableButton.style.display = (hasSheet && (manualActive || disabled)) ? '' : 'none';
    disableButton.disabled = !hasSheet;
    disableButton.textContent = disabled ? 'Włącz plan' : 'Wyłącz plan';
  }
}

function renderCutList(){
  const wrap = el('cutListWrap');
  const list = el('cutList');
  if (!wrap || !list) return;
  ensureCutListInteractionsBound(list);

  const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
  const disabled = isCutPlanDisabled(sheet);
  const steps = getSheetCutPlanSteps(sheet);
  const manualActive = isManualCutPlanEditActive(sheet);
  syncManualCutPlanButton(sheet);
  if (!sheet || !steps || steps.length === 0) {
    if (!sheet || sheets.length === 0) {
      wrap.style.display = 'none';
      list.innerHTML = '';
    } else {
      wrap.style.display = '';
      list.innerHTML = disabled
        ? '<div style="padding:14px 12px;color:#64748b;font-size:12px;line-height:1.5">Plan cięć został wyłączony dla tej płyty.<br><small>Kliknij „Włącz plan”, aby przywrócić linie cięcia.</small></div>'
        : manualActive
          ? '<div style="padding:14px 12px;color:#64748b;font-size:12px;line-height:1.5">Plan cięć został wyczyszczony dla tej płyty.<br><small>Klikaj linie cięcia na podglądzie w kolejności pracy stolarza.</small></div>'
          : '<div style="padding:14px 12px;color:#64748b;font-size:12px;line-height:1.5">Brak planu cięć dla tej płyty.<br><small>Kliknij "Oblicz rozkrój" ponownie, aby wygenerować plan.</small></div>';
    }
    if (hoveredCutStepIndex !== null) setHoveredCutStep(null);
    syncCutListHeightWithPreview();
    return;
  }

  wrap.style.display = '';
  const fmtMm = (v) => (typeof v === 'number' && Number.isFinite(v)) ? String(Math.round(v * 10) / 10).replace(/\.0$/, '') : '';
  const html = steps.map((s, i) => {
    const pos = (typeof s.position === 'number') ? fmtMm(s.position) : '';
    const len = (typeof s.lengthMm === 'number') ? fmtMm(s.lengthMm) : '';
    const stageNum = (typeof s.stage === 'number') ? s.stage : null;
    const isTrim = !!(s.isTrim || stageNum === 0);
    const stage = stageNum !== null ? `S${stageNum}` : '';
    const stageClass = stageNum !== null ? ` cut-step-s${Math.min(5, Math.max(0, stageNum))}` : '';
    const dirSymbol = s.direction === 'vertical' ? '↕' : '↔';
    const dirLabel = s.direction === 'vertical' ? 'pionowe' : 'poziome';
    const displayIndex = getCutStepDisplayIndex(s, i);

    const hasCutSize = typeof s.cutSizeMm === 'number' && Number.isFinite(s.cutSizeMm);
    const hasRemnant = typeof s.remnantSizeMm === 'number' && Number.isFinite(s.remnantSizeMm);
    const hasPanel = typeof s.panelW === 'number' && typeof s.panelH === 'number' && Number.isFinite(s.panelW) && Number.isFinite(s.panelH);

    const sideLabel = s.cutSide === 'far'
      ? (s.direction === 'vertical' ? 'od prawej' : 'od dołu')
      : (s.cutSide === 'near' ? (s.direction === 'vertical' ? 'od lewej' : 'od góry') : '');
    const isWasteCut = !!(s.isWasteCut);

    let mainText = `${dirSymbol} ${pos} mm`;
    let subText = '';
    if (isTrim) {
      const trimLabel = s.note ? s.note : `Obrzynanie`;
      mainText = `${dirSymbol} ${trimLabel} ${hasCutSize ? fmtMm(s.cutSizeMm) : pos} mm`;
      if (hasPanel && hasRemnant) {
        subText = `${fmtMm(s.panelW)}×${fmtMm(s.panelH)} → zost. ${fmtMm(s.remnantSizeMm)} mm`;
      }
    } else if (hasCutSize) {
      mainText = `${dirSymbol} ${isWasteCut ? 'Odpad ' : ''}${fmtMm(s.cutSizeMm)} mm`;
      const parts = [];
      if (hasPanel) parts.push(`${fmtMm(s.panelW)}×${fmtMm(s.panelH)}`);
      if (hasRemnant) parts.push(`zost. ${fmtMm(s.remnantSizeMm)} mm`);
      if (sideLabel && s.cutSide === 'far') parts.push(sideLabel);
      subText = parts.join(' → ').replace(' → od dołu', ' · od dołu').replace(' → od prawej', ' · od prawej');
    }

    const titleParts = [`Cięcie ${dirLabel}`];
    if (isTrim && s.note) titleParts.push(`(${s.note})`);
    else if (isWasteCut) titleParts.push('(odpad)');
    if (sideLabel) titleParts.push(sideLabel);
    if (hasCutSize) titleParts.push(`na przykładnicy: ${fmtMm(s.cutSizeMm)} mm`);
    if (pos !== '') titleParts.push(`poz. od 0: ${pos} mm`);
    if (len !== '') titleParts.push(`długość: ${len} mm`);
    if (hasPanel) titleParts.push(`z formatu: ${fmtMm(s.panelW)}×${fmtMm(s.panelH)} mm`);
    if (hasRemnant) titleParts.push(`zostaje: ${fmtMm(s.remnantSizeMm)} mm`);

    return `<div class="cut-step${stageClass}" data-step-index="${displayIndex}" data-cut-display-index="${i}" title="${titleParts.join(', ')}">
      <span class="cut-step-no">${i + 1}</span>
      <span class="cut-step-badge">${stage}</span>
      <span class="cut-step-info">
        <span class="cut-step-main">${mainText}</span>
        ${subText ? `<span class="cut-step-sub">${subText}</span>` : ''}
      </span>
      <span class="cut-step-len" title="Długość cięcia">${len} mm</span>
    </div>`;
  }).join('');
  list.innerHTML = html;

  syncCutListRowStates();
  syncCutListHeightWithPreview();
}

function syncCutListRowStateAtIndex(index) {
  if (index === null || index === undefined) return;
  const row = getCutListRowByIndex(index);
  if (!row) return;
  const isHovered = index === hoveredCutStepIndex;
  const isSelected = index === cutStepClickedIndex;
  row.classList.toggle('is-hovered', isHovered);
  row.classList.toggle('is-selected', isSelected);
}

function syncCutListRowStates(){
  getCutListRows().forEach(row => {
    const idx = Number(row.getAttribute('data-step-index'));
    const isHovered = Number.isFinite(idx) && idx === hoveredCutStepIndex;
    const isSelected = Number.isFinite(idx) && idx === cutStepClickedIndex;
    row.classList.toggle('is-hovered', isHovered);
    row.classList.toggle('is-selected', isSelected);
  });
}

function cloneCutPlanStepForManualPlan(step, sourceIndex, orderIndex) {
  const cloned = deepClonePlainData(step);
  cloned.manualCutDisplayIndex = sourceIndex;
  cloned.manualCutSourceIndex = sourceIndex;
  cloned.manualCutOrderIndex = orderIndex;
  return cloned;
}

function rebuildManualCutPlanMetrics(sheet) {
  if (!sheet || !sheet.cutPlan) return;
  sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
}

function startManualCutPlanEdit() {
  const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
  if (!sheet) return;
  if (isManualCutPlanConfirmed(sheet) && getManualCutPlanOriginalSteps(sheet).length > 0) {
    sheet.cutPlan = {
      mode: sheet.manualCutPlanOriginalMode || 'manual-source',
      steps: deepClonePlainData(getManualCutPlanOriginalSteps(sheet))
    };
    sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
  }
  if (isManualCutPlanEditActive(sheet)) {
    sheet.manualCutPlanEditActive = false;
    const originalSteps = getManualCutPlanOriginalSteps(sheet);
    const resetSteps = originalSteps.length > 0 ? originalSteps : sheet.manualCutPlanSourceSteps;
    if (Array.isArray(resetSteps)) {
      sheet.cutPlan = {
        mode: originalSteps.length > 0 ? (sheet.manualCutPlanOriginalMode || sheet.manualCutPlanSourceMode || 'manual-source') : (sheet.manualCutPlanSourceMode || 'manual-source'),
        steps: deepClonePlainData(resetSteps)
      };
      sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
    }
    delete sheet.manualCutPlanSourceSteps;
    delete sheet.manualCutPlanSourceMode;
    manualCutPlanEditToken++;
    setCutStepClickedIndex(null);
    setHoveredCutStep(null);
    drawSheet(sheet);
    renderCutList();
    updateSummary();
    return;
  }

  const sourceSteps = getSheetCutPlanSteps(sheet);
  if (sourceSteps.length === 0) return;
  const originalSteps = getManualCutPlanOriginalSteps(sheet);
  const manualSourceSteps = originalSteps.length > 0 ? originalSteps : sourceSteps;
  const manualSourceMode = originalSteps.length > 0
    ? (sheet.manualCutPlanOriginalMode || (sheet.cutPlan && sheet.cutPlan.mode) || 'manual-source')
    : (sheet.cutPlan && sheet.cutPlan.mode ? sheet.cutPlan.mode : 'manual-source');
  rememberManualCutPlanOriginal(sheet, manualSourceSteps, manualSourceMode);
  sheet.manualCutPlanEditActive = true;
  sheet.manualCutPlanSourceSteps = deepClonePlainData(manualSourceSteps);
  sheet.manualCutPlanSourceMode = manualSourceMode;
  sheet.cutPlan = { mode: 'manual', sourceMode: sheet.manualCutPlanSourceMode, steps: [] };
  sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
  manualCutPlanEditToken++;
  setCutStepClickedIndex(null);
  setHoveredCutStep(null);
  drawSheet(sheet);
  renderCutList();
  updateSummary();
}

function acceptManualCutPlanEdit() {
  const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
  if (!isManualCutPlanEditActive(sheet)) return;
  sheet.manualCutPlanEditActive = false;
  delete sheet.manualCutPlanSourceSteps;
  delete sheet.manualCutPlanSourceMode;
  if (sheet.cutPlan) {
    sheet.cutPlan.mode = 'manual-confirmed';
    sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
  }
  manualCutPlanEditToken++;
  setCutStepClickedIndex(null);
  setHoveredCutStep(null);
  drawSheet(sheet);
  renderCutList();
  updateSummary();
}

function toggleDisableCutPlan() {
  const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
  if (!sheet) return;
  if (isCutPlanDisabled(sheet)) {
    delete sheet.cutPlanDisabled;
    const originalSteps = getManualCutPlanOriginalSteps(sheet);
    if (originalSteps.length > 0) {
      sheet.cutPlan = {
        mode: sheet.manualCutPlanOriginalMode || 'manual-source',
        steps: deepClonePlainData(originalSteps)
      };
      sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
    } else {
      sheet.cutPlan = null;
      sheet.cutMetrics = null;
      rebuildCutPlanFromLayout(sheet);
    }
  } else {
    const sourceSteps = getManualCutPlanOriginalSteps(sheet);
    if (sourceSteps.length === 0) {
      const currentSteps = getSheetCutPlanDisplaySteps(sheet);
      if (currentSteps.length > 0) {
        rememberManualCutPlanOriginal(
          sheet,
          currentSteps,
          sheet.manualCutPlanSourceMode || (sheet.cutPlan && sheet.cutPlan.mode) || 'manual-source'
        );
      }
    }
    sheet.cutPlanDisabled = true;
    sheet.manualCutPlanEditActive = false;
    delete sheet.manualCutPlanSourceSteps;
    delete sheet.manualCutPlanSourceMode;
    sheet.cutPlan = { mode: 'disabled', steps: [] };
    sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
  }
  manualCutPlanEditToken++;
  setCutStepClickedIndex(null);
  setHoveredCutStep(null);
  drawSheet(sheet);
  renderCutList();
  renderThumbs();
  updateSummary();
}

function handleManualCutPlanStepClick(sourceIndex) {
  const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
  if (!isManualCutPlanEditActive(sheet)) return false;
  const idx = Number(sourceIndex);
  const displaySteps = getSheetCutPlanDisplaySteps(sheet);
  const displayStepIndex = displaySteps.findIndex((step, index) => getCutStepDisplayIndex(step, index) === idx);
  if (!Number.isFinite(idx) || displayStepIndex < 0) return true;
  if (isManualCutPlanStepSelected(sheet, idx)) return true;
  if (!sheet.cutPlan || !Array.isArray(sheet.cutPlan.steps)) {
    sheet.cutPlan = { mode: 'manual', sourceMode: sheet.manualCutPlanSourceMode || 'manual-source', steps: [] };
  }
  sheet.cutPlan.steps.push(cloneCutPlanStepForManualPlan(displaySteps[displayStepIndex], idx, sheet.cutPlan.steps.length));
  rebuildManualCutPlanMetrics(sheet);
  setCutStepClickedIndex(idx);
  setHoveredCutStep(idx);
  renderCutList();
  updateSummary();
  drawSheet(sheet);
  const row = getCutListRowByIndex(idx);
  if (row) row.scrollIntoView({block:'nearest'});
  return true;
}

function getCutStepSegments(step, sheet) {
  if (!step || !sheet) return [];
  const maxAlong = step.direction === 'vertical' ? sheet.sheetH : sheet.sheetW;
  const rawSegments = Array.isArray(step.segments) && step.segments.length > 0
    ? step.segments
    : [{ startMm: step.startMm, endMm: step.endMm, lengthMm: step.lengthMm }];
  const segments = [];
  for (const seg of rawSegments) {
    let start = Number.isFinite(seg && seg.startMm) ? seg.startMm : 0;
    let end = Number.isFinite(seg && seg.endMm) ? seg.endMm : 0;
    if (!Number.isFinite(start) || !Number.isFinite(end) || Math.abs(start - end) <= 0.5) {
      let fallbackLen = Number.isFinite(seg && seg.lengthMm) ? seg.lengthMm : step.lengthMm;
      if (!Number.isFinite(fallbackLen) || fallbackLen <= 0) fallbackLen = maxAlong;
      start = 0;
      end = fallbackLen;
    }
    const a = Math.max(0, Math.min(maxAlong, Math.min(start, end)));
    const b = Math.max(0, Math.min(maxAlong, Math.max(start, end)));
    if (b - a <= 0.5) continue;
    segments.push({ startMm: a, endMm: b });
  }
  return segments.length > 0 ? segments : [{ startMm: 0, endMm: maxAlong }];
}

function cutStepRangesOverlap(aStart, aEnd, bStart, bEnd) {
  return Math.min(aEnd, bEnd) - Math.max(aStart, bStart) > 0.5;
}

function getCutStepHighlightRects(sheet, stepIndex) {
  if (!sheet) return [];
  const steps = getSheetCutPlanDisplaySteps(sheet);
  const displayIndex = steps.findIndex((candidate, index) => getCutStepDisplayIndex(candidate, index) === stepIndex);
  const resolvedIndex = displayIndex >= 0 ? displayIndex : stepIndex;
  const step = steps[resolvedIndex];
  if (!step || (step.direction !== 'vertical' && step.direction !== 'horizontal')) return [];

  const maxAcross = step.direction === 'vertical' ? sheet.sheetW : sheet.sheetH;
  const pos = Math.max(0, Math.min(maxAcross, Number(step.position) || 0));
  const segments = getCutStepSegments(step, sheet);

  return segments.map(seg => {
    let before = 0;
    let after = maxAcross;
    // Uwzględniaj tylko cięcia wykonane WCZEŚNIEJ (i nie z późniejszego etapu),
    // żeby podświetlenie np. S1 pokazywało cały odcinany pas zamiast zatrzymywać się na późniejszych cięciach S3.
    for (let i = 0; i < resolvedIndex; i++) {
      const other = steps[i];
      if (!other || other.direction !== step.direction) continue;
      if (Number.isFinite(step.stage) && Number.isFinite(other.stage) && other.stage > step.stage) continue;
      const otherPos = Math.max(0, Math.min(maxAcross, Number(other.position) || 0));
      if (!Number.isFinite(otherPos) || Math.abs(otherPos - pos) <= 0.5) continue;
      const overlaps = getCutStepSegments(other, sheet).some(otherSeg => cutStepRangesOverlap(seg.startMm, seg.endMm, otherSeg.startMm, otherSeg.endMm));
      if (!overlaps) continue;
      if (otherPos < pos && otherPos > before) before = otherPos;
      if (otherPos > pos && otherPos < after) after = otherPos;
    }

    if (step.direction === 'vertical') {
      let x0 = before;
      let x1 = pos;
      if (step.cutSide === 'far' && after - pos > 0.5) {
        x0 = pos;
        x1 = after;
      } else if (step.cutSide === 'near' && pos - before > 0.5) {
        x0 = before;
        x1 = pos;
      } else if (x1 - x0 <= 0.5 && after - pos > 0.5) {
        x0 = pos;
        x1 = after;
      }
      return { x: x0, y: seg.startMm, w: Math.max(0, x1 - x0), h: Math.max(0, seg.endMm - seg.startMm) };
    }

    let y0 = pos;
    let y1 = after;
    if (step.cutSide === 'near' && pos - before > 0.5) {
      y0 = before;
      y1 = pos;
    } else if (step.cutSide === 'far' && after - pos > 0.5) {
      y0 = pos;
      y1 = after;
    } else if (y1 - y0 <= 0.5 && pos - before > 0.5) {
      y0 = before;
      y1 = pos;
    }
    return { x: seg.startMm, y: y0, w: Math.max(0, seg.endMm - seg.startMm), h: Math.max(0, y1 - y0) };
  }).filter(rect => rect.w > 0.5 && rect.h > 0.5);
}

function setCutStepClickedIndex(idx) {
  const normalized = (idx === null || idx === undefined) ? null : idx;
  const prev = cutStepClickedIndex;
  if (prev === normalized) return;
  cutStepClickedIndex = normalized;
  syncCutListRowStateAtIndex(prev);
  syncCutListRowStateAtIndex(cutStepClickedIndex);
}

function setHoveredCutStep(idx){
  const prev = hoveredCutStepIndex;
  hoveredCutStepIndex = (idx === null || idx === undefined) ? null : idx;
  if (prev !== hoveredCutStepIndex) {
    syncCutListRowStateAtIndex(prev);
  }
  syncCutListRowStateAtIndex(hoveredCutStepIndex);
  if (hoveredCutStepIndex !== null) clearDimOverlay();

  // Zresetuj poprzednie linie (przywróć kolor etapu)
  if (prev !== null) {
    const sheet = sheets && sheets.length > 0 ? sheets[selectedSheet] : null;
    const isPrevManualSelected = isManualCutPlanStepSelected(sheet, prev);
    const hideIdleManualLine = isManualCutPlanEditActive(sheet) && !isPrevManualSelected;
    document.querySelectorAll(`[id^="cutStepShadow_${prev}_"]`).forEach(function(prevShadow){
      if (!prevShadow) return;
      prevShadow.setAttribute('stroke', 'white');
      prevShadow.setAttribute('stroke-width', '5');
      prevShadow.setAttribute('opacity', hideIdleManualLine ? '0' : '0.55');
    });
    document.querySelectorAll(`[id^="cutStepLine_${prev}_"]`).forEach(function(prevEl){
      if (!prevEl) return;
      const stg = prevEl.getAttribute('data-stage');
      const baseColor = stg==='0'?'#64748b':stg==='1'?'#3b82f6':stg==='2'?'#f59e0b':stg==='3'?'#10b981':'#8b5cf6';
      prevEl.setAttribute('stroke', isPrevManualSelected ? '#78be20' : baseColor);
      prevEl.setAttribute('stroke-width', isPrevManualSelected ? '3' : '2');
      prevEl.setAttribute('stroke-dasharray', isPrevManualSelected ? 'none' : '9 5');
      prevEl.setAttribute('opacity', hideIdleManualLine ? '0' : (isPrevManualSelected ? '1' : '0.82'));
    });
  }

  // Usuń poprzednie nakładki
  const svg = el('mainSvg');
  ['cutStepDimOverlay', 'cutStepDimLabel', 'cutStepHoverBadge', 'cutStepHighlightRegion', 'cutStepMaskDefs'].forEach(function(id){
    const e = document.getElementById(id);
    if (e) e.remove();
  });

  if (hoveredCutStepIndex === null) return;

  // Rozjaśnij aktualną linię cięcia (solid, grubsza, pełny kolor etapu)
  document.querySelectorAll(`[id^="cutStepShadow_${hoveredCutStepIndex}_"]`).forEach(function(elShadow){
    if (!elShadow) return;
    elShadow.setAttribute('stroke', '#d8efb6');
    elShadow.setAttribute('stroke-width', '10');
    elShadow.setAttribute('opacity', '0.95');
  });
  document.querySelectorAll(`[id^="cutStepLine_${hoveredCutStepIndex}_"]`).forEach(function(elLine){
    if (!elLine) return;
    elLine.setAttribute('stroke', '#78be20');
    elLine.setAttribute('stroke-width', '4');
    elLine.setAttribute('stroke-dasharray', 'none');
    elLine.setAttribute('opacity', '1');
  });

  if (!svg || !sheets || !sheets[selectedSheet]) return;
  const sheet = sheets[selectedSheet];
  const stepsForDisplay = getSheetCutPlanDisplaySteps(sheet);
  const displayIndex = stepsForDisplay.findIndex((candidate, index) => getCutStepDisplayIndex(candidate, index) === hoveredCutStepIndex);
  const resolvedHoverIndex = displayIndex >= 0 ? displayIndex : hoveredCutStepIndex;
  const step = stepsForDisplay[resolvedHoverIndex];
  if (!step) return;

  const sc  = svgScale || 1;
  const ox  = typeof svgOffsetX !== 'undefined' ? svgOffsetX : (svgPadding || 90);
  const oy  = typeof svgOffsetY !== 'undefined' ? svgOffsetY : (svgPadding || 90);
  const shW = sheet.sheetW * sc;
  const shH = sheet.sheetH * sc;
  const svgBox = svg && svg.viewBox && svg.viewBox.baseVal ? svg.viewBox.baseVal : null;
  const svgW = svgBox && svgBox.width ? svgBox.width : (svg.clientWidth || (ox + shW + ox));
  const svgH = svgBox && svgBox.height ? svgBox.height : (svg.clientHeight || (oy + shH + oy));
  const highlightRects = getCutStepHighlightRects(sheet, hoveredCutStepIndex).map(rect => ({
    mmX: rect.x,
    mmY: rect.y,
    mmW: rect.w,
    mmH: rect.h,
    x: ox + rect.x * sc,
    y: oy + rect.y * sc,
    w: rect.w * sc,
    h: rect.h * sc
  })).filter(rect => rect.w > 0.5 && rect.h > 0.5);
  const primaryRect = highlightRects.reduce((best, rect) => {
    if (!best) return rect;
    return (rect.mmW * rect.mmH) > (best.mmW * best.mmH) ? rect : best;
  }, null);
  if (highlightRects.length === 0) return;

  // Prostokąt podświetlonego obszaru (kawałek który ZOSTAJE po cięciu)
  // 1. Maska SVG: biała = przyciemniony obszar, czarna = okno (bez przyciemnienia)
  const defs = document.createElementNS('http://www.w3.org/2000/svg', 'defs');
  defs.setAttribute('id', 'cutStepMaskDefs');
  if (!document.getElementById('cutStepDimArrow')) {
    const marker = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    marker.setAttribute('id', 'cutStepDimArrow');
    marker.setAttribute('markerWidth', '8');
    marker.setAttribute('markerHeight', '8');
    marker.setAttribute('refX', '6');
    marker.setAttribute('refY', '3');
    marker.setAttribute('orient', 'auto');
    const markerPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    markerPath.setAttribute('d', 'M0,0 L0,6 L6,3 z');
    markerPath.setAttribute('fill', '#166534');
    marker.appendChild(markerPath);
    defs.appendChild(marker);

    const markerRev = document.createElementNS('http://www.w3.org/2000/svg', 'marker');
    markerRev.setAttribute('id', 'cutStepDimArrowRev');
    markerRev.setAttribute('markerWidth', '8');
    markerRev.setAttribute('markerHeight', '8');
    markerRev.setAttribute('refX', '0');
    markerRev.setAttribute('refY', '3');
    markerRev.setAttribute('orient', 'auto');
    const markerRevPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    markerRevPath.setAttribute('d', 'M6,0 L6,6 L0,3 z');
    markerRevPath.setAttribute('fill', '#166534');
    markerRev.appendChild(markerRevPath);
    defs.appendChild(markerRev);
  }
  const mask = document.createElementNS('http://www.w3.org/2000/svg', 'mask');
  mask.setAttribute('id', 'cutStepDimMask');

  const maskFull = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  maskFull.setAttribute('x', ox - 2);
  maskFull.setAttribute('y', oy - 2);
  maskFull.setAttribute('width', shW + 4);
  maskFull.setAttribute('height', shH + 4);
  maskFull.setAttribute('fill', 'white');
  mask.appendChild(maskFull);

  for (const rect of highlightRects) {
    if (rect.w <= 2 || rect.h <= 2) continue;
    const maskCutout = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    maskCutout.setAttribute('x', rect.x);
    maskCutout.setAttribute('y', rect.y);
    maskCutout.setAttribute('width', rect.w);
    maskCutout.setAttribute('height', rect.h);
    maskCutout.setAttribute('fill', 'black');
    mask.appendChild(maskCutout);
  }

  defs.appendChild(mask);
  svg.insertBefore(defs, svg.firstChild);

  // 2. Nakładka przyciemniająca z maską (nie zakrywa obszaru podświetlonego)
  const dimOverlay = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  dimOverlay.setAttribute('id', 'cutStepDimOverlay');
  dimOverlay.setAttribute('x', ox);
  dimOverlay.setAttribute('y', oy);
  dimOverlay.setAttribute('width', shW);
  dimOverlay.setAttribute('height', shH);
  dimOverlay.setAttribute('fill', 'rgba(15,23,42,0.45)');
  dimOverlay.setAttribute('mask', 'url(#cutStepDimMask)');
  dimOverlay.setAttribute('pointer-events', 'none');
  svg.appendChild(dimOverlay);

  const regionGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  regionGroup.setAttribute('id', 'cutStepHighlightRegion');
  regionGroup.setAttribute('pointer-events', 'none');
  for (const rect of highlightRects) {
    const region = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    region.setAttribute('x', rect.x);
    region.setAttribute('y', rect.y);
    region.setAttribute('width', rect.w);
    region.setAttribute('height', rect.h);
    region.setAttribute('fill', '#78be20');
    region.setAttribute('fill-opacity', '0.18');
    region.setAttribute('stroke', '#5a9c18');
    region.setAttribute('stroke-width', '1.5');
    region.setAttribute('stroke-opacity', '0.58');
    regionGroup.appendChild(region);
  }
  svg.appendChild(regionGroup);

  if (!primaryRect) return;

  const labelGroup = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  labelGroup.setAttribute('id', 'cutStepDimLabel');
  labelGroup.setAttribute('pointer-events', 'none');
  const COL = '#166534';
  const SW = 1.5;
  const FS = 12;
  const OFF = Math.max(20, Math.min(34, 28 * Math.max(0.85, Math.min(sc, 1))));
  const EXT = 6;

  function addLine(x1, y1, x2, y2) {
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    l.setAttribute('x1', x1);
    l.setAttribute('y1', y1);
    l.setAttribute('x2', x2);
    l.setAttribute('y2', y2);
    l.setAttribute('stroke', COL);
    l.setAttribute('stroke-width', SW);
    labelGroup.appendChild(l);
  }

  function addDimLine(x1, y1, x2, y2) {
    const l = document.createElementNS('http://www.w3.org/2000/svg', 'line');
    l.setAttribute('x1', x1);
    l.setAttribute('y1', y1);
    l.setAttribute('x2', x2);
    l.setAttribute('y2', y2);
    l.setAttribute('stroke', COL);
    l.setAttribute('stroke-width', SW);
    l.setAttribute('marker-start', 'url(#cutStepDimArrowRev)');
    l.setAttribute('marker-end', 'url(#cutStepDimArrow)');
    labelGroup.appendChild(l);
  }

  function addLabel(txt, cx, cy, rotated) {
    const tw = txt.length * FS * 0.62 + 12;
    const th = FS + 8;
    const bg = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    bg.setAttribute('x', cx - tw / 2);
    bg.setAttribute('y', cy - th / 2);
    bg.setAttribute('width', tw);
    bg.setAttribute('height', th);
    bg.setAttribute('fill', '#ffffff');
    bg.setAttribute('fill-opacity', '0.96');
    bg.setAttribute('stroke', '#d8efb6');
    bg.setAttribute('stroke-width', '1');
    bg.setAttribute('rx', '4');
    if (rotated) bg.setAttribute('transform', 'rotate(-90 ' + cx + ' ' + cy + ')');
    labelGroup.appendChild(bg);

    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', cx);
    t.setAttribute('y', cy);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'middle');
    t.setAttribute('font-family', 'Inter, sans-serif');
    t.setAttribute('font-size', FS);
    t.setAttribute('font-weight', '700');
    t.setAttribute('fill', COL);
    if (rotated) t.setAttribute('transform', 'rotate(-90 ' + cx + ' ' + cy + ')');
    t.textContent = txt;
    labelGroup.appendChild(t);
  }

  const px = primaryRect.x;
  const py = primaryRect.y;
  const pw = primaryRect.w;
  const ph = primaryRect.h;
  const widthLabel = Math.round(primaryRect.mmW) + ' mm';
  const heightLabel = Math.round(primaryRect.mmH) + ' mm';
  const canShowWidthBelow = (svgH - (py + ph)) >= OFF + EXT + 10;
  const canShowWidthAbove = !canShowWidthBelow && py >= OFF + EXT + 10;
  if (pw > 18 && (canShowWidthBelow || canShowWidthAbove)) {
    const dimY = canShowWidthBelow ? (py + ph + OFF) : (py - OFF);
    const extY = canShowWidthBelow ? (dimY - EXT) : (dimY + EXT);
    addLine(px, canShowWidthBelow ? (py + ph) : py, px, extY);
    addLine(px + pw, canShowWidthBelow ? (py + ph) : py, px + pw, extY);
    addDimLine(px, dimY, px + pw, dimY);
    addLabel(widthLabel, px + pw / 2, dimY, false);
  }

  const canShowHeightRight = (svgW - (px + pw)) >= OFF + EXT + 10;
  const canShowHeightLeft = !canShowHeightRight && px >= OFF + EXT + 10;
  if (ph > 18 && (canShowHeightRight || canShowHeightLeft)) {
    const dimX = canShowHeightRight ? (px + pw + OFF) : (px - OFF);
    const extX = canShowHeightRight ? (dimX - EXT) : (dimX + EXT);
    addLine(canShowHeightRight ? (px + pw) : px, py, extX, py);
    addLine(canShowHeightRight ? (px + pw) : px, py + ph, extX, py + ph);
    addDimLine(dimX, py, dimX, py + ph);
    addLabel(heightLabel, dimX, py + ph / 2, true);
  }

  svg.appendChild(labelGroup);

}
const el = id => document.getElementById(id);
const uid = () => Date.now().toString(36)+Math.random().toString(36).slice(2,8);
function getColor(i){ return COLORS[i % COLORS.length]; }

function syncCutListHeightWithPreview() {
  const sidebar = document.querySelector('.panel-right-sidebar');
  const leftPanel = document.querySelector('.panel-left');
  const previewCard = document.querySelector('.panel-preview-card');
  if (!previewCard) return;

  const previewRect = previewCard.getBoundingClientRect();
  const previewHeight = Math.round(previewRect.height || 0);
  const isSidebarDesktop = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(min-width: 1200px)').matches;
  const isLeftPanelDesktop = typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(min-width: 1101px)').matches;

  if (sidebar) {
    if (isSidebarDesktop && previewHeight > 0) {
      sidebar.style.height = `${previewHeight}px`;
      sidebar.style.maxHeight = `${previewHeight}px`;
    } else {
      sidebar.style.height = '';
      sidebar.style.maxHeight = '';
    }
  }

  if (leftPanel) {
    if (isLeftPanelDesktop && previewHeight > 0) {
      leftPanel.style.height = `${previewHeight}px`;
      leftPanel.style.maxHeight = `${previewHeight}px`;
    } else {
      leftPanel.style.height = '';
      leftPanel.style.maxHeight = '';
    }
  }
}

let _calcTimerHandle = null;
let _calcTimerStart = 0;
let _calcTimerLastShownText = '';

function getCalculationTimerNowMs() {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function formatCalculationElapsedSeconds(elapsedMs) {
  return String(Math.floor(Math.max(0, elapsedMs) / 1000));
}

function updateCalculationTimerSubtitle(subtitle) {
  if (!subtitle) return;
  const secondsText = formatCalculationElapsedSeconds(getCalculationTimerNowMs() - _calcTimerStart);
  if (secondsText === _calcTimerLastShownText) return;
  _calcTimerLastShownText = secondsText;
  subtitle.textContent = 'Przygotowuję najlepszy układ formatek… ' + secondsText + 's';
}

function setCalculationUiState(isBusy, options = {}) {
  const busy = !!isBusy;
  const button = el('btnCalculate');
  const overlay = el('canvasLoadingOverlay');
  const hint = el('canvasHint');
  const subtitle = el('loadingSubtitle');
  const buttonLabel = options && options.buttonLabel ? String(options.buttonLabel) : 'Trwa obliczanie';

  if (button) {
    if (!button.dataset.defaultLabel) button.dataset.defaultLabel = button.innerHTML;
    button.disabled = busy;
    button.classList.toggle('is-busy', busy);
    button.setAttribute('aria-busy', busy ? 'true' : 'false');
    button.innerHTML = busy
      ? `<span class="btn-loading-label"><span class="btn-spinner"></span><span>${escapeHtml(buttonLabel)}</span></span>`
      : button.dataset.defaultLabel;
  }

  if (overlay) {
    overlay.classList.toggle('visible', busy);
    overlay.setAttribute('aria-hidden', busy ? 'false' : 'true');
  }

  if (hint && busy) {
    hint.style.display = 'none';
  }

  if (_calcTimerHandle !== null) {
    clearInterval(_calcTimerHandle);
    _calcTimerHandle = null;
  }
  _calcTimerLastShownText = '';

  if (busy && subtitle) {
    _calcTimerStart = getCalculationTimerNowMs();
    updateCalculationTimerSubtitle(subtitle);
    _calcTimerHandle = setInterval(() => updateCalculationTimerSubtitle(subtitle), 1000);
  } else if (!busy && subtitle) {
    subtitle.textContent = 'Przygotowuję najlepszy układ formatek na dostępnych płytach.';
  }
}

// Draft row management
function createItemDraftRow() {
  return {
    id: uid(),
    name: '',
    w: '',
    h: '',
    qty: '1',
    edges: cloneEdges(),
    grain: normalizeItemGrainDirection(newGrain || 'horizontal'),
    showEdges: false
  };
}

function createSheetDraftRow() {
  return {
    id: uid(),
    w: '',
    h: '',
    qty: '1'
  };
}

function isItemDraftRowValid(row) {
  return parseDim(row && row.w, 0) >= 1 && parseDim(row && row.h, 0) >= 1;
}

function isSheetDraftRowValid(row) {
  return parseDim(row && row.w, 0) >= 100 && parseDim(row && row.h, 0) >= 100;
}

function isSheetDraftRowEmpty(row) {
  return !String(row && row.w || '').trim()
  && !String(row && row.h || '').trim()
  && String(row && row.qty || '1').trim() === '1';
}

function captureDraftInputState(rowAttributeName) {
  const active = document.activeElement;
  if (!active || active.tagName !== 'INPUT') return null;
  const field = active.getAttribute('data-draft-field');
  if (!field) return null;
  const row = active.closest(`[${rowAttributeName}]`);
  if (!row) return null;
  let selectionStart = null;
  let selectionEnd = null;
  try {
    selectionStart = typeof active.selectionStart === 'number' ? active.selectionStart : null;
    selectionEnd = typeof active.selectionEnd === 'number' ? active.selectionEnd : null;
  } catch (err) {
    recordSolverDiagnostic('captureDraftInputState.selection', err);
  }
  return {
    rowId: row.getAttribute(rowAttributeName),
    field,
    selectionStart,
    selectionEnd
  };
}

function restoreDraftInputState(rowAttributeName, state) {
  if (!state || !state.rowId || !state.field) return;
  const input = document.querySelector(`[${rowAttributeName}="${state.rowId}"] [data-draft-field="${state.field}"]`);
  if (!input) return;
  try {
    input.focus({ preventScroll: true });
  } catch (_) {
    input.focus();
  }
  if (typeof state.selectionStart === 'number' && typeof state.selectionEnd === 'number') {
    try {
      input.setSelectionRange(state.selectionStart, state.selectionEnd);
    } catch (err) {
      recordSolverDiagnostic('restoreDraftInputState.selection', err);
    }
  }
}

function isItemDraftRowEmpty(row) {
  const edges = cloneEdges(row && row.edges);
  return !String(row && row.name || '').trim()
  && !String(row && row.w || '').trim()
  && !String(row && row.h || '').trim()
  && String(row && row.qty || '1').trim() === '1'
  && !edges.l && !edges.r && !edges.t && !edges.b
  && normalizeItemGrainDirection(row && row.grain) === 'horizontal';
}

function ensureItemDraftRows() {
  if (!Array.isArray(itemDraftRows)) {
    itemDraftRows = [];
  } else {
    itemDraftRows = itemDraftRows.filter(row => row && typeof row === 'object');
  }
  if (itemDraftRows.length === 0) {
    itemDraftRows = [createItemDraftRow()];
    return;
  }
  const preferredRow = itemDraftRows.find(row => !isItemDraftRowEmpty(row) || !!row.showEdges) || itemDraftRows[0];
  const normalizedRow = createItemDraftRow();
  normalizedRow.id = preferredRow && preferredRow.id ? preferredRow.id : normalizedRow.id;
  normalizedRow.name = String(preferredRow && preferredRow.name || '');
  normalizedRow.w = String(preferredRow && preferredRow.w || '');
  normalizedRow.h = String(preferredRow && preferredRow.h || '');
  normalizedRow.qty = String(preferredRow && preferredRow.qty || '1');
  normalizedRow.edges = cloneEdges(preferredRow && preferredRow.edges);
  normalizedRow.grain = normalizeItemGrainDirection(preferredRow && preferredRow.grain);
  normalizedRow.showEdges = !!(preferredRow && preferredRow.showEdges) || normalizedRow.edges.l || normalizedRow.edges.r || normalizedRow.edges.t || normalizedRow.edges.b;
  itemDraftRows = [normalizedRow];
}

function ensureSheetDraftRows() {
  if (!Array.isArray(sheetDraftRows)) {
    sheetDraftRows = [];
  } else {
    sheetDraftRows = sheetDraftRows.filter(row => row && typeof row === 'object');
  }
  if (sheetDraftRows.length === 0) {
    sheetDraftRows = [createSheetDraftRow()];
    return;
  }
  const preferredRow = sheetDraftRows.find(row => String(row && row.w || '').trim() || String(row && row.h || '').trim()) || sheetDraftRows[0];
  const normalizedRow = createSheetDraftRow();
  normalizedRow.id = preferredRow && preferredRow.id ? preferredRow.id : normalizedRow.id;
  normalizedRow.w = String(preferredRow && preferredRow.w || '');
  normalizedRow.h = String(preferredRow && preferredRow.h || '');
  normalizedRow.qty = String(preferredRow && preferredRow.qty || '1');
  sheetDraftRows = [normalizedRow];
}

function getItemDraftRow(rowId) {
  return itemDraftRows.find(row => row.id === rowId);
}

function getSheetDraftRow(rowId) {
  return sheetDraftRows.find(row => row.id === rowId);
}

function getGroupedAvailableSheets() {
  const groups = [];
  const map = new Map();
  (availableSheets || []).forEach(sheet => {
    if (!sheet) return;
    const settings = getSheetGrainSettings(sheet);
    const key = `${roundDim(sheet.w)}x${roundDim(sheet.h)}_${String(sheet.name || '')}_${settings.enabled ? 1 : 0}_${settings.direction}_${sheet.type || 'custom'}`;
    let group = map.get(key);
    if (!group) {
      group = {
        ids: [],
        groupId: '',
        w: String(roundDim(sheet.w)),
        h: String(roundDim(sheet.h)),
        qty: 0,
        name: String(sheet.name || ''),
        type: sheet.type || 'custom',
        grainEnabled: settings.enabled,
        grainDir: settings.direction
      };
      map.set(key, group);
      groups.push(group);
    }
    group.ids.push(sheet.id);
    group.qty += 1;
  });
  groups.forEach(group => {
    group.groupId = group.ids.join(',');
  });
  return groups;
}

function getSheetGroupById(groupId) {
  const ids = new Set(String(groupId || '').split(',').filter(Boolean));
  return (availableSheets || []).filter(sheet => ids.has(sheet.id));
}

function toggleItemGroupOptions(groupId, triggerEl) {
  const group = itemGroups.find(entry => entry.id === groupId);
  if (!group) return;
  const shouldOpen = !group.showOptions;
  const savedRect = (shouldOpen && triggerEl) ? triggerEl.getBoundingClientRect() : null;
  closeAllItemOptionEditors();
  group.showOptions = shouldOpen;
  renderItemEntryRows();
  if (shouldOpen && savedRect) {
    requestAnimationFrame(() => positionItemOptionsPanelByRect(savedRect));
  }
}

function closeAllItemOptionEditors() {
  (itemGroups || []).forEach(group => {
    if (!group) return;
    group.showOptions = false;
  });
  (itemDraftRows || []).forEach(row => {
    if (!row) return;
    row.showEdges = false;
  });
}
function positionItemOptionsPanelByRect(btnRect) {
  const wrap = el('itemOptionsWrap');
  if (!wrap || !wrap.classList.contains('visible')) return;
  const panelW = 224;
  const gap = 8;
  let left = btnRect.right + gap;
  let top = btnRect.top;
  if (left + panelW > window.innerWidth - gap) {
    left = btnRect.left - panelW - gap;
  }
  left = Math.max(gap, left);
  const panelH = wrap.offsetHeight || 300;
  if (top + panelH > window.innerHeight - gap) {
    top = window.innerHeight - panelH - gap;
  }
  top = Math.max(gap, top);
  wrap.style.left = left + 'px';
  wrap.style.top = top + 'px';
}


function renderItemOptionsPanel() {
  const wrap = el('itemOptionsWrap');
  const host = el('itemOptionsHost');
  if (!host) return;

  const activeGroup = (itemGroups || []).find(group => group && group.showOptions);
  const activeDraft = activeGroup ? null : (itemDraftRows || []).find(row => row && row.showEdges);

  if (!activeGroup && !activeDraft) {
    if (wrap) wrap.classList.remove('visible');
    host.classList.remove('visible');
    host.innerHTML = '';
    return;
  }

  if (activeGroup) {
    const edges = cloneEdges(activeGroup.edges);
    const grain = normalizeItemGrainDirection(activeGroup.grain);
    const groupName = String(activeGroup.name || '').trim();
    const groupIdAttr = escapeHtml(activeGroup.id);
    const groupIdJs = escapeJsStringForHtmlAttribute(activeGroup.id);
    const subtitle = `${groupName ? `${escapeHtml(groupName)} • ` : ''}${escapeHtml(activeGroup.w)} × ${escapeHtml(activeGroup.h)} mm • ${escapeHtml(activeGroup.qty || 1)} szt.`;
    host.innerHTML = `
      <div class="item-options-card" data-item-group-options-for="${groupIdAttr}">
        <div class="item-options-card-header">
          <div class="item-options-card-heading">
            <div class="item-options-card-title">Opcje formatki</div>
            <div class="item-options-card-subtitle">${subtitle}</div>
          </div>
          <button type="button" class="draft-options-toggle" onclick="toggleItemGroupOptions('${groupIdJs}')" title="Zamknij">✕</button>
        </div>
        <div class="draft-options-panel">
          <div class="draft-options-group">
            <div class="draft-options-title">Nazwa</div>
            <div class="draft-options-inline">
              <input type="text" class="draft-cell-input" data-group-field="name" value="${escapeHtml(activeGroup.name)}" oninput="previewItemGroupName('${groupIdJs}', this.value)" onblur="scheduleCommitItemGroupEdit('${groupIdJs}')" onkeydown="handleItemGroupKeydown(event, '${groupIdJs}')">
            </div>
          </div>
          <div class="draft-options-group">
            <div class="draft-options-title">Okleina</div>
            <div class="draft-options-inline draft-options-inline--nowrap">
              <label class="edge-label ${edges.l ? 'active' : ''}" onclick="toggleGroupEdge('${groupIdJs}','l')">L:<span data-group-edge-value="l">${escapeHtml(activeGroup.h)}mm</span></label>
              <label class="edge-label ${edges.r ? 'active' : ''}" onclick="toggleGroupEdge('${groupIdJs}','r')">P:<span data-group-edge-value="r">${escapeHtml(activeGroup.h)}mm</span></label>
              <label class="edge-label ${edges.t ? 'active' : ''}" onclick="toggleGroupEdge('${groupIdJs}','t')">G:<span data-group-edge-value="t">${escapeHtml(activeGroup.w)}mm</span></label>
              <label class="edge-label ${edges.b ? 'active' : ''}" onclick="toggleGroupEdge('${groupIdJs}','b')">D:<span data-group-edge-value="b">${escapeHtml(activeGroup.w)}mm</span></label>
            </div>
            <div class="edge-buttons">
              <button type="button" class="btn btn-outline" onclick="setAllGroupEdges('${groupIdJs}', true)">Wsz.</button>
              <button type="button" class="btn btn-outline" onclick="setAllGroupEdges('${groupIdJs}', false)">Brak</button>
            </div>
          </div>
          ${sheetGrainEnabled ? `
          <div class="draft-options-group">
            <div class="draft-options-title">Usłojenie</div>
            <div class="draft-options-inline">
              <button type="button" class="grain-btn ${grain === 'horizontal' ? 'active' : ''}" onclick="setGroupGrain('${groupIdJs}','horizontal')">→ Poziome</button>
              <button type="button" class="grain-btn ${grain === 'vertical' ? 'active' : ''}" onclick="setGroupGrain('${groupIdJs}','vertical')">↓ Pionowe</button>
              <button type="button" class="grain-btn ${grain === 'any' ? 'active' : ''}" onclick="setGroupGrain('${groupIdJs}','any')">⟲ Obojętnie</button>
            </div>
          </div>` : ''}
          <div class="draft-options-actions">
            <button type="button" class="btn btn-primary" onclick="confirmItemGroupOptions('${groupIdJs}')">OK</button>
          </div>
        </div>
      </div>`;
    if (wrap) wrap.classList.add('visible');
    host.classList.add('visible');
    return;
  }

  const row = activeDraft;
  const edges = cloneEdges(row.edges);
  const grain = normalizeItemGrainDirection(row.grain);
  const w = parseDim(row.w, 0);
  const h = parseDim(row.h, 0);
  const rowName = String(row.name || '').trim();
  const rowIdAttr = escapeHtml(row.id);
  const rowIdJs = escapeJsStringForHtmlAttribute(row.id);
  const subtitle = `${rowName ? `${escapeHtml(rowName)} • ` : ''}${w > 0 ? escapeHtml(w) : '—'} × ${h > 0 ? escapeHtml(h) : '—'} mm • ${escapeHtml(row.qty || 1)} szt.`;
  host.innerHTML = `
    <div class="item-options-card" data-item-draft-options-for="${rowIdAttr}">
      <div class="item-options-card-header">
        <div class="item-options-card-heading">
          <div class="item-options-card-title">Opcje nowej formatki</div>
          <div class="item-options-card-subtitle">${subtitle}</div>
        </div>
        <button type="button" class="draft-options-toggle" onclick="toggleItemDraftEdges('${rowIdJs}')" title="Zamknij">✕</button>
      </div>
      <div class="draft-options-panel">
        <div class="draft-options-group">
          <div class="draft-options-title">Nazwa</div>
          <div class="draft-options-inline">
            <input type="text" class="draft-cell-input" data-draft-field="name" value="${escapeHtml(row.name)}" oninput="updateItemDraftField('${rowIdJs}','name', this.value)" onblur="finalizeItemDraftRow('${rowIdJs}')" onkeydown="handleItemDraftKeydown(event, '${rowIdJs}')">
          </div>
        </div>
        <div class="draft-options-group">
          <div class="draft-options-title">Okleina</div>
          <div class="draft-options-inline draft-options-inline--nowrap">
            <label class="edge-label ${edges.l ? 'active' : ''}" onclick="toggleItemDraftEdge('${rowIdJs}','l')">L:<span data-draft-edge-value="l">${h > 0 ? `${escapeHtml(h)}mm` : '--'}</span></label>
            <label class="edge-label ${edges.r ? 'active' : ''}" onclick="toggleItemDraftEdge('${rowIdJs}','r')">P:<span data-draft-edge-value="r">${h > 0 ? `${escapeHtml(h)}mm` : '--'}</span></label>
            <label class="edge-label ${edges.t ? 'active' : ''}" onclick="toggleItemDraftEdge('${rowIdJs}','t')">G:<span data-draft-edge-value="t">${w > 0 ? `${escapeHtml(w)}mm` : '--'}</span></label>
            <label class="edge-label ${edges.b ? 'active' : ''}" onclick="toggleItemDraftEdge('${rowIdJs}','b')">D:<span data-draft-edge-value="b">${w > 0 ? `${escapeHtml(w)}mm` : '--'}</span></label>
          </div>
          <div class="edge-buttons">
            <button type="button" class="btn btn-outline" onclick="setAllItemDraftEdges('${rowIdJs}', true)">Wsz.</button>
            <button type="button" class="btn btn-outline" onclick="setAllItemDraftEdges('${rowIdJs}', false)">Brak</button>
          </div>
        </div>
        ${sheetGrainEnabled ? `
        <div class="draft-options-group">
          <div class="draft-options-title">Usłojenie</div>
          <div class="draft-options-inline">
            <button type="button" class="grain-btn ${grain === 'horizontal' ? 'active' : ''}" onclick="setItemDraftGrain('${rowIdJs}','horizontal')">→ Poziome</button>
            <button type="button" class="grain-btn ${grain === 'vertical' ? 'active' : ''}" onclick="setItemDraftGrain('${rowIdJs}','vertical')">↓ Pionowe</button>
            <button type="button" class="grain-btn ${grain === 'any' ? 'active' : ''}" onclick="setItemDraftGrain('${rowIdJs}','any')">⟲ Obojętnie</button>
          </div>
        </div>` : ''}
        <div class="draft-options-actions">
          <button type="button" class="btn btn-primary" onclick="confirmItemDraftOptions('${rowIdJs}')">OK</button>
        </div>
      </div>
    </div>`;
  if (wrap) wrap.classList.add('visible');
  host.classList.add('visible');
}

function previewItemGroupField(groupId, field, value) {
  if (field !== 'w' && field !== 'h') return;
  const row = document.querySelector(`[data-item-group-id="${groupId}"]`);
  const optionsRoot = document.querySelector(`[data-item-group-options-for="${groupId}"]`);
  if (!row || !optionsRoot) return;
  const wInput = row.querySelector('[data-group-field="w"]');
  const hInput = row.querySelector('[data-group-field="h"]');
  const w = parseDim(field === 'w' ? value : (wInput && wInput.value), 0);
  const h = parseDim(field === 'h' ? value : (hInput && hInput.value), 0);
  optionsRoot.querySelectorAll('[data-group-edge-value="l"], [data-group-edge-value="r"]').forEach(span => {
    span.textContent = h > 0 ? `${h}mm` : '--';
  });
  optionsRoot.querySelectorAll('[data-group-edge-value="t"], [data-group-edge-value="b"]').forEach(span => {
    span.textContent = w > 0 ? `${w}mm` : '--';
  });
}

function previewItemGroupName(groupId, value) {
  const group = itemGroups.find(entry => entry.id === groupId);
  if (!group) return;
  group.name = String(value == null ? '' : value);
}

function confirmItemGroupOptions(groupId) {
  const active = document.activeElement;
  if (active && typeof active.blur === 'function') active.blur();
  applyItemGroupEdit(groupId, { closeOptions: true });
}

function confirmItemDraftOptions(rowId) {
  const active = document.activeElement;
  if (active && typeof active.blur === 'function') active.blur();
  finalizeItemDraftRow(rowId, true, true);
}

function applyItemGroupEdit(groupId, options = null) {
  const closeOptions = !!(options && options.closeOptions);
  const group = itemGroups.find(entry => entry.id === groupId);
  const row = document.querySelector(`[data-item-group-id="${groupId}"]`);
  if (!group || !row) return;
  const optionsRoot = document.querySelector(`[data-item-group-options-for="${groupId}"]`);
  const nameInput = optionsRoot ? optionsRoot.querySelector('[data-group-field="name"]') : null;
  const wInput = row.querySelector('[data-group-field="w"]');
  const hInput = row.querySelector('[data-group-field="h"]');
  const qtyInput = row.querySelector('[data-group-field="qty"]');
  const name = String(nameInput && nameInput.value || '').trim();
  const w = parseDim(wInput && wInput.value, group.w);
  const h = parseDim(hInput && hInput.value, group.h);
  const qty = Math.max(1, Math.round(Number(qtyInput && qtyInput.value) || group.qty || 1));
  if (w < 1 || h < 1) {
    refreshList();
    return;
  }
  group.name = name;
  group.w = roundDim(w);
  group.h = roundDim(h);
  group.qty = qty;
  const newKey = getGroupKey(group.w, group.h, group.edges, group.grain, group.name);
  const duplicate = itemGroups.find(entry => entry.id !== groupId && getItemGroupLookupKey(entry) === newKey);
  if (duplicate) {
    duplicate.qty += group.qty;
    itemGroups = itemGroups.filter(entry => entry.id !== groupId);
  } else {
    group.key = newKey;
  }
  if (closeOptions) closeAllItemOptionEditors();
  commitItemStateChange('item-edited');
}

function scheduleCommitItemGroupEdit(groupId, force = false) {
  setTimeout(() => {
    const row = document.querySelector(`[data-item-group-id="${groupId}"]`);
    const optionsRoot = document.querySelector(`[data-item-group-options-for="${groupId}"]`);
    const active = document.activeElement;
    if (!force && ((row && active && row.contains(active)) || (optionsRoot && active && optionsRoot.contains(active)))) return;
    applyItemGroupEdit(groupId);
  }, 0);
}

function handleItemGroupKeydown(event, groupId) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  if (event.target && typeof event.target.blur === 'function') event.target.blur();
  scheduleCommitItemGroupEdit(groupId, true);
}

function applySheetGroupEdit(groupId) {
  const row = document.querySelector(`[data-sheet-group-id="${groupId}"]`);
  const sourceSheets = getSheetGroupById(groupId);
  if (!row || sourceSheets.length === 0) {
    syncSheetManagementUi();
    return;
  }
  const base = sourceSheets[0];
  const wInput = row.querySelector('[data-sheet-group-field="w"]');
  const hInput = row.querySelector('[data-sheet-group-field="h"]');
  const qtyInput = row.querySelector('[data-sheet-group-field="qty"]');
  const w = parseDim(wInput && wInput.value, base.w);
  const h = parseDim(hInput && hInput.value, base.h);
  const qty = Math.max(1, Math.min(50, Math.round(Number(qtyInput && qtyInput.value) || sourceSheets.length || 1)));
  if (w < 100 || h < 100) {
    syncSheetManagementUi();
    return;
  }
  const ids = new Set(sourceSheets.map(sheet => sheet.id));
  removeAvailableSheetsByIds(ids);
  appendClonedSheetCopies(base, qty, {
    w,
    h,
    name: base.name || `Płyta ${roundDim(w)}×${roundDim(h)}`,
    type: base.type || 'custom',
    grainEnabled: base.grainEnabled !== false,
    grainDir: normalizeSheetGrainDirection(base.grainDir)
  });
  commitSheetStateChange('sheet-edited');
}

function scheduleCommitSheetGroupEdit(groupId, force = false) {
  setTimeout(() => {
    const row = document.querySelector(`[data-sheet-group-id="${groupId}"]`);
    const active = document.activeElement;
    if (!force && row && active && row.contains(active)) return;
    applySheetGroupEdit(groupId);
  }, 0);
}

function handleSheetGroupKeydown(event, groupId) {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  if (event.target && typeof event.target.blur === 'function') event.target.blur();
  scheduleCommitSheetGroupEdit(groupId, true);
}

function removeAvailableSheetGroup(groupId) {
  const ids = new Set(String(groupId || '').split(',').filter(Boolean));
  removeAvailableSheetsByIds(ids);
  commitSheetStateChange('sheet-removed');
}

// Renderowanie draft rows
function renderItemEntryRows(preserveFocusState = null) {
  const container = el('itemEntryRows');
  if (!container) return;
  ensureItemDraftRows();
  const savedRowsHtml = itemGroups.map(group => {
  const edges = cloneEdges(group.edges);
  const showOptions = !!group.showOptions;
  const grain = normalizeItemGrainDirection(group.grain);
  const groupIdAttr = escapeHtml(group.id);
  const groupIdJs = escapeJsStringForHtmlAttribute(group.id);
  return `
    <tr class="draft-table-row saved" data-item-group-id="${groupIdAttr}">
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-group-field="w" min="1" value="${escapeHtml(group.w)}" oninput="previewItemGroupField('${groupIdJs}','w', this.value)" onblur="scheduleCommitItemGroupEdit('${groupIdJs}')" onkeydown="handleItemGroupKeydown(event, '${groupIdJs}')"></div></td>
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-group-field="h" min="1" value="${escapeHtml(group.h)}" oninput="previewItemGroupField('${groupIdJs}','h', this.value)" onblur="scheduleCommitItemGroupEdit('${groupIdJs}')" onkeydown="handleItemGroupKeydown(event, '${groupIdJs}')"></div></td>
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-group-field="qty" min="1" value="${escapeHtml(group.qty || '1')}" onblur="scheduleCommitItemGroupEdit('${groupIdJs}')" onkeydown="handleItemGroupKeydown(event, '${groupIdJs}')"></div></td>
      <td class="draft-options-cell"><div class="draft-row-actions"><button type="button" class="draft-options-toggle ${showOptions ? 'active' : ''}" onclick="toggleItemGroupOptions('${groupIdJs}', this)" title="Opcje">☰</button><button type="button" class="draft-options-toggle draft-options-remove" onclick="removeGroup('${groupIdJs}')" title="Usuń">✕</button></div></td>
    </tr>`;
  }).join('');
  const draftRowsHtml = itemDraftRows.map(row => {
  const ready = isItemDraftRowValid(row);
  const edges = cloneEdges(row.edges);
  const showEdges = !!row.showEdges || edges.l || edges.r || edges.t || edges.b;
  const w = parseDim(row.w, 0);
  const h = parseDim(row.h, 0);
  const grain = normalizeItemGrainDirection(row.grain);
  const rowIdAttr = escapeHtml(row.id);
  const rowIdJs = escapeJsStringForHtmlAttribute(row.id);
  return `
    <tr class="draft-table-row draft ${ready ? 'ready' : ''}" data-item-draft-id="${rowIdAttr}">
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="w" min="1" value="${escapeHtml(row.w)}" oninput="updateItemDraftField('${rowIdJs}','w', this.value)" onblur="finalizeItemDraftRow('${rowIdJs}')" onkeydown="handleItemDraftKeydown(event, '${rowIdJs}')"></div></td>
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="h" min="1" value="${escapeHtml(row.h)}" oninput="updateItemDraftField('${rowIdJs}','h', this.value)" onblur="finalizeItemDraftRow('${rowIdJs}')" onkeydown="handleItemDraftKeydown(event, '${rowIdJs}')"></div></td>
      <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="qty" min="1" value="${escapeHtml(row.qty || '1')}" oninput="updateItemDraftField('${rowIdJs}','qty', this.value)" onblur="finalizeItemDraftRow('${rowIdJs}')" onkeydown="handleItemDraftKeydown(event, '${rowIdJs}')"></div></td>
      <td class="draft-options-cell"><div class="draft-row-actions"><span class="entry-tag">Nowa</span><button type="button" class="draft-options-toggle ${showEdges ? 'active' : ''}" onclick="toggleItemDraftEdges('${rowIdJs}', this)" title="Opcje">☰</button></div></td>
    </tr>`;
  }).join('');
  container.innerHTML = savedRowsHtml + draftRowsHtml;
  renderItemOptionsPanel();
  restoreDraftInputState('data-item-draft-id', preserveFocusState);
}

function renderSheetEntryRows(preserveFocusState = null) {
  const container = el('sheetEntryRows');
  if (!container) return;
  try {
    ensureSheetDraftRows();
    const groupedSheets = Array.isArray(availableSheets) ? getGroupedAvailableSheets() : [];
    const savedRowsHtml = groupedSheets.map(group => {
    const groupIdAttr = escapeHtml(group.groupId);
    const groupIdJs = escapeJsStringForHtmlAttribute(group.groupId);
    return `
      <tr class="draft-table-row saved" data-sheet-group-id="${groupIdAttr}">
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-sheet-group-field="w" min="100" value="${escapeHtml(group.w)}" onblur="scheduleCommitSheetGroupEdit('${groupIdJs}')" onkeydown="handleSheetGroupKeydown(event, '${groupIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-sheet-group-field="h" min="100" value="${escapeHtml(group.h)}" onblur="scheduleCommitSheetGroupEdit('${groupIdJs}')" onkeydown="handleSheetGroupKeydown(event, '${groupIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-sheet-group-field="qty" min="1" value="${escapeHtml(group.qty || '1')}" onblur="scheduleCommitSheetGroupEdit('${groupIdJs}')" onkeydown="handleSheetGroupKeydown(event, '${groupIdJs}')"></div></td>
        <td class="draft-options-cell"><button type="button" class="draft-options-toggle" onclick="removeAvailableSheetGroup('${groupIdJs}')" title="Usuń">✕</button></td>
      </tr>`;
    }).join('');
    const draftRowsSource = Array.isArray(sheetDraftRows) && sheetDraftRows.length > 0 ? sheetDraftRows : [createSheetDraftRow()];
    if (!Array.isArray(sheetDraftRows) || sheetDraftRows.length === 0) {
      sheetDraftRows = draftRowsSource.slice();
    }
    const draftRowsHtml = draftRowsSource.map(row => {
    const ready = isSheetDraftRowValid(row);
    const rowIdAttr = escapeHtml(row.id);
    const rowIdJs = escapeJsStringForHtmlAttribute(row.id);
    return `
      <tr class="draft-table-row ${ready ? 'ready' : ''}" data-sheet-draft-id="${rowIdAttr}">
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="w" min="100" value="${escapeHtml(row.w)}" oninput="updateSheetDraftField('${rowIdJs}','w', this.value)" onblur="finalizeSheetDraftRow('${rowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${rowIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="h" min="100" value="${escapeHtml(row.h)}" oninput="updateSheetDraftField('${rowIdJs}','h', this.value)" onblur="finalizeSheetDraftRow('${rowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${rowIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="qty" min="1" value="${escapeHtml(row.qty || '1')}" oninput="updateSheetDraftField('${rowIdJs}','qty', this.value)" onblur="finalizeSheetDraftRow('${rowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${rowIdJs}')"></div></td>
        <td class="draft-state-cell">${ready ? '✓' : ''}</td>
      </tr>`;
    }).join('');
    container.innerHTML = savedRowsHtml + draftRowsHtml;
  } catch (error) {
    const fallbackRow = createSheetDraftRow();
    const fallbackRowIdAttr = escapeHtml(fallbackRow.id);
    const fallbackRowIdJs = escapeJsStringForHtmlAttribute(fallbackRow.id);
    sheetDraftRows = [fallbackRow];
    container.innerHTML = `
      <tr class="draft-table-row" data-sheet-draft-id="${fallbackRowIdAttr}">
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="w" min="100" value="" oninput="updateSheetDraftField('${fallbackRowIdJs}','w', this.value)" onblur="finalizeSheetDraftRow('${fallbackRowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${fallbackRowIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="h" min="100" value="" oninput="updateSheetDraftField('${fallbackRowIdJs}','h', this.value)" onblur="finalizeSheetDraftRow('${fallbackRowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${fallbackRowIdJs}')"></div></td>
        <td><div class="draft-cell"><input type="number" class="draft-cell-input" data-draft-field="qty" min="1" value="1" oninput="updateSheetDraftField('${fallbackRowIdJs}','qty', this.value)" onblur="finalizeSheetDraftRow('${fallbackRowIdJs}')" onkeydown="handleSheetDraftKeydown(event, '${fallbackRowIdJs}')"></div></td>
        <td class="draft-state-cell"></td>
      </tr>`;
    console.error('Błąd renderowania wierszy płyt:', error);
  }
  restoreDraftInputState('data-sheet-draft-id', preserveFocusState);
 }

 // Event handlers dla draft rows
 function updateItemDraftField(rowId, field, value) {
  const row = getItemDraftRow(rowId);
  if (!row) return;
  row[field] = value;
  const rowRoot = document.querySelector(`[data-item-draft-id="${rowId}"]`);
  
  if (field === 'w' || field === 'h') {
    const root = document.querySelector(`[data-item-draft-options-for="${rowId}"]`);
    if (root) {
      const w = parseDim(row.w, 0);
      const h = parseDim(row.h, 0);
      root.querySelectorAll('[data-draft-edge-value="l"], [data-draft-edge-value="r"]').forEach(span => {
        span.textContent = h > 0 ? `${h}mm` : '--';
      });
      root.querySelectorAll('[data-draft-edge-value="t"], [data-draft-edge-value="b"]').forEach(span => {
        span.textContent = w > 0 ? `${w}mm` : '--';
      });
    }
  }
  if (rowRoot) rowRoot.classList.toggle('ready', isItemDraftRowValid(row));
}

function focusItemDraftField(rowId, field) {
  if (!rowId || !field) return false;
  const input = document.querySelector(`[data-item-draft-id="${rowId}"] [data-draft-field="${field}"]`);
  if (!input) return false;
  try {
    input.focus({ preventScroll: true });
  } catch (_) {
    input.focus();
  }
  try {
    if (typeof input.select === 'function') input.select();
  } catch (err) {
    recordSolverDiagnostic('focusSheetDraftField.select', err);
  }
  return true;
}

function updateSheetDraftField(rowId, field, value) {
  const row = getSheetDraftRow(rowId);
  if (!row) return;
  row[field] = value;
  const isNowValid = isSheetDraftRowValid(row);
  const root = document.querySelector(`[data-sheet-draft-id="${rowId}"]`);
  if (root) root.classList.toggle('ready', isNowValid);
}

function handleItemDraftKeydown(event, rowId) {
  if (event.key === 'Enter') {
    event.preventDefault();
    const field = event.target && typeof event.target.getAttribute === 'function'
      ? event.target.getAttribute('data-draft-field')
      : '';
    if (field === 'w') {
      focusItemDraftField(rowId, 'h');
      return;
    }
    if (field === 'h') {
      focusItemDraftField(rowId, 'qty');
      return;
    }
    finalizeItemDraftRow(rowId, true, true);
  }
}

function handleSheetDraftKeydown(event, rowId) {
  if (event.key === 'Enter') {
    event.preventDefault();
    if (event.target && typeof event.target.blur === 'function') event.target.blur();
    finalizeSheetDraftRow(rowId, true);
  }
}

function toggleItemDraftEdges(rowId, triggerEl) {
  const row = getItemDraftRow(rowId);
  if (!row) return;
  const shouldOpen = !row.showEdges;
  const savedRect = (shouldOpen && triggerEl) ? triggerEl.getBoundingClientRect() : null;
  closeAllItemOptionEditors();
  row.showEdges = shouldOpen;
  renderItemEntryRows();
  if (shouldOpen && savedRect) {
    requestAnimationFrame(() => positionItemOptionsPanelByRect(savedRect));
  }
}

function toggleItemDraftEdge(rowId, side) {
  const row = getItemDraftRow(rowId);
  if (!row) return;
  row.edges[side] = !row.edges[side];
  row.showEdges = true;
  renderItemEntryRows();
}

function setAllItemDraftEdges(rowId, value) {
  const row = getItemDraftRow(rowId);
  if (!row) return;
  row.edges = { l: value, r: value, t: value, b: value };
  row.showEdges = !!value;
  renderItemEntryRows();
}

function setItemDraftGrain(rowId, grain) {
  const row = getItemDraftRow(rowId);
  if (!row) return;
  row.grain = normalizeItemGrainDirection(grain);
  renderItemEntryRows();
}

function finalizeItemDraftRow(rowId, force = false, focusNextDraft = false) {
  setTimeout(() => {
    const root = document.querySelector(`[data-item-draft-id="${rowId}"]`);
    const optionsRoot = document.querySelector(`[data-item-draft-options-for="${rowId}"]`);
    const active = document.activeElement;
    if (!force && ((root && active && root.contains(active)) || (optionsRoot && active && optionsRoot.contains(active)))) return;
    const rowIndex = itemDraftRows.findIndex(entry => entry.id === rowId);
    const row = getItemDraftRow(rowId);
    if (!row || !isItemDraftRowValid(row)) return;
    addItemGroupRecord({
      name: row.name,
      w: row.w,
      h: row.h,
      qty: row.qty,
      edges: row.edges,
      grain: row.grain
    });
    itemDraftRows = itemDraftRows.filter(entry => entry.id !== rowId);
    ensureItemDraftRows();
    commitItemStateChange('item-added');
    if (focusNextDraft) {
      const nextIndex = rowIndex >= 0 ? Math.min(rowIndex, itemDraftRows.length - 1) : itemDraftRows.length - 1;
      const nextRow = itemDraftRows[nextIndex] || itemDraftRows[itemDraftRows.length - 1];
      if (nextRow) focusItemDraftField(nextRow.id, 'w');
    }
  }, 0);
}

function finalizeSheetDraftRow(rowId, force = false) {
  setTimeout(() => {
    const root = document.querySelector(`[data-sheet-draft-id="${rowId}"]`);
    const active = document.activeElement;
    if (!force && root && active && root.contains(active)) return;
    const row = getSheetDraftRow(rowId);
    if (!row || !isSheetDraftRowValid(row)) return;
    const w = parseDim(row.w, 0);
    const h = parseDim(row.h, 0);
    const qty = Math.max(1, Math.min(10, Math.round(Number(row.qty) || 1)));
    addBuiltSheetCopies(w, h, qty, '', 'custom');
    sheetDraftRows = sheetDraftRows.filter(entry => entry.id !== rowId);
    ensureSheetDraftRows();
    commitSheetStateChange('sheet-added');
  }, 0);
}

function focusFirstSheetDraftInput() {
  const container = el('sheetEntryRows');
  const input = container ? container.querySelector('input') : null;
  if (input) input.focus();
}

// Helper functions for records
function buildSheetRecord(w, h, name, type) {
  return {
    id: uid(),
    w: roundDim(w),
    h: roundDim(h),
    name: String(name || '').trim() || `Płyta ${roundDim(w)}×${roundDim(h)}`,
    type: type || 'custom',
    grainEnabled: sheetGrainEnabled,
    grainDir: sheetGrainDirection
  };
}

function addBuiltSheetCopies(w, h, qty = 1, name = '', type = 'custom') {
  const count = Math.max(1, Math.round(Number(qty) || 1));
  for (let i = 0; i < count; i++) {
    availableSheets.push(buildSheetRecord(w, h, name, type));
  }
  return count;
}

function cloneSheetRecord(source = null, overrides = {}) {
  const base = source && typeof source === 'object' ? source : {};
  const hasOverride = key => Object.prototype.hasOwnProperty.call(overrides, key);
  const w = roundDim(hasOverride('w') ? overrides.w : base.w);
  const h = roundDim(hasOverride('h') ? overrides.h : base.h);
  const rawName = hasOverride('name') ? overrides.name : base.name;
  return {
    ...base,
    ...overrides,
    id: uid(),
    w,
    h,
    name: String(rawName || '').trim() || `Płyta ${w}×${h}`,
    type: hasOverride('type') ? overrides.type : (base.type || 'custom'),
    grainEnabled: hasOverride('grainEnabled') ? overrides.grainEnabled : base.grainEnabled !== false,
    grainDir: normalizeSheetGrainDirection(hasOverride('grainDir') ? overrides.grainDir : base.grainDir)
  };
}

function appendClonedSheetCopies(source = null, qty = 1, overrides = {}) {
  const count = Math.max(1, Math.round(Number(qty) || 1));
  for (let i = 0; i < count; i++) {
    availableSheets.push(cloneSheetRecord(source, overrides));
  }
  return count;
}

function appendLooseSheetCopies(template = null, qty = 1, overrides = null) {
  const base = template && typeof template === 'object' ? template : {};
  const extra = overrides && typeof overrides === 'object' ? overrides : {};
  const count = Math.max(1, Math.round(Number(qty) || 1));
  for (let i = 0; i < count; i++) {
    availableSheets.push({
      ...base,
      ...extra,
      id: uid()
    });
  }
  return count;
}

function removeAvailableSheetsByIds(ids) {
  const idSet = ids instanceof Set
    ? ids
    : new Set(Array.isArray(ids) ? ids.filter(Boolean) : [ids].filter(Boolean));
  const originalCount = Array.isArray(availableSheets) ? availableSheets.length : 0;
  if (idSet.size === 0) return 0;
  availableSheets = (availableSheets || []).filter(sheet => !idSet.has(sheet.id));
  return originalCount - availableSheets.length;
}

function retainAvailableSheetsByIds(ids) {
  const idSet = ids instanceof Set
    ? ids
    : new Set(Array.isArray(ids) ? ids.filter(Boolean) : [ids].filter(Boolean));
  const originalCount = Array.isArray(availableSheets) ? availableSheets.length : 0;
  if (idSet.size === 0) {
    availableSheets = [];
  } else {
    availableSheets = (availableSheets || []).filter(sheet => idSet.has(sheet.id));
  }
  return originalCount - availableSheets.length;
}

function buildItemGroupRecord(item = null) {
  const w = parseDim(item && item.w, 0);
  const h = parseDim(item && item.h, 0);
  if (w <= 0 || h <= 0) return null;
  const qty = Math.max(1, Math.round(Number(item && item.qty) || 1));
  const name = String(item && item.name || '').trim();
  const edges = cloneEdges(item && item.edges);
  const grain = normalizeItemGrainDirection(item && item.grain);
  const groupKey = getGroupKey(w, h, edges, grain, name);
  return {
    id: uid(),
    key: groupKey,
    name,
    w,
    h,
    qty,
    edges,
    grain
  };
}

function getItemGroupLookupKey(group) {
  if (!group) return '';
  return String(group.key || getGroupKey(group.w, group.h, cloneEdges(group.edges), normalizeItemGrainDirection(group.grain), String(group.name || '').trim()));
}

function addItemGroupRecord(item = null) {
  const record = buildItemGroupRecord(item);
  if (!record) return null;
  const existing = itemGroups.find(group => getItemGroupLookupKey(group) === record.key);
  if (existing) {
    existing.qty += record.qty;
    existing.key = record.key;
  } else {
    itemGroups.push(record);
  }
  return existing || record;
}

function commitPendingItemDraftRows() {
  let committed = false;
  if (Array.isArray(itemDraftRows) && itemDraftRows.length > 0) {
    const remainingItemDraftRows = [];
    itemDraftRows.forEach(row => {
      if (row && isItemDraftRowValid(row)) {
        addItemGroupRecord({
          name: row.name,
          w: row.w,
          h: row.h,
          qty: row.qty,
          edges: row.edges,
          grain: row.grain
        });
        committed = true;
        return;
      }
      remainingItemDraftRows.push(row);
    });
    itemDraftRows = remainingItemDraftRows;
    ensureItemDraftRows();
  }
  return committed;
}

function commitPendingSheetDraftRows() {
  let committed = false;
  if (Array.isArray(sheetDraftRows) && sheetDraftRows.length > 0) {
    const remainingSheetDraftRows = [];
    sheetDraftRows.forEach(row => {
      if (row && isSheetDraftRowValid(row)) {
        const w = parseDim(row.w, 0);
        const h = parseDim(row.h, 0);
        const qty = Math.max(1, Math.min(10, Math.round(Number(row.qty) || 1)));
        addBuiltSheetCopies(w, h, qty, '', 'custom');
        committed = true;
        return;
      }
      remainingSheetDraftRows.push(row);
    });
    sheetDraftRows = remainingSheetDraftRows;
    ensureSheetDraftRows();
  }
  return committed;
}

function roundDim(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * DIM_ROUND_FACTOR) / DIM_ROUND_FACTOR;
}

// Helpery dla draft-row
function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeJsStringForHtmlAttribute(text) {
  return escapeHtml(String(text == null ? '' : text)
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n'));
}

function cloneEdges(source = null) {
  if (source && typeof source === 'object') {
    return { l: !!source.l, r: !!source.r, t: !!source.t, b: !!source.b };
  }
  return { l: false, r: false, t: false, b: false };
}

function normalizeItemGrainDirection(grain) {
  const g = String(grain == null ? '' : grain).trim().toLowerCase();
  return (g === 'horizontal' || g === 'poziome') ? 'horizontal' : 
         (g === 'vertical' || g === 'pionowe') ? 'vertical' : 
         (g === 'any' || g === 'obojętne') ? 'any' : 'horizontal';
}

function normalizeSheetGrainDirection(grain) {
  const g = String(grain == null ? '' : grain).trim().toLowerCase();
  return (g === 'horizontal' || g === 'poziome') ? 'horizontal' : 
         (g === 'vertical' || g === 'pionowe') ? 'vertical' : 'horizontal';
}

function getSheetGrainSettings(sheet) {
  if (!sheet) return { enabled: false, direction: 'horizontal' };
  const enabled = sheet.grainEnabled !== false;
  const direction = normalizeSheetGrainDirection(sheet.grainDir);
  return { enabled, direction };
}

function withSheetGrainContext(sheet, callback) {
  const prevEnabled = sheetGrainEnabled;
  const prevDirection = sheetGrainDirection;
  const settings = getSheetGrainSettings(sheet);
  sheetGrainEnabled = settings.enabled;
  sheetGrainDirection = settings.direction;
  try {
    return callback();
  } finally {
    sheetGrainEnabled = prevEnabled;
    sheetGrainDirection = prevDirection;
  }
}

function parseDim(v, fallback = 0) {
  const n = Number(v);
  return roundDim(Number.isFinite(n) ? n : fallback);
}

function clamp0Dim(x) {
  const n = Number(x);
  if (!Number.isFinite(n)) return 0;
  return roundDim(Math.max(0, n));
}

function deepClonePlainData(value) {
  if (value == null) return value;
  if (typeof structuredClone === 'function') {
    try {
      return structuredClone(value);
    } catch (err) {
      recordSolverDiagnostic('deepClonePlainData.structuredClone', err);
    }
  }
  return JSON.parse(JSON.stringify(value));
}

function normalizeOptimizationMode(mode) {
  const normalized = String(mode == null ? '' : mode).trim().toLowerCase();
  return OPTIMIZATION_MODES.includes(normalized) ? normalized : 'auto';
}

function getOptimizationMode() {
  return optimizationMode;
}

function updateOptimizationModeUI() {
  optimizationMode = normalizeOptimizationMode(optimizationMode);
  const modeSelect = (typeof document !== 'undefined' && typeof el === 'function') ? el('optimizationModeSelect') : null;
  if (modeSelect && modeSelect.value !== optimizationMode) modeSelect.value = optimizationMode;
  return optimizationMode;
}

function setOptimizationMode(mode) {
  optimizationMode = normalizeOptimizationMode(mode);
  return updateOptimizationModeUI();
}

function handleOptimizationModeChange(mode) {
  return setOptimizationMode(mode);
}

function normalizeOptimizationTarget(target) {
  const normalized = String(target == null ? '' : target).trim().toLowerCase();
  return OPTIMIZATION_TARGETS.includes(normalized) ? normalized : 'waste';
}

function getOptimizationTarget() {
  return normalizeOptimizationTarget(optimizationTarget);
}

function updateOptimizationTargetUI() {
  optimizationTarget = normalizeOptimizationTarget(optimizationTarget);
  return optimizationTarget;
}

function setOptimizationTarget(target) {
  optimizationTarget = normalizeOptimizationTarget(target);
  return updateOptimizationTargetUI();
}

function handleOptimizationTargetChange(target) {
  return setOptimizationTarget(target);
}

function normalizeCutAlgorithmMode(mode) {
  const normalized = String(mode == null ? '' : mode).trim().toLowerCase();
  if (normalized === 'strict-2stage' || normalized === 'strict') {
    return 'strict-2stage';
  }
  return 'cutlist-multi';
}

function getCutAlgorithmMode() {
  return normalizeCutAlgorithmMode(cutAlgorithmMode);
}

function isStrict2StageMode() {
  return getCutAlgorithmMode() === 'strict-2stage';
}

function setCutAlgorithmMode(mode) {
  cutAlgorithmMode = normalizeCutAlgorithmMode(mode);
  panelSawStrict2Stage = isStrict2StageMode();
  return cutAlgorithmMode;
}

function normalizeFirstCutDirection(dir) {
  const normalized = String(dir == null ? '' : dir).trim().toLowerCase();
  return FIRST_CUT_DIRECTIONS.includes(normalized) ? normalized : 'auto';
}

function getFirstCutDirection() {
  return normalizeFirstCutDirection(firstCutDirection);
}

function setFirstCutDirection(dir) {
  firstCutDirection = normalizeFirstCutDirection(dir);
  return firstCutDirection;
}

function getFirstCutDirectionsToTry() {
  const dir = getFirstCutDirection();
  if (dir === 'horizontal') return ['horizontal'];
  if (dir === 'vertical') return ['vertical'];
  return ['horizontal', 'vertical'];
}

function resolveOptimizationMode(problemSize, itemCount, sheetCount, requestedMode = optimizationMode) {
  const normalizedMode = normalizeOptimizationMode(requestedMode);
  if (normalizedMode !== 'auto') return normalizedMode;
  if (problemSize <= 192 && itemCount <= 32 && sheetCount <= 6) return 'deep';
  if (problemSize <= 480 && itemCount <= 84 && sheetCount <= 16) return 'standard';
  return 'fast';
}

function resolveOptimizationProfile(problemSize, itemCount, sheetCount, requestedMode = optimizationMode) {
  const normalizedMode = normalizeOptimizationMode(requestedMode);
  const resolvedMode = resolveOptimizationMode(problemSize, itemCount, sheetCount, normalizedMode);
  const preset = OPTIMIZATION_PROFILE_PRESETS[resolvedMode] || OPTIMIZATION_PROFILE_PRESETS.standard;
  const largeProblem = problemSize > preset.largeProblemThreshold;
  return {
    ...preset,
    requestedMode: normalizedMode,
    resolvedMode,
    problemSize,
    itemCount,
    sheetCount,
    maxItemVariants: largeProblem ? preset.maxItemVariantsLarge : preset.maxItemVariantsSmall,
    maxSheetVariants: largeProblem ? preset.maxSheetVariantsLarge : preset.maxSheetVariantsSmall,
    localSearchRounds: largeProblem ? preset.localSearchRoundsLarge : preset.localSearchRoundsSmall,
    clusterOnlyRounds: largeProblem ? preset.clusterOnlyRoundsLarge : preset.clusterOnlyRoundsSmall
  };
}

function getSolverNowMs() {
  if (typeof performance !== 'undefined' && performance && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isSolverTimeBudgetExpired(deadlineMs) {
  const deadline = Number(deadlineMs);
  return Number.isFinite(deadline) && getSolverNowMs() >= deadline;
}

let optimizationTimingAccumulator = null;
const optimizationSummaryMetricsCache = new Map();
const solverItemOrderVariantsCache = new Map();
const solverSheetOrderVariantsCache = new Map();
const solverOptimizedStrategyResultCache = new Map();
const solverLocalRepackResultCache = new Map();
const solverStrict2StagePackResultCache = new Map();
const solverCutlistGuillotinePackResultCache = new Map();
const OPTIMIZATION_SUMMARY_CACHE_LIMIT = 600;
const SOLVER_ORDER_VARIANTS_CACHE_LIMIT = 300;
const SOLVER_RESULT_CACHE_LIMIT = 240;
const OPTIMIZATION_SUMMARY_RESULT_VERSION = 1;

function defineNonEnumerableValue(target, key, value) {
  if (!target || (typeof target !== 'object' && typeof target !== 'function')) return target;
  try {
    Object.defineProperty(target, key, {
      value,
      configurable: true,
      writable: true,
      enumerable: false
    });
  } catch (_) {
    target[key] = value;
  }
  return target;
}

function getOptimizationSummaryMeta(result) {
  return result && typeof result === 'object' ? (result.__formatkiSummaryMeta || null) : null;
}

function setOptimizationSummaryMeta(result, meta) {
  if (!result || typeof result !== 'object') return result;
  return defineNonEnumerableValue(result, '__formatkiSummaryMeta', meta || null);
}

function cloneSolverCacheValue(value, seen = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  const cloned = Array.isArray(value) ? [] : {};
  seen.set(value, cloned);
  for (const key of Object.keys(value)) {
    cloned[key] = cloneSolverCacheValue(value[key], seen);
  }
  const meta = getOptimizationSummaryMeta(value);
  if (meta) {
    const metaClone = cloneSolverCacheValue(meta, seen);
    if (!Array.isArray(value) && value.sheets && meta.sheetsRef === value.sheets) {
      metaClone.sheetsRef = cloned.sheets;
    }
    setOptimizationSummaryMeta(cloned, metaClone);
  }
  return cloned;
}

function getSolverCacheEntry(cache, cacheKey) {
  if (!cache || !cacheKey || !cache.has(cacheKey)) return undefined;
  const cached = cache.get(cacheKey);
  cache.delete(cacheKey);
  cache.set(cacheKey, cached);
  return cloneSolverCacheValue(cached);
}

function rememberSolverCacheEntry(cache, cacheKey, value, limit) {
  if (!cache || !cacheKey || value === undefined) return value;
  if (cache.has(cacheKey)) cache.delete(cacheKey);
  while (cache.size >= limit) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    cache.delete(oldestKey);
  }
  cache.set(cacheKey, cloneSolverCacheValue(value));
  return value;
}

function buildSolverCacheContextSignature() {
  const profile = activeOptimizationProfile || {};
  return [
    getOptimizationTarget(),
    optimizationMode,
    profile.name || '',
    profile.requestedMode || '',
    profile.resolvedMode || '',
    profile.maxItemVariants || '',
    profile.maxSheetVariants || '',
    profile.localSearchRounds || '',
    profile.clusterOnlyRounds || '',
    panelSawStrict2Stage ? 1 : 0,
    getCutAlgorithmMode(),
    getFirstCutDirection(),
    sheetGrainEnabled ? 1 : 0,
    sheetGrainDirection || '',
    panelSawWorkshopProfileName || '',
    roundDim(sheetTrimMm || 0),
    roundDim(minStripMm || 0),
    roundDim(minSubStripMm || 0),
    roundDim(usableWasteMinW || 0),
    roundDim(usableWasteMinH || 0),
    autoWorkshopThresholds ? 1 : 0
  ].map(escapeOptimizationCacheKeyPart).join('|');
}

function buildSolverCacheEdgesSignature(edges) {
  const source = edges || {};
  return `${source.l ? 1 : 0}${source.r ? 1 : 0}${source.t ? 1 : 0}${source.b ? 1 : 0}`;
}

function buildSolverCacheItemSignature(item) {
  const source = item || {};
  return [
    source.id || '',
    roundDim(Number(source.w) || 0),
    roundDim(Number(source.h) || 0),
    roundDim(Number(Object.prototype.hasOwnProperty.call(source, 'origW') ? source.origW : source.w) || 0),
    roundDim(Number(Object.prototype.hasOwnProperty.call(source, 'origH') ? source.origH : source.h) || 0),
    source.grain || 'any',
    source.rotated ? 1 : 0,
    buildSolverCacheEdgesSignature(source.edges),
    source.colorIndex || 0,
    source.name || ''
  ].map(escapeOptimizationCacheKeyPart).join(',');
}

function buildSolverCacheItemsSignature(items) {
  return (items || []).map(buildSolverCacheItemSignature).join('|');
}

function buildSolverCacheSheetSignature(sheet) {
  const source = sheet || {};
  return [
    source.id || '',
    source.name || '',
    roundDim(Number(source.w) || Number(source.sheetW) || 0),
    roundDim(Number(source.h) || Number(source.sheetH) || 0),
    source.type || ''
  ].map(escapeOptimizationCacheKeyPart).join(',');
}

function buildSolverCacheSheetsSignature(sheets) {
  return (sheets || []).map(buildSolverCacheSheetSignature).join('|');
}

function buildSolverCacheOptionValueSignature(value, depth = 0) {
  if (value === null || value === undefined) return '';
  const valueType = typeof value;
  if (valueType === 'number') return Number.isFinite(value) ? String(roundDim(value)) : String(value);
  if (valueType === 'string' || valueType === 'boolean') return String(value);
  if (valueType === 'function') return '[function]';
  if (depth > 3) return '[object]';
  if (Array.isArray(value)) {
    return value.map(entry => buildSolverCacheOptionValueSignature(entry, depth + 1)).join(',');
  }
  if (valueType === 'object') {
    return Object.keys(value).sort().map(key => [
      escapeOptimizationCacheKeyPart(key),
      escapeOptimizationCacheKeyPart(buildSolverCacheOptionValueSignature(value[key], depth + 1))
    ].join(':')).join(',');
  }
  return String(value);
}

function buildSolverCacheOptionsSignature(options) {
  return buildSolverCacheOptionValueSignature(options || {});
}

function buildStrict2StagePackCacheKey(itemsToPlace, sw, sh, kerf, firstStage, maxSheets, options) {
  return [
    'strict2StageStripPack',
    buildSolverCacheContextSignature(),
    firstStage || '',
    Number.isFinite(Number(maxSheets)) ? Math.floor(Number(maxSheets)) : 'Infinity',
    roundDim(Number(sw) || 0),
    roundDim(Number(sh) || 0),
    roundDim(Number(kerf) || 0),
    buildSolverCacheOptionsSignature(options),
    buildSolverCacheItemsSignature(itemsToPlace)
  ].map(escapeOptimizationCacheKeyPart).join('§');
}

function buildCutlistGuillotinePackCacheKey(itemsToPlace, sw, sh, kerf, options) {
  return [
    'cutlistGuillotinePack',
    buildSolverCacheContextSignature(),
    roundDim(Number(sw) || 0),
    roundDim(Number(sh) || 0),
    roundDim(Number(kerf) || 0),
    buildSolverCacheOptionsSignature(options),
    buildSolverCacheItemsSignature(itemsToPlace)
  ].map(escapeOptimizationCacheKeyPart).join('§');
}

function buildOptimizedMultiStrategyCacheKey(itemsToPlace, sw, sh, kerf) {
  return [
    'optimizedMultiStrategy',
    buildSolverCacheContextSignature(),
    roundDim(Number(sw) || 0),
    roundDim(Number(sh) || 0),
    roundDim(Number(kerf) || 0),
    buildSolverCacheItemsSignature(itemsToPlace)
  ].join('§');
}

function buildLocalRepackCacheKey(itemsForSheet, templateSheet, kerf) {
  return [
    'repackItemsOnPlacedSheet',
    buildSolverCacheContextSignature(),
    buildSolverCacheSheetSignature(templateSheet),
    roundDim(Number(kerf) || 0),
    buildSolverCacheItemsSignature(itemsForSheet)
  ].join('§');
}

function buildCachedOrderVariants(cacheValue, sourceList, listKey) {
  if (!Array.isArray(cacheValue) || !Array.isArray(sourceList)) return null;
  const variants = [];
  for (const variant of cacheValue) {
    if (!variant || !Array.isArray(variant.indexes)) return null;
    const ordered = [];
    for (const index of variant.indexes) {
      if (!Number.isInteger(index) || index < 0 || index >= sourceList.length) return null;
      ordered.push(sourceList[index]);
    }
    variants.push({ name: variant.name || 'default', [listKey]: ordered });
  }
  return variants.length > 0 ? variants : null;
}

function rememberOrderVariants(cache, cacheKey, variants, sourceList, listKey) {
  if (!Array.isArray(variants) || !Array.isArray(sourceList)) return variants;
  const indexByEntry = new Map();
  sourceList.forEach((entry, index) => indexByEntry.set(entry, index));
  const cacheValue = [];
  for (const variant of variants) {
    const entries = Array.isArray(variant && variant[listKey]) ? variant[listKey] : [];
    const indexes = [];
    for (const entry of entries) {
      if (!indexByEntry.has(entry)) return variants;
      indexes.push(indexByEntry.get(entry));
    }
    cacheValue.push({ name: variant.name || 'default', indexes });
  }
  rememberSolverCacheEntry(cache, cacheKey, cacheValue, SOLVER_ORDER_VARIANTS_CACHE_LIMIT);
  return variants;
}

function getOptimizationSummarySheetsList(result) {
  const sourceSheets = Array.isArray(result && result.sheets) ? result.sheets : [];
  for (let i = 0; i < sourceSheets.length; i++) {
    if (!sourceSheets[i]) return sourceSheets.filter(Boolean);
  }
  return sourceSheets;
}

function canReuseOptimizationSummaryResult(result, sheetsList, skipped, originalSheetsCount, optimizationTargetName) {
  const meta = getOptimizationSummaryMeta(result);
  if (!meta || meta.version !== OPTIMIZATION_SUMMARY_RESULT_VERSION) return false;
  if (meta.target !== optimizationTargetName) return false;
  if (meta.skipped !== skipped) return false;
  if (meta.originalSheetsCount !== originalSheetsCount) return false;
  if (meta.usedSheetsCount !== sheetsList.length) return false;
  return meta.sheetsRef === sheetsList;
}

function buildOptimizationSummaryResult(result, sheetsList, skipped, metrics, originalSheetsCount, optimizationTargetName) {
  const summaryResult = {
    ...(result || {}),
    sheets: sheetsList,
    skipped,
    ...metrics,
    originalSheetsCount,
    usedSheetsCount: sheetsList.length
  };
  setOptimizationSummaryMeta(summaryResult, {
    version: OPTIMIZATION_SUMMARY_RESULT_VERSION,
    target: optimizationTargetName,
    skipped,
    originalSheetsCount,
    usedSheetsCount: sheetsList.length,
    sheetsRef: summaryResult.sheets
  });
  return summaryResult;
}

function cloneOptimizationTimingAccumulator(timingState) {
  if (!timingState || typeof timingState !== 'object') return null;
  const cloned = {};
  for (const [name, entry] of Object.entries(timingState)) {
    if (!entry || typeof entry !== 'object') continue;
    cloned[name] = { ...entry };
  }
  return cloned;
}

function createOptimizationTimingAccumulator() {
  return {};
}

function ensureOptimizationTimingEntry(sectionName) {
  if (!optimizationTimingAccumulator || !sectionName) return null;
  if (!optimizationTimingAccumulator[sectionName]) {
    optimizationTimingAccumulator[sectionName] = {
      calls: 0,
      totalMs: 0,
      maxMs: 0,
      lastMs: 0,
      cacheHits: 0,
      cacheMisses: 0
    };
  }
  return optimizationTimingAccumulator[sectionName];
}

function recordOptimizationTiming(sectionName, durationMs, options = {}) {
  const entry = ensureOptimizationTimingEntry(sectionName);
  if (!entry) return;
  const safeDuration = Math.max(0, Number(durationMs) || 0);
  entry.calls += 1;
  entry.totalMs += safeDuration;
  entry.lastMs = safeDuration;
  if (safeDuration > entry.maxMs) entry.maxMs = safeDuration;
  if (options && options.cacheHit) entry.cacheHits += 1;
  if (options && options.cacheMiss) entry.cacheMisses += 1;
}

function snapshotOptimizationTimingAccumulator(timingState = optimizationTimingAccumulator) {
  if (!timingState || typeof timingState !== 'object') return null;
  const snapshot = {};
  for (const [name, entry] of Object.entries(timingState)) {
    if (!entry || typeof entry !== 'object') continue;
    const calls = Math.max(0, Number(entry.calls) || 0);
    const totalMs = Math.max(0, Number(entry.totalMs) || 0);
    const cacheHits = Math.max(0, Number(entry.cacheHits) || 0);
    const cacheMisses = Math.max(0, Number(entry.cacheMisses) || 0);
    if (calls <= 0 && cacheHits <= 0 && cacheMisses <= 0) continue;
    snapshot[name] = {
      calls,
      totalMs: roundDim(totalMs),
      avgMs: calls > 0 ? roundDim(totalMs / calls) : 0,
      maxMs: roundDim(Math.max(0, Number(entry.maxMs) || 0)),
      lastMs: roundDim(Math.max(0, Number(entry.lastMs) || 0))
    };
    if (cacheHits > 0 || cacheMisses > 0) {
      snapshot[name].cacheHits = cacheHits;
      snapshot[name].cacheMisses = cacheMisses;
    }
  }
  return Object.keys(snapshot).length > 0 ? snapshot : null;
}

function resetOptimizationSummaryMetricsCache() {
  optimizationSummaryMetricsCache.clear();
}

// NOWE: Czyszczenie cache order variants po zmianie algorytmu
function resetSolverOrderVariantsCache() {
  solverItemOrderVariantsCache.clear();
  solverSheetOrderVariantsCache.clear();
}

function escapeOptimizationCacheKeyPart(value) {
  return String(value == null ? '' : value)
    .replace(/\\/g, '\\\\')
    .replace(/\|/g, '\\p')
    .replace(/;/g, '\\s')
    .replace(/,/g, '\\c')
    .replace(/:/g, '\\d')
    .replace(/~/g, '\\t')
    .replace(/§/g, '\\g');
}

function buildOptimizationSummaryRectSignature(rect) {
  if (!rect) return '';
  const edges = rect.edges || {};
  return [
    escapeOptimizationCacheKeyPart(rect.id || ''),
    roundDim(Number(rect.x) || 0),
    roundDim(Number(rect.y) || 0),
    roundDim(Number(rect.w) || 0),
    roundDim(Number(rect.h) || 0),
    roundDim(Number(Object.prototype.hasOwnProperty.call(rect, 'origW') ? rect.origW : rect.w) || 0),
    roundDim(Number(Object.prototype.hasOwnProperty.call(rect, 'origH') ? rect.origH : rect.h) || 0),
    rect.rotated ? 1 : 0,
    edges.l ? 1 : 0,
    edges.r ? 1 : 0,
    edges.t ? 1 : 0,
    edges.b ? 1 : 0,
    escapeOptimizationCacheKeyPart(rect.grain || 'any'),
    escapeOptimizationCacheKeyPart(rect.name || '')
  ].join(',');
}

function buildOptimizationSummaryWasteSignature(waste) {
  if (!waste) return '';
  return [
    roundDim(Number(waste.x) || 0),
    roundDim(Number(waste.y) || 0),
    roundDim(Number(waste.w) || 0),
    roundDim(Number(waste.h) || 0),
    escapeOptimizationCacheKeyPart(waste.type || '')
  ].join(',');
}

function buildOptimizationSummaryCutSignature(sheet) {
  if (!sheet) return '';
  if (sheet.cutMetrics) {
    return [
      'm',
      Number(sheet.cutMetrics.steps) || 0,
      Number(sheet.cutMetrics.setups) || 0,
      Number(sheet.cutMetrics.directionChanges) || 0,
      roundDim(Number(sheet.cutMetrics.totalCutLengthMm) || 0)
    ].join(',');
  }
  const steps = sheet.cutPlan && Array.isArray(sheet.cutPlan.steps) ? sheet.cutPlan.steps : [];
  return `p,${steps.length}`;
}

function buildOptimizationSummaryStrictSignature(strict2Stage) {
  if (!strict2Stage || !Array.isArray(strict2Stage.strips)) return '';
  const strips = strict2Stage.strips.map(strip => {
    const rects = Array.isArray(strip && strip.rects) ? strip.rects.map(buildOptimizationSummaryRectSignature).join(';') : '';
    const subs = Array.isArray(strip && strip.subStrips)
      ? strip.subStrips.map(sub => [
        roundDim(Number(sub && sub.start) || 0),
        roundDim(Number(sub && sub.size) || 0),
        Array.isArray(sub && sub.rects) ? sub.rects.map(buildOptimizationSummaryRectSignature).join(';') : ''
      ].join(':')).join('~')
      : '';
    return [
      roundDim(Number(strip && strip.start) || 0),
      roundDim(Number(strip && strip.size) || 0),
      rects,
      subs
    ].join(':');
  }).join('|');
  return [
    escapeOptimizationCacheKeyPart(strict2Stage.firstStage || ''),
    escapeOptimizationCacheKeyPart(strict2Stage.variantName || ''),
    strips
  ].join('|');
}

function buildOptimizationSummarySheetSignature(sheet) {
  if (!sheet) return '';
  const rects = Array.isArray(sheet.rects) ? sheet.rects.map(buildOptimizationSummaryRectSignature).join(';') : '';
  const wastes = Array.isArray(sheet.wastes) ? sheet.wastes.map(buildOptimizationSummaryWasteSignature).join(';') : '';
  return [
    roundDim(Number(sheet.sheetW) || 0),
    roundDim(Number(sheet.sheetH) || 0),
    escapeOptimizationCacheKeyPart(sheet.solverFamily || ''),
    escapeOptimizationCacheKeyPart(sheet.strategyFamily || ''),
    escapeOptimizationCacheKeyPart(sheet.family || ''),
    escapeOptimizationCacheKeyPart(sheet.strictVariantName || ''),
    escapeOptimizationCacheKeyPart(sheet.strategy || ''),
    escapeOptimizationCacheKeyPart(sheet.searchKey || ''),
    escapeOptimizationCacheKeyPart(sheet.cutPlan && sheet.cutPlan.mode || ''),
    buildOptimizationSummaryCutSignature(sheet),
    rects,
    wastes,
    buildOptimizationSummaryStrictSignature(sheet.strict2Stage)
  ].join('|');
}

function buildOptimizationSummaryMetricsCacheKey(result, sheetsList, skipped, originalSheetsCount, optimizationTargetName = getOptimizationTarget()) {
  const source = result || {};
  const originalCount = typeof originalSheetsCount === 'number'
    ? originalSheetsCount
    : (typeof source.originalSheetsCount === 'number' ? source.originalSheetsCount : sheetsList.length);
  const resultMeta = [
    escapeOptimizationCacheKeyPart(source.solverFamily || ''),
    escapeOptimizationCacheKeyPart(source.strategyFamily || ''),
    escapeOptimizationCacheKeyPart(source.family || ''),
    escapeOptimizationCacheKeyPart(source.strictVariantName || ''),
    escapeOptimizationCacheKeyPart(source.strategy || ''),
    escapeOptimizationCacheKeyPart(source.searchKey || ''),
    escapeOptimizationCacheKeyPart(source.cutPlan && source.cutPlan.mode || ''),
    escapeOptimizationCacheKeyPart(source.strict2Stage ? 'strict2stage' : '')
  ].join('|');
  return [
    escapeOptimizationCacheKeyPart(optimizationTargetName),
    escapeOptimizationCacheKeyPart(getCutAlgorithmMode()),
    escapeOptimizationCacheKeyPart(getFirstCutDirection()),
    skipped,
    originalCount,
    sheetsList.length,
    resultMeta,
    sheetsList.map(buildOptimizationSummarySheetSignature).join('||')
  ].join('§');
}

function cloneOptimizationSummaryMetrics(metrics) {
  if (!metrics || typeof metrics !== 'object') return {};
  return {
    ...metrics,
    largestUsableRemnantDims: {
      ...((metrics && metrics.largestUsableRemnantDims) || { w: 0, h: 0 })
    }
  };
}

function rememberOptimizationSummaryMetrics(cacheKey, metrics) {
  if (!cacheKey) return;
  if (optimizationSummaryMetricsCache.size >= OPTIMIZATION_SUMMARY_CACHE_LIMIT) {
    const oldestKey = optimizationSummaryMetricsCache.keys().next().value;
    if (oldestKey !== undefined) optimizationSummaryMetricsCache.delete(oldestKey);
  }
  optimizationSummaryMetricsCache.set(cacheKey, cloneOptimizationSummaryMetrics(metrics));
}

function setActiveOptimizationProfile(profile) {
  activeOptimizationProfile = profile || OPTIMIZATION_PROFILE_PRESETS.standard;
  return activeOptimizationProfile;
}

function getActiveOptimizationScoreWeights() {
  return DEFAULT_OPTIMIZATION_SCORE_WEIGHTS;
}

function getOptimizationTargetScoreAdjustments(target = optimizationTarget) {
  switch (normalizeOptimizationTarget(target)) {
    case 'sheets':
      return { sheetPenalty: 1.85, remnantBonus: 0.04, underfillPenalty: 0.9, tailFillPenalty: 1.1, fragmentationPenalty: 0.18, fillSpreadPenalty: 0.28, extraCutLengthPenalty: 0.02, extraStepsPenalty: 0.03, extraSetupsPenalty: 0.04, extraDirectionChangesPenalty: 0.04, extraVarietyPenalty: 0.02, extraSeriesBonus: 0.02 };
    case 'production':
      return { sheetPenalty: 1.05, remnantBonus: 0.06, underfillPenalty: 1.4, tailFillPenalty: 1.85, fragmentationPenalty: 1.1, fillSpreadPenalty: 1.45, extraCutLengthPenalty: 0.18, extraStepsPenalty: 0.28, extraSetupsPenalty: 0.42, extraDirectionChangesPenalty: 0.58, extraVarietyPenalty: 0.18, extraSeriesBonus: 0.14 };
    case 'remnants':
      return { sheetPenalty: 0.2, remnantBonus: 0.95, underfillPenalty: 0.28, tailFillPenalty: 0.38, fragmentationPenalty: 0.95, fillSpreadPenalty: 0.55, extraCutLengthPenalty: 0.02, extraStepsPenalty: 0.02, extraSetupsPenalty: 0.03, extraDirectionChangesPenalty: 0.04, extraVarietyPenalty: 0.02, extraSeriesBonus: 0.03 };
    default:
      return { sheetPenalty: 0.35, remnantBonus: 0.08, underfillPenalty: 0.42, tailFillPenalty: 0.55, fragmentationPenalty: 0.14, fillSpreadPenalty: 0.12, extraCutLengthPenalty: 0, extraStepsPenalty: 0, extraSetupsPenalty: 0, extraDirectionChangesPenalty: 0, extraVarietyPenalty: 0, extraSeriesBonus: 0 };
  }
}

function computeOptimizationCompositeScore(result) {
  if (!result) return -Infinity;
  const weights = getActiveOptimizationScoreWeights();
  const targetAdjust = getOptimizationTargetScoreAdjustments();
  const usableArea = (result.totalUsableArea || 0) / 100000;
  const scrapArea = ((typeof result.totalScrapArea === 'number') ? result.totalScrapArea : (result.totalWasteArea || 0)) / 100000;
  const remnantScore = result.totalUsableRemnantScore || 0;
  const tailArea = (result.tailUsedArea || 0) / 100000;
  const weakestArea = (result.weakestSheetUsedArea || 0) / 100000;
  const concentration = result.concentrationScore || 0;
  const underfilledPenalty = result.totalUnderfilledSheetPenalty || 0;
  const tailFillPenalty = result.tailFillPenalty || 0;
  const wasteFragmentationPenalty = result.totalWasteFragmentationPenalty || 0;
  const fillSpreadPenalty = result.fillSpreadPenalty || 0;
  const cutLength = (result.totalCutLengthMm || 0) / 1000;
  const steps = result.totalCutSteps || 0;
  const setups = result.totalSetups || 0;
  const directionChanges = result.totalDirectionChanges || 0;
  const series = result.totalSeriesScore || 0;
  const variety = result.totalVarietyPenalty || 0;
  const panelSawPenalty = result.totalPanelSawPenalty || 0;
  const orientationMixPenalty = result.totalOrientationMixPenalty || 0;
  const stripMixPenalty = result.totalStripMixPenalty || 0;
  const stripPurityScore = result.totalStripPurityScore || 0;
  const largeRectIsolationPenalty = result.largeRectIsolationPenalty || 0;
  const largeRectBandSharingScore = result.largeRectBandSharingScore || 0;
  const familyBandSplitPenalty = result.familyBandSplitPenalty || 0;
  const familyBandCohesionScore = result.familyBandCohesionScore || 0;
  const sharedBandFragmentPenalty = result.sharedBandFragmentPenalty || 0;
  const sharedBandMergeScore = result.sharedBandMergeScore || 0;
  const adjacentCutLineFragmentPenalty = result.adjacentCutLineFragmentPenalty || 0;
  const adjacentCutLineMergeScore = result.adjacentCutLineMergeScore || 0;
  const smallPartIntrusionPenalty = result.smallPartIntrusionPenalty || 0;
  const smallPartEdgeBandScore = result.smallPartEdgeBandScore || 0;
  const smallPartScatterPenalty = result.smallPartScatterPenalty || 0;
  const dominantSmallPartBandShare = result.dominantSmallPartBandShare || 0;
  const largestSingleRemnantArea = (result.largestUsableRemnantArea || 0) / 100000;
  const largestSingleRemnantShortSide = (result.largestUsableRemnantShortSide || 0) / 1000;
  const utilization = (parseFloat(result.utilization) || 0) / 10;
  const usedSheets = result.usedSheetsCount || (Array.isArray(result.sheets) ? result.sheets.length : 0);
  const targetName = normalizeOptimizationTarget(result && result.optimizationTarget ? result.optimizationTarget : optimizationTarget);
  const panelSawPenaltyWeight = targetName === 'production' ? 2.6 : (targetName === 'sheets' ? 0.95 : (targetName === 'remnants' ? 0.2 : 0.45));
  const orientationMixPenaltyWeight = targetName === 'production' ? 1.45 : (targetName === 'sheets' ? 0.55 : (targetName === 'remnants' ? 0.14 : 0.22));
  const stripMixPenaltyWeight = targetName === 'production' ? 1.9 : (targetName === 'sheets' ? 0.38 : (targetName === 'remnants' ? 0.18 : 0.24));
  const stripPurityBonusWeight = targetName === 'production' ? 1.2 : (targetName === 'sheets' ? 0.24 : (targetName === 'remnants' ? 0.12 : 0.16));
  const largeRectIsolationPenaltyWeight = targetName === 'production' ? 3.15 : (targetName === 'sheets' ? 0.48 : (targetName === 'remnants' ? 0.1 : 0.24));
  const largeRectBandSharingBonusWeight = targetName === 'production' ? 1.35 : (targetName === 'sheets' ? 0.16 : (targetName === 'remnants' ? 0.05 : 0.09));
  const familyBandSplitPenaltyWeight = targetName === 'production' ? 3.55 : (targetName === 'sheets' ? 0.52 : (targetName === 'remnants' ? 0.08 : 0.18));
  const familyBandCohesionBonusWeight = targetName === 'production' ? 1.95 : (targetName === 'sheets' ? 0.22 : (targetName === 'remnants' ? 0.04 : 0.07));
  const sharedBandFragmentPenaltyWeight = targetName === 'production' ? 2.45 : (targetName === 'sheets' ? 0.38 : (targetName === 'remnants' ? 0.06 : 0.14));
  const sharedBandMergeBonusWeight = targetName === 'production' ? 1.75 : (targetName === 'sheets' ? 0.18 : (targetName === 'remnants' ? 0.04 : 0.08));
  const adjacentCutLineFragmentPenaltyWeight = targetName === 'production' ? 2.75 : (targetName === 'sheets' ? 0.42 : (targetName === 'remnants' ? 0.07 : 0.16));
  const adjacentCutLineMergeBonusWeight = targetName === 'production' ? 1.95 : (targetName === 'sheets' ? 0.20 : (targetName === 'remnants' ? 0.05 : 0.09));
  const smallPartIntrusionPenaltyWeight = targetName === 'production' ? 2.85 : (targetName === 'sheets' ? 0.55 : (targetName === 'remnants' ? 0.14 : 0.22));
  const smallPartScatterPenaltyWeight = targetName === 'production' ? 1.9 : (targetName === 'sheets' ? 0.32 : (targetName === 'remnants' ? 0.12 : 0.16));
  const smallPartEdgeBandBonusWeight = targetName === 'production' ? 1.55 : (targetName === 'sheets' ? 0.18 : (targetName === 'remnants' ? 0.08 : 0.12));
  const smallPartBandShareBonusWeight = targetName === 'production' ? 0.95 : (targetName === 'sheets' ? 0.12 : (targetName === 'remnants' ? 0.06 : 0.08));
  const largestSingleRemnantAreaBonusWeight = targetName === 'production' ? 0.22 : (targetName === 'sheets' ? 0.05 : (targetName === 'remnants' ? 0.42 : 0.08));
  const largestSingleRemnantShortSideBonusWeight = targetName === 'production' ? 0.82 : (targetName === 'sheets' ? 0.12 : (targetName === 'remnants' ? 0.28 : 0.14));

  return (usableArea * weights.usableBonus)
    - (scrapArea * weights.scrapPenalty)
    + (remnantScore * targetAdjust.remnantBonus)
    - (tailArea * weights.tailPenalty)
    - (weakestArea * weights.weakestPenalty)
    + (concentration * weights.concentrationBonus)
    - (underfilledPenalty * (targetAdjust.underfillPenalty || 0))
    - (tailFillPenalty * (targetAdjust.tailFillPenalty || 0))
    - (wasteFragmentationPenalty * (targetAdjust.fragmentationPenalty || 0))
    - (fillSpreadPenalty * (targetAdjust.fillSpreadPenalty || 0))
    - (usedSheets * targetAdjust.sheetPenalty)
    - (cutLength * (weights.cutLengthPenalty + targetAdjust.extraCutLengthPenalty))
    - (steps * (weights.stepsPenalty + targetAdjust.extraStepsPenalty))
    - (setups * (weights.setupsPenalty + targetAdjust.extraSetupsPenalty))
    - (directionChanges * ((weights.directionChangesPenalty || 0) + targetAdjust.extraDirectionChangesPenalty))
    - (panelSawPenalty * panelSawPenaltyWeight)
    - (orientationMixPenalty * orientationMixPenaltyWeight)
    - (stripMixPenalty * stripMixPenaltyWeight)
    + (stripPurityScore * stripPurityBonusWeight)
    - (largeRectIsolationPenalty * largeRectIsolationPenaltyWeight)
    + (largeRectBandSharingScore * largeRectBandSharingBonusWeight)
    - (familyBandSplitPenalty * familyBandSplitPenaltyWeight)
    + (familyBandCohesionScore * familyBandCohesionBonusWeight)
    - (sharedBandFragmentPenalty * sharedBandFragmentPenaltyWeight)
    + (sharedBandMergeScore * sharedBandMergeBonusWeight)
    - (adjacentCutLineFragmentPenalty * adjacentCutLineFragmentPenaltyWeight)
    + (adjacentCutLineMergeScore * adjacentCutLineMergeBonusWeight)
    - (smallPartIntrusionPenalty * smallPartIntrusionPenaltyWeight)
    - (smallPartScatterPenalty * smallPartScatterPenaltyWeight)
    + (smallPartEdgeBandScore * smallPartEdgeBandBonusWeight)
    + (dominantSmallPartBandShare * smallPartBandShareBonusWeight)
    + (largestSingleRemnantArea * largestSingleRemnantAreaBonusWeight)
    + (largestSingleRemnantShortSide * largestSingleRemnantShortSideBonusWeight)
    + (series * (weights.seriesBonus + targetAdjust.extraSeriesBonus))
    - (variety * (weights.varietyPenalty + targetAdjust.extraVarietyPenalty))
    + (utilization * weights.utilizationBonus);
}

function getGroupKey(w, h, edges, grain, name) {
  const edgeStr = `${edges.l?1:0}${edges.r?1:0}${edges.t?1:0}${edges.b?1:0}`;
  return `${w}x${h}_${edgeStr}_${grain}_${name||''}`;
}

function updateSheetDimsLabel(){
  if(availableSheets.length === 0) {
    el('sheetDimsLabel').textContent = 'Brak płyt';
  } else if(availableSheets.length === 1) {
    const sheet = availableSheets[0];
    el('sheetDimsLabel').textContent = `${sheet.w} × ${sheet.h} mm`;
  } else {
    el('sheetDimsLabel').textContent = `${availableSheets.length} płyt`;
  }
  
  if(sheetGrainEnabled) {
    if(sheetGrainDirection === 'horizontal') {
      el('grainDirectionText').textContent = `→ Poziome`;
    } else {
      el('grainDirectionText').textContent = `↓ Pionowe`;
    }
  }
}

// NOWE: Funkcje zarządzania płytami
function initializeDefaultSheets() {
  if (!Array.isArray(availableSheets)) availableSheets = [];
  syncSheetManagementUi();
}

function initializeDraftRows() {
  ensureItemDraftRows();
  ensureSheetDraftRows();
  renderItemEntryRows();
  renderSheetEntryRows();
}

function syncSheetManagementUi() {
  renderSheetsList();
  updateSheetDimsLabel();
}

function commitSheetStateChange(reason, options = {}) {
  syncSheetManagementUi();
  if (options.hideSuggestedSheet) hideSuggestedSheet();
  if (reason) refreshAfterSheetChange({ reason });
}

function commitItemStateChange(reason) {
  refreshList();
  if (reason) refreshAfterItemChange({ reason });
}

function clearNewItemInputs() {
  const nameInput = el('newName');
  const wInput = el('newW');
  const hInput = el('newH');
  const qtyInput = el('newQty');
  if (nameInput) nameInput.value = '';
  if (wInput) wInput.value = '';
  if (hInput) hInput.value = '';
  if (qtyInput) qtyInput.value = '1';
  updateNewEdgeLabels();
}

function renderSheetsList() {
  return renderSheetsListImpl();
}

function refreshList() {
  return refreshListImpl();
}

function addItem() {
  return addItemImpl();
}

function clearAll() {
  return clearAllImpl();
}

// Helper functions for group management
function changeGroupQty(groupId, delta) {
  return changeGroupQtyImpl(groupId, delta);
}

function removeGroup(groupId) {
  return removeGroupImpl(groupId);
}

// Edge management functions
function toggleNewEdge(side) {
  return toggleNewEdgeImpl(side);
}

function setAllNewEdges(value) {
  return setAllNewEdgesImpl(value);
}

function updateNewEdgeLabels() {
  return updateNewEdgeLabelsImpl();
}

// Grain management functions
function setNewGrain(grain) {
  return setNewGrainImpl(grain);
}

function refreshAfterSheetChange(context = {}) {
  return refreshAfterSheetChangeImpl(context);
}

function loadSample() {
  return loadSampleImpl();
}

function quickAddSheet(w, h, name) {
  const sheetW = parseDim(w, 0);
  const sheetH = parseDim(h, 0);
  if (sheetW < 100 || sheetH < 100) return;
  addBuiltSheetCopies(sheetW, sheetH, 1, name || '', 'standard');
  commitSheetStateChange('sheet-added');
}

function addCustomSheet() {
  const w = parseDim(el('quickSheetW').value, 2800);
  const h = parseDim(el('quickSheetH').value, 2070);
  const qty = parseInt(el('quickSheetQty').value) || 1;
  
  if(w < 100 || h < 100) {
    alert('Wymiary płyty muszą być co najmniej 100mm!');
    return;
  }
  
  if(qty < 1 || qty > 10) {
    alert('Ilość musi być między 1 a 10!');
    return;
  }
  
  // Dodaj wielokrotnie tę samą płytę
  appendLooseSheetCopies({
    w,
    h,
    name: `Płyta ${w}×${h}`,
    type: 'custom'
  }, qty);
  
  // Wyczyść pola formularza
  el('quickSheetW').value = '';
  el('quickSheetH').value = '';
  el('quickSheetQty').value = '1';
  
  commitSheetStateChange('sheet-added');
}

function addNewSheet() {
  // Zamiast modalnego okna, focus na polu ręcznego dodawania
  el('quickSheetW').focus();
}

function saveSheetFromModal(editId = null) {
  const name = el('modalSheetName').value.trim() || 'Płyta niestandardowa';
  const w = parseDim(el('modalSheetW').value, 2800);
  const h = parseDim(el('modalSheetH').value, 2070);
  
  if(editId) {
    const sheet = availableSheets.find(s => s.id === editId);
    if(sheet) {
      sheet.name = name;
      sheet.w = w;
      sheet.h = h;
    }
  }
  
  document.querySelector('.sheet-modal').remove();
  commitSheetStateChange(editId ? 'sheet-edited' : 'sheet-added');
}

function removeSheet(sheetId) {
  if(confirm('Czy na pewno usunąć tę płytę?')) {
    removeAvailableSheetsByIds([sheetId]);
    commitSheetStateChange('sheet-removed');
  }
}

function editSheet(sheetId) {
  const sheet = availableSheets.find(s => s.id === sheetId);
  if(sheet) {
    showEditSheetModal(sheet);
  }
}

function showEditSheetModal(sheet) {
  const safeSheetName = escapeHtml(sheet.name);
  const safeSheetW = escapeHtml(sheet.w);
  const safeSheetH = escapeHtml(sheet.h);
  const safeSheetId = escapeJsStringForHtmlAttribute(sheet.id);
  const modal = document.createElement('div');
  modal.className = 'sheet-modal';
  modal.innerHTML = `
    <div class="sheet-modal-content">
      <div class="sheet-modal-header">
        <h3 class="sheet-modal-title">Edytuj płytę</h3>
        <button class="sheet-modal-close" onclick="this.closest('.sheet-modal').remove()">×</button>
      </div>
      <div class="sheet-modal-body">
        <div>
          <label>Nazwa (opcjonalnie)</label>
          <input type="text" id="modalSheetName" value="${safeSheetName}">
        </div>
        <div class="grid-2">
          <div>
            <label>Szerokość (mm)</label>
            <input type="number" id="modalSheetW" value="${safeSheetW}" min="100">
          </div>
          <div>
            <label>Wysokość (mm)</label>
            <input type="number" id="modalSheetH" value="${safeSheetH}" min="100">
          </div>
        </div>
      </div>
      <div class="sheet-modal-footer">
        <button class="btn btn-outline" onclick="this.closest('.sheet-modal').remove()">Anuluj</button>
        <button class="btn btn-primary" onclick="saveSheetFromModal('${safeSheetId}')">Zapisz</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

function getPhysicalGrainDir(rect) {
  if (!rect || !rect.grain || rect.grain === 'any' || rect.grain === 'none') return 'any';
  if (!rect.rotated) return rect.grain;
  return rect.grain === 'horizontal' ? 'vertical' : 'horizontal';
}

function validateSheetPhysicalFeasibility(sheet, kerf, options = {}) {
  const errors = [];
  if (!sheet || !Array.isArray(sheet.rects) || sheet.rects.length === 0) return errors;
  const tol = typeof GEOM_TOL === 'number' ? GEOM_TOL : 0.1;
  const safeKerf = roundDim(Math.max(0, Number(sheet.kerfMm != null ? sheet.kerfMm : kerf) || 0));
  const rawTrim = sheet.trimMm != null
    ? Number(sheet.trimMm)
    : (typeof sheetTrimMm !== 'undefined' ? Number(sheetTrimMm) : 0);
  const trim = roundDim(Math.max(0, Number.isFinite(rawTrim) ? rawTrim : 0));
  const tpe = (sheet.trimPerEdge && typeof sheet.trimPerEdge === 'object')
    ? {
        l: roundDim(Math.max(0, Number(sheet.trimPerEdge.l) || 0)),
        r: roundDim(Math.max(0, Number(sheet.trimPerEdge.r) || 0)),
        t: roundDim(Math.max(0, Number(sheet.trimPerEdge.t) || 0)),
        b: roundDim(Math.max(0, Number(sheet.trimPerEdge.b) || 0))
      }
    : { l: trim, r: trim, t: trim, b: trim };
  const hasAnyTrim = tpe.l > DIM_EPS || tpe.r > DIM_EPS || tpe.t > DIM_EPS || tpe.b > DIM_EPS;
  const sheetW = Number(sheet.sheetW) || 0;
  const sheetH = Number(sheet.sheetH) || 0;
  const originX = tpe.l;
  const originY = tpe.t;
  const usableMaxX = sheetW - tpe.r;
  const usableMaxY = sheetH - tpe.b;
  const label = options.sheetLabel || 'Płyta';
  const rects = sheet.rects;

  for (const r of rects) {
    if (!r) continue;
    if (r.x < -tol || r.y < -tol || r.x + r.w > sheetW + tol || r.y + r.h > sheetH + tol) {
      errors.push(`${label}: formatka ${r.w}×${r.h} poza obrysem płyty (x=${Math.round(r.x)}, y=${Math.round(r.y)}).`);
    }
    if (hasAnyTrim) {
      if (r.x < originX - tol || r.y < originY - tol || (r.x + r.w) > usableMaxX + tol || (r.y + r.h) > usableMaxY + tol) {
        const trimDesc = (tpe.l === tpe.r && tpe.l === tpe.t && tpe.l === tpe.b)
          ? `trim=${trim}mm`
          : `trim L${tpe.l}/P${tpe.r}/G${tpe.t}/D${tpe.b}mm`;
        errors.push(`${label}: formatka ${r.w}×${r.h} wchodzi w margines ${trimDesc}.`);
      }
    }
    if (typeof sheetGrainEnabled !== 'undefined' && sheetGrainEnabled && typeof getPhysicalGrainDir === 'function') {
      const phys = getPhysicalGrainDir(r);
      if (phys !== 'any' && phys !== sheetGrainDirection) {
        errors.push(`${label}: formatka ${r.w}×${r.h} ma niezgodne usłojenie po obrocie (jest ${phys}, płyta ${sheetGrainDirection}).`);
      }
    }
  }

  for (let i = 0; i < rects.length; i++) {
    const a = rects[i];
    if (!a) continue;
    for (let j = i + 1; j < rects.length; j++) {
      const b = rects[j];
      if (!b) continue;
      if (typeof rectsOverlap === 'function' && rectsOverlap(a, b)) {
        errors.push(`${label}: kolizja formatek ${a.w}×${a.h} i ${b.w}×${b.h}.`);
        continue;
      }
      if (safeKerf > DIM_EPS) {
        const overlapX = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
        const overlapY = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
        if (overlapY > tol && overlapX <= tol) {
          const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
          if (gapX + tol < safeKerf) {
            errors.push(`${label}: za mały odstęp kerf w poziomie między ${a.w}×${a.h} i ${b.w}×${b.h} (gap=${gapX.toFixed(1)}mm, kerf=${safeKerf}mm).`);
          }
        } else if (overlapX > tol && overlapY <= tol) {
          const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
          if (gapY + tol < safeKerf) {
            errors.push(`${label}: za mały odstęp kerf w pionie między ${a.w}×${a.h} i ${b.w}×${b.h} (gap=${gapY.toFixed(1)}mm, kerf=${safeKerf}mm).`);
          }
        }
      }
    }
  }

  if (options.requireGuillotinePlan) {
    const mode = sheet.cutPlan && sheet.cutPlan.mode;
    const steps = sheet.cutPlan && Array.isArray(sheet.cutPlan.steps) ? sheet.cutPlan.steps : [];
    const usableSteps = steps.filter(s => s && !s.isTrim && s.stage !== 0);
    if (mode !== 'strict-2stage' && mode !== 'layout-slicing') {
      errors.push(`${label}: plan cięcia nie jest poprawnym drzewem gilotynowym (mode=${mode || 'brak'}).`);
    } else if (rects.length >= 2 && usableSteps.length < rects.length - 1) {
      errors.push(`${label}: zbyt mało cięć gilotynowych (${usableSteps.length} dla ${rects.length} formatek).`);
    }
  }

  return errors;
}

function validateStrict2StageSheets(sheetsToValidate, kerf) {
  const errors = [];
  const tol = GEOM_TOL;

  kerf = roundDim(kerf);

  for (let si = 0; si < (sheetsToValidate || []).length; si++) {
    const sheet = sheetsToValidate[si];
    if (!sheet || !sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') continue;

    const sheetKerf = roundDim(Math.max(0, Number(sheet.kerfMm != null ? sheet.kerfMm : kerf) || 0));
    const sheetW = sheet.sheetW;
    const sheetH = sheet.sheetH;
    const firstStage = sheet.cutPlan.firstStage;
    const rects = (sheet.rects || []).slice();

    errors.push(...validateSheetPhysicalFeasibility(sheet, sheetKerf, {
      sheetLabel: `Płyta ${si + 1}`,
      requireGuillotinePlan: true
    }));

    // 2-stage strip feasibility
    if (firstStage === 'horizontal') {
      if (sheet.strict2Stage && sheet.strict2Stage.firstStage === 'horizontal' && Array.isArray(sheet.strict2Stage.strips)) {
        const strips = sheet.strict2Stage.strips
          .map(s => ({
            start: roundDim(s.start),
            size: roundDim(s.size),
            subStrips: Array.isArray(s.subStrips) ? s.subStrips : []
          }))
          .sort((a, b) => a.start - b.start);

        for (let i = 1; i < strips.length; i++) {
          const prevEnd = strips[i - 1].start + strips[i - 1].size;
          const gap = strips[i].start - prevEnd;
          if (gap + tol < sheetKerf) {
            errors.push(`Płyta ${si + 1}: za mały odstęp między pasami (gap=${gap.toFixed(1)}mm, kerf=${sheetKerf}mm).`);
          }
        }

        for (const strip of strips) {
          const subs = strip.subStrips
            .map(ss => ({ start: roundDim(ss.start), size: roundDim(ss.size) }))
            .sort((a, b) => a.start - b.start);
          for (let j = 1; j < subs.length; j++) {
            const prevEnd = subs[j - 1].start + subs[j - 1].size;
            const gap = subs[j].start - prevEnd;
            if (gap + tol < sheetKerf) {
              errors.push(`Płyta ${si + 1}: za mały odstęp kerf między kolumnami w pasie (gap=${gap.toFixed(1)}mm, kerf=${sheetKerf}mm).`);
            }
          }
        }
      } else {
      const remainingRects = rects.slice().sort((a, b) => a.y - b.y);
      const strips = [];

      while (remainingRects.length > 0) {
        const stripStart = remainingRects[0].y;
        const baseRects = remainingRects.filter(r => Math.abs(r.y - stripStart) <= tol);
        const stripEnd = baseRects.reduce((m, r) => Math.max(m, r.y + r.h), stripStart);
        const stripRects = remainingRects.filter(r => r.y >= stripStart - tol && (r.y + r.h) <= stripEnd + tol);
        if (stripRects.length === 0) break;

        strips.push({ start: stripStart, end: stripEnd, rects: stripRects });

        for (const r of stripRects) {
          const idx = remainingRects.indexOf(r);
          if (idx >= 0) remainingRects.splice(idx, 1);
        }
      }

      strips.sort((a, b) => a.start - b.start);
      for (let i = 1; i < strips.length; i++) {
        const gap = strips[i].start - strips[i - 1].end;
        if (gap + tol < kerf) {
          errors.push(`Płyta ${si + 1}: za mały odstęp między pasami (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
        }
      }

      for (const strip of strips) {
        const byX = new Map();
        for (const r of strip.rects) {
          const key = Math.round(r.x);
          if (!byX.has(key)) byX.set(key, []);
          byX.get(key).push(r);
        }

        const columns = Array.from(byX.entries()).map(([x0, rs]) => {
          const colW = rs.reduce((m, r) => Math.max(m, r.w), 0);
          return { x0, w: colW, rects: rs };
        }).sort((a, b) => a.x0 - b.x0);

        for (let c = 0; c < columns.length - 1; c++) {
          const a = columns[c], b = columns[c + 1];
          const gap = b.x0 - (a.x0 + a.w);
          if (gap + tol < kerf) {
            errors.push(`Płyta ${si + 1}: za mały odstęp kerf między kolumnami w pasie (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
          }
        }

        for (const col of columns) {
          const sorted = col.rects.slice().sort((a, b) => a.y - b.y);
          for (const r of sorted) {
            if (r.y < strip.start - tol || (r.y + r.h) > strip.end + tol) {
              errors.push(`Płyta ${si + 1}: formatka wychodzi poza pas (y=${Math.round(r.y)}, h=${Math.round(r.h)}).`);
            }
          }
          for (let k = 0; k < sorted.length - 1; k++) {
            const a = sorted[k], b = sorted[k + 1];
            const gap = b.y - (a.y + a.h);
            if (gap + tol < kerf) {
              errors.push(`Płyta ${si + 1}: za mały odstęp kerf w kolumnie (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
            }
          }
        }
      }
      }
    } else if (firstStage === 'vertical') {
      if (sheet.strict2Stage && sheet.strict2Stage.firstStage === 'vertical' && Array.isArray(sheet.strict2Stage.strips)) {
        const strips = sheet.strict2Stage.strips
          .map(s => ({
            start: roundDim(s.start),
            size: roundDim(s.size),
            subStrips: Array.isArray(s.subStrips) ? s.subStrips : []
          }))
          .sort((a, b) => a.start - b.start);

        for (let i = 1; i < strips.length; i++) {
          const prevEnd = strips[i - 1].start + strips[i - 1].size;
          const gap = strips[i].start - prevEnd;
          if (gap + tol < kerf) {
            errors.push(`Płyta ${si + 1}: za mały odstęp między pasami (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
          }
        }

        for (const strip of strips) {
          const subs = strip.subStrips
            .map(ss => ({ start: roundDim(ss.start), size: roundDim(ss.size) }))
            .sort((a, b) => a.start - b.start);
          for (let j = 1; j < subs.length; j++) {
            const prevEnd = subs[j - 1].start + subs[j - 1].size;
            const gap = subs[j].start - prevEnd;
            if (gap + tol < kerf) {
              errors.push(`Płyta ${si + 1}: za mały odstęp kerf między podpasami w pasie (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
            }
          }
        }
      } else {
      const remainingRects = rects.slice().sort((a, b) => a.x - b.x);
      const strips = [];

      while (remainingRects.length > 0) {
        const stripStart = remainingRects[0].x;
        const baseRects = remainingRects.filter(r => Math.abs(r.x - stripStart) <= tol);
        const stripEnd = baseRects.reduce((m, r) => Math.max(m, r.x + r.w), stripStart);
        const stripRects = remainingRects.filter(r => r.x >= stripStart - tol && (r.x + r.w) <= stripEnd + tol);
        if (stripRects.length === 0) break;

        strips.push({ start: stripStart, end: stripEnd, rects: stripRects });

        for (const r of stripRects) {
          const idx = remainingRects.indexOf(r);
          if (idx >= 0) remainingRects.splice(idx, 1);
        }
      }

      strips.sort((a, b) => a.start - b.start);
      for (let i = 1; i < strips.length; i++) {
        const gap = strips[i].start - strips[i - 1].end;
        if (gap + tol < kerf) {
          errors.push(`Płyta ${si + 1}: za mały odstęp między pasami (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
        }
      }

      for (const strip of strips) {
        const byY = new Map();
        for (const r of strip.rects) {
          const key = Math.round(r.y);
          if (!byY.has(key)) byY.set(key, []);
          byY.get(key).push(r);
        }

        const bands = Array.from(byY.entries()).map(([y0, rs]) => {
          const bandH = rs.reduce((m, r) => Math.max(m, r.h), 0);
          return { y0, h: bandH, rects: rs };
        }).sort((a, b) => a.y0 - b.y0);

        for (let c = 0; c < bands.length - 1; c++) {
          const a = bands[c], b = bands[c + 1];
          const gap = b.y0 - (a.y0 + a.h);
          if (gap + tol < kerf) {
            errors.push(`Płyta ${si + 1}: za mały odstęp kerf między podpasami w pasie (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
          }
        }

        for (const band of bands) {
          const sorted = band.rects.slice().sort((a, b) => a.x - b.x);
          for (const r of sorted) {
            if (r.x < strip.start - tol || (r.x + r.w) > strip.end + tol) {
              errors.push(`Płyta ${si + 1}: formatka wychodzi poza pas (x=${Math.round(r.x)}, w=${Math.round(r.w)}).`);
            }
          }
          for (let k = 0; k < sorted.length - 1; k++) {
            const a = sorted[k], b = sorted[k + 1];
            const gap = b.x - (a.x + a.w);
            if (gap + tol < kerf) {
              errors.push(`Płyta ${si + 1}: za mały odstęp kerf w podpasie (gap=${gap.toFixed(1)}mm, kerf=${kerf}mm).`);
            }
          }
        }
      }
      }
    } else {
      errors.push(`Płyta ${si + 1}: nieznany tryb firstStage=${String(firstStage)}.`);
    }

    // Basic cutPlan sanity
    const steps = (sheet.cutPlan.steps || []).slice();
    for (const s of steps) {
      if (!s || (s.direction !== 'horizontal' && s.direction !== 'vertical')) {
        errors.push(`Płyta ${si + 1}: nieprawidłowy krok cięcia w cutPlan.`);
        continue;
      }
      if (typeof s.position !== 'number' || typeof s.lengthMm !== 'number') {
        errors.push(`Płyta ${si + 1}: krok cięcia bez position/lengthMm.`);
        continue;
      }
      if (s.direction === 'horizontal' && (s.position < -tol || s.position > sheetH + tol)) {
        errors.push(`Płyta ${si + 1}: poziome cięcie poza płytą (y=${s.position}).`);
      }
      if (s.direction === 'vertical' && (s.position < -tol || s.position > sheetW + tol)) {
        errors.push(`Płyta ${si + 1}: pionowe cięcie poza płytą (x=${s.position}).`);
      }
      if (s.lengthMm < -tol) {
        errors.push(`Płyta ${si + 1}: ujemna długość cięcia.`);
      }
    }
  }

  return errors;
}

function showValidationModal(errors) {
  if (!errors || errors.length === 0) return;
  const safeErrorsText = errors.map(e => `- ${escapeHtml(e)}`).join('\n');

  document.querySelectorAll('.sheet-modal.validation-modal').forEach(m => m.remove());

  const modal = document.createElement('div');
  modal.className = 'sheet-modal validation-modal';
  modal.innerHTML = `
    <div class="sheet-modal-content" style="max-width:720px">
      <div class="sheet-modal-header">
        <h3 class="sheet-modal-title">Walidacja rozkroju (strict 2‑stage)</h3>
        <button class="sheet-modal-close" onclick="this.closest('.sheet-modal').remove()">×</button>
      </div>
      <div class="sheet-modal-body" style="gap:10px">
        <div style="font-size:13px;color:#991b1b;background:#fee2e2;border:1px solid #ef4444;border-radius:6px;padding:10px;line-height:1.35;white-space:pre-wrap">
${safeErrorsText}
        </div>
        <small style="color:var(--muted)">
          To nie blokuje działania — to sygnał, że układ może być niewykonalny lub zawiera błąd (kerf/pasy/kolizje/usłojenie).
        </small>
      </div>
      <div class="sheet-modal-footer">
        <button class="btn btn-primary" onclick="this.closest('.sheet-modal').remove()">OK</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

function renderSheetsListImpl() {
  const container = el('sheetsList');
  if (container) {
    if (!Array.isArray(availableSheets) || availableSheets.length === 0) {
      container.innerHTML = '<div class="empty-state" style="padding:12px;color:var(--muted);font-size:12px">Brak płyt. Dodaj płyty powyżej.</div>';
    } else {
      container.innerHTML = '<div class="empty-state" style="padding:12px;color:var(--muted);font-size:12px">Płyty są widoczne bezpośrednio w tabeli powyżej.</div>';
    }
  }
  renderSheetEntryRows();
}

function clearAllSheets() {
  if(confirm('Czy wyczyścić wszystkie płyty?')) {
    availableSheets = [];
    commitSheetStateChange('sheet-cleared');
  }
}

// NOWE: Funkcja do przeładowania formatek po zmianie płyt
function clearCurrentLayout() {
  (sheets || []).forEach(sheet => {
    clearManualCutPlanState(sheet);
  });
  sheets = [];
  items = [];
  selectedSheet = 0;
  skipped = 0;
  pendingPreserveLayoutOnNextCalculate = false;
  lastCalculatedItemGroupsSignature = '';
  lastSolverExecutionInfo = null;
  setCutStepClickedIndex(null);
  clearCutPlanCache(); // wyczyść cache przy resetowaniu stanu
  draggedRect = null;
  draggedRectData = null;
  isDraggingBetweenSheets = false;
  lastClickTime = 0;
  lastClickRect = null;
  dragOffset = {x:0,y:0};
  try { setHoveredCutStep(null); } catch (_) {}
  document.querySelectorAll('.sheet-modal').forEach(modal => modal.remove());
  hideSkippedInfo();
  if (el('skippedList')) el('skippedList').textContent = '';
  hideEfficiencyInfo();
  if (el('efficiencyList')) el('efficiencyList').textContent = '';
  hideSuggestedSheet();
  renderThumbs();
  drawPlaceholder();
  updateSummary();
  setCalculationUiState(false);
  if (el('canvasHint')) el('canvasHint').style.display = 'none';
  if (el('mainSvg')) el('mainSvg').style.cursor = 'default';
  document.body.style.cursor = 'default';
}

function refreshAfterItemChange(options = {}) {
  pendingPreserveLayoutOnNextCalculate = false;
  return;
}

function refreshAfterSheetChangeImpl(options = {}) {
  const reason = options && options.reason ? String(options.reason) : '';
  const shouldPreserveOnNextCalculate = reason === 'sheet-added'
    && sheets.length > 0
    && skipped > 0
    && lastCalculatedItemGroupsSignature
    && buildItemGroupsCalculationSignature() === lastCalculatedItemGroupsSignature;
  pendingPreserveLayoutOnNextCalculate = !!shouldPreserveOnNextCalculate;
}

function waitForPendingEntryCommits() {
  return new Promise(resolve => setTimeout(resolve, 0));
}

function snapValue(value, targets, threshold = 20){
  let closestTarget = null;
  let minDistance = threshold;
  
  for(const t of targets){
    const distance = Math.abs(value - t);
    if(distance < minDistance) {
      minDistance = distance;
      closestTarget = t;
    }
  }
  
  return closestTarget !== null ? closestTarget : value;
}

function collectSnapLines(sheet, draggedRect){
  const kerf = Math.max(0, Number(sheet && sheet.kerfMm != null ? sheet.kerfMm : (el('kerf') && el('kerf').value ? parseFloat(el('kerf').value) : 0)) || 0);
  const trim = Math.max(0, Number(sheet && sheet.trimMm != null ? sheet.trimMm : (typeof sheetTrimMm !== 'undefined' ? Number(sheetTrimMm) : 0)) || 0);
  const leftXs = [0];
  const rightXs = [sheet.sheetW];
  const topYs = [0];
  const bottomYs = [sheet.sheetH];

  if (trim > DIM_EPS && trim < sheet.sheetW - trim && trim < sheet.sheetH - trim) {
    leftXs.push(trim, sheet.sheetW - trim);
    rightXs.push(trim, sheet.sheetW - trim);
    topYs.push(trim, sheet.sheetH - trim);
    bottomYs.push(trim, sheet.sheetH - trim);
  }

  // Przyciąganie do krawędzi innych formatek oraz z dokładnym uwzględnieniem rzazu (kerf)
  const dragId = draggedRect && draggedRect.rect ? draggedRect.rect.id : (draggedRect ? draggedRect.id : null);
  for (const r of (sheet.rects || [])) {
    if (r.id === dragId) continue;
    const rx = roundDim(r.x);
    const rx2 = roundDim(r.x + r.w);
    const ry = roundDim(r.y);
    const ry2 = roundDim(r.y + r.h);
    leftXs.push(rx, rx2);
    rightXs.push(rx, rx2);
    topYs.push(ry, ry2);
    bottomYs.push(ry, ry2);
    if (kerf > DIM_EPS) {
      leftXs.push(roundDim(rx2 + kerf));
      rightXs.push(roundDim(rx - kerf));
      topYs.push(roundDim(ry2 + kerf));
      bottomYs.push(roundDim(ry - kerf));
    }
  }

  // Przyciąganie do aktywnych linii cięcia (po obu stronach rzazu piły)
  const cutSteps = getSheetCutPlanDisplaySteps(sheet);
  for (const s of cutSteps) {
    if (!s || typeof s.position !== 'number' || !Number.isFinite(s.position)) continue;
    const p = roundDim(s.position);
    if (s.direction === 'vertical') {
      leftXs.push(p);
      rightXs.push(p);
      if (kerf > DIM_EPS) {
        leftXs.push(roundDim(p + kerf));
        rightXs.push(roundDim(p - kerf));
      }
    } else if (s.direction === 'horizontal') {
      topYs.push(p);
      bottomYs.push(p);
      if (kerf > DIM_EPS) {
        topYs.push(roundDim(p + kerf));
        bottomYs.push(roundDim(p - kerf));
      }
    }
  }

  const dedupe = (arr) => Array.from(new Set(arr.filter(v => Number.isFinite(v))));
  const xs = dedupe(leftXs.concat(rightXs));
  const ys = dedupe(topYs.concat(bottomYs));
  return {
    xs,
    ys,
    leftXs: dedupe(leftXs),
    rightXs: dedupe(rightXs),
    topYs: dedupe(topYs),
    bottomYs: dedupe(bottomYs),
    kerf
  };
}
function clearSnapGuides() {
  ['snapGuideX','snapGuideY'].forEach(function(id){
    const el2 = document.getElementById(id);
    if (el2) el2.remove();
  });
}

function showSnapGuides(snapX, snapY, sheet) {
  const svg = el('mainSvg');
  if (!svg || !sheet) { clearSnapGuides(); return; }
  const sc = svgScale || 1;
  const ox = typeof svgOffsetX !== 'undefined' ? svgOffsetX : (svgPadding || 90);
  const oy = typeof svgOffsetY !== 'undefined' ? svgOffsetY : (svgPadding || 90);
  const shW = sheet.sheetW * sc;
  const shH = sheet.sheetH * sc;

  let gx = document.getElementById('snapGuideX');
  if (snapX !== null) {
    if (!gx) { gx = document.createElementNS('http://www.w3.org/2000/svg','line'); gx.setAttribute('id','snapGuideX'); gx.setAttribute('pointer-events','none'); svg.appendChild(gx); }
    const px = ox + snapX * sc;
    gx.setAttribute('x1', px); gx.setAttribute('y1', oy - 14);
    gx.setAttribute('x2', px); gx.setAttribute('y2', oy + shH + 14);
    gx.setAttribute('stroke','#78be20'); gx.setAttribute('stroke-width','2');
    gx.setAttribute('stroke-dasharray','6 4'); gx.setAttribute('opacity','0.95');
  } else { if (gx) gx.remove(); }

  let gy = document.getElementById('snapGuideY');
  if (snapY !== null) {
    if (!gy) { gy = document.createElementNS('http://www.w3.org/2000/svg','line'); gy.setAttribute('id','snapGuideY'); gy.setAttribute('pointer-events','none'); svg.appendChild(gy); }
    const py = oy + snapY * sc;
    gy.setAttribute('x1', ox - 14); gy.setAttribute('y1', py);
    gy.setAttribute('x2', ox + shW + 14); gy.setAttribute('y2', py);
    gy.setAttribute('stroke','#78be20'); gy.setAttribute('stroke-width','2');
    gy.setAttribute('stroke-dasharray','6 4'); gy.setAttribute('opacity','0.95');
  } else { if (gy) gy.remove(); }
}

function updateNewEdgeLabelsImpl(){
  const wInput = el('newW');
  const hInput = el('newH');
  const w = parseDim(wInput && wInput.value, 0);
  const h = parseDim(hInput && hInput.value, 0);
  const leftVal = el('newEdgeLVal');
  const rightVal = el('newEdgeRVal');
  const topVal = el('newEdgeTVal');
  const bottomVal = el('newEdgeBVal');
  if (leftVal) leftVal.textContent = newEdges.l && h > 0 ? `${h}mm` : '--';
  if (rightVal) rightVal.textContent = newEdges.r && h > 0 ? `${h}mm` : '--';
  if (topVal) topVal.textContent = newEdges.t && w > 0 ? `${w}mm` : '--';
  if (bottomVal) bottomVal.textContent = newEdges.b && w > 0 ? `${w}mm` : '--';
  ['newEdgeL', 'newEdgeR', 'newEdgeT', 'newEdgeB'].forEach(id => {
    const node = el(id);
    if (!node) return;
    const side = id.slice(-1).toLowerCase();
    node.classList.toggle('active', !!newEdges[side]);
  });
}

function setSheetGrain(dir) {
  sheetGrainDirection = dir;
  document.querySelectorAll('#sheetGrainSelector .grain-btn').forEach(b => b.classList.remove('active'));
  if(dir === 'horizontal') el('sheetGrainH').classList.add('active');
  if(dir === 'vertical') el('sheetGrainV').classList.add('active');
  updateSheetDimsLabel();
}

function syncSheetGrainUI(){
  const sw = el('sheetGrainSwitch');
  if(sw) sw.classList.toggle('on', !!sheetGrainEnabled);
  const sheetGrainOptions = el('sheetGrainOptions');
  if (sheetGrainOptions) sheetGrainOptions.style.display = sheetGrainEnabled ? 'block' : 'none';
  const grainInfoBox = el('grainInfoBox');
  if (grainInfoBox) grainInfoBox.style.display = 'none';
  const newGrainContainer = el('newGrainContainer');
  if (newGrainContainer) newGrainContainer.style.display = sheetGrainEnabled ? 'block' : 'none';
  updateSheetDimsLabel();
}

function setSheetGrainEnabled(enabled, refresh = true) {
  const nextEnabled = !!enabled;
  const wasEnabled = !!sheetGrainEnabled;
  sheetGrainEnabled = nextEnabled;
  if (nextEnabled && !wasEnabled) {
    closeAllItemOptionEditors();
  }
  syncSheetGrainUI();
  if (refresh) refreshList();
  return sheetGrainEnabled;
}

function toggleSheetGrainUI(){
  setSheetGrainEnabled(!sheetGrainEnabled);
}

function setNewGrainImpl(g){
  newGrain = normalizeItemGrainDirection(g);
  ['grainH', 'grainV', 'grainAnyBtn'].forEach(id => {
    const node = el(id);
    if (!node) return;
    node.classList.toggle(
      'active',
      (id === 'grainH' && newGrain === 'horizontal') ||
      (id === 'grainV' && newGrain === 'vertical') ||
      (id === 'grainAnyBtn' && newGrain === 'any')
    );
  });
}

function computeEdge(item){
  let mm=0;
  if(item.edges.l) mm+=item.h;
  if(item.edges.r) mm+=item.h;
  if(item.edges.t) mm+=item.w;
  if(item.edges.b) mm+=item.w;
  return Math.round(mm);
}

function updateTotalEdge(){
  let total = 0;
  for(const group of itemGroups) {
    const edgePer = computeEdge(group);
    total += edgePer * group.qty;
  }
  el('totalEdge').textContent = `${total} mm (${(total/1000).toFixed(2)} m)`;
}

function getTotalEdgeMm() {
  let total = 0;
  for (const group of itemGroups) {
    const edgePer = computeEdge(group);
    total += edgePer * group.qty;
  }
  return total;
}

function expandGroupsToItems() {
  items = [];
  let colorIdx = 0;
  for(const group of itemGroups) {
    for(let i = 0; i < group.qty; i++) {
      items.push({
        id: buildExpandedItemId(group, i),
        groupId: group.id,
        w: roundDim(group.w),
        h: roundDim(group.h),
        edges: {...group.edges},
        grain: group.grain,
        colorIndex: colorIdx,
        name: group.name
      });
    }
    colorIdx++;
  }
}

function buildExpandedItemId(group, index) {
  const baseId = group && group.id ? String(group.id) : 'group';
  return `${baseId}::${index + 1}`;
}

function buildItemGroupsCalculationSignature(sourceGroups = itemGroups) {
  if (!Array.isArray(sourceGroups)) return '[]';
  return JSON.stringify(sourceGroups.map(group => ({
    id: group && group.id ? String(group.id) : '',
    name: group && group.name ? String(group.name) : '',
    w: roundDim(group && group.w),
    h: roundDim(group && group.h),
    qty: Math.max(1, Math.round(Number(group && group.qty) || 1)),
    grain: normalizeItemGrainDirection(group && group.grain),
    edges: cloneEdges(group && group.edges)
  })));
}

function collectPlacedItemIds(sheetList) {
  const placedIds = new Set();
  for (const sheet of (Array.isArray(sheetList) ? sheetList : [])) {
    for (const rect of (Array.isArray(sheet && sheet.rects) ? sheet.rects : [])) {
      if (!rect || !rect.id) continue;
      placedIds.add(String(rect.id));
    }
  }
  return placedIds;
}

function countUnplacedItemsInSheets(itemList, sheetList) {
  const placedIds = collectPlacedItemIds(sheetList);
  let count = 0;
  for (const item of (Array.isArray(itemList) ? itemList : [])) {
    if (!item || !item.id || !placedIds.has(String(item.id))) count++;
  }
  return count;
}

function createSheet(sw, sh){ 
  return {
    sheetW: roundDim(sw),
    sheetH: roundDim(sh),
    grainDir: sheetGrainDirection,
    rects: [],
    levels: [],
    wastes: []
  };
}

function rectsOverlap(a, b){
  const eps = DIM_EPS;
  return !(a.x + a.w <= b.x + eps || b.x + b.w <= a.x + eps || a.y + a.h <= b.y + eps || b.y + b.h <= a.y + eps);
}

function shouldRotateForGrain(item, sheetGrainDir) {
  if(!sheetGrainEnabled) return false;
  if(!item.grain || item.grain === 'any' || item.grain === 'none') return false;
  
  if(sheetGrainDir === 'horizontal') {
    return item.grain === 'vertical';
  } else {
    return item.grain === 'horizontal';
  }
}

function getItemPlacementDims(item, sheetGrainDir) {
  const needsRotation = shouldRotateForGrain(item, sheetGrainDir);
  if(needsRotation) {
    return {w: item.h, h: item.w, rotated: true};
  }
  return {w: item.w, h: item.h, rotated: false};
}

function getItemPlacementDimsStrict2Stage(item, sheetGrainDir, sw, sh, firstStage) {
  // For strict 2-stage strip solver we allow "any" grain parts to rotate
  // to better fit strips (CutList-like behavior).
  if (!item) return { w: 0, h: 0, rotated: false };

  const grain = item.grain || 'any';
  if (sheetGrainEnabled && grain !== 'any' && grain !== 'none') {
    return getItemPlacementDims(item, sheetGrainDir);
  }

  const a = { w: item.w, h: item.h, rotated: false };
  const b = { w: item.h, h: item.w, rotated: true };

  const fitsA = a.w <= sw + DIM_EPS && a.h <= sh + DIM_EPS;
  const fitsB = b.w <= sw + DIM_EPS && b.h <= sh + DIM_EPS;
  if (fitsA && !fitsB) return a;
  if (!fitsA && fitsB) return b;
  if (!fitsA && !fitsB) return a;

  const crossOf = (dims) => (firstStage === 'horizontal') ? dims.w : dims.h;
  const minSubMmLocal = roundDim(Math.max(0, parseFloat(minSubStripMm) || 0));
  const crossAFitsSub = crossOf(a) + DIM_EPS >= minSubMmLocal;
  const crossBFitsSub = crossOf(b) + DIM_EPS >= minSubMmLocal;
  if (crossAFitsSub !== crossBFitsSub) return crossAFitsSub ? a : b;

  // Heuristic: minimize strip dimension first, then maximize cross dimension.
  if (firstStage === 'horizontal') {
    // strips by height -> prefer smaller height, then larger width
    if (a.h !== b.h) return (a.h < b.h) ? a : b;
    if (a.w !== b.w) return (a.w > b.w) ? a : b;
    return a;
  } else {
    // vertical: strips by width -> prefer smaller width, then larger height
    if (a.w !== b.w) return (a.w < b.w) ? a : b;
    if (a.h !== b.h) return (a.h > b.h) ? a : b;
    return a;
  }
}

function canPlaceVerticallyOnFullHeight(item, sheetH, sheetGrainDir) {
  const dims = getItemPlacementDims(item, sheetGrainDir);
  return Math.abs(dims.h - sheetH) < 0.1 || dims.h <= sheetH + 0.1;
}

function findVerticalFirstCandidate(items, sheetH, sheetGrainDir) {
  // Sortuj po MAKSYMALNYM wymiarze formatki (długość niezależnie od orientacji),
  // żeby najdłuższe formatki — np. 1739 mm w płycie 2070×2800 — miały szansę być
  // pierwszym pionowym pasem nawet jeśli ich nominalna wysokość != sheetH.
  const sorted = [...items].sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h));

  // Obniżony próg: dla dużych płyt 45%, dla małych 30% — pozwala uchwycić
  // formatki w rodzaju 1200/2800 ≈ 43% jako kandydatów na pionowy pas
  // (wcześniej próg 60% odrzucał wszystko poniżej 1680 mm na płycie 2800).
  const minHeightThreshold = sheetH > 1500 ? sheetH * 0.45 : sheetH * 0.30;

  for (const item of sorted) {
    const dims = getItemPlacementDims(item, sheetGrainDir);

    // Wariant 1: formatka w naturalnej orientacji wpisuje się w wysokość płyty.
    if (dims.h <= sheetH + 0.1 && dims.h > minHeightThreshold) {
      return item;
    }

    // Wariant 2: jeśli usłojenie płyty jest wyłączone lub formatka pozwala na obrót,
    // sprawdź alternatywną orientację — być może dłuższy bok zmieści się jako
    // pionowy pas.
    const allowRotation = !sheetGrainEnabled || !item.grain || item.grain === 'none' || item.grain === 'any';
    if (allowRotation) {
      const altH = dims.w;
      if (altH <= sheetH + 0.1 && altH > minHeightThreshold) {
        return item;
      }
    }
  }
  return null;
}

function optimizedWithVerticalFirst(items, sw, sh, kerf) {
  const candidate = findVerticalFirstCandidate(items, sh, sheetGrainDirection);
  if (!candidate) {
    return optimizedMultiStrategy(items, sw, sh, kerf);
  }

  const dims = getItemPlacementDims(candidate, sheetGrainDirection);
  const cutWidth = dims.w;

  // Dynamiczny próg szerokości: 60% dla dużych płyt, 70% dla małych
  const maxWidthThreshold = sw > 1500 ? sw * 0.6 : sw * 0.7;

  if (cutWidth + kerf >= maxWidthThreshold) {
    return optimizedMultiStrategy(items, sw, sh, kerf);
  }

  const remainingItems = items.filter(it => it.id !== candidate.id);

  const rest = optimizedMultiStrategy(
    remainingItems,
    sw - cutWidth - kerf,
    sh,
    kerf
  );

  if (!rest || rest.sheets.length === 0) {
    return optimizedMultiStrategy(items, sw, sh, kerf);
  }

let sheet = createSheet(sw, sh);
sheet.solverFamily = 'custom';
const horizontalEndX = Math.max(
  ...rest.sheets[0].rects.map(r => r.x + r.w)
);

sheet.strategy = 'expert-vertical-first';
sheet.firstVerticalCut = {
  direction: 'vertical',
  x: horizontalEndX
};

sheet.levels = rest.sheets[0].levels || [];


  sheet.rects.push({
    id: candidate.id,
    groupId: candidate.groupId,
    x: sheet.firstVerticalCut.x,
    y: 0,
    w: dims.w,
    h: dims.h,
    rotated: dims.rotated,
    origW: candidate.w,
    origH: candidate.h,
    grain: candidate.grain,
    edges: candidate.edges,
    colorIndex: candidate.colorIndex
  });

  for (const r of rest.sheets[0].rects) {
    sheet.rects.push({ ...r });
  }

  // Oblicz odpady dla płyty
  calculateWastes(sheet, kerf);

  return {
    sheets: [sheet, ...rest.sheets.slice(1)],
    skipped: rest.skipped,
    strategy: 'expert-vertical-first',
    utilization: rest.utilization,
    solverFamily: 'custom'
  };
}
function chooseBetterResult(a, b) {
  if (!b) return a;
  if (!a) return b;
  const skippedA = Math.max(0, Number(a.skipped) || 0);
  const skippedB = Math.max(0, Number(b.skipped) || 0);
  if (skippedB < skippedA) return b;
  if (skippedA < skippedB) return a;
  if (b.sheets.length < a.sheets.length) return b;
  if (b.sheets.length > a.sheets.length) return a;

  // BIAS: gdy kandydaci dają taki sam wynik podstawowy (liczba płyt + skipped),
  // wolimy układ ze ścisłym 2-etapowym planem cięć (jak Cutlist).
  // Powód: generuje większe, scalone odpady (lepsze "remnants"), realnie tańszy
  // w produkcji na pilarce panelowej, mniej cięć i mniej zmian kierunku.
  const isStrict = (r) => {
    if (!r || !Array.isArray(r.sheets)) return false;
    return r.sheets.every(s => s && s.cutPlan && s.cutPlan.mode === 'strict-2stage');
  };
  const aStrict = isStrict(a);
  const bStrict = isStrict(b);
  if (bStrict && !aStrict) return b;
  if (aStrict && !bStrict) return a;

  // Drugorzędnie: mniejsza fragmentacja odpadu (jeden duży > kilka małych).
  const fragA = (typeof a.totalWasteFragmentationPenalty === 'number') ? a.totalWasteFragmentationPenalty : Infinity;
  const fragB = (typeof b.totalWasteFragmentationPenalty === 'number') ? b.totalWasteFragmentationPenalty : Infinity;
  if (fragB < fragA - 1e-6) return b;
  if (fragA < fragB - 1e-6) return a;

  // Trzecie: większy "remnant score" (większy użyteczny resztkowy fragment).
  const remA = (typeof a.totalUsableRemnantScore === 'number') ? a.totalUsableRemnantScore : 0;
  const remB = (typeof b.totalUsableRemnantScore === 'number') ? b.totalUsableRemnantScore : 0;
  if (remB > remA + 1e-6) return b;
  return a;
}

function guillotinePack(itemsToPlace, sw, sh, kerf) {
  const sheet = createSheet(sw, sh);
  sheet.solverFamily = 'custom';
  const placed = [];
  const notPlaced = [];
  
  let freeRects = [{x: 0, y: 0, w: sw, h: sh}];
  
  function findBestPosition(rw, rh) {
    let best = null;
    let bestScore = Infinity;
    
    for (let i = 0; i < freeRects.length; i++) {
      const fr = freeRects[i];
      
      const kerfEdgeEps = Math.max(DIM_EPS, 0.01);
      const needsKerfRight = (fr.x + rw < sw - kerfEdgeEps);
      const needsKerfBottom = (fr.y + rh < sh - kerfEdgeEps);
      
      const effectiveW = rw + (needsKerfRight ? kerf : 0);
      const effectiveH = rh + (needsKerfBottom ? kerf : 0);
      
      if (effectiveW <= fr.w + DIM_EPS && effectiveH <= fr.h + DIM_EPS) {
        const leftoverW = fr.w - effectiveW;
        const leftoverH = fr.h - effectiveH;
        const score = Math.min(leftoverW, leftoverH) * 1000 + fr.y * 10 + fr.x;
        
        if (score < bestScore) {
          bestScore = score;
          best = {
            frIndex: i,
            x: fr.x,
            y: fr.y,
            effectiveW: effectiveW,
            effectiveH: effectiveH,
            actualW: rw,
            actualH: rh
          };
        }
      }
    }
    return best;
  }
  
  function splitFreeRect(frIndex, placedRect) {
    const fr = freeRects[frIndex];
    const newRects = [];
    
    const rightX = placedRect.x + placedRect.effectiveW;
    const bottomY = placedRect.y + placedRect.effectiveH;
    
    const kerfSplitEps = Math.max(DIM_EPS, 0.01);
    if (rightX < fr.x + fr.w - kerfSplitEps) {
      newRects.push({
        x: rightX,
        y: fr.y,
        w: fr.x + fr.w - rightX,
        h: fr.h
      });
    }
    
    if (bottomY < fr.y + fr.h - kerfSplitEps) {
      newRects.push({
        x: fr.x,
        y: bottomY,
        w: placedRect.effectiveW,
        h: fr.y + fr.h - bottomY
      });
    }
    
    freeRects.splice(frIndex, 1);
    
    for (const nr of newRects) {
      if (nr.w > 10 && nr.h > 10) {
        freeRects.push(nr);
      }
    }
    
    mergeFreeRects();
  }
  
  function mergeFreeRects() {
    let merged = true;
    const mergeEps = Math.max(DIM_EPS, 0.01);
    while (merged) {
      merged = false;
      for (let i = 0; i < freeRects.length && !merged; i++) {
        for (let j = i + 1; j < freeRects.length && !merged; j++) {
          const a = freeRects[i];
          const b = freeRects[j];
          
          if (Math.abs(a.x - b.x) < mergeEps && Math.abs(a.w - b.w) < mergeEps) {
            if (Math.abs(a.y + a.h - b.y) < mergeEps) {
              a.h = a.h + b.h;
              freeRects.splice(j, 1);
              merged = true;
            } else if (Math.abs(b.y + b.h - a.y) < mergeEps) {
              a.y = b.y;
              a.h = a.h + b.h;
              freeRects.splice(j, 1);
              merged = true;
            }
          }
          
          if (!merged && Math.abs(a.y - b.y) < mergeEps && Math.abs(a.h - b.h) < mergeEps) {
            if (Math.abs(a.x + a.w - b.x) < mergeEps) {
              a.w = a.w + b.w;
              freeRects.splice(j, 1);
              merged = true;
            } else if (Math.abs(b.x + b.w - a.x) < mergeEps) {
              a.x = b.x;
              a.w = a.w + b.w;
              freeRects.splice(j, 1);
              merged = true;
            }
          }
        }
      }
    }
    
    freeRects = freeRects.filter((a, i) => {
      for (let j = 0; j < freeRects.length; j++) {
        if (i === j) continue;
        const b = freeRects[j];
        if (a.x >= b.x - mergeEps && a.y >= b.y - mergeEps && 
            a.x + a.w <= b.x + b.w + mergeEps && a.y + a.h <= b.y + b.h + mergeEps &&
            (a.w * a.h < b.w * b.h)) {
          return false;
        }
      }
      return true;
    });
  }
  
  for (const item of itemsToPlace) {
    const dims = getItemPlacementDims(item, sheetGrainDirection);
    let placementFound = false;
    
    const grain = item.grain || 'any';
    const grainLocked = sheetGrainEnabled && grain !== 'any' && grain !== 'none';
    const orientations = [];
    if (grainLocked) {
      orientations.push({w: dims.w, h: dims.h, rot: dims.rotated});
    } else {
      orientations.push({w: item.w, h: item.h, rot: false});
      if (item.w !== item.h) {
        orientations.push({w: item.h, h: item.w, rot: true});
      }
    }
    
    let bestPlacement = null;
    let bestOrientation = null;
    let bestScore = Infinity;
    
    for (const orient of orientations) {
      const pos = findBestPosition(orient.w, orient.h);
      if (pos) {
        const score = pos.y * 10000 + pos.x;
        if (score < bestScore) {
          bestScore = score;
          bestPlacement = pos;
          bestOrientation = orient;
        }
      }
    }
    
    if (bestPlacement && bestOrientation) {
      const placedItem = {
        id: item.id,
        groupId: item.groupId,
        x: bestPlacement.x,
        y: bestPlacement.y,
        w: bestOrientation.w,
        h: bestOrientation.h,
        rotated: bestOrientation.rot,
        origW: item.w,
        origH: item.h,
        grain: item.grain,
        edges: item.edges,
        colorIndex: item.colorIndex,
        name: item.name
      };
      
      sheet.rects.push(placedItem);
      placed.push(item);
      splitFreeRect(bestPlacement.frIndex, bestPlacement);
      placementFound = true;
    }
    
    if (!placementFound) {
      notPlaced.push(item);
    }
  }
  
  sheet.freeRects = freeRects;
  return { sheet, placed, notPlaced, solverFamily: 'custom' };
}

function buildCutPlanMetrics(cutPlan) {
  if (!cutPlan || !Array.isArray(cutPlan.steps)) {
    return {
      steps: 0,
      setups: 0,
      totalCutLengthMm: 0,
      directionChanges: 0,
      uniqueX: 0,
      uniqueY: 0,
      uniqueCutSizes: 0
    };
  }

  const xSet = new Set();
  const ySet = new Set();
  const fenceSetups = new Set();
  let totalLen = 0;
  let directionChanges = 0;
  let prevDir = null;

  for (const step of cutPlan.steps) {
    if (!step) continue;
    const isVert = step.direction === 'vertical';
    const isHorz = step.direction === 'horizontal';
    if (isVert) {
      if (typeof step.position === 'number') xSet.add(Math.round(step.position));
    } else if (isHorz) {
      if (typeof step.position === 'number') ySet.add(Math.round(step.position));
    }
    if ((isVert || isHorz) && !step.isTrim) {
      if (typeof step.cutSizeMm === 'number' && Number.isFinite(step.cutSizeMm) && step.cutSizeMm > 0) {
        fenceSetups.add(`${step.direction}:${Math.round(step.cutSizeMm * 10)}`);
      } else if (typeof step.position === 'number' && Number.isFinite(step.position)) {
        fenceSetups.add(`${step.direction}:p${Math.round(step.position * 10)}`);
      }
    }
    if (typeof step.lengthMm === 'number') totalLen += step.lengthMm;

    if (prevDir && step.direction && step.direction !== prevDir) directionChanges++;
    if (step.direction) prevDir = step.direction;
  }

  const uniqueCutSizes = fenceSetups.size;
  return {
    steps: cutPlan.steps.length,
    setups: uniqueCutSizes > 0 ? uniqueCutSizes : (xSet.size + ySet.size),
    totalCutLengthMm: Math.round(totalLen),
    directionChanges,
    uniqueX: xSet.size,
    uniqueY: ySet.size,
    uniqueCutSizes
  };
}

function rebuildCutPlanFromLayout(sheet, options = {}) {
  if (!sheet || !Array.isArray(sheet.rects)) return null;
  if (shouldPreserveManualCutPlan(sheet)) {
    return sheet.cutPlan || null;
  }
  if (sheet.rects.length === 0) {
    sheet.cutPlan = null;
    sheet.cutMetrics = null;
    return null;
  }

  const syncSheetWastesFromPlan = (planToSync) => {
    // Synchronizuj prostokąty odpadów z faktycznym drzewem cięć gilotynowych (1:1 z liniami na rysunku)
    if (planToSync && Array.isArray(planToSync.wasteRects) && planToSync.mode === 'layout-slicing') {
      const usableWidthThreshold = sheet.sheetW > 1500 ? 600 : sheet.sheetW * 0.3;
      const hasExplicitUsableThreshold = (typeof autoWorkshopThresholds !== 'undefined' && autoWorkshopThresholds)
        || (Math.max(0, parseFloat(typeof usableWasteMinW !== 'undefined' ? usableWasteMinW : 0) || 0) > 0)
        || (Math.max(0, parseFloat(typeof usableWasteMinH !== 'undefined' ? usableWasteMinH : 0) || 0) > 0);
      sheet.wastes = planToSync.wasteRects
        .filter(wr => wr && wr.w > 5 && wr.h > 5)
        .map(wr => {
          const isBottomWaste = (wr.y + wr.h) >= sheet.sheetH - 1;
          const usable = hasExplicitUsableThreshold
            ? isUsableWasteDims(wr.w, wr.h)
            : ((!isBottomWaste && wr.w >= usableWidthThreshold && wr.h >= 20) || (Math.min(wr.w, wr.h) >= 150 && wr.w * wr.h >= 60000));
          return { x: wr.x, y: wr.y, w: wr.w, h: wr.h, type: usable ? 'usable' : 'scrap' };
        });
    }
  };

  // Sprawdź cache — jeśli układ formatek był już wcześniej obliczony,
  // przywróć zapisany plan (w tym oryginalny strict-2stage po powrocie do pozycji)
  // i ZAWSZE odśwież sheet.wastes z cached.wasteRects, żeby odpady zgadzały się 1:1 z liniami cięcia.
  const cached = getCutPlanFromCache(sheet);
  if (cached && Array.isArray(cached.steps) && cached.steps.length > 0) {
    sheet.cutPlan = cached;
    syncSheetWastesFromPlan(cached);
    sheet.cutMetrics = buildCutPlanMetrics(cached);
    return;
  }

  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  sheet.cutPlan = plan || buildEdgeCutPlanFromRects(sheet);
  syncSheetWastesFromPlan(sheet.cutPlan);
  sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
  // Zapisz nowo zbudowany plan do cache
  storeCutPlanInCache(sheet, sheet.cutPlan);
}

// --- Cache planów cięć (dla dokładnej odbudowy po drag & drop) ---
function buildCutPlanCacheKey(sheet) {
  if (!sheet || !sheet.sheetW || !sheet.sheetH) return '';
  const sw = roundDim(sheet.sheetW);
  const sh = roundDim(sheet.sheetH);
  const trimVal = roundDim(Math.max(0, Number(sheet.trimMm != null ? sheet.trimMm : (typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0)) || 0));
  const rawKerf = sheet.kerfMm != null
    ? Number(sheet.kerfMm)
    : (typeof el === 'function' && el('kerf') && el('kerf').value !== '' ? parseFloat(el('kerf').value) : 0);
  const kerfVal = roundDim(Math.max(0, Number.isFinite(rawKerf) ? rawKerf : 0));
  const cutModeSig = (sheet.cutPlan && sheet.cutPlan.mode)
    ? String(sheet.cutPlan.mode)
    : (typeof getCutAlgorithmMode === 'function' ? String(getCutAlgorithmMode() || '') : '');
  const firstCutSig = typeof getFirstCutDirection === 'function' ? String(getFirstCutDirection() || '') : '';
  const rectSig = (sheet.rects || [])
    .map(r => roundDim(r.x) + ',' + roundDim(r.y) + ',' + roundDim(r.w) + ',' + roundDim(r.h) + ',' + (r.rotated ? 1 : 0))
    .sort()
    .join('|');
  return sw + 'x' + sh + '|t' + trimVal + '|k' + kerfVal + '|m' + cutModeSig + '|f' + firstCutSig + '|' + rectSig;
}

function storeCutPlanInCache(sheet, plan) {
  const key = buildCutPlanCacheKey(sheet);
  if (key && plan) cutPlanCache.set(key, deepClonePlainData(plan));
}

function getCutPlanFromCache(sheet) {
  const key = buildCutPlanCacheKey(sheet);
  if (!key || !cutPlanCache.has(key)) return null;
  return deepClonePlainData(cutPlanCache.get(key));
}

function clearCutPlanCache() {
  cutPlanCache.clear();
}
// --- Koniec cache ---

function getSheetRectLayoutSignature(rect) {
  return [
    roundDim(rect && rect.x),
    roundDim(rect && rect.y),
    roundDim(rect && rect.w),
    roundDim(rect && rect.h),
    !!(rect && rect.rotated)
  ].join('|');
}

function doesStrict2StageMatchRects(sheet) {
  if (!sheet || !sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') return true;
  const strictLayout = sheet.strict2Stage;
  if (!strictLayout || !Array.isArray(strictLayout.strips)) return false;
  const rectMap = new Map(
    (sheet.rects || [])
      .map(rect => [String(rect && rect.id || ''), getSheetRectLayoutSignature(rect)])
      .filter(entry => !!entry[0])
  );
  const strictRectMap = new Map();

  for (const strip of strictLayout.strips) {
    const stripRects = Array.isArray(strip && strip.rects) ? strip.rects : [];
    const subStrips = Array.isArray(strip && strip.subStrips) ? strip.subStrips : [];
    for (const rect of stripRects) {
      const id = String(rect && rect.id || '');
      if (id && !strictRectMap.has(id)) strictRectMap.set(id, getSheetRectLayoutSignature(rect));
    }
    for (const sub of subStrips) {
      const subRects = Array.isArray(sub && sub.rects) ? sub.rects : [];
      for (const rect of subRects) {
        const id = String(rect && rect.id || '');
        if (id && !strictRectMap.has(id)) strictRectMap.set(id, getSheetRectLayoutSignature(rect));
      }
    }
  }

  if (rectMap.size !== strictRectMap.size) return false;
  for (const [id, signature] of rectMap.entries()) {
    if (strictRectMap.get(id) !== signature) return false;
  }
  return true;
}

function maybePreferSimplerDerivedCutPlan(sheet, kerf) {
  // BUGFIX: Plan strict-2stage reprezentuje fizyczne cięcia piły panelowej
  // i nie może być zastępowany uproszczonym planem opartym tylko na pozycjach
  // formatek - taki plan pomija cięcia odpadów i różnice wysokości między nimi.
  return;

  if (!sheet || !sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') return;
  const rectCount = Array.isArray(sheet.rects) ? sheet.rects.length : 0;
  if (rectCount <= 0 || rectCount > 2) return;
  const simplePlan = tryBuildSlicingCutPlanFromRects(sheet) || buildEdgeCutPlanFromRects(sheet);
  if (!simplePlan || !Array.isArray(simplePlan.steps) || simplePlan.steps.length === 0) return;
  const currentMetrics = sheet.cutMetrics || buildCutPlanMetrics(sheet.cutPlan);
  const simpleMetrics = buildCutPlanMetrics(simplePlan);
  if (simpleMetrics.steps >= currentMetrics.steps) return;
  sheet.strict2Stage = null;
  sheet.cutPlan = simplePlan;
  sheet.cutMetrics = simpleMetrics;
  sheet.wastes = [];
  calculateWastes(sheet, kerf);
}

function refreshSheetDerivedLayoutState(sheet, kerf) {
  if (!sheet) return;
  if (!doesStrict2StageMatchRects(sheet)) {
    sheet.strict2Stage = null;
    sheet.cutPlan = null;
    sheet.cutMetrics = null;
    sheet.wastes = [];
  }
  calculateWastes(sheet, kerf);
  rebuildCutPlanFromLayout(sheet);
  maybePreferSimplerDerivedCutPlan(sheet, kerf);
}

function buildSheetTrimSteps(sw, sh, trim, trimPerEdgeObj = null) {
  const scalar = roundDim(Math.max(0, Number(trim) || 0));
  const tL = trimPerEdgeObj && trimPerEdgeObj.l != null ? roundDim(Math.max(0, Number(trimPerEdgeObj.l) || 0)) : scalar;
  const tR = trimPerEdgeObj && trimPerEdgeObj.r != null ? roundDim(Math.max(0, Number(trimPerEdgeObj.r) || 0)) : scalar;
  const tT = trimPerEdgeObj && trimPerEdgeObj.t != null ? roundDim(Math.max(0, Number(trimPerEdgeObj.t) || 0)) : scalar;
  const tB = trimPerEdgeObj && trimPerEdgeObj.b != null ? roundDim(Math.max(0, Number(trimPerEdgeObj.b) || 0)) : scalar;
  const w = roundDim(Math.max(0, Number(sw) || 0));
  const h = roundDim(Math.max(0, Number(sh) || 0));
  if ((tL <= DIM_EPS && tR <= DIM_EPS && tT <= DIM_EPS && tB <= DIM_EPS) || w <= tL + tR + DIM_EPS || h <= tT + tB + DIM_EPS) return [];
  const usableW = roundDim(w - tL - tR);
  const usableH = roundDim(h - tT - tB);
  const steps = [];
  let curH = h;
  if (tT > DIM_EPS) {
    steps.push({
      stage: 0,
      isTrim: true,
      note: 'Obrzyn góry',
      direction: 'horizontal',
      cutSide: 'near',
      position: tT,
      lengthMm: w,
      startMm: 0,
      endMm: w,
      panelW: w,
      panelH: curH,
      cutSizeMm: tT,
      remnantSizeMm: roundDim(curH - tT)
    });
    curH = roundDim(curH - tT);
  }
  if (tB > DIM_EPS) {
    steps.push({
      stage: 0,
      isTrim: true,
      note: 'Obrzyn dołu',
      direction: 'horizontal',
      cutSide: 'far',
      position: roundDim(h - tB),
      lengthMm: w,
      startMm: 0,
      endMm: w,
      panelW: w,
      panelH: curH,
      cutSizeMm: tB,
      remnantSizeMm: usableH
    });
  }
  let curW = w;
  if (tL > DIM_EPS) {
    steps.push({
      stage: 0,
      isTrim: true,
      note: 'Obrzyn lewej',
      direction: 'vertical',
      cutSide: 'near',
      position: tL,
      lengthMm: usableH,
      startMm: tT,
      endMm: roundDim(h - tB),
      panelW: curW,
      panelH: usableH,
      cutSizeMm: tL,
      remnantSizeMm: roundDim(curW - tL)
    });
    curW = roundDim(curW - tL);
  }
  if (tR > DIM_EPS) {
    steps.push({
      stage: 0,
      isTrim: true,
      note: 'Obrzyn prawej',
      direction: 'vertical',
      cutSide: 'far',
      position: roundDim(w - tR),
      lengthMm: usableH,
      startMm: tT,
      endMm: roundDim(h - tB),
      panelW: curW,
      panelH: usableH,
      cutSizeMm: tR,
      remnantSizeMm: usableW
    });
  }
  return steps;
}

function tryBuildSlicingCutPlanFromRects(sheet) {
  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round((mm || 0) * F);
  const fromU = (u) => (u || 0) / F;
  const EPSU = 1;

  const sheetWU = toU(sheet.sheetW);
  const sheetHU = toU(sheet.sheetH);
  const kerfMm = Math.max(0, Number(sheet && sheet.kerfMm != null ? sheet.kerfMm : (el('kerf') && el('kerf').value ? parseFloat(el('kerf').value) : 0)) || 0);
  const kerfU = toU(kerfMm);

  const rectsU = (sheet.rects || []).map(r => ({
    id: r.id,
    xU: toU(r.x),
    yU: toU(r.y),
    wU: toU(r.w),
    hU: toU(r.h)
  }));

  const rawTrim = sheet && sheet.trimMm != null
    ? Number(sheet.trimMm)
    : ((sheet && sheet.solverFamily === 'maxrects') ? 0 : (typeof sheetTrimMm !== 'undefined' ? Number(sheetTrimMm) : 0));
  const trim = roundDim(Math.max(0, Number.isFinite(rawTrim) ? rawTrim : 0));
  const trimU = toU(trim);
  const hasTrim = trim > DIM_EPS
    && sheetWU > 2 * trimU + EPSU
    && sheetHU > 2 * trimU + EPSU
    && rectsU.length > 0
    && rectsU.every(r => r.xU >= trimU - EPSU && r.yU >= trimU - EPSU && (r.xU + r.wU) <= (sheetWU - trimU + EPSU) && (r.yU + r.hU) <= (sheetHU - trimU + EPSU));

  const trimSteps = hasTrim ? buildSheetTrimSteps(sheet.sheetW, sheet.sheetH, trim) : [];
  const startX0U = hasTrim ? trimU : 0;
  const startY0U = hasTrim ? trimU : 0;
  const startX1U = hasTrim ? sheetWU - trimU : sheetWU;
  const startY1U = hasTrim ? sheetHU - trimU : sheetHU;

  // Oceń użyteczność prostokąta odpadu: krótki bok × pole z ciągłą karą poniżej d_min = 150 mm
  const MIN_USABLE_REMNANT_MM = 150;
  const MIN_USABLE_REMNANT_U = toU(MIN_USABLE_REMNANT_MM);
  const wasteUtilityScore = (gapU, lenU) => {
    const g = Math.max(0, fromU(gapU));
    const l = Math.max(0, fromU(lenU));
    if (g <= 0 || l <= 0) return 0;
    const shortSide = Math.min(g, l);
    const usableFactor = Math.min(1, shortSide / MIN_USABLE_REMNANT_MM);
    return usableFactor * usableFactor * shortSide * g * l;
  };
  const wasteRectUtilityScore = (wr) => {
    const w = Math.max(0, Number(wr && wr.w) || 0);
    const h = Math.max(0, Number(wr && wr.h) || 0);
    if (w <= 0 || h <= 0) return 0;
    const shortSide = Math.min(w, h);
    const usableFactor = Math.min(1, shortSide / MIN_USABLE_REMNANT_MM);
    return usableFactor * usableFactor * shortSide * w * h;
  };

  const runSlicingStrategy = (allowRootOuterPeel) => {
  const steps = [];
  const queue = [{
    x0U: startX0U,
    y0U: startY0U,
    x1U: startX1U,
    y1U: startY1U,
    rs: rectsU.slice(),
    stage: 1
  }];

  const collectValidPositions = (dir, x0U, y0U, x1U, y1U, rs) => {
    const posSet = new Set();
    for (const r of rs) {
      if (dir === 'vertical') {
        posSet.add(r.xU);
        posSet.add(r.xU + r.wU);
      } else {
        posSet.add(r.yU);
        posSet.add(r.yU + r.hU);
      }
    }
    const minBound = dir === 'vertical' ? x0U : y0U;
    const maxBound = dir === 'vertical' ? x1U : y1U;
    const valid = [];
    for (const posU of posSet) {
      if (posU <= minBound + EPSU || posU >= maxBound - EPSU) continue;
      let near = 0;
      let far = 0;
      let maxNearEndU = -Infinity;
      let minFarStartU = Infinity;
      let ok = true;
      for (const r of rs) {
        const r0 = dir === 'vertical' ? r.xU : r.yU;
        const r1 = dir === 'vertical' ? (r.xU + r.wU) : (r.yU + r.hU);
        if (r0 + EPSU < posU && posU + EPSU < r1) { ok = false; break; }
        if (r1 <= posU + EPSU) {
          near++;
          if (r1 > maxNearEndU) maxNearEndU = r1;
        } else if (r0 >= posU - EPSU) {
          far++;
          if (r0 < minFarStartU) minFarStartU = r0;
        }
      }
      if (!ok || near === 0 || far === 0) continue;
      // Wymuś fizyczny luz na grubość tarczy piły (kerf) między częściami po obu stronach cięcia
      if (kerfU > 0 && (minFarStartU - maxNearEndU) + EPSU < kerfU) continue;
      valid.push({
        dir,
        posU,
        nearCount: near,
        farCount: far,
        nearSizeU: posU - minBound,
        farSizeU: maxBound - posU,
        nearFirst: (posU - minBound) <= (maxBound - posU) ? 0 : 1,
        cutLenU: dir === 'vertical' ? Math.max(0, y1U - y0U) : Math.max(0, x1U - x0U)
      });
    }
    return valid;
  };

  const wasteRects = [];
  const recordWasteRectU = (wx0U, wy0U, wx1U, wy1U) => {
    const wwU = Math.max(0, wx1U - wx0U);
    const whU = Math.max(0, wy1U - wy0U);
    if (wwU > toU(5) && whU > toU(5)) {
      wasteRects.push({
        x: roundDim(fromU(wx0U)),
        y: roundDim(fromU(wy0U)),
        w: roundDim(fromU(wwU)),
        h: roundDim(fromU(whU))
      });
    }
  };

  let qi = 0;
  while (qi < queue.length) {
    const node = queue[qi++];
    const { x0U, y0U, x1U, y1U, rs, stage } = node;
    if (!rs || rs.length === 0) {
      recordWasteRectU(x0U, y0U, x1U, y1U);
      continue;
    }

    const minXU = Math.min(...rs.map(r => r.xU));
    const maxXU = Math.max(...rs.map(r => r.xU + r.wU));
    const minYU = Math.min(...rs.map(r => r.yU));
    const maxYU = Math.max(...rs.map(r => r.yU + r.hU));
    const minWasteGapU = kerfU > 0 ? (kerfU + EPSU) : toU(1);

    const pushChildIfNeeded = (bx0U, by0U, bx1U, by1U, childRs, nextStage) => {
      if (!childRs || childRs.length === 0) {
        recordWasteRectU(bx0U, by0U, bx1U, by1U);
        return;
      }
      if (childRs.length > 1) {
        queue.push({ x0U: bx0U, y0U: by0U, x1U: bx1U, y1U: by1U, rs: childRs, stage: nextStage });
        return;
      }
      const only = childRs[0];
      const hasOuterWaste =
        (only.xU - bx0U) > minWasteGapU ||
        (bx1U - (only.xU + only.wU)) > minWasteGapU ||
        (only.yU - by0U) > minWasteGapU ||
        (by1U - (only.yU + only.hU)) > minWasteGapU;
      if (hasOuterWaste) {
        queue.push({ x0U: bx0U, y0U: by0U, x1U: bx1U, y1U: by1U, rs: childRs, stage: nextStage });
      }
    };

    const emitWastePeel = (side) => {
      const boxWU = Math.max(0, x1U - x0U);
      const boxHU = Math.max(0, y1U - y0U);
      if (side === 'left') {
        const gapU = Math.max(0, minXU - x0U);
        const kerfGapU = Math.min(kerfU, gapU);
        const posU = Math.max(x0U, minXU - kerfGapU);
        steps.push({
          stage, direction: 'vertical', cutSide: 'near', isWasteCut: true,
          position: roundDim(fromU(posU)), lengthMm: roundDim(fromU(boxHU)),
          startMm: roundDim(fromU(y0U)), endMm: roundDim(fromU(y1U)),
          panelW: roundDim(fromU(boxWU)), panelH: roundDim(fromU(boxHU)),
          cutSizeMm: roundDim(fromU(Math.max(0, posU - x0U))),
          remnantSizeMm: roundDim(fromU(Math.max(0, x1U - minXU)))
        });
        recordWasteRectU(x0U, y0U, posU, y1U);
        pushChildIfNeeded(minXU, y0U, x1U, y1U, rs, stage + 1);
      } else if (side === 'right') {
        const gapU = Math.max(0, x1U - maxXU);
        const kerfGapU = Math.min(kerfU, gapU);
        steps.push({
          stage, direction: 'vertical', cutSide: 'far', isWasteCut: true,
          position: roundDim(fromU(maxXU)), lengthMm: roundDim(fromU(boxHU)),
          startMm: roundDim(fromU(y0U)), endMm: roundDim(fromU(y1U)),
          panelW: roundDim(fromU(boxWU)), panelH: roundDim(fromU(boxHU)),
          cutSizeMm: roundDim(fromU(Math.max(0, x1U - (maxXU + kerfGapU)))),
          remnantSizeMm: roundDim(fromU(Math.max(0, maxXU - x0U)))
        });
        recordWasteRectU(maxXU + kerfGapU, y0U, x1U, y1U);
        pushChildIfNeeded(x0U, y0U, maxXU, y1U, rs, stage + 1);
      } else if (side === 'top') {
        const gapU = Math.max(0, minYU - y0U);
        const kerfGapU = Math.min(kerfU, gapU);
        const posU = Math.max(y0U, minYU - kerfGapU);
        steps.push({
          stage, direction: 'horizontal', cutSide: 'near', isWasteCut: true,
          position: roundDim(fromU(posU)), lengthMm: roundDim(fromU(boxWU)),
          startMm: roundDim(fromU(x0U)), endMm: roundDim(fromU(x1U)),
          panelW: roundDim(fromU(boxWU)), panelH: roundDim(fromU(boxHU)),
          cutSizeMm: roundDim(fromU(Math.max(0, posU - y0U))),
          remnantSizeMm: roundDim(fromU(Math.max(0, y1U - minYU)))
        });
        recordWasteRectU(x0U, y0U, x1U, posU);
        pushChildIfNeeded(x0U, minYU, x1U, y1U, rs, stage + 1);
      } else {
        const gapU = Math.max(0, y1U - maxYU);
        const kerfGapU = Math.min(kerfU, gapU);
        steps.push({
          stage, direction: 'horizontal', cutSide: 'far', isWasteCut: true,
          position: roundDim(fromU(maxYU)), lengthMm: roundDim(fromU(boxWU)),
          startMm: roundDim(fromU(x0U)), endMm: roundDim(fromU(x1U)),
          panelW: roundDim(fromU(boxWU)), panelH: roundDim(fromU(boxHU)),
          cutSizeMm: roundDim(fromU(Math.max(0, y1U - (maxYU + kerfGapU)))),
          remnantSizeMm: roundDim(fromU(Math.max(0, maxYU - y0U)))
        });
        recordWasteRectU(x0U, maxYU + kerfGapU, x1U, y1U);
        pushChildIfNeeded(x0U, y0U, x1U, maxYU, rs, stage + 1);
      }
    };

    // Pojedyncza formatka w prostokącie: NIGDY nie gubimy cięcia odcinającego odpad przy krawędzi
    if (rs.length === 1) {
      const boxWU = Math.max(0, x1U - x0U);
      const boxHU = Math.max(0, y1U - y0U);
      const edgeWastes = [
        { side: 'left', gapU: Math.max(0, minXU - x0U), lenU: boxHU },
        { side: 'right', gapU: Math.max(0, x1U - maxXU), lenU: boxHU },
        { side: 'top', gapU: Math.max(0, minYU - y0U), lenU: boxWU },
        { side: 'bottom', gapU: Math.max(0, y1U - maxYU), lenU: boxWU }
      ].filter(w => w.gapU > minWasteGapU);
      if (edgeWastes.length > 0) {
        edgeWastes.sort((a, b) => wasteUtilityScore(b.gapU, b.lenU) - wasteUtilityScore(a.gapU, a.lenU));
        emitWastePeel(edgeWastes[0].side);
      }
      continue;
    }

    const vertCands = collectValidPositions('vertical', x0U, y0U, x1U, y1U, rs);
    const horzCands = collectValidPositions('horizontal', x0U, y0U, x1U, y1U, rs);
    const candidates = vertCands.concat(horzCands);
    if (candidates.length === 0) return null;

    // Kolejność stolarska (piła panelowa): wybierz kierunek zaczynający od poręcznego pasa przy krawędzi bazowej (0)
    candidates.sort((a, b) => {
      return (a.nearFirst - b.nearFirst)
        || (a.nearSizeU - b.nearSizeU)
        || (a.cutLenU - b.cutLenU)
        || (a.nearCount - b.nearCount)
        || (a.posU - b.posU);
    });

    const chosenDir = candidates[0].dir;
    const dirPositions = (chosenDir === 'vertical' ? vertCands : horzCands)
      .map(c => c.posU)
      .sort((a, b) => a - b);

    // Wykonaj WSZYSTKIE równoległe pełne cięcia w tym kierunku na jednym etapie (S1, potem S2, potem S3...),
    // zanim zejdziesz do cięć poprzecznych wewnątrz poszczególnych pasów.
    const cutStartU = chosenDir === 'vertical' ? x0U : y0U;
    const cutEndU = chosenDir === 'vertical' ? x1U : y1U;
    const crossStartU = chosenDir === 'vertical' ? y0U : x0U;
    const crossEndU = chosenDir === 'vertical' ? y1U : x1U;
    const crossLenU = Math.max(0, crossEndU - crossStartU);

    // Wykryj czyste pasy odpadu na początku/końcu wybranego kierunku (np. dolny odpad 2800×724 mm w S1)
    const minBoundR = chosenDir === 'vertical' ? minXU : minYU;
    const maxBoundR = chosenDir === 'vertical' ? maxXU : maxYU;
    const leadingWasteGapU = Math.max(0, minBoundR - cutStartU);
    const trailingWasteGapU = Math.max(0, cutEndU - maxBoundR);
    const hasLeadingWaste = leadingWasteGapU > minWasteGapU;
    const hasTrailingWaste = trailingWasteGapU > minWasteGapU;

    // Jeśli na osi PROSTOPADŁEJ do wybranego kierunku istnieje czysty pełny pas odpadu przy krawędzi:
    // (a) gdy jest bardziej użyteczny niż odpad w osi chosenDir — oddziel go NAJPIERW pojedynczym cięciem,
    // (b) gdy OBIE osie mają pełny użytkowy odpad (>= 150 mm) — oddziel NAJPIERW większy odpad w osi chosenDir,
    //     aby późniejsze cięcia wewnętrzne nie pocięły prostopadłej resztki i nie zgubiły cięcia krawędziowego.
    const crossMinR = chosenDir === 'vertical' ? minYU : minXU;
    const crossMaxR = chosenDir === 'vertical' ? maxYU : maxXU;
    const crossLeadingGapU = Math.max(0, crossMinR - crossStartU);
    const crossTrailingGapU = Math.max(0, crossEndU - crossMaxR);
    const hasCrossLeadingWaste = crossLeadingGapU > minWasteGapU;
    const hasCrossTrailingWaste = crossTrailingGapU > minWasteGapU;
    const chosenMaxWasteScore = Math.max(
      hasLeadingWaste ? wasteUtilityScore(leadingWasteGapU, crossLenU) : 0,
      hasTrailingWaste ? wasteUtilityScore(trailingWasteGapU, crossLenU) : 0
    );
    const cutLenPerpU = Math.max(0, cutEndU - cutStartU);
    const crossMaxWasteScore = Math.max(
      hasCrossLeadingWaste ? wasteUtilityScore(crossLeadingGapU, cutLenPerpU) : 0,
      hasCrossTrailingWaste ? wasteUtilityScore(crossTrailingGapU, cutLenPerpU) : 0
    );

    if ((allowRootOuterPeel || stage > 1) && (hasCrossLeadingWaste || hasCrossTrailingWaste) && crossMaxWasteScore > chosenMaxWasteScore + 1e-6) {
      const peelLeading = hasCrossLeadingWaste && (!hasCrossTrailingWaste || crossLeadingGapU <= crossTrailingGapU);
      const side = chosenDir === 'vertical'
        ? (peelLeading ? 'top' : 'bottom')
        : (peelLeading ? 'left' : 'right');
      emitWastePeel(side);
      continue;
    }

    const crossHasUsableWaste =
      (hasCrossLeadingWaste && Math.min(crossLeadingGapU, cutLenPerpU) >= MIN_USABLE_REMNANT_U) ||
      (hasCrossTrailingWaste && Math.min(crossTrailingGapU, cutLenPerpU) >= MIN_USABLE_REMNANT_U);
    const chosenHasUsableWaste =
      (hasLeadingWaste && Math.min(leadingWasteGapU, crossLenU) >= MIN_USABLE_REMNANT_U) ||
      (hasTrailingWaste && Math.min(trailingWasteGapU, crossLenU) >= MIN_USABLE_REMNANT_U);

    if ((allowRootOuterPeel || stage > 1) && crossHasUsableWaste && chosenHasUsableWaste && (hasLeadingWaste || hasTrailingWaste)) {
      const leadScore = hasLeadingWaste ? wasteUtilityScore(leadingWasteGapU, crossLenU) : -1;
      const trailScore = hasTrailingWaste ? wasteUtilityScore(trailingWasteGapU, crossLenU) : -1;
      const peelLead = leadScore > trailScore;
      const side = chosenDir === 'vertical'
        ? (peelLead ? 'left' : 'right')
        : (peelLead ? 'top' : 'bottom');
      emitWastePeel(side);
      continue;
    }

    // Wybierz krótszą krawędź jako pierwszy pas — ale gdy na końcu (dół/prawa) leży pas odpadu,
    // tnij kolejno od krawędzi bazowej (góra/lewa), żeby nie zdejmować całego dużego odpadu na pierwszym cięciu.
    const firstPosU = dirPositions[0];
    const lastPosU = dirPositions[dirPositions.length - 1];
    const nearFirstSizeU = hasLeadingWaste ? leadingWasteGapU : (firstPosU - cutStartU);
    const farFirstSizeU = hasTrailingWaste ? trailingWasteGapU : (cutEndU - lastPosU);
    const sweepFromFar = !hasTrailingWaste && !hasLeadingWaste && (farFirstSizeU + EPSU < nearFirstSizeU);
    let emittedInNode = 0;

    if (sweepFromFar) {
      let currEndU = cutEndU;
      let currRs = rs.slice();
      const revPositions = dirPositions.slice().reverse();

      for (const posU of revPositions) {
        if (posU <= cutStartU + EPSU || posU >= currEndU - EPSU) continue;
        const nearRs = currRs.filter(r => (chosenDir === 'vertical' ? (r.xU + r.wU) : (r.yU + r.hU)) <= posU + EPSU);
        const farRs = currRs.filter(r => (chosenDir === 'vertical' ? r.xU : r.yU) >= posU - EPSU);
        if (nearRs.length === 0 || farRs.length === 0) continue;

        const maxNearEndU = Math.max(...nearRs.map(r => (chosenDir === 'vertical' ? (r.xU + r.wU) : (r.yU + r.hU))));
        const minFarStartU = Math.min(...farRs.map(r => (chosenDir === 'vertical' ? r.xU : r.yU)));
        const nearPieceEndU = Math.max(cutStartU, maxNearEndU);
        const farPieceStartU = Math.min(currEndU, minFarStartU);
        const currPanelSpanU = Math.max(0, currEndU - cutStartU);

        steps.push({
          stage,
          direction: chosenDir,
          cutSide: 'far',
          position: roundDim(fromU(posU)),
          lengthMm: roundDim(fromU(crossLenU)),
          startMm: roundDim(fromU(crossStartU)),
          endMm: roundDim(fromU(crossEndU)),
          panelW: roundDim(fromU(chosenDir === 'vertical' ? currPanelSpanU : crossLenU)),
          panelH: roundDim(fromU(chosenDir === 'vertical' ? crossLenU : currPanelSpanU)),
          cutSizeMm: roundDim(fromU(Math.max(0, currEndU - farPieceStartU))),
          remnantSizeMm: roundDim(fromU(Math.max(0, nearPieceEndU - cutStartU)))
        });
        emittedInNode++;

        if (chosenDir === 'vertical') {
          pushChildIfNeeded(farPieceStartU, crossStartU, currEndU, crossEndU, farRs, stage + 1);
        } else {
          pushChildIfNeeded(crossStartU, farPieceStartU, crossEndU, currEndU, farRs, stage + 1);
        }

        currEndU = nearPieceEndU;
        currRs = nearRs;
      }

      if (emittedInNode === 0) return null;

      if (chosenDir === 'vertical') {
        pushChildIfNeeded(cutStartU, crossStartU, currEndU, crossEndU, currRs, stage + 1);
      } else {
        pushChildIfNeeded(crossStartU, cutStartU, crossEndU, currEndU, currRs, stage + 1);
      }
    } else {
      let currStartU = cutStartU;
      let currRs = rs.slice();

      // Jeśli pierwszy pas zawiera >1 formatkę z większą/szerszą resztką prostopadłą niż wąski obrzyn początkowy,
      // odłóż odcięcie tego obrzynu do kolejnego etapu, żeby nie przecinać użytecznej resztki.
      let deferLeadingWaste = false;
      if (hasLeadingWaste && dirPositions.length > 0 && minBoundR > currStartU + EPSU) {
        const firstStripEndU = dirPositions[0];
        const firstNearRs = currRs.filter(r => (chosenDir === 'vertical' ? (r.xU + r.wU) : (r.yU + r.hU)) <= firstStripEndU + EPSU);
        if (firstNearRs.length > 1) {
          const leadCrossMinU = Math.min(...firstNearRs.map(r => chosenDir === 'vertical' ? r.yU : r.xU));
          const leadCrossMaxU = Math.max(...firstNearRs.map(r => chosenDir === 'vertical' ? (r.yU + r.hU) : (r.xU + r.wU)));
          const leadCrossLeadU = Math.max(0, leadCrossMinU - crossStartU);
          const leadCrossTrailU = Math.max(0, crossEndU - leadCrossMaxU);
          const leadCrossMaxGapU = Math.max(
            leadCrossLeadU > minWasteGapU ? leadCrossLeadU : 0,
            leadCrossTrailU > minWasteGapU ? leadCrossTrailU : 0
          );
          if (leadCrossMaxGapU > minWasteGapU) {
            const parentLeadScore = wasteUtilityScore(leadingWasteGapU, crossLenU);
            const childLeadCrossScore = wasteUtilityScore(leadCrossMaxGapU, Math.max(0, firstStripEndU - currStartU));
            if (childLeadCrossScore > parentLeadScore + 1e-6) {
              deferLeadingWaste = true;
            }
          }
        }
      }

      // 1. Najpierw oddziel czysty pas odpadu przy krawędzi początkowej (góra/lewa)
      if (hasLeadingWaste && !deferLeadingWaste && minBoundR > currStartU + EPSU) {
        const kerfGapU = Math.min(kerfU, leadingWasteGapU);
        const cutPosU = Math.max(currStartU, minBoundR - kerfGapU);
        const currPanelSpanU = Math.max(0, cutEndU - currStartU);
        steps.push({
          stage,
          direction: chosenDir,
          cutSide: 'near',
          isWasteCut: true,
          position: roundDim(fromU(cutPosU)),
          lengthMm: roundDim(fromU(crossLenU)),
          startMm: roundDim(fromU(crossStartU)),
          endMm: roundDim(fromU(crossEndU)),
          panelW: roundDim(fromU(chosenDir === 'vertical' ? currPanelSpanU : crossLenU)),
          panelH: roundDim(fromU(chosenDir === 'vertical' ? crossLenU : currPanelSpanU)),
          cutSizeMm: roundDim(fromU(Math.max(0, cutPosU - currStartU))),
          remnantSizeMm: roundDim(fromU(Math.max(0, cutEndU - minBoundR)))
        });
        if (chosenDir === 'vertical') recordWasteRectU(currStartU, crossStartU, cutPosU, crossEndU);
        else recordWasteRectU(crossStartU, currStartU, crossEndU, cutPosU);
        emittedInNode++;
        currStartU = minBoundR;
      }

      for (const posU of dirPositions) {
        if (posU <= currStartU + EPSU || posU >= cutEndU - EPSU) continue;
        const nearRs = currRs.filter(r => (chosenDir === 'vertical' ? (r.xU + r.wU) : (r.yU + r.hU)) <= posU + EPSU);
        const farRs = currRs.filter(r => (chosenDir === 'vertical' ? r.xU : r.yU) >= posU - EPSU);
        if (nearRs.length === 0 || farRs.length === 0) continue;

        const minFarStartU = Math.min(...farRs.map(r => (chosenDir === 'vertical' ? r.xU : r.yU)));
        const actualGapU = Math.max(0, minFarStartU - posU);
        const kerfGapU = Math.min(kerfU, actualGapU);
        const nextStartU = Math.min(cutEndU, posU + kerfGapU);
        const currPanelSpanU = Math.max(0, cutEndU - currStartU);

        steps.push({
          stage,
          direction: chosenDir,
          cutSide: 'near',
          position: roundDim(fromU(posU)),
          lengthMm: roundDim(fromU(crossLenU)),
          startMm: roundDim(fromU(crossStartU)),
          endMm: roundDim(fromU(crossEndU)),
          panelW: roundDim(fromU(chosenDir === 'vertical' ? currPanelSpanU : crossLenU)),
          panelH: roundDim(fromU(chosenDir === 'vertical' ? crossLenU : currPanelSpanU)),
          cutSizeMm: roundDim(fromU(Math.max(0, posU - currStartU))),
          remnantSizeMm: roundDim(fromU(Math.max(0, cutEndU - nextStartU)))
        });
        emittedInNode++;

        if (chosenDir === 'vertical') {
          pushChildIfNeeded(currStartU, crossStartU, posU, crossEndU, nearRs, stage + 1);
        } else {
          pushChildIfNeeded(crossStartU, currStartU, crossEndU, posU, nearRs, stage + 1);
        }

        currStartU = nextStartU;
        currRs = farRs;
      }

      // Jeśli ostatni pas zawiera >1 formatkę z większą/szerszą resztką prostopadłą niż wąski obrzyn końcowy
      // (np. prawa kolumna w pasie 1: 99×760 vs 332×204), odłóż ten obrzyn do kolejnego etapu,
      // żeby cięcie S2 nie przecinało w połowie użytecznej resztki.
      let deferTrailingWaste = false;
      if (hasTrailingWaste && currRs.length > 1 && maxBoundR < cutEndU - EPSU && maxBoundR > currStartU + EPSU) {
        const tailCrossMinU = Math.min(...currRs.map(r => chosenDir === 'vertical' ? r.yU : r.xU));
        const tailCrossMaxU = Math.max(...currRs.map(r => chosenDir === 'vertical' ? (r.yU + r.hU) : (r.xU + r.wU)));
        const tailCrossLeadU = Math.max(0, tailCrossMinU - crossStartU);
        const tailCrossTrailU = Math.max(0, crossEndU - tailCrossMaxU);
        const tailCrossMaxGapU = Math.max(
          tailCrossLeadU > minWasteGapU ? tailCrossLeadU : 0,
          tailCrossTrailU > minWasteGapU ? tailCrossTrailU : 0
        );
        if (tailCrossMaxGapU > minWasteGapU) {
          const parentTrailScore = wasteUtilityScore(trailingWasteGapU, crossLenU);
          const childTailCrossScore = wasteUtilityScore(tailCrossMaxGapU, Math.max(0, cutEndU - currStartU));
          if (childTailCrossScore > parentTrailScore + 1e-6) {
            deferTrailingWaste = true;
          }
        }
      }

      // 3. Jeśli na końcu został czysty pas odpadu, oddziel ostatni użyteczny pas od tego odpadu
      if (hasTrailingWaste && !deferTrailingWaste && maxBoundR < cutEndU - EPSU && maxBoundR > currStartU + EPSU) {
        const kerfGapU = Math.min(kerfU, trailingWasteGapU);
        const currPanelSpanU = Math.max(0, cutEndU - currStartU);
        steps.push({
          stage,
          direction: chosenDir,
          cutSide: 'near',
          isWasteCut: false,
          position: roundDim(fromU(maxBoundR)),
          lengthMm: roundDim(fromU(crossLenU)),
          startMm: roundDim(fromU(crossStartU)),
          endMm: roundDim(fromU(crossEndU)),
          panelW: roundDim(fromU(chosenDir === 'vertical' ? currPanelSpanU : crossLenU)),
          panelH: roundDim(fromU(chosenDir === 'vertical' ? crossLenU : currPanelSpanU)),
          cutSizeMm: roundDim(fromU(Math.max(0, maxBoundR - currStartU))),
          remnantSizeMm: roundDim(fromU(Math.max(0, cutEndU - (maxBoundR + kerfGapU))))
        });
        if (chosenDir === 'vertical') recordWasteRectU(maxBoundR + kerfGapU, crossStartU, cutEndU, crossEndU);
        else recordWasteRectU(crossStartU, maxBoundR + kerfGapU, crossEndU, cutEndU);
        emittedInNode++;
      }

      if (emittedInNode === 0) return null;

      const lastBoxEndU = (hasTrailingWaste && !deferTrailingWaste) ? maxBoundR : cutEndU;
      if (chosenDir === 'vertical') {
        pushChildIfNeeded(currStartU, crossStartU, lastBoxEndU, crossEndU, currRs, stage + 1);
      } else {
        pushChildIfNeeded(crossStartU, currStartU, crossEndU, lastBoxEndU, currRs, stage + 1);
      }
    }
  }

  if (steps.length === 0) return null;

  // Normalizujemy tak aby minimalny etap cięcia użytkowego = 1 (S0 zostaje jako obrzynanie)
  const minStage = Math.min(...steps.map(s => s.stage || 1));
  if (minStage !== 1) for (const s of steps) s.stage = Math.max(1, (s.stage || 1) - minStage + 1);
  return { mode: 'layout-slicing', firstStage: null, steps: trimSteps.concat(steps), wasteRects };
  };

  // Inteligentny wybór najlepszego drzewa cięć gilotynowych:
  // porównaj 'strip-first' (zachowuje wielkie narożne resztki w pasach) vs 'peel-first'
  // (odcina odpady krawędziowe całej płyty na początku) po łącznej użyteczności resztek,
  // następnie po długości cięć i liczbie etapów.
  const evaluatePlan = (plan) => {
    if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) return null;
    const totalUtility = (plan.wasteRects || []).reduce((sum, wr) => sum + wasteRectUtilityScore(wr), 0);
    const maxSingleUtility = (plan.wasteRects || []).reduce((mx, wr) => Math.max(mx, wasteRectUtilityScore(wr)), 0);
    const totalCutLen = plan.steps.reduce((sum, s) => sum + (Number(s.lengthMm) || 0), 0);
    const maxStage = plan.steps.reduce((mx, s) => Math.max(mx, Number(s.stage) || 1), 1);
    return { plan, totalUtility, maxSingleUtility, totalCutLen, maxStage };
  };

  const stripFirstEval = evaluatePlan(runSlicingStrategy(false));
  const peelFirstEval = evaluatePlan(runSlicingStrategy(true));
  if (!stripFirstEval) return peelFirstEval ? peelFirstEval.plan : null;
  if (!peelFirstEval) return stripFirstEval.plan;

  const utilTol = Math.max(1, stripFirstEval.totalUtility, peelFirstEval.totalUtility) * 0.01;
  if (peelFirstEval.totalUtility > stripFirstEval.totalUtility + utilTol) return peelFirstEval.plan;
  if (stripFirstEval.totalUtility > peelFirstEval.totalUtility + utilTol) return stripFirstEval.plan;
  if (peelFirstEval.maxSingleUtility > stripFirstEval.maxSingleUtility + utilTol) return peelFirstEval.plan;
  if (stripFirstEval.maxSingleUtility > peelFirstEval.maxSingleUtility + utilTol) return stripFirstEval.plan;
  if (peelFirstEval.totalCutLen + 1 < stripFirstEval.totalCutLen) return peelFirstEval.plan;
  if (stripFirstEval.totalCutLen + 1 < peelFirstEval.totalCutLen) return stripFirstEval.plan;
  if (peelFirstEval.maxStage < stripFirstEval.maxStage) return peelFirstEval.plan;
  return stripFirstEval.plan;
}

function buildEdgeCutPlanFromRects(sheet) {
  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round((mm || 0) * F);
  const fromU = (u) => (u || 0) / F;
  const EPSU = 1;

  const sheetWU = toU(sheet.sheetW);
  const sheetHU = toU(sheet.sheetH);

  const segs = [];
  for (const r of (sheet.rects || [])) {
    const x0U = toU(r.x);
    const y0U = toU(r.y);
    const x1U = x0U + toU(r.w);
    const y1U = y0U + toU(r.h);

    if (x0U > EPSU && x0U < sheetWU - EPSU) segs.push({ dir: 'vertical', posU: x0U, aU: y0U, bU: y1U });
    if (x1U > EPSU && x1U < sheetWU - EPSU) segs.push({ dir: 'vertical', posU: x1U, aU: y0U, bU: y1U });
    if (y0U > EPSU && y0U < sheetHU - EPSU) segs.push({ dir: 'horizontal', posU: y0U, aU: x0U, bU: x1U });
    if (y1U > EPSU && y1U < sheetHU - EPSU) segs.push({ dir: 'horizontal', posU: y1U, aU: x0U, bU: x1U });
  }

  const byKey = new Map();
  for (const s of segs) {
    const aU = Math.min(s.aU, s.bU);
    const bU = Math.max(s.aU, s.bU);
    if (bU - aU <= EPSU) continue;
    const key = `${s.dir}:${s.posU}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push([aU, bU]);
  }

  const lines = [];
  for (const [key, intervals] of byKey.entries()) {
    intervals.sort((a, b) => a[0] - b[0]);
    const parts = [];
    for (const it of intervals) {
      if (parts.length === 0) { parts.push([it[0], it[1]]); continue; }
      const last = parts[parts.length - 1];
      if (it[0] <= last[1] + EPSU) last[1] = Math.max(last[1], it[1]);
      else parts.push([it[0], it[1]]);
    }

    const [dir, posStr] = key.split(':');
    const posU = Number(posStr);
    if (!Number.isFinite(posU)) continue;

    let totalLenU = 0;
    const segments = [];
    for (const p of parts) {
      const aU = p[0];
      const bU = p[1];
      if (bU - aU <= EPSU) continue;
      totalLenU += (bU - aU);
      segments.push({ startMm: roundDim(fromU(aU)), endMm: roundDim(fromU(bU)) });
    }
    if (segments.length === 0) continue;

    lines.push({
      dir,
      posU,
      totalLenU,
      segments
    });
  }

  lines.sort((a, b) => {
    const da = a.dir === 'vertical' ? 0 : 1;
    const db = b.dir === 'vertical' ? 0 : 1;
    return (da - db) || (a.posU - b.posU) || (b.totalLenU - a.totalLenU);
  });

  const steps = lines.map(l => ({
    stage: 1,
    direction: l.dir === 'vertical' ? 'vertical' : 'horizontal',
    position: roundDim(fromU(l.posU)),
    lengthMm: roundDim(fromU(l.totalLenU)),
    segments: l.segments
  }));

  return { mode: 'layout-edges', firstStage: null, steps };
}

function buildBandPatternProfileFromSizes(primarySizes, totalPrimarySpan = 0) {
  const sizes = (Array.isArray(primarySizes) ? primarySizes : [])
    .map(size => Math.max(0, Math.round(Number(size) || 0)))
    .filter(size => size > 0);
  if (sizes.length === 0) {
    return {
      exactKey: '',
      approxKey: '',
      pieceCount: 0,
      cutCount: 0,
      usedPrimarySpan: 0
    };
  }

  const usedPrimarySpan = sizes.reduce((sum, size) => sum + size, 0);
  const normalizedSpan = Math.max(1, Math.round(Number(totalPrimarySpan) || 0) || usedPrimarySpan || 1);
  const approxParts = sizes.map(size => Math.max(1, Math.round((size / normalizedSpan) * 24)));
  const shareBucket = Math.max(0, Math.min(10, Math.round((usedPrimarySpan / normalizedSpan) * 10)));

  return {
    exactKey: `${sizes.length}:${sizes.join(',')}`,
    approxKey: `${sizes.length}:${approxParts.join(',')}:${shareBucket}`,
    pieceCount: sizes.length,
    cutCount: Math.max(0, sizes.length - 1),
    usedPrimarySpan
  };
}

function buildPreparedBandPatternProfile(items, sizeSelector, totalPrimarySpan = 0) {
  const selector = typeof sizeSelector === 'function'
    ? sizeSelector
    : ((value) => Math.max(0, Math.round(Number(value) || 0)));
  const sizes = (Array.isArray(items) ? items : []).map(item => selector(item));
  return buildBandPatternProfileFromSizes(sizes, totalPrimarySpan);
}

function buildRectBandPatternProfile(rects, primaryAxis = 'y', totalPrimarySpan = 0) {
  const axis = primaryAxis === 'x' ? 'x' : 'y';
  const ordered = (Array.isArray(rects) ? rects : []).slice().sort((a, b) => {
    const aPrimary = axis === 'x' ? Math.round(Number(a && a.x) || 0) : Math.round(Number(a && a.y) || 0);
    const bPrimary = axis === 'x' ? Math.round(Number(b && b.x) || 0) : Math.round(Number(b && b.y) || 0);
    const aSecondary = axis === 'x' ? Math.round(Number(a && a.y) || 0) : Math.round(Number(a && a.x) || 0);
    const bSecondary = axis === 'x' ? Math.round(Number(b && b.y) || 0) : Math.round(Number(b && b.x) || 0);
    return (aPrimary - bPrimary) || (aSecondary - bSecondary);
  });
  const sizes = ordered.map(rect => axis === 'x'
    ? Math.max(0, Math.round(Number(rect && rect.w) || 0))
    : Math.max(0, Math.round(Number(rect && rect.h) || 0)));
  return buildBandPatternProfileFromSizes(sizes, totalPrimarySpan);
}

function buildBandPatternPresenceCounts(profiles) {
  const exactCounts = new Map();
  const approxCounts = new Map();
  for (const profile of (profiles || [])) {
    const exactKey = profile && profile.exactKey ? String(profile.exactKey) : '';
    const approxKey = profile && profile.approxKey ? String(profile.approxKey) : '';
    if (exactKey) exactCounts.set(exactKey, (exactCounts.get(exactKey) || 0) + 1);
    if (approxKey) approxCounts.set(approxKey, (approxCounts.get(approxKey) || 0) + 1);
  }
  return { exactCounts, approxCounts };
}

function getBandPatternRepeatStats(profile, presenceCounts = {}) {
  const exactCounts = presenceCounts.exactCounts instanceof Map ? presenceCounts.exactCounts : new Map();
  const approxCounts = presenceCounts.approxCounts instanceof Map ? presenceCounts.approxCounts : new Map();
  const exactKey = profile && profile.exactKey ? String(profile.exactKey) : '';
  const approxKey = profile && profile.approxKey ? String(profile.approxKey) : '';
  const exactCount = exactKey ? Math.max(0, exactCounts.get(exactKey) || 0) : 0;
  const approxCount = approxKey ? Math.max(exactCount, approxCounts.get(approxKey) || 0) : exactCount;
  return {
    exactCount,
    approxCount,
    repeatCount: Math.max(0, exactCount - 1),
    nearRepeatCount: Math.max(0, approxCount - exactCount)
  };
}

function computeAdjacentCutLineAlignmentMetrics(candidateLines, referenceLines, crossLimit, tolerance = 2) {
  const limit = Math.max(0, Number(crossLimit) || 0);
  const tol = Math.max(0.000001, Number(tolerance) || 0.000001);
  const maxBound = limit > 0 ? (limit - tol) : Infinity;
  const normalizeLines = (lines) => {
    if (!Array.isArray(lines) || lines.length === 0) return [];
    const buf = [];
    for (let idx = 0; idx < lines.length; idx++) {
      const raw = Number(lines[idx]);
      const line = raw > 0 ? raw : 0;
      if (line > tol && line < maxBound) {
        buf.push(Math.round(line / tol) * tol);
      }
    }
    const len = buf.length;
    if (len <= 1) return buf;
    buf.sort((a, b) => a - b);
    let write = 1;
    for (let read = 1; read < len; read++) {
      if (buf[read] !== buf[write - 1]) buf[write++] = buf[read];
    }
    buf.length = write;
    return buf;
  };

  const candidate = normalizeLines(candidateLines);
  const reference = normalizeLines(referenceLines);
  if (candidate.length === 0 && reference.length === 0) {
    return {
      score: 0.24,
      mergeScore: 0.24,
      fragmentPenalty: 0,
      matchCount: 0,
      candidateCount: 0,
      referenceCount: 0
    };
  }
  if (candidate.length === 0 || reference.length === 0) {
    const mismatchCount = Math.max(candidate.length, reference.length);
    const fragmentPenalty = Math.max(0.22, 0.24 + (Math.max(0, mismatchCount - 1) * 0.08));
    return {
      score: -fragmentPenalty,
      mergeScore: 0,
      fragmentPenalty,
      matchCount: 0,
      candidateCount: candidate.length,
      referenceCount: reference.length
    };
  }

  // Dwuwskaźnikowe dopasowanie posortowanych list (O(n+m), zero alokacji Set)
  let matchCount = 0;
  let matchQuality = 0;
  let ci = 0;
  let ri = 0;
  const cLen = candidate.length;
  const rLen = reference.length;
  while (ci < cLen && ri < rLen) {
    const diff = candidate[ci] - reference[ri];
    const dist = diff < 0 ? -diff : diff;
    if (dist <= tol) {
      matchCount += 1;
      matchQuality += 1 - (dist < tol ? (dist / tol) : 1);
      ci += 1;
      ri += 1;
    } else if (diff < 0) {
      ci += 1;
    } else {
      ri += 1;
    }
  }

  const minCount = Math.max(1, Math.min(candidate.length, reference.length));
  const maxCount = Math.max(1, Math.max(candidate.length, reference.length));
  const qualityRatio = matchQuality / minCount;
  const coverageRatio = matchCount / maxCount;
  const candidateMissRatio = (candidate.length - matchCount) / Math.max(1, candidate.length);
  const referenceMissRatio = (reference.length - matchCount) / Math.max(1, reference.length);
  const mergeScore = Math.max(0, (qualityRatio * 0.72) + (coverageRatio * 0.38));
  const fragmentPenalty = Math.max(0, ((candidateMissRatio + referenceMissRatio) * 0.22) - (mergeScore * 0.10));
  return {
    score: mergeScore - fragmentPenalty,
    mergeScore,
    fragmentPenalty,
    matchCount,
    candidateCount: candidate.length,
    referenceCount: reference.length
  };
}

function computeStrict2StageShopMetrics(sheets) {
  const stripCounts = new Map();
  const subCounts = new Map();
  let stripMixPenalty = 0;
  let stripPurityScore = 0;
  let largeRectIsolationPenalty = 0;
  let largeRectBandSharingScore = 0;
  let familyBandSplitPenalty = 0;
  let familyBandCohesionScore = 0;
  let sharedBandFragmentPenalty = 0;
  let sharedBandMergeScore = 0;
  let adjacentCutLineFragmentPenalty = 0;
  let adjacentCutLineMergeScore = 0;

  const isWorkshopLargeRect = (rect, sheetW, sheetH) => {
    if (!rect) return false;
    const sourceW = Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origW') ? rect.origW : rect.w) || 0);
    const sourceH = Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origH') ? rect.origH : rect.h) || 0);
    if (sourceW <= 0 || sourceH <= 0) return false;
    const area = sourceW * sourceH;
    if (sheetW <= 0 || sheetH <= 0) return area >= 950000;
    const sheetArea = sheetW * sheetH;
    const shortSide = Math.min(sourceW, sourceH);
    const longSide = Math.max(sourceW, sourceH);
    const areaThreshold = Math.min(950000, sheetArea * 0.13);
    return area >= areaThreshold
      || (longSide >= (Math.max(sheetW, sheetH) * 0.42) && shortSide >= (Math.min(sheetW, sheetH) * 0.22));
  };

  const analyzeFamilyPurity = (rects) => {
    const familyAreas = new Map();
    let totalArea = 0;

    for (const rect of (rects || [])) {
      const width = Math.max(0, Number(rect && rect.w) || 0);
      const height = Math.max(0, Number(rect && rect.h) || 0);
      const area = width * height;
      if (area <= 0) continue;

      const fallbackKey = `${roundDim(width)}x${roundDim(height)}_${rect && rect.rotated ? 1 : 0}`;
      const key = computeRectFamilyLayoutKey(rect) || fallbackKey;
      familyAreas.set(key, (familyAreas.get(key) || 0) + area);
      totalArea += area;
    }

    if (familyAreas.size === 0 || totalArea <= 0) {
      return {
        familyCount: 0,
        dominantRatio: 1,
        mixPenalty: 0,
        purityScore: 0
      };
    }

    let dominantArea = 0;
    for (const area of familyAreas.values()) dominantArea = Math.max(dominantArea, area);

    const familyCount = familyAreas.size;
    const dominantRatio = dominantArea / Math.max(1, totalArea);
    const mixPenalty = Math.max(0, familyCount - 1) + (Math.max(0, 0.88 - dominantRatio) * 4);
    const purityScore = (dominantRatio * dominantRatio) * (1 + (Math.max(0, familyCount - 1) * 0.08));

    return {
      familyCount,
      dominantRatio,
      mixPenalty,
      purityScore
    };
  };

  const buildFamilyStats = (rects) => {
    const stats = new Map();
    for (const rect of (rects || [])) {
      const key = computeRectFamilyLayoutKey(rect);
      if (!key) continue;
      const width = Math.max(0, Number(rect && rect.w) || 0);
      const height = Math.max(0, Number(rect && rect.h) || 0);
      const area = width * height;
      if (area <= 0) continue;
      if (!stats.has(key)) stats.set(key, { count: 0, totalArea: 0, maxArea: 0 });
      const entry = stats.get(key);
      entry.count += 1;
      entry.totalArea += area;
      if (area > entry.maxArea) entry.maxArea = area;
    }
    return stats;
  };

  const isRelevantBandFamily = (stats, sheetArea) => {
    return !!stats && sheetArea > 0 && stats.count >= 2 && stats.maxArea >= (sheetArea * 0.038);
  };

  const buildBandFamilyPresenceCounts = (bands, familyTotals, sheetArea) => {
    const counts = new Map();
    for (const band of (bands || [])) {
      const bandRects = Array.isArray(band && band.rects) ? band.rects : [];
      const seen = new Set();
      for (const rect of bandRects) {
        const key = computeRectFamilyLayoutKey(rect);
        if (!key || seen.has(key)) continue;
        const stats = familyTotals.get(key);
        if (!isRelevantBandFamily(stats, sheetArea)) continue;
        seen.add(key);
      }
      for (const key of seen) counts.set(key, (counts.get(key) || 0) + 1);
    }
    return counts;
  };

  const buildStripCutLines = (subs, limit, tolerance = 2) => {
    const tol = Math.max(0.000001, Number(tolerance) || 0.000001);
    return Array.from(new Set((Array.isArray(subs) ? subs : [])
      .map(sub => roundDim(Math.max(0, Number(sub && sub.start) || 0) + Math.max(0, Number(sub && sub.size) || 0)))
      .filter(line => line > tol && (limit <= 0 || line < limit - tol))
      .map(line => Math.round(line / tol) * tol)))
      .sort((a, b) => a - b);
  };

  const scoreFamilyBand = (rects, familyTotals, bandPresenceCounts, sheetArea, options = {}) => {
    const rectList = Array.isArray(rects) ? rects : [];
    if (rectList.length === 0 || sheetArea <= 0) {
      return {
        splitPenalty: 0,
        cohesionScore: 0
      };
    }

    const familyCounts = new Map();
    const familyAreas = new Map();
    let totalArea = 0;
    for (const rect of rectList) {
      const key = computeRectFamilyLayoutKey(rect);
      if (!key) continue;
      const area = Math.max(0, Number(rect && rect.w) || 0) * Math.max(0, Number(rect && rect.h) || 0);
      if (area <= 0) continue;
      familyCounts.set(key, (familyCounts.get(key) || 0) + 1);
      familyAreas.set(key, (familyAreas.get(key) || 0) + area);
      totalArea += area;
    }

    let splitPenalty = 0;
    let cohesionScore = 0;
    for (const [key, count] of familyCounts.entries()) {
      const stats = familyTotals.get(key);
      if (!isRelevantBandFamily(stats, sheetArea)) continue;

      const remainingCount = Math.max(0, stats.count - count);
      const bandCount = bandPresenceCounts.get(key) || 0;
      const areaShare = stats.maxArea / sheetArea;
      const familyArea = familyAreas.get(key) || 0;
      const dominance = totalArea > 0 ? (familyArea / totalArea) : 0;

      if (count >= 2) {
        cohesionScore += areaShare
          * (0.72 + Math.min(0.34, (Math.max(0, count - 1) * 0.14)) + Math.min(0.18, Math.max(0, bandCount - 1) * 0.07))
          * (dominance >= 0.55 ? 1.14 : 1);
      }
      if (count === stats.count && stats.count >= 2) {
        cohesionScore += areaShare * (0.24 + Math.min(0.16, stats.count * 0.04));
      }
      if (count === 1 && remainingCount >= 2 && bandCount >= 2) {
        splitPenalty += areaShare
          * (1.02 + Math.min(0.56, remainingCount * 0.12))
          * ((rectList.length <= 2 || options.singletonBand) ? 1.24 : 1.08);
      } else if (count === 1 && remainingCount >= 1 && bandCount >= 2 && (rectList.length === 1 || dominance < 0.55)) {
        splitPenalty += areaShare * 0.68;
      }
    }

    return {
      splitPenalty,
      cohesionScore
    };
  };

  for (const sheet of (sheets || [])) {
    const sheetW = Math.max(0, Number(sheet && sheet.sheetW) || 0);
    const sheetH = Math.max(0, Number(sheet && sheet.sheetH) || 0);
    const sheetArea = sheetW * sheetH;
    const strictLayout = sheet && sheet.strict2Stage ? sheet.strict2Stage : null;
    const firstStage = strictLayout && (strictLayout.firstStage === 'horizontal' || strictLayout.firstStage === 'vertical') ? strictLayout.firstStage : null;
    const crossSpan = firstStage === 'vertical' ? sheetH : (firstStage === 'horizontal' ? sheetW : 0);
    const strips = sheet && sheet.strict2Stage && Array.isArray(sheet.strict2Stage.strips) ? sheet.strict2Stage.strips : [];
    const sheetRects = [];
    for (const strip of strips) {
      const rects = Array.isArray(strip && strip.rects) ? strip.rects : [];
      for (const rect of rects) sheetRects.push(rect);
    }
    const sheetFamilyTotals = buildFamilyStats(sheetRects);
    const stripFamilyPresenceCounts = buildBandFamilyPresenceCounts(strips, sheetFamilyTotals, sheetArea);
    let previousStripCutLines = null;
    let previousStripAreaShare = 0;
    let previousStripCutCount = 0;
    for (let stripIndex = 0; stripIndex < strips.length; stripIndex++) {
      const strip = strips[stripIndex];
      const ss = Math.round(strip.size || 0);
      if (ss > 0) stripCounts.set(ss, (stripCounts.get(ss) || 0) + 1);

      const stripPurity = analyzeFamilyPurity(strip && strip.rects);
      stripMixPenalty += stripPurity.mixPenalty;
      stripPurityScore += stripPurity.purityScore;

      const subs = (strip && Array.isArray(strip.subStrips)) ? strip.subStrips : [];
      const stripRects = Array.isArray(strip && strip.rects) ? strip.rects : [];
      const stripArea = stripRects.reduce((sum, rect) => sum + (Math.max(0, Number(rect && rect.w) || 0) * Math.max(0, Number(rect && rect.h) || 0)), 0);
      const stripAreaShare = sheetArea > 0 ? (stripArea / sheetArea) : 0;
      const stripCutLines = firstStage && crossSpan > 0 ? buildStripCutLines(subs, crossSpan, 2) : [];
      const stripFamilyTotals = buildFamilyStats(stripRects);
      const stripFamilyBand = scoreFamilyBand(stripRects, sheetFamilyTotals, stripFamilyPresenceCounts, sheetArea, {
        singletonBand: stripRects.length <= 1
      });
      familyBandSplitPenalty += stripFamilyBand.splitPenalty;
      familyBandCohesionScore += stripFamilyBand.cohesionScore;
      if (previousStripCutLines && previousStripCutLines.length > 0 && stripCutLines.length > 0 && crossSpan > 0) {
        const adjacencyWeight = 0.42
          + Math.min(0.68, (Math.max(previousStripAreaShare, stripAreaShare) * 1.15))
          + Math.min(0.12, Math.max(0, Math.min(previousStripCutCount, stripCutLines.length) - 1) * 0.04);
        const alignment = computeAdjacentCutLineAlignmentMetrics(stripCutLines, previousStripCutLines, crossSpan, 2);
        adjacentCutLineMergeScore += alignment.mergeScore * adjacencyWeight;
        adjacentCutLineFragmentPenalty += alignment.fragmentPenalty * (adjacencyWeight * 1.08);
      }
      previousStripCutLines = stripCutLines;
      previousStripAreaShare = stripAreaShare;
      previousStripCutCount = stripCutLines.length;
      const subFamilyPresenceCounts = buildBandFamilyPresenceCounts(subs, stripFamilyTotals, sheetArea);
      const subSizeCounts = new Map();
      for (const sub of subs) {
        const sizeKey = Math.round(sub && sub.size || 0);
        if (sizeKey > 0) subSizeCounts.set(sizeKey, (subSizeCounts.get(sizeKey) || 0) + 1);
      }
      let dominantSubSize = 0;
      let dominantSubCount = 0;
      for (const [sizeKey, count] of subSizeCounts.entries()) {
        if (count > dominantSubCount || (count === dominantSubCount && sizeKey > dominantSubSize)) {
          dominantSubSize = sizeKey;
          dominantSubCount = count;
        }
      }
      const subPatternProfiles = subs.map(sub => buildRectBandPatternProfile((sub && Array.isArray(sub.rects)) ? sub.rects : [], firstStage === 'vertical' ? 'x' : 'y', ss));
      const subPatternPresenceCounts = buildBandPatternPresenceCounts(subPatternProfiles);
      if (firstStage && crossSpan > 0 && sheetArea > 0 && stripRects.length > 0) {
        const edgeStrip = stripIndex === 0 || stripIndex === (strips.length - 1);
        for (const rect of stripRects) {
          if (!isWorkshopLargeRect(rect, sheetW, sheetH)) continue;
          const rectW = Math.max(0, Number(rect && rect.w) || 0);
          const rectH = Math.max(0, Number(rect && rect.h) || 0);
          const rectArea = rectW * rectH;
          if (rectArea <= 0) continue;
          const areaShare = rectArea / sheetArea;
          const rectCross = firstStage === 'vertical' ? rectH : rectW;
          const crossFill = rectCross / crossSpan;
          const leftoverCross = Math.max(0, crossSpan - rectCross);
          const leftoverShare = leftoverCross / crossSpan;
          if (stripRects.length === 1 && subs.length <= 1 && crossFill < 0.9 && leftoverCross >= Math.max(160, crossSpan * 0.12)) {
            largeRectIsolationPenalty += areaShare * (1 + (leftoverShare * 2.2)) * (edgeStrip ? 1.25 : 1) * 5.1;
          }
          if ((stripRects.length > 1 || subs.length > 1) && crossFill >= 0.45) {
            largeRectBandSharingScore += areaShare * (0.6 + Math.min(0.75, crossFill)) * ((stripRects.length > 1 && subs.length > 1) ? 1.35 : 1.1);
          }
        }
      }

      for (let subIndex = 0; subIndex < subs.length; subIndex++) {
        const sub = subs[subIndex];
        const cs = Math.round(sub.size || 0);
        if (cs > 0) subCounts.set(cs, (subCounts.get(cs) || 0) + 1);

        const subRects = Array.isArray(sub && sub.rects) ? sub.rects : [];
        const subPurity = analyzeFamilyPurity(subRects);
        stripMixPenalty += (subPurity.mixPenalty * 0.45);
        stripPurityScore += (subPurity.purityScore * 0.45);

        const subFamilyBand = scoreFamilyBand(subRects, stripFamilyTotals, subFamilyPresenceCounts, sheetArea, {
          singletonBand: subRects.length <= 1
        });
        familyBandSplitPenalty += (subFamilyBand.splitPenalty * 0.82);
        familyBandCohesionScore += (subFamilyBand.cohesionScore * 0.82);

        if (sheetArea <= 0 || subRects.length === 0) continue;

        const largeRects = subRects
          .map(rect => ({
            rect,
            area: Math.max(0, Number(rect && rect.w) || 0) * Math.max(0, Number(rect && rect.h) || 0)
          }))
          .filter(entry => entry.area > 0 && isWorkshopLargeRect(entry.rect, sheetW, sheetH))
          .sort((a, b) => b.area - a.area);
        const dominantLargeAreaShare = largeRects.length > 0 ? (largeRects[0].area / sheetArea) : 0;
        const sameSizeCount = cs > 0 ? (subSizeCounts.get(cs) || 0) : 0;
        const dominantGap = dominantSubSize > 0 ? Math.max(0, dominantSubSize - Math.max(0, cs)) / dominantSubSize : 0;
        const subEdge = subIndex === 0 || subIndex === (subs.length - 1);
        const repeatedSiblingPressure = dominantSubCount >= 2 ? (1 + (Math.max(0, dominantSubCount - 2) * 0.16)) : 0.9;
        const subArea = subRects.reduce((sum, rect) => sum + (Math.max(0, Number(rect && rect.w) || 0) * Math.max(0, Number(rect && rect.h) || 0)), 0);
        const bandAreaShare = sheetArea > 0 ? (subArea / sheetArea) : 0;
        let primaryStart = Infinity;
        let primaryEnd = 0;
        for (const rect of subRects) {
          const start = firstStage === 'vertical'
            ? Math.max(0, Number(rect && rect.x) || 0)
            : Math.max(0, Number(rect && rect.y) || 0);
          const end = firstStage === 'vertical'
            ? start + Math.max(0, Number(rect && rect.w) || 0)
            : start + Math.max(0, Number(rect && rect.h) || 0);
          if (start < primaryStart) primaryStart = start;
          if (end > primaryEnd) primaryEnd = end;
        }
        const usedPrimarySpan = Number.isFinite(primaryStart) ? Math.max(0, primaryEnd - primaryStart) : 0;
        const usedPrimaryShare = ss > 0 ? Math.max(0, Math.min(1, usedPrimarySpan / ss)) : 0;
        const siblingBandCount = Math.max(0, sameSizeCount - 1);
        const patternProfile = subPatternProfiles[subIndex];
        const patternStats = getBandPatternRepeatStats(patternProfile, subPatternPresenceCounts);
        const patternSupport = patternStats.repeatCount + (patternStats.nearRepeatCount * 0.45);
        const patternRewardFactor = patternProfile && patternProfile.cutCount > 0 && patternSupport > 0
          ? (1.06 + Math.min(0.28, patternSupport * 0.10))
          : 1;
        const patternPenaltyFactor = patternSupport > 0
          ? (1.08 + Math.min(0.36, patternSupport * 0.11))
          : 1;

        if (bandAreaShare > 0) {
          if (subRects.length >= 2) {
            sharedBandMergeScore += bandAreaShare
              * (0.78 + Math.min(0.66, Math.max(0, subRects.length - 1) * 0.22) + Math.min(0.18, siblingBandCount * 0.05))
              * (0.88 + (usedPrimaryShare * 0.24))
              * (dominantGap <= 0.08 ? 1.08 : 0.98)
              * patternRewardFactor;
          }
          if (subRects.length === 1 && siblingBandCount > 0) {
            sharedBandFragmentPenalty += bandAreaShare
              * (0.94 + Math.min(0.54, siblingBandCount * 0.14))
              * (1.02 + (dominantGap * 0.85))
              * repeatedSiblingPressure
              * (subEdge ? 1.04 : 1.12)
              * patternPenaltyFactor;
          }
          if (subRects.length === 1 && (dominantSubCount >= 2 || patternStats.approxCount >= 2) && dominantGap <= 0.06 && usedPrimaryShare < 0.72) {
            sharedBandFragmentPenalty += bandAreaShare
              * (0.20 + ((0.72 - usedPrimaryShare) * 0.34))
              * (patternSupport > 0 ? patternPenaltyFactor : 1);
          }
        }

        if (largeRects.length === 0) continue;

        if (subRects.length === 1 && sameSizeCount <= 1 && subs.length >= 3) {
          largeRectIsolationPenalty += dominantLargeAreaShare
            * (1.15 + (dominantGap * 3.8))
            * repeatedSiblingPressure
            * (subEdge ? 1.06 : 1.24)
            * 4.8;
        } else if (sameSizeCount >= 2 || (dominantSubCount >= 2 && dominantGap <= 0.06)) {
          largeRectBandSharingScore += dominantLargeAreaShare
            * (0.42 + Math.min(0.38, sameSizeCount * 0.12) + Math.min(0.22, dominantSubCount * 0.05))
            * (subRects.length > 1 ? 1.15 : 1);
        }
      }
    }
  }

  const stripSeries = Array.from(stripCounts.values()).reduce((s, c) => s + Math.max(0, c - 1), 0);
  const subSeries = Array.from(subCounts.values()).reduce((s, c) => s + Math.max(0, c - 1), 0);
  const uniqueStripSizes = stripCounts.size;
  const uniqueSubstripSizes = subCounts.size;

  const varietyPenalty = uniqueStripSizes * 5 + uniqueSubstripSizes * 1;
  const seriesScore = stripSeries * 3 + subSeries * 1;

  return {
    uniqueStripSizes,
    uniqueSubstripSizes,
    varietyPenalty,
    seriesScore,
    stripMixPenalty: roundDim(stripMixPenalty),
    stripPurityScore: roundDim(stripPurityScore),
    largeRectIsolationPenalty: roundDim(largeRectIsolationPenalty),
    largeRectBandSharingScore: roundDim(largeRectBandSharingScore),
    familyBandSplitPenalty: roundDim(familyBandSplitPenalty),
    familyBandCohesionScore: roundDim(familyBandCohesionScore),
    sharedBandFragmentPenalty: roundDim(sharedBandFragmentPenalty),
    sharedBandMergeScore: roundDim(sharedBandMergeScore),
    adjacentCutLineFragmentPenalty: roundDim(adjacentCutLineFragmentPenalty),
    adjacentCutLineMergeScore: roundDim(adjacentCutLineMergeScore)
  };
}

function computeRectFamilyLayoutKey(rect) {
  if (!rect) return '';
  const sourceW = roundDim(Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origW') ? rect.origW : rect.w) || 0));
  const sourceH = roundDim(Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origH') ? rect.origH : rect.h) || 0));
  if (sourceW <= 0 || sourceH <= 0) return '';
  const shortSide = Math.min(sourceW, sourceH);
  const longSide = Math.max(sourceW, sourceH);
  const edges = rect.edges || {};
  const edgeStr = `${edges.l ? 1 : 0}${edges.r ? 1 : 0}${edges.t ? 1 : 0}${edges.b ? 1 : 0}`;
  return `${shortSide}x${longSide}_${edgeStr}_${rect.grain || 'any'}_${rect.name || ''}`;
}

function computeRectFamilyLayoutMetrics(sheets) {
  const families = new Map();

  for (const sheet of (sheets || [])) {
    for (const rect of (sheet && Array.isArray(sheet.rects) ? sheet.rects : [])) {
      const key = computeRectFamilyLayoutKey(rect);
      if (!key) continue;

      const sourceW = roundDim(Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origW') ? rect.origW : rect.w) || 0));
      const sourceH = roundDim(Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origH') ? rect.origH : rect.h) || 0));
      const entry = families.get(key) || { count: 0, rotatedCount: 0, baseCount: 0 };
      entry.count += 1;
      if (Math.abs(sourceW - sourceH) > DIM_EPS) {
        if (rect.rotated) entry.rotatedCount += 1;
        else entry.baseCount += 1;
      }
      families.set(key, entry);
    }
  }

  let orientationMixPenalty = 0;
  let dominantOrientationSeriesScore = 0;

  for (const entry of families.values()) {
    const orientedCount = entry.baseCount + entry.rotatedCount;
    const dominantCount = orientedCount > 0 ? Math.max(entry.baseCount, entry.rotatedCount) : entry.count;
    if (entry.count > 1) dominantOrientationSeriesScore += Math.max(0, dominantCount - 1);
    if (entry.baseCount > 0 && entry.rotatedCount > 0) {
      const minorityCount = Math.min(entry.baseCount, entry.rotatedCount);
      const repetitionFactor = 1 + (Math.max(0, entry.count - 2) * 0.35);
      orientationMixPenalty += minorityCount * repetitionFactor;
    }
  }

  return {
    orientationMixPenalty,
    dominantOrientationSeriesScore,
    familyCount: families.size
  };
}

function isProductionSmallPartRect(rect, sheetW = 0, sheetH = 0) {
  if (!rect) return false;
  const sourceW = Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origW') ? rect.origW : rect.w) || 0);
  const sourceH = Math.max(0, Number(Object.prototype.hasOwnProperty.call(rect, 'origH') ? rect.origH : rect.h) || 0);
  if (sourceW <= 0 || sourceH <= 0) return false;
  const shortSide = Math.min(sourceW, sourceH);
  const longSide = Math.max(sourceW, sourceH);
  const area = sourceW * sourceH;
  const sheetArea = Math.max(0, Number(sheetW) || 0) * Math.max(0, Number(sheetH) || 0);
  const relativeAreaLimit = sheetArea > 0 ? Math.min(70000, sheetArea * 0.012) : 70000;
  return area <= relativeAreaLimit
    || (shortSide <= 170 && longSide <= 320)
    || (shortSide <= 95 && longSide <= 520);
}

function computeSmallPartLayoutMetrics(sheets) {
  const overlapSpan = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  let smallPartCount = 0;
  let smallPartIntrusionPenalty = 0;
  let smallPartEdgeBandScore = 0;
  let smallPartScatterPenalty = 0;
  let dominantSmallPartBandShare = 0;

  for (const sheet of (sheets || [])) {
    const sheetW = Math.max(0, Number(sheet && sheet.sheetW) || 0);
    const sheetH = Math.max(0, Number(sheet && sheet.sheetH) || 0);
    const rects = Array.isArray(sheet && sheet.rects) ? sheet.rects : [];
    if (sheetW <= 0 || sheetH <= 0 || rects.length === 0) continue;

    const smallRects = rects.filter(rect => isProductionSmallPartRect(rect, sheetW, sheetH));
    if (smallRects.length === 0) continue;

    smallPartCount += smallRects.length;

    let minX = Infinity;
    let minY = Infinity;
    let maxX = 0;
    let maxY = 0;
    let smallAreaTotal = 0;

    for (const rect of smallRects) {
      const x = Math.max(0, Number(rect && rect.x) || 0);
      const y = Math.max(0, Number(rect && rect.y) || 0);
      const w = Math.max(0, Number(rect && rect.w) || 0);
      const h = Math.max(0, Number(rect && rect.h) || 0);
      if (w <= 0 || h <= 0) continue;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x + w);
      maxY = Math.max(maxY, y + h);
      smallAreaTotal += (w * h);
    }

    if (smallAreaTotal <= 0 || !Number.isFinite(minX) || !Number.isFinite(minY)) continue;

    const bandWidth = Math.max(0, maxX - minX);
    const bandHeight = Math.max(0, maxY - minY);
    const bandWidthRatio = bandWidth / Math.max(1, sheetW);
    const bandHeightRatio = bandHeight / Math.max(1, sheetH);
    const narrowRatio = Math.min(bandWidthRatio, bandHeightRatio);
    const edgeDistance = Math.min(minX, minY, Math.max(0, sheetW - maxX), Math.max(0, sheetH - maxY));
    const edgeDistanceNorm = edgeDistance / Math.max(1, Math.min(sheetW, sheetH));
    const bandArea = Math.max(1, bandWidth * bandHeight);
    const bandFill = smallAreaTotal / bandArea;

    dominantSmallPartBandShare += bandFill;
    smallPartEdgeBandScore += Math.max(0, (1.18 - (narrowRatio * 1.85) - (edgeDistanceNorm * 2.5))) * (1 + (smallRects.length * 0.18)) + (bandFill * 0.35);
    smallPartScatterPenalty += Math.max(0, narrowRatio - 0.16) * 8.5 + Math.max(0, edgeDistanceNorm - 0.08) * 10.5 + Math.max(0, 0.22 - bandFill) * 2.4;

    for (const rect of smallRects) {
      const x0 = Math.max(0, Number(rect && rect.x) || 0);
      const y0 = Math.max(0, Number(rect && rect.y) || 0);
      const w = Math.max(0, Number(rect && rect.w) || 0);
      const h = Math.max(0, Number(rect && rect.h) || 0);
      const x1 = x0 + w;
      const y1 = y0 + h;
      const area = w * h;
      if (w <= 0 || h <= 0 || area <= 0) continue;

      const minEdgeDistance = Math.min(x0, y0, Math.max(0, sheetW - x1), Math.max(0, sheetH - y1));
      const edgeNorm = minEdgeDistance / Math.max(1, Math.min(sheetW, sheetH));
      const central = x0 > sheetW * 0.16 && x1 < sheetW * 0.84 && y0 > sheetH * 0.15 && y1 < sheetH * 0.85;
      const largeAreaThreshold = Math.max(180000, area * 2.6);
      let leftLarge = false;
      let rightLarge = false;
      let topLarge = false;
      let bottomLarge = false;

      for (const other of rects) {
        if (other === rect) continue;
        const ow = Math.max(0, Number(other && other.w) || 0);
        const oh = Math.max(0, Number(other && other.h) || 0);
        const otherArea = ow * oh;
        if (otherArea < largeAreaThreshold) continue;

        const ox0 = Math.max(0, Number(other && other.x) || 0);
        const oy0 = Math.max(0, Number(other && other.y) || 0);
        const ox1 = ox0 + ow;
        const oy1 = oy0 + oh;

        if (overlapSpan(y0, y1, oy0, oy1) >= (h * 0.55)) {
          if (ox1 <= x0 + DIM_EPS) leftLarge = true;
          if (ox0 >= x1 - DIM_EPS) rightLarge = true;
        }
        if (overlapSpan(x0, x1, ox0, ox1) >= (w * 0.55)) {
          if (oy1 <= y0 + DIM_EPS) topLarge = true;
          if (oy0 >= y1 - DIM_EPS) bottomLarge = true;
        }
        if (leftLarge && rightLarge && topLarge && bottomLarge) break;
      }

      let localPenalty = Math.max(0, edgeNorm - 0.08) * 6.5;
      if (central) localPenalty += 0.85;
      if (leftLarge && rightLarge) localPenalty += 1.25;
      if (topLarge && bottomLarge) localPenalty += 1.25;
      if ((leftLarge || rightLarge || topLarge || bottomLarge) && central) localPenalty += 0.55;
      smallPartIntrusionPenalty += localPenalty;
    }
  }

  return {
    smallPartCount,
    smallPartIntrusionPenalty: roundDim(smallPartIntrusionPenalty),
    smallPartEdgeBandScore: roundDim(smallPartEdgeBandScore),
    smallPartScatterPenalty: roundDim(smallPartScatterPenalty),
    dominantSmallPartBandShare: roundDim(dominantSmallPartBandShare)
  };
}

function computePanelSawLayoutMetrics(sheets) {
  let strictSheetCount = 0;
  let slicingSheetCount = 0;
  let edgeSheetCount = 0;
  let otherLayoutSheetCount = 0;

  for (const sheet of (sheets || [])) {
    const rectCount = Array.isArray(sheet && sheet.rects) ? sheet.rects.length : 0;
    if (rectCount === 0) continue;
    const mode = sheet && sheet.cutPlan ? String(sheet.cutPlan.mode || '') : '';
    if (mode === 'strict-2stage' && sheet && sheet.strict2Stage) strictSheetCount += 1;
    else if (mode === 'layout-slicing') slicingSheetCount += 1;
    else if (mode === 'layout-edges') edgeSheetCount += 1;
    else otherLayoutSheetCount += 1;
  }

  const nonStrictSheetCount = slicingSheetCount + edgeSheetCount + otherLayoutSheetCount;
  const totalPanelSawPenalty = (slicingSheetCount * 2.1) + (edgeSheetCount * 5.4) + (otherLayoutSheetCount * 7.2);

  return {
    strictSheetCount,
    slicingSheetCount,
    edgeSheetCount,
    nonStrictSheetCount,
    totalPanelSawPenalty
  };
}

function computeWasteAreaFromWastes(wastes) {
  if (!Array.isArray(wastes)) return 0;
  return wastes.reduce((sum, w) => sum + (w.w * w.h), 0);
}

function computeScrapAreaFromWastes(wastes) {
  if (!Array.isArray(wastes)) return 0;
  return wastes.reduce((sum, w) => sum + ((w && w.type === 'usable') ? 0 : (w.w * w.h)), 0);
}

function computeUsableAreaFromWastes(wastes) {
  if (!Array.isArray(wastes)) return 0;
  return wastes.reduce((sum, w) => sum + ((w && w.type === 'usable') ? (w.w * w.h) : 0), 0);
}

function computeWasteFragmentationPenalty(wastes) {
  if (!Array.isArray(wastes)) return 0;
  let penalty = 0;
  for (const waste of wastes) {
    const ww = Math.max(0, Number(waste && waste.w) || 0);
    const hh = Math.max(0, Number(waste && waste.h) || 0);
    if (ww <= 0 || hh <= 0) continue;
    const shortSide = Math.min(ww, hh);
    const longSide = Math.max(ww, hh);
    const aspectRatio = longSide / Math.max(1, shortSide);
    penalty += (waste && waste.type === 'usable') ? 0.18 : 0.55;
    if (aspectRatio > 3) penalty += Math.min(1.4, (aspectRatio - 3) * 0.18);
    if (shortSide < 120) penalty += 0.28;
    if ((ww * hh) < 180000) penalty += 0.12;
  }
  return penalty;
}

function computeSheetUnderfillPenalty(fill) {
  const safeFill = Math.max(0, Math.min(1, Number(fill) || 0));
  const mildGap = Math.max(0, 0.72 - safeFill);
  const severeGap = Math.max(0, 0.55 - safeFill);
  return (mildGap * mildGap * 4) + (severeGap * severeGap * 10);
}

function computeUsableRemnantQuality(w, h) {
  const ww = Math.max(0, Number(w) || 0);
  const hh = Math.max(0, Number(h) || 0);
  if (ww <= 0 || hh <= 0) return 0;
  const shortSide = Math.min(ww, hh);
  const longSide = Math.max(ww, hh);
  const aspectRatio = longSide / Math.max(1, shortSide);
  const areaScore = (ww * hh) / 100000;
  let compactnessBonus = 0.05;
  if (aspectRatio <= 2) compactnessBonus = 0.85;
  else if (aspectRatio <= 3.5) compactnessBonus = 0.55;
  else if (aspectRatio <= 6) compactnessBonus = 0.25;
  return areaScore + ((shortSide / 1000) * compactnessBonus);
}

function computeUsableRemnantQualityFromWastes(wastes) {
  if (!Array.isArray(wastes)) return 0;
  return wastes.reduce((sum, w) => sum + ((w && w.type === 'usable') ? computeUsableRemnantQuality(w.w, w.h) : 0), 0);
}

// CUTLIST-STYLE: pojedynczy największy użyteczny odpad — NAJWAŻNIEJSZA cecha
// "Cutlist-look": jeden duży skonsolidowany remnant zamiast wielu małych.
// Zwraca area największego pojedynczego usable remnantu (w mm²).
function computeLargestUsableRemnantArea(wastes) {
  if (!Array.isArray(wastes)) return 0;
  let maxArea = 0;
  for (const w of wastes) {
    if (w && w.type === 'usable') {
      const a = (Number(w.w) || 0) * (Number(w.h) || 0);
      if (a > maxArea) maxArea = a;
    }
  }
  return maxArea;
}

// Krótszy bok największego pojedynczego usable remnantu — wysokie wartości
// oznaczają "kwadratowy" duży blok zamiast wąskiego paska. Cutlist preferuje.
function computeLargestUsableRemnantShortSide(wastes) {
  if (!Array.isArray(wastes)) return 0;
  let maxArea = 0;
  let bestShort = 0;
  for (const w of wastes) {
    if (w && w.type === 'usable') {
      const ww = Number(w.w) || 0;
      const hh = Number(w.h) || 0;
      const a = ww * hh;
      if (a > maxArea) {
        maxArea = a;
        bestShort = Math.min(ww, hh);
      }
    }
  }
  return bestShort;
}

// Wymiary największego pojedynczego usable remnantu (do logowania).
function computeLargestUsableRemnantDims(wastes) {
  if (!Array.isArray(wastes)) return { w: 0, h: 0 };
  let maxArea = 0;
  let dims = { w: 0, h: 0 };
  for (const w of wastes) {
    if (w && w.type === 'usable') {
      const ww = Number(w.w) || 0;
      const hh = Number(w.h) || 0;
      const a = ww * hh;
      if (a > maxArea) {
        maxArea = a;
        dims = { w: ww, h: hh };
      }
    }
  }
  return dims;
}

function sortStrict2StageWastesByCutOrder(wastes, strict2Stage, originX, originY, usableSw, usableSh) {
  if (!Array.isArray(wastes) || wastes.length <= 1) return wastes;
  if (!strict2Stage || !Array.isArray(strict2Stage.strips)) return wastes;

  const firstStage = strict2Stage.firstStage;
  const strips = strict2Stage.strips.slice().sort((a, b) => (a.start - b.start) || (a.size - b.size));

  const isInsideUsable = (w) => {
    const x0 = w.x;
    const y0 = w.y;
    const x1 = w.x + w.w;
    const y1 = w.y + w.h;
    return (x0 + DIM_EPS >= originX) && (y0 + DIM_EPS >= originY) && (x1 <= originX + usableSw + DIM_EPS) && (y1 <= originY + usableSh + DIM_EPS);
  };

  const findStripIndex = (cx, cy) => {
    for (let i = 0; i < strips.length; i++) {
      const s = strips[i];
      if (firstStage === 'horizontal') {
        const y0 = originY + s.start;
        const y1 = originY + s.start + s.size;
        if (cy + DIM_EPS >= y0 && cy <= y1 + DIM_EPS) return i;
      } else {
        const x0 = originX + s.start;
        const x1 = originX + s.start + s.size;
        if (cx + DIM_EPS >= x0 && cx <= x1 + DIM_EPS) return i;
      }
    }
    return strips.length;
  };

  const findSubIndex = (strip, cx, cy) => {
    const subs = Array.isArray(strip && strip.subStrips) ? strip.subStrips.slice().sort((a, b) => (a.start - b.start) || (a.size - b.size)) : [];
    if (subs.length === 0) return 0;
    for (let i = 0; i < subs.length; i++) {
      const sub = subs[i];
      if (firstStage === 'horizontal') {
        const x0 = originX + sub.start;
        const x1 = originX + sub.start + sub.size;
        if (cx + DIM_EPS >= x0 && cx <= x1 + DIM_EPS) return i;
      } else {
        const y0 = originY + sub.start;
        const y1 = originY + sub.start + sub.size;
        if (cy + DIM_EPS >= y0 && cy <= y1 + DIM_EPS) return i;
      }
    }
    return subs.length;
  };

  const keyOf = (w) => {
    const cx = w.x + w.w / 2;
    const cy = w.y + w.h / 2;
    const inUsable = isInsideUsable(w);
    if (!inUsable) {
      return { area: (w.w * w.h), strip: -1, sub: -1, primary: (firstStage === 'horizontal') ? w.y : w.x, cross: (firstStage === 'horizontal') ? w.x : w.y };
    }
    const stripIdx = findStripIndex(cx, cy);
    const strip = strips[Math.min(Math.max(stripIdx, 0), Math.max(0, strips.length - 1))];
    const subIdx = (stripIdx >= 0 && stripIdx < strips.length) ? findSubIndex(strip, cx, cy) : 0;
    return { area: (w.w * w.h), strip: stripIdx, sub: subIdx, primary: (firstStage === 'horizontal') ? w.y : w.x, cross: (firstStage === 'horizontal') ? w.x : w.y };
  };

  const sorted = wastes.slice().sort((a, b) => {
    const ka = keyOf(a);
    const kb = keyOf(b);
    if (ka.strip !== kb.strip) return ka.strip - kb.strip;
    if (ka.sub !== kb.sub) return ka.sub - kb.sub;
    if (ka.primary !== kb.primary) return ka.primary - kb.primary;
    if (ka.cross !== kb.cross) return ka.cross - kb.cross;
    if (ka.area !== kb.area) return ka.area - kb.area;
    if (a.w !== b.w) return a.w - b.w;
    if (a.h !== b.h) return a.h - b.h;
    const ta = String(a.type || '');
    const tb = String(b.type || '');
    if (ta !== tb) return ta < tb ? -1 : 1;
    return 0;
  });
  return sorted;
}

// Wylicza dokładne prostokąty odpadów strict-2stage ściśle pomiędzy cięciami S1, S2 (subStrips) i S3.
// Dzięki temu odpady nigdy nie są scalane przez linie rzazu (np. 4× 83×100 nie zamienia się w 1× 83×409).
function computeStrict2StageWastes(strict2Stage, originX, originY, usableSw, usableSh, sw, sh, kerf, trim = 0) {
  const wastes = [];
  const EPS = typeof DIM_EPS === 'number' ? DIM_EPS : 0.05;
  const k = Math.max(0, Number(kerf) || 0);
  const pushWaste = (x, y, w, h) => {
    const rw = roundDim(clamp0Dim(w));
    const rh = roundDim(clamp0Dim(h));
    if (rw > EPS && rh > EPS) {
      wastes.push({ x: roundDim(x), y: roundDim(y), w: rw, h: rh, type: 'scrap' });
    }
  };

  const firstStage = strict2Stage && strict2Stage.firstStage;
  const strips = (strict2Stage && Array.isArray(strict2Stage.strips) ? strict2Stage.strips : [])
    .slice()
    .sort((a, b) => ((Number(a && a.start) || 0) - (Number(b && b.start) || 0)) || ((Number(a && a.size) || 0) - (Number(b && b.size) || 0)));

  if (firstStage === 'horizontal') {
    const endY = originY + usableSh;
    const endX = originX + usableSw;
    let cursorY = originY;

    for (const strip of strips) {
      const sY0 = originY + (Number(strip.start) || 0);
      const sSize = Math.max(0, Number(strip.size) || 0);
      const sY1 = Math.min(endY, sY0 + sSize);
      const topGap = sY0 - cursorY;
      if (topGap > k + EPS) {
        pushWaste(originX, cursorY, usableSw, topGap - k);
      }

      const subStrips = (Array.isArray(strip.subStrips) ? strip.subStrips : [])
        .slice()
        .sort((a, b) => ((Number(a && a.start) || 0) - (Number(b && b.start) || 0)) || ((Number(a && a.size) || 0) - (Number(b && b.size) || 0)));

      if (subStrips.length > 0) {
        let cursorX = originX;
        for (const sub of subStrips) {
          const subX0 = originX + (Number(sub.start) || 0);
          const subSize = Math.max(0, Number(sub.size) || 0);
          const subX1 = Math.min(endX, subX0 + subSize);
          const leftGap = subX0 - cursorX;
          if (leftGap > k + EPS) {
            pushWaste(cursorX, sY0, leftGap - k, sSize);
          }

          const subRects = (Array.isArray(sub.rects) ? sub.rects : [])
            .slice()
            .sort((a, b) => ((Number(a.y) || 0) - (Number(b.y) || 0)) || ((Number(a.x) || 0) - (Number(b.x) || 0)));

          let rCursorY = sY0;
          for (const r of subRects) {
            const rX0 = Number(r.x) || 0;
            const rY0 = Number(r.y) || 0;
            const rW = Math.max(0, Number(r.w) || 0);
            const rH = Math.max(0, Number(r.h) || 0);
            const rX1 = rX0 + rW;
            const rY1 = rY0 + rH;

            const rTopGap = rY0 - rCursorY;
            if (rTopGap > k + EPS) {
              pushWaste(subX0, rCursorY, subSize, rTopGap - k);
            }
            const rLeftGap = rX0 - subX0;
            if (rLeftGap > k + EPS) {
              pushWaste(subX0, rY0, rLeftGap - k, rH);
            }
            const rRightGap = subX1 - rX1;
            if (rRightGap > k + EPS) {
              pushWaste(rX1 + k, rY0, rRightGap - k, rH);
            }
            rCursorY = Math.min(sY1, rY1 + (rY1 < sY1 - EPS ? k : 0));
          }
          if (sY1 - rCursorY > EPS) {
            pushWaste(subX0, rCursorY, subSize, sY1 - rCursorY);
          }

          cursorX = Math.min(endX, subX1 + (subX1 < endX - EPS ? k : 0));
        }
        if (endX - cursorX > EPS) {
          pushWaste(cursorX, sY0, endX - cursorX, sSize);
        }
      } else {
        let freeRects = [{ x: originX, y: sY0, w: usableSw, h: sSize }];
        for (const r of (strip.rects || [])) {
          const needsKerfLeft = (r.x > originX + 0.1);
          const needsKerfTop = (r.y > sY0 + 0.1);
          const needsKerfRight = (r.x + r.w < endX - 0.1);
          const needsKerfBottom = (r.y + r.h < sY1 - 0.1);
          const occX = Math.max(originX, r.x - (needsKerfLeft ? Math.min(k, r.x - originX) : 0));
          const occY = Math.max(sY0, r.y - (needsKerfTop ? Math.min(k, r.y - sY0) : 0));
          const occRight = Math.min(endX, r.x + r.w + (needsKerfRight ? k : 0));
          const occBottom = Math.min(sY1, r.y + r.h + (needsKerfBottom ? k : 0));
          const occ = { x: occX, y: occY, w: clamp0Dim(occRight - occX), h: clamp0Dim(occBottom - occY) };
          const next = [];
          for (const fr of freeRects) next.push(...subtractRectFromFree(fr, occ, k));
          freeRects = next;
        }
        for (const fr of freeRects) pushWaste(fr.x, fr.y, fr.w, fr.h);
      }

      cursorY = Math.min(endY, sY1 + (sY1 < endY - EPS ? k : 0));
    }

    if (endY - cursorY > EPS) {
      pushWaste(originX, cursorY, usableSw, endY - cursorY);
    }
  } else if (firstStage === 'vertical') {
    const endX = originX + usableSw;
    const endY = originY + usableSh;
    let cursorX = originX;

    for (const strip of strips) {
      const sX0 = originX + (Number(strip.start) || 0);
      const sSize = Math.max(0, Number(strip.size) || 0);
      const sX1 = Math.min(endX, sX0 + sSize);
      const leftGap = sX0 - cursorX;
      if (leftGap > k + EPS) {
        pushWaste(cursorX, originY, leftGap - k, usableSh);
      }

      const subStrips = (Array.isArray(strip.subStrips) ? strip.subStrips : [])
        .slice()
        .sort((a, b) => ((Number(a && a.start) || 0) - (Number(b && b.start) || 0)) || ((Number(a && a.size) || 0) - (Number(b && b.size) || 0)));

      if (subStrips.length > 0) {
        let cursorY = originY;
        for (const sub of subStrips) {
          const subY0 = originY + (Number(sub.start) || 0);
          const subSize = Math.max(0, Number(sub.size) || 0);
          const subY1 = Math.min(endY, subY0 + subSize);
          const topGap = subY0 - cursorY;
          if (topGap > k + EPS) {
            pushWaste(sX0, cursorY, sSize, topGap - k);
          }

          const subRects = (Array.isArray(sub.rects) ? sub.rects : [])
            .slice()
            .sort((a, b) => ((Number(a.x) || 0) - (Number(b.x) || 0)) || ((Number(a.y) || 0) - (Number(b.y) || 0)));

          let rCursorX = sX0;
          for (const r of subRects) {
            const rX0 = Number(r.x) || 0;
            const rY0 = Number(r.y) || 0;
            const rW = Math.max(0, Number(r.w) || 0);
            const rH = Math.max(0, Number(r.h) || 0);
            const rX1 = rX0 + rW;
            const rY1 = rY0 + rH;

            const rLeftGap = rX0 - rCursorX;
            if (rLeftGap > k + EPS) {
              pushWaste(rCursorX, subY0, rLeftGap - k, subSize);
            }
            const rTopGap = rY0 - subY0;
            if (rTopGap > k + EPS) {
              pushWaste(rX0, subY0, rW, rTopGap - k);
            }
            const rBottomGap = subY1 - rY1;
            if (rBottomGap > k + EPS) {
              pushWaste(rX0, rY1 + k, rW, rBottomGap - k);
            }
            rCursorX = Math.min(sX1, rX1 + (rX1 < sX1 - EPS ? k : 0));
          }
          if (sX1 - rCursorX > EPS) {
            pushWaste(rCursorX, subY0, sX1 - rCursorX, subSize);
          }

          cursorY = Math.min(endY, subY1 + (subY1 < endY - EPS ? k : 0));
        }
        if (endY - cursorY > EPS) {
          pushWaste(sX0, cursorY, sSize, endY - cursorY);
        }
      } else {
        let freeRects = [{ x: sX0, y: originY, w: sSize, h: usableSh }];
        for (const r of (strip.rects || [])) {
          const needsKerfLeft = (r.x > sX0 + 0.1);
          const needsKerfTop = (r.y > originY + 0.1);
          const needsKerfRight = (r.x + r.w < sX1 - 0.1);
          const needsKerfBottom = (r.y + r.h < endY - 0.1);
          const occX = Math.max(sX0, r.x - (needsKerfLeft ? Math.min(k, r.x - sX0) : 0));
          const occY = Math.max(originY, r.y - (needsKerfTop ? Math.min(k, r.y - originY) : 0));
          const occRight = Math.min(sX1, r.x + r.w + (needsKerfRight ? k : 0));
          const occBottom = Math.min(endY, r.y + r.h + (needsKerfBottom ? k : 0));
          const occ = { x: occX, y: occY, w: clamp0Dim(occRight - occX), h: clamp0Dim(occBottom - occY) };
          const next = [];
          for (const fr of freeRects) next.push(...subtractRectFromFree(fr, occ, k));
          freeRects = next;
        }
        for (const fr of freeRects) pushWaste(fr.x, fr.y, fr.w, fr.h);
      }

      cursorX = Math.min(endX, sX1 + (sX1 < endX - EPS ? k : 0));
    }

    if (endX - cursorX > EPS) {
      pushWaste(cursorX, originY, endX - cursorX, usableSh);
    }
  }

  if (trim > EPS) {
    pushWaste(0, 0, sw, originY);
    pushWaste(0, sh - originY, sw, originY);
    pushWaste(0, originY, originX, sh - 2 * originY);
    pushWaste(sw - originX, originY, originX, sh - 2 * originY);
  }

  return wastes;
}

function normalizeSolverFamily(family) {
  const normalized = String(family == null ? '' : family).trim().toLowerCase();
  if (!normalized) return '';
  if (normalized === 'cutlist-freerect') return 'cutlist';
  if (normalized === 'strict-2stage') return 'strict2stage';
  if (normalized === 'max-rects') return 'maxrects';
  return (normalized === 'cutlist' || normalized === 'maxrects' || normalized === 'strict2stage' || normalized === 'custom') ? normalized : '';
}

function inferSolverFamily(source) {
  if (!source) return '';

  const explicit = normalizeSolverFamily(source.solverFamily || source.strategyFamily || source.family);
  if (explicit) return explicit;

  const strictVariantName = String(source.strictVariantName || '').trim().toLowerCase();
  if (strictVariantName === 'cutlist-freerect') return 'cutlist';
  if (strictVariantName) return 'strict2stage';

  const cutPlanMode = String((source.cutPlan && source.cutPlan.mode) || '').trim().toLowerCase();
  if (cutPlanMode === 'strict-2stage') return 'strict2stage';

  const strategy = String(source.strategy || '').trim().toLowerCase();
  const searchKey = String(source.searchKey || '').trim().toLowerCase();
  if (strategy.indexOf('cutlist') >= 0 || searchKey.indexOf('cutlist-freerect') >= 0) return 'cutlist';
  if (strategy.indexOf('maxrects') >= 0 || searchKey.indexOf('maxrects') >= 0) return 'maxrects';
  if (strategy.indexOf('strict2stage') >= 0 || strategy.indexOf('strict-2stage') >= 0 || searchKey.indexOf('strict2stage') >= 0 || source.strict2Stage) return 'strict2stage';
  if (strategy.indexOf('hybrid') >= 0 || strategy.indexOf('guillotine') >= 0 || strategy.indexOf('level') >= 0 || strategy.indexOf('expert-vertical-first') >= 0 || searchKey.indexOf('hybrid') >= 0 || searchKey.indexOf('guillotine') >= 0 || searchKey.indexOf('level') >= 0 || searchKey.indexOf('expert-vertical-first') >= 0) return 'custom';

  if (Array.isArray(source.sheets) && source.sheets.length > 0) {
    let bestFamily = '';
    let bestPriority = Infinity;
    for (const sheet of source.sheets) {
      const family = inferSolverFamily(sheet);
      const priority = family === 'cutlist' ? 0 : family === 'maxrects' ? 1 : family === 'strict2stage' ? 2 : family === 'custom' ? 3 : Infinity;
      if (priority < bestPriority) {
        bestPriority = priority;
        bestFamily = family;
      }
    }
    if (bestFamily) return bestFamily;
  }

  return '';
}

function getSolverFamilyPriority(source) {
  const family = inferSolverFamily(source);
  if (family === 'cutlist') return 0;
  if (family === 'maxrects') return 1;
  if (family === 'strict2stage') return 2;
  if (family === 'custom') return 3;
  return 4;
}

function isCarpenterFirstOptimizationTarget(targetName = null) {
  const normalizedTarget = normalizeOptimizationTarget(targetName == null ? getOptimizationTarget() : targetName);
  return normalizedTarget === 'production';
}

function computeCarpenterPreferenceSnapshot(result) {
  const workshop = computeWorkshopQualityGuardSnapshot(result);
  return {
    workshopNegative: workshop.negative || 0,
    workshopPositive: workshop.positive || 0,
    panelSawPenalty: (typeof (result && result.totalPanelSawPenalty) === 'number') ? result.totalPanelSawPenalty : (((result && Array.isArray(result.sheets) && result.sheets.length > 0) ? Infinity : 0)),
    nonStrictSheetCount: (typeof (result && result.nonStrictSheetCount) === 'number') ? result.nonStrictSheetCount : (((result && Array.isArray(result.sheets) && result.sheets.length > 0) ? Infinity : 0)),
    strictSheetCount: (typeof (result && result.strictSheetCount) === 'number') ? result.strictSheetCount : 0,
    setups: (typeof (result && result.totalSetups) === 'number') ? result.totalSetups : 0,
    directionChanges: (typeof (result && result.totalDirectionChanges) === 'number') ? result.totalDirectionChanges : 0,
    cutSteps: (typeof (result && result.totalCutSteps) === 'number') ? result.totalCutSteps : 0,
    cutLengthMm: (typeof (result && result.totalCutLengthMm) === 'number') ? result.totalCutLengthMm : 0,
    stripMixPenalty: (typeof (result && result.totalStripMixPenalty) === 'number') ? result.totalStripMixPenalty : 0,
    stripPurityScore: (typeof (result && result.totalStripPurityScore) === 'number') ? result.totalStripPurityScore : 0,
    orientationMixPenalty: (typeof (result && result.totalOrientationMixPenalty) === 'number') ? result.totalOrientationMixPenalty : 0,
    concentrationScore: (typeof (result && result.concentrationScore) === 'number') ? result.concentrationScore : 0,
    seriesScore: (typeof (result && result.totalSeriesScore) === 'number') ? result.totalSeriesScore : 0,
    remnantScore: (typeof (result && result.totalUsableRemnantScore) === 'number') ? result.totalUsableRemnantScore : 0,
    wasteArea: (typeof (result && result.totalWasteArea) === 'number') ? result.totalWasteArea : 0,
    scrapArea: (typeof (result && result.totalScrapArea) === 'number') ? result.totalScrapArea : ((result && result.totalWasteArea) || 0)
  };
}

function compareCarpenterPreference(reference, candidate) {
  if (!reference && !candidate) return 0;
  if (!reference) return 1;
  if (!candidate) return -1;
  const ref = computeCarpenterPreferenceSnapshot(reference);
  const cand = computeCarpenterPreferenceSnapshot(candidate);
  const comparisons = [
    [cand.panelSawPenalty - ref.panelSawPenalty, 0.01],
    [cand.nonStrictSheetCount - ref.nonStrictSheetCount, 0.5],
    [ref.strictSheetCount - cand.strictSheetCount, 0.5],
    [cand.workshopNegative - ref.workshopNegative, 0.01],
    [ref.workshopPositive - cand.workshopPositive, 0.01],
    [cand.stripMixPenalty - ref.stripMixPenalty, 0.01],
    [ref.stripPurityScore - cand.stripPurityScore, 0.01],
    [cand.orientationMixPenalty - ref.orientationMixPenalty, 0.01],
    [cand.setups - ref.setups, 0.5],
    [cand.directionChanges - ref.directionChanges, 0.5],
    [cand.cutSteps - ref.cutSteps, 0.5],
    [cand.cutLengthMm - ref.cutLengthMm, 1.0],
    [ref.concentrationScore - cand.concentrationScore, 0.01],
    [ref.seriesScore - cand.seriesScore, 0.01],
    [ref.remnantScore - cand.remnantScore, 0.01],
    [cand.wasteArea - ref.wasteArea, 100.0],
    [cand.scrapArea - ref.scrapArea, 100.0]
  ];
  for (const [diff, threshold] of comparisons) {
    if (Math.abs(diff) > threshold) return diff < 0 ? 1 : -1;
  }
  return 0;
}

function compareStrict2StageResults(a, b) {
  if (!a) return b;
  if (!b) return a;

  const skippedA = a.skipped || 0;
  const skippedB = b.skipped || 0;
  if (skippedB !== skippedA) return (skippedB < skippedA) ? b : a;

  // Panel-saw friendly preference:
  // 1) fewer skipped (dopuszczalność zawsze nadrzędna)
  // 2) dla trybów stolarskich przy równej liczbie płyt: compareCarpenterPreference
  // 3) mniej płyt
  // 4) kryteria specyficzne dla celu (sheets / waste / remnants / production)
  const target = getOptimizationTarget();
  const wasteA = (typeof a.totalWasteArea === 'number') ? a.totalWasteArea : 0;
  const wasteB = (typeof b.totalWasteArea === 'number') ? b.totalWasteArea : 0;

  const sheetsA = (a.sheets || []).length;
  const sheetsB = (b.sheets || []).length;
  const carpenterFirst = isCarpenterFirstOptimizationTarget(target);
  if (carpenterFirst && sheetsA === sheetsB) {
    const carpenterPreference = compareCarpenterPreference(a, b);
    if (carpenterPreference > 0) return b;
    if (carpenterPreference < 0) return a;
  }
  if (sheetsB !== sheetsA) return (sheetsB < sheetsA) ? b : a;

  if (target !== 'production') {
    const familyPriorityA = getSolverFamilyPriority(a);
    const familyPriorityB = getSolverFamilyPriority(b);
    // Priorytet rodziny solvera rozstrzyga tylko remisy w łącznym odpadzie (tolerancja 1 cm² = 100 mm²).
    if (familyPriorityB !== familyPriorityA && Math.abs(wasteB - wasteA) <= 100) {
      return (familyPriorityB < familyPriorityA) ? b : a;
    }
  }

  const scrapA = (typeof a.totalScrapArea === 'number') ? a.totalScrapArea : (a.totalWasteArea || 0);
  const scrapB = (typeof b.totalScrapArea === 'number') ? b.totalScrapArea : (b.totalWasteArea || 0);
  const remnantA = (typeof a.totalUsableRemnantScore === 'number') ? a.totalUsableRemnantScore : 0;
  const remnantB = (typeof b.totalUsableRemnantScore === 'number') ? b.totalUsableRemnantScore : 0;
  const underfillA = (typeof a.totalUnderfilledSheetPenalty === 'number') ? a.totalUnderfilledSheetPenalty : Infinity;
  const underfillB = (typeof b.totalUnderfilledSheetPenalty === 'number') ? b.totalUnderfilledSheetPenalty : Infinity;
  const tailFillA = (typeof a.tailFillPenalty === 'number') ? a.tailFillPenalty : Infinity;
  const tailFillB = (typeof b.tailFillPenalty === 'number') ? b.tailFillPenalty : Infinity;
  const fragmentationA = (typeof a.totalWasteFragmentationPenalty === 'number') ? a.totalWasteFragmentationPenalty : Infinity;
  const fragmentationB = (typeof b.totalWasteFragmentationPenalty === 'number') ? b.totalWasteFragmentationPenalty : Infinity;
  const spreadA = (typeof a.fillSpreadPenalty === 'number') ? a.fillSpreadPenalty : Infinity;
  const spreadB = (typeof b.fillSpreadPenalty === 'number') ? b.fillSpreadPenalty : Infinity;
  const panelSawA = (typeof a.totalPanelSawPenalty === 'number') ? a.totalPanelSawPenalty : (((a.sheets || []).length > 0) ? Infinity : 0);
  const panelSawB = (typeof b.totalPanelSawPenalty === 'number') ? b.totalPanelSawPenalty : (((b.sheets || []).length > 0) ? Infinity : 0);
  const strictCountA = (typeof a.strictSheetCount === 'number') ? a.strictSheetCount : 0;
  const strictCountB = (typeof b.strictSheetCount === 'number') ? b.strictSheetCount : 0;
  const nonStrictA = (typeof a.nonStrictSheetCount === 'number') ? a.nonStrictSheetCount : (((a.sheets || []).length > 0) ? Infinity : 0);
  const nonStrictB = (typeof b.nonStrictSheetCount === 'number') ? b.nonStrictSheetCount : (((b.sheets || []).length > 0) ? Infinity : 0);
  const orientationMixA = (typeof a.totalOrientationMixPenalty === 'number') ? a.totalOrientationMixPenalty : 0;
  const orientationMixB = (typeof b.totalOrientationMixPenalty === 'number') ? b.totalOrientationMixPenalty : 0;
  const stripMixA = (typeof a.totalStripMixPenalty === 'number') ? a.totalStripMixPenalty : 0;
  const stripMixB = (typeof b.totalStripMixPenalty === 'number') ? b.totalStripMixPenalty : 0;
  const stripPurityA = (typeof a.totalStripPurityScore === 'number') ? a.totalStripPurityScore : 0;
  const stripPurityB = (typeof b.totalStripPurityScore === 'number') ? b.totalStripPurityScore : 0;
  const largeIsolationA = (typeof a.largeRectIsolationPenalty === 'number') ? a.largeRectIsolationPenalty : 0;
  const largeIsolationB = (typeof b.largeRectIsolationPenalty === 'number') ? b.largeRectIsolationPenalty : 0;
  const largeBandShareA = (typeof a.largeRectBandSharingScore === 'number') ? a.largeRectBandSharingScore : 0;
  const largeBandShareB = (typeof b.largeRectBandSharingScore === 'number') ? b.largeRectBandSharingScore : 0;
  const familySplitA = (typeof a.familyBandSplitPenalty === 'number') ? a.familyBandSplitPenalty : 0;
  const familySplitB = (typeof b.familyBandSplitPenalty === 'number') ? b.familyBandSplitPenalty : 0;
  const familyCohesionA = (typeof a.familyBandCohesionScore === 'number') ? a.familyBandCohesionScore : 0;
  const familyCohesionB = (typeof b.familyBandCohesionScore === 'number') ? b.familyBandCohesionScore : 0;
  const sharedBandFragmentA = (typeof a.sharedBandFragmentPenalty === 'number') ? a.sharedBandFragmentPenalty : 0;
  const sharedBandFragmentB = (typeof b.sharedBandFragmentPenalty === 'number') ? b.sharedBandFragmentPenalty : 0;
  const sharedBandMergeA = (typeof a.sharedBandMergeScore === 'number') ? a.sharedBandMergeScore : 0;
  const sharedBandMergeB = (typeof b.sharedBandMergeScore === 'number') ? b.sharedBandMergeScore : 0;
  const adjacentCutLineFragmentA = (typeof a.adjacentCutLineFragmentPenalty === 'number') ? a.adjacentCutLineFragmentPenalty : 0;
  const adjacentCutLineFragmentB = (typeof b.adjacentCutLineFragmentPenalty === 'number') ? b.adjacentCutLineFragmentPenalty : 0;
  const adjacentCutLineMergeA = (typeof a.adjacentCutLineMergeScore === 'number') ? a.adjacentCutLineMergeScore : 0;
  const adjacentCutLineMergeB = (typeof b.adjacentCutLineMergeScore === 'number') ? b.adjacentCutLineMergeScore : 0;
  const smallIntrusionA = (typeof a.smallPartIntrusionPenalty === 'number') ? a.smallPartIntrusionPenalty : 0;
  const smallIntrusionB = (typeof b.smallPartIntrusionPenalty === 'number') ? b.smallPartIntrusionPenalty : 0;
  const smallEdgeBandA = (typeof a.smallPartEdgeBandScore === 'number') ? a.smallPartEdgeBandScore : 0;
  const smallEdgeBandB = (typeof b.smallPartEdgeBandScore === 'number') ? b.smallPartEdgeBandScore : 0;
  const smallScatterA = (typeof a.smallPartScatterPenalty === 'number') ? a.smallPartScatterPenalty : 0;
  const smallScatterB = (typeof b.smallPartScatterPenalty === 'number') ? b.smallPartScatterPenalty : 0;
  const largestSingleRemnantAreaA = (typeof a.largestUsableRemnantArea === 'number') ? a.largestUsableRemnantArea : 0;
  const largestSingleRemnantAreaB = (typeof b.largestUsableRemnantArea === 'number') ? b.largestUsableRemnantArea : 0;
  const largestSingleRemnantShortA = (typeof a.largestUsableRemnantShortSide === 'number') ? a.largestUsableRemnantShortSide : 0;
  const largestSingleRemnantShortB = (typeof b.largestUsableRemnantShortSide === 'number') ? b.largestUsableRemnantShortSide : 0;

  const tailA = (typeof a.tailUsedArea === 'number') ? a.tailUsedArea : Infinity;
  const tailB = (typeof b.tailUsedArea === 'number') ? b.tailUsedArea : Infinity;

  const weakestA = (typeof a.weakestSheetUsedArea === 'number') ? a.weakestSheetUsedArea : Infinity;
  const weakestB = (typeof b.weakestSheetUsedArea === 'number') ? b.weakestSheetUsedArea : Infinity;

  const firstSheetUsedA = (typeof a.firstSheetUsedArea === 'number') ? a.firstSheetUsedArea : -Infinity;
  const firstSheetUsedB = (typeof b.firstSheetUsedArea === 'number') ? b.firstSheetUsedArea : -Infinity;
  const firstSheetCountA = (typeof a.firstSheetRectCount === 'number') ? a.firstSheetRectCount : -Infinity;
  const firstSheetCountB = (typeof b.firstSheetRectCount === 'number') ? b.firstSheetRectCount : -Infinity;
  const firstSheetFillA = (typeof a.firstSheetFill === 'number') ? a.firstSheetFill : -Infinity;
  const firstSheetFillB = (typeof b.firstSheetFill === 'number') ? b.firstSheetFill : -Infinity;
  const closedSheetsA = (typeof a.closedSheetCount === 'number') ? a.closedSheetCount : -Infinity;
  const closedSheetsB = (typeof b.closedSheetCount === 'number') ? b.closedSheetCount : -Infinity;

  const concentrationA = (typeof a.concentrationScore === 'number') ? a.concentrationScore : -Infinity;
  const concentrationB = (typeof b.concentrationScore === 'number') ? b.concentrationScore : -Infinity;

  const varietyA = (typeof a.totalVarietyPenalty === 'number') ? a.totalVarietyPenalty : Infinity;
  const varietyB = (typeof b.totalVarietyPenalty === 'number') ? b.totalVarietyPenalty : Infinity;

  const seriesA = (typeof a.totalSeriesScore === 'number') ? a.totalSeriesScore : 0;
  const seriesB = (typeof b.totalSeriesScore === 'number') ? b.totalSeriesScore : 0;

  const stepsA = a.totalCutSteps || 0;
  const stepsB = b.totalCutSteps || 0;

  const setupsA = a.totalSetups || 0;
  const setupsB = b.totalSetups || 0;

  const directionA = a.totalDirectionChanges || 0;
  const directionB = b.totalDirectionChanges || 0;

  const lenA = a.totalCutLengthMm || 0;
  const lenB = b.totalCutLengthMm || 0;

  const EPS_COUNT = 0.5;
  const EPS_AREA = 100.0; // 1 cm²
  const EPS_LEN = 1.0;    // 1 mm
  const EPS_SCORE = 0.01;

  const preferLower = (valueA, valueB, eps = 0) => {
    if (valueA === valueB) return null;
    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) return (valueB < valueA) ? b : a;
    if (Math.abs(valueB - valueA) <= eps) return null;
    return (valueB < valueA) ? b : a;
  };
  const preferHigher = (valueA, valueB, eps = 0) => {
    if (valueA === valueB) return null;
    if (!Number.isFinite(valueA) || !Number.isFinite(valueB)) return (valueB > valueA) ? b : a;
    if (Math.abs(valueB - valueA) <= eps) return null;
    return (valueB > valueA) ? b : a;
  };

  if (target === 'sheets') {
    const targetWinner = preferLower(sheetsA, sheetsB, EPS_COUNT)
      || preferHigher(firstSheetUsedA, firstSheetUsedB, EPS_AREA)
      || preferHigher(firstSheetCountA, firstSheetCountB, EPS_COUNT)
      || preferHigher(firstSheetFillA, firstSheetFillB, EPS_SCORE)
      || preferHigher(closedSheetsA, closedSheetsB, EPS_COUNT)
      || preferLower(scrapA, scrapB, EPS_AREA)
      || preferLower(wasteA, wasteB, EPS_AREA)
      || preferHigher(largestSingleRemnantAreaA, largestSingleRemnantAreaB, EPS_AREA)
      || preferHigher(remnantA, remnantB, EPS_SCORE)
      || preferLower(fragmentationA, fragmentationB, EPS_SCORE)
      || preferLower(spreadA, spreadB, EPS_SCORE)
      || preferLower(underfillA, underfillB, EPS_SCORE)
      || preferLower(tailFillA, tailFillB, EPS_SCORE)
      || preferLower(setupsA, setupsB, EPS_COUNT)
      || preferLower(directionA, directionB, EPS_COUNT)
      || preferLower(stepsA, stepsB, EPS_COUNT)
      || preferLower(lenA, lenB, EPS_LEN)
      || preferLower(panelSawA, panelSawB, EPS_SCORE)
      || preferHigher(strictCountA, strictCountB, EPS_COUNT)
      || preferLower(nonStrictA, nonStrictB, EPS_COUNT)
      || preferHigher(concentrationA, concentrationB, EPS_SCORE);
    if (targetWinner) return targetWinner;
  }

  if (target === 'production') {
    const targetWinner = preferLower(sheetsA, sheetsB, EPS_COUNT)
      || preferLower(panelSawA, panelSawB, EPS_SCORE)
      || preferHigher(strictCountA, strictCountB, EPS_COUNT)
      || preferLower(nonStrictA, nonStrictB, EPS_COUNT)
      || preferLower(stripMixA, stripMixB, EPS_SCORE)
      || preferLower(familySplitA, familySplitB, EPS_SCORE)
      || preferHigher(familyCohesionA, familyCohesionB, EPS_SCORE)
      || preferLower(sharedBandFragmentA, sharedBandFragmentB, EPS_SCORE)
      || preferHigher(sharedBandMergeA, sharedBandMergeB, EPS_SCORE)
      || preferLower(adjacentCutLineFragmentA, adjacentCutLineFragmentB, EPS_SCORE)
      || preferHigher(adjacentCutLineMergeA, adjacentCutLineMergeB, EPS_SCORE)
      || preferLower(largeIsolationA, largeIsolationB, EPS_SCORE)
      || preferHigher(largeBandShareA, largeBandShareB, EPS_SCORE)
      || preferLower(orientationMixA, orientationMixB, EPS_SCORE)
      || preferHigher(stripPurityA, stripPurityB, EPS_SCORE)
      || preferLower(smallIntrusionA, smallIntrusionB, EPS_SCORE)
      || preferLower(smallScatterA, smallScatterB, EPS_SCORE)
      || preferHigher(smallEdgeBandA, smallEdgeBandB, EPS_SCORE)
      || preferLower(varietyA, varietyB, EPS_SCORE)
      || preferHigher(seriesA, seriesB, EPS_SCORE)
      || preferLower(setupsA, setupsB, EPS_COUNT)
      || preferLower(directionA, directionB, EPS_COUNT)
      || preferLower(stepsA, stepsB, EPS_COUNT)
      || preferLower(lenA, lenB, EPS_LEN)
      || preferLower(scrapA, scrapB, EPS_AREA)
      || preferLower(wasteA, wasteB, EPS_AREA)
      || preferLower(spreadA, spreadB, EPS_SCORE)
      || preferLower(fragmentationA, fragmentationB, EPS_SCORE)
      || preferLower(underfillA, underfillB, EPS_SCORE)
      || preferLower(tailFillA, tailFillB, EPS_SCORE)
      || preferHigher(largestSingleRemnantShortA, largestSingleRemnantShortB, EPS_LEN)
      || preferHigher(largestSingleRemnantAreaA, largestSingleRemnantAreaB, EPS_AREA)
      || preferHigher(closedSheetsA, closedSheetsB, EPS_COUNT)
      || preferHigher(firstSheetFillA, firstSheetFillB, EPS_SCORE)
      || preferHigher(firstSheetCountA, firstSheetCountB, EPS_COUNT)
      || preferHigher(firstSheetUsedA, firstSheetUsedB, EPS_AREA)
      || preferLower(tailA, tailB, EPS_AREA)
      || preferLower(weakestA, weakestB, EPS_AREA)
      || preferHigher(concentrationA, concentrationB, EPS_SCORE)
      || preferHigher(remnantA, remnantB, EPS_SCORE);
    if (targetWinner) return targetWinner;
  }

  if (target === 'waste') {
    const targetWinner = preferLower(sheetsA, sheetsB, EPS_COUNT)
      || preferLower(scrapA, scrapB, EPS_AREA)
      || preferLower(wasteA, wasteB, EPS_AREA)
      || preferHigher(largestSingleRemnantAreaA, largestSingleRemnantAreaB, EPS_AREA)
      || preferHigher(remnantA, remnantB, EPS_SCORE)
      || preferLower(fragmentationA, fragmentationB, EPS_SCORE)
      || preferLower(spreadA, spreadB, EPS_SCORE)
      || preferHigher(firstSheetUsedA, firstSheetUsedB, EPS_AREA)
      || preferHigher(firstSheetCountA, firstSheetCountB, EPS_COUNT)
      || preferHigher(firstSheetFillA, firstSheetFillB, EPS_SCORE)
      || preferHigher(closedSheetsA, closedSheetsB, EPS_COUNT)
      || preferLower(underfillA, underfillB, EPS_SCORE)
      || preferLower(tailFillA, tailFillB, EPS_SCORE)
      || preferLower(tailA, tailB, EPS_AREA)
      || preferLower(weakestA, weakestB, EPS_AREA)
      || preferHigher(concentrationA, concentrationB, EPS_SCORE)
      || preferLower(setupsA, setupsB, EPS_COUNT)
      || preferLower(directionA, directionB, EPS_COUNT)
      || preferLower(stepsA, stepsB, EPS_COUNT)
      || preferLower(lenA, lenB, EPS_LEN)
      || preferLower(panelSawA, panelSawB, EPS_SCORE)
      || preferLower(varietyA, varietyB, EPS_SCORE)
      || preferHigher(seriesA, seriesB, EPS_SCORE);
    if (targetWinner) return targetWinner;
  }

  if (target === 'remnants') {
    const targetWinner = preferLower(sheetsA, sheetsB, EPS_COUNT)
      || preferHigher(largestSingleRemnantAreaA, largestSingleRemnantAreaB, EPS_AREA)
      || preferHigher(largestSingleRemnantShortA, largestSingleRemnantShortB, EPS_LEN)
      || preferLower(fragmentationA, fragmentationB, EPS_SCORE)
      || preferLower(spreadA, spreadB, EPS_SCORE)
      || preferHigher(remnantA, remnantB, EPS_SCORE)
      || preferLower(scrapA, scrapB, EPS_AREA)
      || preferLower(wasteA, wasteB, EPS_AREA)
      || preferLower(stripMixA, stripMixB, EPS_SCORE)
      || preferLower(orientationMixA, orientationMixB, EPS_SCORE)
      || preferHigher(stripPurityA, stripPurityB, EPS_SCORE)
      || preferLower(familySplitA, familySplitB, EPS_SCORE)
      || preferHigher(familyCohesionA, familyCohesionB, EPS_SCORE)
      || preferLower(underfillA, underfillB, EPS_SCORE)
      || preferLower(tailFillA, tailFillB, EPS_SCORE)
      || preferLower(tailA, tailB, EPS_AREA)
      || preferLower(weakestA, weakestB, EPS_AREA)
      || preferHigher(concentrationA, concentrationB, EPS_SCORE)
      || preferLower(setupsA, setupsB, EPS_COUNT)
      || preferLower(directionA, directionB, EPS_COUNT)
      || preferLower(stepsA, stepsB, EPS_COUNT)
      || preferLower(lenA, lenB, EPS_LEN)
      || preferLower(panelSawA, panelSawB, EPS_SCORE)
      || preferLower(varietyA, varietyB, EPS_SCORE)
      || preferHigher(seriesA, seriesB, EPS_SCORE);
    if (targetWinner) return targetWinner;
  }

  const fallbackWinner = preferLower(sheetsA, sheetsB, EPS_COUNT)
    || preferLower(panelSawA, panelSawB, EPS_SCORE)
    || preferHigher(strictCountA, strictCountB, EPS_COUNT)
    || preferLower(nonStrictA, nonStrictB, EPS_COUNT)
    || preferLower(stripMixA, stripMixB, EPS_SCORE)
    || preferLower(familySplitA, familySplitB, EPS_SCORE)
    || preferHigher(familyCohesionA, familyCohesionB, EPS_SCORE)
    || preferLower(sharedBandFragmentA, sharedBandFragmentB, EPS_SCORE)
    || preferHigher(sharedBandMergeA, sharedBandMergeB, EPS_SCORE)
    || preferLower(adjacentCutLineFragmentA, adjacentCutLineFragmentB, EPS_SCORE)
    || preferHigher(adjacentCutLineMergeA, adjacentCutLineMergeB, EPS_SCORE)
    || preferLower(largeIsolationA, largeIsolationB, EPS_SCORE)
    || preferHigher(largeBandShareA, largeBandShareB, EPS_SCORE)
    || preferLower(orientationMixA, orientationMixB, EPS_SCORE)
    || preferHigher(stripPurityA, stripPurityB, EPS_SCORE)
    || preferLower(varietyA, varietyB, EPS_SCORE)
    || preferHigher(seriesA, seriesB, EPS_SCORE)
    || preferLower(wasteA, wasteB, EPS_AREA)
    || preferHigher(firstSheetUsedA, firstSheetUsedB, EPS_AREA)
    || preferHigher(firstSheetCountA, firstSheetCountB, EPS_COUNT)
    || preferHigher(firstSheetFillA, firstSheetFillB, EPS_SCORE)
    || preferHigher(closedSheetsA, closedSheetsB, EPS_COUNT)
    || preferLower(underfillA, underfillB, EPS_SCORE)
    || preferLower(tailFillA, tailFillB, EPS_SCORE)
    || preferLower(scrapA, scrapB, EPS_AREA)
    || preferLower(fragmentationA, fragmentationB, EPS_SCORE)
    || preferLower(spreadA, spreadB, EPS_SCORE)
    || preferLower(tailA, tailB, EPS_AREA)
    || preferLower(weakestA, weakestB, EPS_AREA)
    || preferHigher(concentrationA, concentrationB, EPS_SCORE)
    || preferHigher(remnantA, remnantB, EPS_SCORE)
    || preferLower(stepsA, stepsB, EPS_COUNT)
    || preferLower(setupsA, setupsB, EPS_COUNT)
    || preferLower(directionA, directionB, EPS_COUNT)
    || preferLower(lenA, lenB, EPS_LEN);
  if (fallbackWinner) return fallbackWinner;

  const compositeA = computeOptimizationCompositeScore(a);
  const compositeB = computeOptimizationCompositeScore(b);
  if (Math.abs(compositeB - compositeA) > 1e-6) return (compositeB > compositeA) ? b : a;

  // Tie-breaker: higher utilization
  const utilA = parseFloat(a.utilization) || 0;
  const utilB = parseFloat(b.utilization) || 0;
  if (Math.abs(utilB - utilA) > 0.01) return (utilB > utilA) ? b : a;

  return a;
}

function computeWorkshopQualityGuardSnapshot(result) {
  const familySplit = (typeof (result && result.familyBandSplitPenalty) === 'number') ? result.familyBandSplitPenalty : 0;
  const familyCohesion = (typeof (result && result.familyBandCohesionScore) === 'number') ? result.familyBandCohesionScore : 0;
  const sharedBandFragment = (typeof (result && result.sharedBandFragmentPenalty) === 'number') ? result.sharedBandFragmentPenalty : 0;
  const sharedBandMerge = (typeof (result && result.sharedBandMergeScore) === 'number') ? result.sharedBandMergeScore : 0;
  const adjacentFragment = (typeof (result && result.adjacentCutLineFragmentPenalty) === 'number') ? result.adjacentCutLineFragmentPenalty : 0;
  const adjacentMerge = (typeof (result && result.adjacentCutLineMergeScore) === 'number') ? result.adjacentCutLineMergeScore : 0;
  const largeIsolation = (typeof (result && result.largeRectIsolationPenalty) === 'number') ? result.largeRectIsolationPenalty : 0;
  const largeBandShare = (typeof (result && result.largeRectBandSharingScore) === 'number') ? result.largeRectBandSharingScore : 0;
  const smallIntrusion = (typeof (result && result.smallPartIntrusionPenalty) === 'number') ? result.smallPartIntrusionPenalty : 0;
  const smallScatter = (typeof (result && result.smallPartScatterPenalty) === 'number') ? result.smallPartScatterPenalty : 0;
  const smallEdgeBand = (typeof (result && result.smallPartEdgeBandScore) === 'number') ? result.smallPartEdgeBandScore : 0;
  const stripMix = (typeof (result && result.totalStripMixPenalty) === 'number') ? result.totalStripMixPenalty : 0;
  const stripPurity = (typeof (result && result.totalStripPurityScore) === 'number') ? result.totalStripPurityScore : 0;
  const series = (typeof (result && result.totalSeriesScore) === 'number') ? result.totalSeriesScore : 0;
  const panelSaw = (typeof (result && result.totalPanelSawPenalty) === 'number') ? result.totalPanelSawPenalty : (((result && Array.isArray(result.sheets) && result.sheets.length > 0) ? Infinity : 0));
  const nonStrict = (typeof (result && result.nonStrictSheetCount) === 'number') ? result.nonStrictSheetCount : (((result && Array.isArray(result.sheets) && result.sheets.length > 0) ? Infinity : 0));
  const strict = (typeof (result && result.strictSheetCount) === 'number') ? result.strictSheetCount : 0;
  const setups = (typeof (result && result.totalSetups) === 'number') ? result.totalSetups : 0;
  const directionChanges = (typeof (result && result.totalDirectionChanges) === 'number') ? result.totalDirectionChanges : 0;
  const cutSteps = (typeof (result && result.totalCutSteps) === 'number') ? result.totalCutSteps : 0;
  const cutLengthMm = (typeof (result && result.totalCutLengthMm) === 'number') ? result.totalCutLengthMm : 0;
  return {
    familySplit,
    familyCohesion,
    sharedBandFragment,
    sharedBandMerge,
    adjacentFragment,
    adjacentMerge,
    largeIsolation,
    largeBandShare,
    panelSaw,
    nonStrict,
    strict,
    setups,
    directionChanges,
    cutSteps,
    cutLengthMm,
    negative: (familySplit * 1.9) + (sharedBandFragment * 1.45) + (adjacentFragment * 1.62) + (largeIsolation * 1.5) + (smallIntrusion * 1.2) + (smallScatter * 0.75) + (stripMix * 0.55) + (panelSaw * 0.85) + (nonStrict * 1.35) + (setups * 0.14) + (directionChanges * 0.09) + (cutSteps * 0.015) + ((cutLengthMm / 1000) * 0.05),
    positive: (familyCohesion * 1.7) + (sharedBandMerge * 1.28) + (adjacentMerge * 1.42) + (largeBandShare * 1.15) + (smallEdgeBand * 1.0) + (stripPurity * 0.72) + (series * 0.08) + (strict * 0.32)
  };
}

function isWorkshopQualityNotWorse(reference, candidate) {
  if (!reference || !candidate) return true;
  const refSheets = Array.isArray(reference.sheets) ? reference.sheets.length : (reference.usedSheetsCount || 0);
  const candSheets = Array.isArray(candidate.sheets) ? candidate.sheets.length : (candidate.usedSheetsCount || 0);
  if (refSheets <= 0) return true;
  if (candSheets > refSheets) return true;

  const ref = computeWorkshopQualityGuardSnapshot(reference);
  const cand = computeWorkshopQualityGuardSnapshot(candidate);
  const sameSheetCount = candSheets === refSheets;
  const sheetGain = Math.max(0, refSheets - candSheets);
  const carpenterFirst = isCarpenterFirstOptimizationTarget();
  const splitTolerance = carpenterFirst
    ? (sameSheetCount ? 0.008 : (0.02 + (sheetGain * 0.01)))
    : (sameSheetCount ? 0.02 : (0.05 + (sheetGain * 0.02)));
  const sharedBandFragmentTolerance = carpenterFirst
    ? (sameSheetCount ? 0.008 : (0.02 + (sheetGain * 0.01)))
    : (sameSheetCount ? 0.02 : (0.05 + (sheetGain * 0.02)));
  const sharedBandMergeTolerance = carpenterFirst
    ? (sameSheetCount ? 0.012 : (0.03 + (sheetGain * 0.015)))
    : (sameSheetCount ? 0.03 : (0.06 + (sheetGain * 0.03)));
  const adjacentFragmentTolerance = carpenterFirst
    ? (sameSheetCount ? 0.008 : (0.02 + (sheetGain * 0.01)))
    : (sameSheetCount ? 0.02 : (0.05 + (sheetGain * 0.02)));
  const adjacentMergeTolerance = carpenterFirst
    ? (sameSheetCount ? 0.012 : (0.03 + (sheetGain * 0.015)))
    : (sameSheetCount ? 0.03 : (0.06 + (sheetGain * 0.03)));
  const isolationTolerance = carpenterFirst
    ? (sameSheetCount ? 0.008 : (0.02 + (sheetGain * 0.01)))
    : (sameSheetCount ? 0.02 : (0.04 + (sheetGain * 0.02)));
  const negativeTolerance = carpenterFirst
    ? (sameSheetCount ? 0.02 : (0.06 + (sheetGain * 0.025)))
    : (sameSheetCount ? 0.05 : (0.14 + (sheetGain * 0.06)));
  const positiveTolerance = carpenterFirst
    ? (sameSheetCount ? 0.015 : (0.03 + (sheetGain * 0.015)))
    : (sameSheetCount ? 0.03 : (0.06 + (sheetGain * 0.03)));
  const panelSawTolerance = carpenterFirst ? (sameSheetCount ? 0 : Math.max(0, sheetGain - 1)) : (sameSheetCount ? 0 : sheetGain);
  const nonStrictTolerance = carpenterFirst ? 0 : (sameSheetCount ? 0 : sheetGain);
  const strictTolerance = carpenterFirst ? (sameSheetCount ? 0 : 1) : Math.max(0, sheetGain);
  const setupsTolerance = carpenterFirst ? (sameSheetCount ? 0 : 1) : (sameSheetCount ? 1 : 2);
  const directionTolerance = carpenterFirst ? (sameSheetCount ? 0 : 1) : (sameSheetCount ? 1 : 2);
  const stepsTolerance = carpenterFirst ? (sameSheetCount ? 0 : 2) : (sameSheetCount ? 2 : 4);
  const cutLengthTolerance = carpenterFirst ? (sameSheetCount ? 0 : 1800) : (sameSheetCount ? 1500 : 4000);

  if (cand.familySplit > ref.familySplit + splitTolerance) return false;
  if (cand.sharedBandFragment > ref.sharedBandFragment + sharedBandFragmentTolerance) return false;
  if (cand.sharedBandMerge + sharedBandMergeTolerance < ref.sharedBandMerge) return false;
  if (cand.adjacentFragment > ref.adjacentFragment + adjacentFragmentTolerance) return false;
  if (cand.adjacentMerge + adjacentMergeTolerance < ref.adjacentMerge) return false;
  if (cand.largeIsolation > ref.largeIsolation + isolationTolerance) return false;
  if (cand.panelSaw > ref.panelSaw + panelSawTolerance) return false;
  if (cand.nonStrict > ref.nonStrict + nonStrictTolerance) return false;
  if (cand.strict + strictTolerance < ref.strict) return false;
  if (cand.setups > ref.setups + setupsTolerance) return false;
  if (cand.directionChanges > ref.directionChanges + directionTolerance) return false;
  if (cand.cutSteps > ref.cutSteps + stepsTolerance) return false;
  if (cand.cutLengthMm > ref.cutLengthMm + cutLengthTolerance) return false;
  if (cand.negative > ref.negative + negativeTolerance) return false;
  if (cand.positive + positiveTolerance < ref.positive) return false;
  return true;
}

function preferStrictResultWithWorkshopGuard(reference, candidate) {
  if (!reference) return candidate;
  if (!candidate) return reference;
  const refSkipped = reference.skipped || 0;
  const candSkipped = candidate.skipped || 0;
  // Dopuszczalność (więcej ułożonych formatek) ma zawsze bezwzględny priorytet nad estetyką warsztatową.
  if (candSkipped !== refSkipped) {
    return candSkipped < refSkipped ? candidate : reference;
  }
  if (isCarpenterFirstOptimizationTarget()) {
    const refSheets = Array.isArray(reference.sheets) ? reference.sheets.length : (reference.usedSheetsCount || 0);
    const candSheets = Array.isArray(candidate.sheets) ? candidate.sheets.length : (candidate.usedSheetsCount || 0);
    if (refSheets === candSheets) {
      const carpenterPreference = compareCarpenterPreference(reference, candidate);
      if (carpenterPreference > 0) return candidate;
      if (carpenterPreference < 0) return reference;
    }
  }
  const preferred = compareStrict2StageResults(reference, candidate);
  if (preferred !== candidate) return reference;
  return isWorkshopQualityNotWorse(reference, candidate) ? candidate : reference;
}

// Komercyjne scalanie sąsiednich, kompatybilnych pasów w jeden jednorodny blok (strict-2stage):
// np. 3×(280×170) nad 4×2×(280×170) staje się jednym pasem o wysokości 516 mm z 4 kolumnami po 280 mm
// oraz jednym dużym odpadem 268×516 mm zamiast dwóch rozbitych odpadów i przesunięcia o 12 mm.
function mergeCompatibleStrict2StageStrips(strips, firstStage, context = {}) {
  const ordered = Array.isArray(strips) ? strips : [];
  if (ordered.length < 2) return ordered.slice();

  const toU = typeof context.toU === 'function' ? context.toU : ((mm) => Math.round(Number(mm) || 0));
  const fromU = typeof context.fromU === 'function' ? context.fromU : ((u) => Number(u) || 0);
  const originXU = Number(context.originXU) || 0;
  const originYU = Number(context.originYU) || 0;
  const crossLimitU = Math.max(0, Number(context.crossLimitU) || 0);
  const kerfU = Math.max(0, Number(context.kerfU) || 0);
  const EPSU = Math.max(1, Number(context.EPSU) || 1);
  const isUsable = typeof context.isUsableWasteDims === 'function'
    ? context.isUsableWasteDims
    : ((w, h) => Math.min(Number(w) || 0, Number(h) || 0) >= 150);

  const isHorz = firstStage === 'horizontal';
  const primaryOriginU = isHorz ? originYU : originXU;

  const getStartU = (o) => (typeof (o && o.startU) === 'number') ? o.startU : toU(o && o.start);
  const getSizeU = (o) => (typeof (o && o.sizeU) === 'number') ? o.sizeU : toU(o && o.size);

  const rectPrimaryPos = (r) => toU(isHorz ? r.y : r.x);
  const rectPrimaryDim = (r) => toU(isHorz ? r.h : r.w);
  const shiftRectPrimary = (r, deltaU) => {
    if (!deltaU) return;
    if (isHorz) r.y = roundDim(fromU(toU(r.y) + deltaU));
    else r.x = roundDim(fromU(toU(r.x) + deltaU));
  };
  const shiftRectCross = (r, deltaU) => {
    if (!deltaU) return;
    if (isHorz) r.x = roundDim(fromU(toU(r.x) + deltaU));
    else r.y = roundDim(fromU(toU(r.y) + deltaU));
  };

  const wasteMetrics = (rectsList) => {
    let usableArea = 0;
    let bestUtility = 0;
    for (const [wU, hU] of rectsList) {
      const w = Math.max(0, fromU(wU));
      const h = Math.max(0, fromU(hU));
      if (w <= 0 || h <= 0) continue;
      if (isUsable(w, h)) {
        usableArea += w * h;
        const util = w * h * Math.min(w, h);
        if (util > bestUtility) bestUtility = util;
      }
    }
    return { usableArea, bestUtility };
  };

  const sortSubs = (strip) => (Array.isArray(strip && strip.subStrips) ? strip.subStrips : [])
    .filter(s => s && Array.isArray(s.rects) && s.rects.length > 0)
    .slice()
    .sort((a, b) => getStartU(a) - getStartU(b));

  const tryBuildColumnAlignment = (subsA, subsB) => {
    const minLen = Math.min(subsA.length, subsB.length);
    if (minLen === 0) return null;

    // 1. Najczystszy przypadek: dokładne dopasowanie prefiksów 0..minLen-1 bez przestawiania kolumn
    let prefixOk = true;
    for (let c = 0; c < minLen; c++) {
      if (Math.abs(getStartU(subsA[c]) - getStartU(subsB[c])) > EPSU ||
          Math.abs(getSizeU(subsA[c]) - getSizeU(subsB[c])) > EPSU) {
        prefixOk = false;
        break;
      }
    }
    if (prefixOk) {
      return { orderA: subsA, orderB: subsB, reordered: false, minLen };
    }

    // 2. Jeśli kolumny krótszego pasa są dokładnym podzbiorem szerokości kolumn dłuższego pasa,
    // dopasuj 1-do-1 zachowując oryginalną kolejność w krótszym pasie (bez zmian rozmiarów/obrotów).
    const aIsShorter = subsA.length <= subsB.length;
    const shorter = aIsShorter ? subsA : subsB;
    const longer = aIsShorter ? subsB : subsA;
    // Bezpieczeństwo: przestawiaj tylko wtedy, gdy oba pasy zaczynają się przy krawędzi 0 i są zwarte
    const isTightAtZero = (subs) => {
      let cur = 0;
      for (const s of subs) {
        if (Math.abs(getStartU(s) - cur) > EPSU) return false;
        cur += getSizeU(s) + kerfU;
      }
      return true;
    };
    if (!isTightAtZero(subsA) || !isTightAtZero(subsB)) return null;

    const usedLong = new Set();
    const matchedLong = [];
    for (const ss of shorter) {
      const targetSize = getSizeU(ss);
      const idx = longer.findIndex((ls, li) => !usedLong.has(li) && Math.abs(getSizeU(ls) - targetSize) <= EPSU);
      if (idx < 0) return null;
      usedLong.add(idx);
      matchedLong.push(longer[idx]);
    }
    const tailLong = longer.filter((_, li) => !usedLong.has(li));
    const reorderedLong = matchedLong.concat(tailLong);
    return {
      orderA: aIsShorter ? shorter : reorderedLong,
      orderB: aIsShorter ? reorderedLong : shorter,
      reordered: true,
      minLen
    };
  };

  const applyTightSubOrder = (subs) => {
    let cursor = 0;
    return subs.map((s) => {
      const oldStartU = getStartU(s);
      const sizeU = getSizeU(s);
      const deltaU = cursor - oldStartU;
      const rects = s.rects.slice();
      if (deltaU !== 0) {
        for (const r of rects) shiftRectCross(r, deltaU);
      }
      const nextSub = { ...s, startU: cursor, start: fromU(cursor), sizeU, size: fromU(sizeU), rects };
      cursor += sizeU + kerfU;
      return nextSub;
    });
  };

  const result = [];
  let acc = ordered[0];

  for (let i = 1; i < ordered.length; i++) {
    const next = ordered[i];
    const accStartU = getStartU(acc);
    const accSizeU = getSizeU(acc);
    const nextStartU = getStartU(next);
    const nextSizeU = getSizeU(next);
    const gapU = nextStartU - (accStartU + accSizeU);

    const accSubs = sortSubs(acc);
    const nextSubs = sortSubs(next);
    const accRectTotal = accSubs.reduce((s, sub) => s + sub.rects.length, 0);
    const nextRectTotal = nextSubs.reduce((s, sub) => s + sub.rects.length, 0);

    const canCheck = gapU >= -EPSU
      && gapU <= kerfU + EPSU
      && accSubs.length > 0
      && nextSubs.length > 0
      && accRectTotal === (Array.isArray(acc.rects) ? acc.rects.length : 0)
      && nextRectTotal === (Array.isArray(next.rects) ? next.rects.length : 0);

    const alignment = canCheck ? tryBuildColumnAlignment(accSubs, nextSubs) : null;
    if (!alignment) {
      result.push(acc);
      acc = next;
      continue;
    }

    const { orderA, orderB, reordered, minLen } = alignment;
    const maxLen = Math.max(orderA.length, orderB.length);
    const mergedStartU = accStartU;
    const mergedSizeU = (nextStartU + nextSizeU) - accStartU;

    const accEndCrossU = getStartU(accSubs[accSubs.length - 1]) + getSizeU(accSubs[accSubs.length - 1]);
    const nextEndCrossU = getStartU(nextSubs[nextSubs.length - 1]) + getSizeU(nextSubs[nextSubs.length - 1]);
    const accTrailU = Math.max(0, crossLimitU - accEndCrossU - (accEndCrossU < crossLimitU - EPSU ? kerfU : 0));
    const nextTrailU = Math.max(0, crossLimitU - nextEndCrossU - (nextEndCrossU < crossLimitU - EPSU ? kerfU : 0));

    let allowMerge = (minLen === maxLen);
    if (!allowMerge) {
      const aIsLonger = orderA.length > orderB.length;
      const longerOrder = aIsLonger ? orderA : orderB;
      const shorterSizeU = aIsLonger ? nextSizeU : accSizeU;
      const oldMetrics = wasteMetrics([
        [accTrailU, accSizeU],
        [nextTrailU, nextSizeU]
      ]);
      const newWasteList = [[Math.min(accTrailU, nextTrailU), mergedSizeU]];
      for (let c = minLen; c < maxLen; c++) {
        newWasteList.push([getSizeU(longerOrder[c]), shorterSizeU]);
      }
      const newMetrics = wasteMetrics(newWasteList);
      allowMerge = newMetrics.usableArea >= oldMetrics.usableArea - 1
        && (newMetrics.bestUtility >= oldMetrics.bestUtility * 0.98
          || (newMetrics.usableArea > oldMetrics.usableArea + 1 && newMetrics.bestUtility >= oldMetrics.bestUtility * 0.9));
    }

    if (!allowMerge) {
      result.push(acc);
      acc = next;
      continue;
    }

    const finalA = reordered ? applyTightSubOrder(orderA) : orderA;
    const finalB = reordered ? applyTightSubOrder(orderB) : orderB;
    const mergedOriginPrimaryU = primaryOriginU + mergedStartU;
    const mergedSubs = [];
    const mergedRects = [];

    for (let c = 0; c < maxLen; c++) {
      if (c < minLen) {
        const subA = finalA[c];
        const subB = finalB[c];
        const combined = subA.rects.concat(subB.rects);
        mergedSubs.push({
          startU: getStartU(subA),
          start: fromU(getStartU(subA)),
          sizeU: getSizeU(subA),
          size: fromU(getSizeU(subA)),
          rects: combined
        });
        for (const r of combined) mergedRects.push(r);
      } else if (c < finalA.length) {
        const subA = finalA[c];
        const rectsA = subA.rects.slice();
        mergedSubs.push({
          startU: getStartU(subA),
          start: fromU(getStartU(subA)),
          sizeU: getSizeU(subA),
          size: fromU(getSizeU(subA)),
          rects: rectsA
        });
        for (const r of rectsA) mergedRects.push(r);
      } else {
        const subB = finalB[c];
        const rectsB = subB.rects.slice().sort((r1, r2) => rectPrimaryPos(r1) - rectPrimaryPos(r2));
        // Dosuń dodatkowe kolumny z kolejnego pasa do początku bloku (czysta translacja bez obrotu/odbicia),
        // aby cięcia etapu 3 wypadały równo z sąsiednimi kolumnami, a ewentualna resztka została na końcu.
        let pCursorU = mergedOriginPrimaryU;
        for (const r of rectsB) {
          const curPosU = rectPrimaryPos(r);
          const dimU = rectPrimaryDim(r);
          if (curPosU > pCursorU + EPSU) {
            shiftRectPrimary(r, pCursorU - curPosU);
          }
          pCursorU = rectPrimaryPos(r) + dimU + kerfU;
        }
        mergedSubs.push({
          startU: getStartU(subB),
          start: fromU(getStartU(subB)),
          sizeU: getSizeU(subB),
          size: fromU(getSizeU(subB)),
          rects: rectsB
        });
        for (const r of rectsB) mergedRects.push(r);
      }
    }

    acc = {
      startU: mergedStartU,
      start: fromU(mergedStartU),
      sizeU: mergedSizeU,
      size: fromU(mergedSizeU),
      rects: mergedRects,
      subStrips: mergedSubs
    };
  }

  result.push(acc);
  return result;
}

// Globalna optymalizacja orientacji poprzecznej pasów (programowanie dynamiczne 2-stanowe O(k)):
// zamiast odwracać każdy pas niezależnie (co potrafi przesunąć sąsiednie identyczne formatki np. o 12 mm),
// wybiera jednocześnie orientację (0/1) wszystkich pasów maksymalizując wspólne linie cięcia
// oraz ciągłość użytecznych odpadów przy tej samej krawędzi bazowej.
function optimizeStrict2StageStripCrossOrientations(strips, firstStage, context = {}) {
  const ordered = Array.isArray(strips) ? strips : [];
  if (ordered.length === 0) return [];

  const toU = typeof context.toU === 'function' ? context.toU : ((mm) => Math.round(Number(mm) || 0));
  const fromU = typeof context.fromU === 'function' ? context.fromU : ((u) => Number(u) || 0);
  const originXU = Number(context.originXU) || 0;
  const originYU = Number(context.originYU) || 0;
  const crossLimitU = Math.max(0, Number(context.crossLimitU) || 0);
  const EPSU = Math.max(1, Number(context.EPSU) || 1);
  const usableMinU = toU(150);
  const isHorz = firstStage === 'horizontal';
  const crossOriginU = isHorz ? originXU : originYU;

  const getStartU = (o) => (typeof (o && o.startU) === 'number') ? o.startU : toU(o && o.start);
  const getSizeU = (o) => (typeof (o && o.sizeU) === 'number') ? o.sizeU : toU(o && o.size);

  const buildProfile = (strip, flipped) => {
    const subs = Array.isArray(strip && strip.subStrips) ? strip.subStrips : [];
    if (subs.length === 0) return null;
    const ranges = subs.map((sub) => {
      const s0 = getStartU(sub);
      const sz = getSizeU(sub);
      const startU = flipped ? Math.max(0, crossLimitU - (s0 + sz)) : s0;
      return { startU, endU: startU + sz };
    }).sort((a, b) => a.startU - b.startU);

    const leadWasteU = Math.max(0, ranges[0].startU);
    const trailWasteU = Math.max(0, crossLimitU - ranges[ranges.length - 1].endU);
    const nearCutU = leadWasteU > EPSU ? leadWasteU : (ranges[0].endU - ranges[0].startU);
    const farCutU = trailWasteU > EPSU ? trailWasteU : (ranges[ranges.length - 1].endU - ranges[ranges.length - 1].startU);

    // Symetryczny zbiór wewnętrznych krawędzi (startU i endU) gwarantuje inwariancję względem odbicia lustrzanego
    const edgeSet = [];
    for (const rg of ranges) {
      if (rg.startU > EPSU && rg.startU < crossLimitU - EPSU) edgeSet.push(rg.startU);
      if (rg.endU > EPSU && rg.endU < crossLimitU - EPSU) edgeSet.push(rg.endU);
    }
    edgeSet.sort((a, b) => a - b);

    const unaryScore = (nearCutU + EPSU < farCutU ? 1.0 : (farCutU + EPSU < nearCutU ? -1.0 : 0))
      + (leadWasteU >= usableMinU ? 0.25 : 0);

    return { ranges, edgeSet, leadWasteU, trailWasteU, unaryScore };
  };

  const countSharedEdges = (aEdges, bEdges, tolU) => {
    let i = 0;
    let j = 0;
    let matches = 0;
    while (i < aEdges.length && j < bEdges.length) {
      const diff = aEdges[i] - bEdges[j];
      if (Math.abs(diff) <= tolU) {
        matches++;
        i++;
        j++;
      } else if (diff < 0) {
        i++;
      } else {
        j++;
      }
    }
    return matches;
  };

  const pairScore = (prevProf, currProf) => {
    if (!prevProf || !currProf) return 0;
    let score = 0;

    // 1. Wspólne linie cięcia między sąsiednimi pasami (najsilniejszy czynnik — eliminuje przesunięcia typu 12 mm)
    const exactMatches = countSharedEdges(prevProf.edgeSet, currProf.edgeSet, EPSU);
    const nearMatches = countSharedEdges(prevProf.edgeSet, currProf.edgeSet, toU(1.5));
    const minEdges = Math.max(1, Math.min(prevProf.edgeSet.length, currProf.edgeSet.length));
    score += exactMatches * 8.0 + Math.max(0, nearMatches - exactMatches) * 2.5;
    score += (exactMatches / minEdges) * 10.0;

    // 2. Ciągłość odpadów po tej samej krawędzi (pozwala utrzymać duży zwarty pas odpadu po jednej stronie)
    const minLeadU = Math.min(prevProf.leadWasteU, currProf.leadWasteU);
    const minTrailU = Math.min(prevProf.trailWasteU, currProf.trailWasteU);
    if (minLeadU >= usableMinU) {
      score += 8.5 + (crossLimitU > 0 ? (minLeadU / crossLimitU) * 10.0 : 0);
    } else if (minLeadU > EPSU) {
      score += 1.5;
    }
    if (minTrailU >= usableMinU) {
      score += 8.0 + (crossLimitU > 0 ? (minTrailU / crossLimitU) * 10.0 : 0);
    } else if (minTrailU > EPSU) {
      score += 1.25;
    }

    return score;
  };

  const n = ordered.length;
  const profiles = ordered.map(strip => [buildProfile(strip, false), buildProfile(strip, true)]);
  const dp = Array.from({ length: n }, () => [0, 0]);
  const prevState = Array.from({ length: n }, () => [0, 0]);

  for (let s = 0; s <= 1; s++) {
    dp[0][s] = profiles[0][s] ? profiles[0][s].unaryScore : 0;
  }
  for (let i = 1; i < n; i++) {
    for (let cur = 0; cur <= 1; cur++) {
      const curProf = profiles[i][cur];
      const u = curProf ? curProf.unaryScore : 0;
      const sc0 = dp[i - 1][0] + pairScore(profiles[i - 1][0], curProf) + u;
      const sc1 = dp[i - 1][1] + pairScore(profiles[i - 1][1], curProf) + u;
      if (sc1 > sc0 + 1e-9) {
        dp[i][cur] = sc1;
        prevState[i][cur] = 1;
      } else {
        dp[i][cur] = sc0;
        prevState[i][cur] = 0;
      }
    }
  }

  const flips = new Array(n).fill(0);
  flips[n - 1] = dp[n - 1][1] > dp[n - 1][0] + 1e-9 ? 1 : 0;
  for (let i = n - 1; i >= 1; i--) {
    flips[i - 1] = prevState[i][flips[i]];
  }

  for (let i = 0; i < n; i++) {
    if (flips[i] !== 1) continue;
    const strip = ordered[i];
    const subs = Array.isArray(strip && strip.subStrips) ? strip.subStrips : [];
    if (subs.length === 0) continue;

    const flippedCrossRects = new Set();
    const flipRectCross = (r) => {
      if (!r || flippedCrossRects.has(r)) return;
      flippedCrossRects.add(r);
      if (isHorz) {
        r.x = roundDim(fromU(2 * crossOriginU + crossLimitU - toU(r.x) - toU(r.w)));
        if (r.edges && typeof r.edges === 'object') {
          const tmp = r.edges.l; r.edges.l = r.edges.r; r.edges.r = tmp;
        }
      } else {
        r.y = roundDim(fromU(2 * crossOriginU + crossLimitU - toU(r.y) - toU(r.h)));
        if (r.edges && typeof r.edges === 'object') {
          const tmp = r.edges.t; r.edges.t = r.edges.b; r.edges.b = tmp;
        }
      }
    };

    for (const sub of subs) {
      const subStartU = getStartU(sub);
      const subSizeU = getSizeU(sub);
      const newSubStartU = Math.max(0, crossLimitU - (subStartU + subSizeU));
      sub.startU = newSubStartU;
      sub.start = fromU(newSubStartU);
      for (const r of (sub.rects || [])) flipRectCross(r);
    }
    for (const r of (strip.rects || [])) flipRectCross(r);
    subs.sort((a, b) => getStartU(a) - getStartU(b));
  }

  return flips;
}

function buildStrict2StageCutPlanSteps(strips, firstStage, context = {}) {
  const toU = typeof context.toU === 'function' ? context.toU : ((mm) => Math.round(Number(mm) || 0));
  const fromU = typeof context.fromU === 'function' ? context.fromU : ((u) => Number(u) || 0);
  const originXU = Number(context.originXU) || 0;
  const originYU = Number(context.originYU) || 0;
  const usableSwU = Number(context.usableSwU) || 0;
  const usableShU = Number(context.usableShU) || 0;
  const sw = roundDim(Number(context.sw) || 0);
  const sh = roundDim(Number(context.sh) || 0);
  const swU = Number(context.swU) || toU(sw);
  const EPSU = Number(context.EPSU) || 1;
  const kerfU = Math.max(0, Number(context.kerfU) || 0);
  const trimMm = roundDim(Math.max(0, Number(context.trim) || (originXU > 0 && originXU === originYU ? fromU(originXU) : 0)));
  const hasTrim = trimMm > DIM_EPS && originXU > 0 && originYU > 0;
  const usableSwMm = roundDim(fromU(usableSwU));
  const usableShMm = roundDim(fromU(usableShU));
  const originXMm = roundDim(fromU(originXU));
  const originYMm = roundDim(fromU(originYU));

  const orderedStrips = (Array.isArray(strips) ? strips : []).slice().sort((a, b) => {
    const aStartU = (typeof (a && a.startU) === 'number') ? a.startU : toU(a && a.start);
    const bStartU = (typeof (b && b.startU) === 'number') ? b.startU : toU(b && b.start);
    return aStartU - bStartU;
  });
  const getOrderedSubs = (strip) => (Array.isArray(strip && strip.subStrips) ? strip.subStrips : []).slice().sort((a, b) => {
    const aStartU = (typeof (a && a.startU) === 'number') ? a.startU : toU(a && a.start);
    const bStartU = (typeof (b && b.startU) === 'number') ? b.startU : toU(b && b.start);
    return aStartU - bStartU;
  });
  const trimSteps = hasTrim ? buildSheetTrimSteps(sw, sh, trimMm) : [];
  const s1Steps = [];
  const s2Steps = [];
  const s3Steps = [];

  const computeKerfGapU = (cutPosU, nextStartU) => {
    if (typeof nextStartU === 'number' && Number.isFinite(nextStartU)) {
      return Math.min(kerfU, Math.max(0, nextStartU - cutPosU));
    }
    return kerfU;
  };

  // Pomocnik stolarski: dla każdego ciągu równoległych cięć wybiera krótszą krawędź jako pierwszy pas
  // (np. zamiast pchać 1866 mm za przykładnicę żeby odciąć odpad 204 mm, najpierw odcina odpad od dołu/prawej).
  const emitAxisStageSteps = (targetSteps, stage, direction, items, panelStartU, panelEndU, crossStartU, crossEndU, absOffsetU) => {
    if (!Array.isArray(items) || items.length === 0) return;
    const panelSpanU = Math.max(0, panelEndU - panelStartU);
    const crossLenU = Math.max(0, crossEndU - crossStartU);
    if (panelSpanU <= EPSU || crossLenU <= EPSU) return;

    const first = items[0];
    const last = items[items.length - 1];
    const hasLeadingWaste = first.startU > panelStartU + EPSU;
    const leadingWasteU = hasLeadingWaste ? (first.startU - panelStartU) : 0;
    const hasTrailingWaste = last.endU < panelEndU - EPSU;
    const trailingWasteU = hasTrailingWaste ? (panelEndU - last.endU) : 0;

    // Porównaj wymiar przy krawędzi początkowej (0) z wymiarem przy krawędzi przeciwnej (koniec)
    const nearCutU = hasLeadingWaste
      ? Math.max(0, leadingWasteU)
      : Math.max(0, first.endU - panelStartU);
    const farCutU = hasTrailingWaste
      ? Math.max(0, trailingWasteU)
      : Math.max(0, panelEndU - last.startU);
    const sweepFromFar = (items.length > 1 || hasTrailingWaste || hasLeadingWaste) && (farCutU + EPSU < nearCutU);

    const pushStep = (cutPosLocalU, currSpanU, cutSizeU, remnantSizeU, cutSide, isWasteCut) => {
      const panelW = roundDim(fromU(direction === 'vertical' ? currSpanU : crossLenU));
      const panelH = roundDim(fromU(direction === 'vertical' ? crossLenU : currSpanU));
      targetSteps.push({
        stage,
        direction,
        cutSide,
        isWasteCut: !!isWasteCut,
        position: roundDim(fromU(absOffsetU + cutPosLocalU)),
        lengthMm: roundDim(fromU(crossLenU)),
        startMm: roundDim(fromU(crossStartU)),
        endMm: roundDim(fromU(crossEndU)),
        panelW,
        panelH,
        cutSizeMm: roundDim(fromU(Math.max(0, cutSizeU))),
        remnantSizeMm: roundDim(fromU(Math.max(0, remnantSizeU)))
      });
    };

    if (sweepFromFar) {
      let currEndU = panelEndU;
      // 1. Jeśli na końcu jest pas odpadu — odetnij go najpierw z przeciwnej krawędzi
      if (hasTrailingWaste) {
        const kerfGapU = Math.min(kerfU, trailingWasteU);
        const wasteOffcutU = Math.max(0, currEndU - (last.endU + kerfGapU));
        const remU = Math.max(0, last.endU - panelStartU);
        pushStep(last.endU, currEndU - panelStartU, wasteOffcutU, remU, 'far', true);
        currEndU = last.endU;
      }
      // 2. Następnie tnij kolejne pasy od końca w kierunku krawędzi początkowej
      for (let i = items.length - 1; i >= 1; i--) {
        const prev = items[i - 1];
        const curr = items[i];
        const kerfGapU = Math.min(kerfU, Math.max(0, curr.startU - prev.endU));
        const cutSizeU = Math.max(0, currEndU - (prev.endU + kerfGapU));
        const remU = Math.max(0, prev.endU - panelStartU);
        pushStep(prev.endU, currEndU - panelStartU, cutSizeU, remU, 'far', false);
        currEndU = prev.endU;
      }
      // 3. Jeśli na początku został pas odpadu — odetnij go na końcu
      if (hasLeadingWaste) {
        const kerfGapU = Math.min(kerfU, leadingWasteU);
        const cutPosLocalU = Math.max(panelStartU, first.startU - kerfGapU);
        const cutSizeU = Math.max(0, currEndU - first.startU);
        const remU = Math.max(0, cutPosLocalU - panelStartU);
        pushStep(cutPosLocalU, currEndU - panelStartU, cutSizeU, remU, 'far', false);
      }
    } else {
      let currStartU = panelStartU;
      // 1. Jeśli na początku (góra/lewa) jest pas odpadu — odetnij go od razu na pierwszym cięciu
      if (hasLeadingWaste) {
        const kerfGapU = Math.min(kerfU, leadingWasteU);
        const cutPosLocalU = Math.max(panelStartU, first.startU - kerfGapU);
        const wasteOffcutU = Math.max(0, cutPosLocalU - currStartU);
        const remU = Math.max(0, panelEndU - first.startU);
        pushStep(cutPosLocalU, panelEndU - currStartU, wasteOffcutU, remU, 'near', true);
        currStartU = first.startU;
      }
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const nextItem = items[i + 1];
        const cutEndU = item.endU;
        if (cutEndU >= panelEndU - EPSU) break;
        const kerfGapU = computeKerfGapU(cutEndU, nextItem ? nextItem.startU : undefined);
        const cutSizeU = Math.max(0, cutEndU - currStartU);
        const remU = Math.max(0, panelEndU - (cutEndU + kerfGapU));
        pushStep(cutEndU, panelEndU - currStartU, cutSizeU, remU, 'near', false);
        currStartU = Math.min(panelEndU, cutEndU + kerfGapU);
      }
    }
  };

  if (firstStage === 'horizontal') {
    const stripItems = orderedStrips.map(strip => {
      const sStartU = (typeof (strip && strip.startU) === 'number') ? strip.startU : toU(strip && strip.start);
      const sSizeU = (typeof (strip && strip.sizeU) === 'number') ? strip.sizeU : toU(strip && strip.size);
      return { startU: sStartU, endU: sStartU + sSizeU, raw: strip };
    });
    emitAxisStageSteps(
      s1Steps, 1, 'horizontal', stripItems,
      0, usableShU,
      originXU, originXU + usableSwU,
      originYU
    );

    for (const stripItem of stripItems) {
      const strip = stripItem.raw;
      const stripStartU = stripItem.startU;
      const stripSizeU = Math.max(0, stripItem.endU - stripStartU);
      const subs = getOrderedSubs(strip);
      const subItems = subs.map(sub => {
        const subStartU = (typeof (sub && sub.startU) === 'number') ? sub.startU : toU(sub && sub.start);
        const subSizeU = (typeof (sub && sub.sizeU) === 'number') ? sub.sizeU : toU(sub && sub.size);
        return { startU: subStartU, endU: subStartU + subSizeU, raw: sub };
      });
      emitAxisStageSteps(
        s2Steps, 2, 'vertical', subItems,
        0, usableSwU,
        originYU + stripStartU, originYU + stripStartU + stripSizeU,
        originXU
      );

      for (const subItem of subItems) {
        const sub = subItem.raw;
        const subStartU = subItem.startU;
        const subSizeU = Math.max(0, subItem.endU - subStartU);
        const stripBottomU = originYU + stripStartU + stripSizeU;
        const rectsByY = (Array.isArray(sub && sub.rects) ? sub.rects : []).slice().sort((a, b) => (a.y - b.y) || (a.x - b.x));
        const rectItems = rectsByY.map(r => {
          const rYU = toU(r.y);
          return { startU: rYU, endU: rYU + toU(r.h) };
        });
        if (rectItems.length > 0) {
          emitAxisStageSteps(
            s3Steps, 3, 'horizontal', rectItems,
            originYU + stripStartU, stripBottomU,
            originXU + subStartU, originXU + subStartU + subSizeU,
            0
          );
        }
      }
    }
    return trimSteps.concat(s1Steps, s2Steps, s3Steps);
  }

  if (firstStage !== 'vertical') return trimSteps;

  const stripItems = orderedStrips.map(strip => {
    const sStartU = (typeof (strip && strip.startU) === 'number') ? strip.startU : toU(strip && strip.start);
    const sSizeU = (typeof (strip && strip.sizeU) === 'number') ? strip.sizeU : toU(strip && strip.size);
    return { startU: sStartU, endU: sStartU + sSizeU, raw: strip };
  });
  emitAxisStageSteps(
    s1Steps, 1, 'vertical', stripItems,
    0, usableSwU,
    originYU, originYU + usableShU,
    originXU
  );

  for (const stripItem of stripItems) {
    const strip = stripItem.raw;
    const stripStartU = stripItem.startU;
    const stripSizeU = Math.max(0, stripItem.endU - stripStartU);
    const subs = getOrderedSubs(strip);
    const subItems = subs.map(sub => {
      const subStartU = (typeof (sub && sub.startU) === 'number') ? sub.startU : toU(sub && sub.start);
      const subSizeU = (typeof (sub && sub.sizeU) === 'number') ? sub.sizeU : toU(sub && sub.size);
      return { startU: subStartU, endU: subStartU + subSizeU, raw: sub };
    });
    emitAxisStageSteps(
      s2Steps, 2, 'horizontal', subItems,
      0, usableShU,
      originXU + stripStartU, originXU + stripStartU + stripSizeU,
      originYU
    );

    for (const subItem of subItems) {
      const sub = subItem.raw;
      const subStartU = subItem.startU;
      const subSizeU = Math.max(0, subItem.endU - subStartU);
      const stripRightU = Math.min(swU, originXU + stripStartU + stripSizeU);
      const rectsByX = (Array.isArray(sub && sub.rects) ? sub.rects : []).slice().sort((a, b) => (a.x - b.x) || (a.y - b.y));
      const rectItems = rectsByX.map(r => {
        const rXU = toU(r.x);
        return { startU: rXU, endU: rXU + toU(r.w) };
      });
      if (rectItems.length > 0) {
        emitAxisStageSteps(
          s3Steps, 3, 'vertical', rectItems,
          originXU + stripStartU, stripRightU,
          originYU + subStartU, originYU + subStartU + subSizeU,
          0
        );
      }
    }
  }

  return trimSteps.concat(s1Steps, s2Steps, s3Steps);
}

function strict2StageStripPack(itemsToPlace, sw, sh, kerf, firstStage, maxSheets = Infinity, options = {}) {
  // firstStage: 'horizontal' => strips by height (H-first)
  //             'vertical'   => strips by width  (V-first)

  const strictPackStartedAt = getSolverNowMs();
  const strictPackCacheKey = buildStrict2StagePackCacheKey(itemsToPlace, sw, sh, kerf, firstStage, maxSheets, options);
  const cachedStrictPack = getSolverCacheEntry(solverStrict2StagePackResultCache, strictPackCacheKey);
  if (cachedStrictPack !== undefined) {
    for (const sheet of (Array.isArray(cachedStrictPack && cachedStrictPack.sheets) ? cachedStrictPack.sheets : [])) {
      if (sheet && sheet.cutPlan) storeCutPlanInCache(sheet, sheet.cutPlan);
    }
    recordOptimizationTiming('strict2StageStripPack', getSolverNowMs() - strictPackStartedAt, { cacheHit: true });
    return cachedStrictPack;
  }
  const finishStrictPack = (result) => {
    rememberSolverCacheEntry(solverStrict2StagePackResultCache, strictPackCacheKey, result, SOLVER_RESULT_CACHE_LIMIT);
    recordOptimizationTiming('strict2StageStripPack', getSolverNowMs() - strictPackStartedAt, { cacheMiss: true });
    return result;
  };
  const EPS = DIM_EPS;
  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round((mm || 0) * F);
  const fromU = (u) => (u || 0) / F;
  const EPSU = 1;
  const sheetsOut = [];
  let remaining = itemsToPlace.slice();

  kerf = roundDim(kerf);
  sw = roundDim(sw);
  sh = roundDim(sh);

  const kerfU = toU(kerf);
  const swU = toU(sw);
  const shU = toU(sh);
  kerf = fromU(kerfU);
  sw = fromU(swU);
  sh = fromU(shU);

  const trim = roundDim(Math.max(0, parseFloat(sheetTrimMm) || 0));
  const trimU = toU(trim);
  const originXU = trimU;
  const originYU = trimU;
  const originX = fromU(originXU);
  const originY = fromU(originYU);
  const usableSwU = Math.max(0, swU - 2 * originXU);
  const usableShU = Math.max(0, shU - 2 * originYU);
  const usableSw = fromU(usableSwU);
  const usableSh = fromU(usableShU);
  const minStripU = toU(roundDim(Math.max(0, parseFloat(minStripMm) || 0)));
  const minSubU = toU(roundDim(Math.max(0, parseFloat(minSubStripMm) || fromU(minStripU))));
  const minStrip = fromU(minStripU);
  const minSub = fromU(minSubU);
  const target = getOptimizationTarget();
  const carpenterFirst = isCarpenterFirstOptimizationTarget(target);
  const strictOptions = options || {};
  const strictVariantName = (typeof strictOptions.variantName === 'string' && strictOptions.variantName.trim()) ? strictOptions.variantName.trim() : 'balanced';
  const clampStrictWeight = (value, fallback) => {
    const numeric = Number(value);
    if (!Number.isFinite(numeric) || numeric <= 0) return fallback;
    return numeric;
  };
  const clampStrictInt = (value, fallback, min, max) => {
    const numeric = Math.round(Number(value));
    if (!Number.isFinite(numeric)) return fallback;
    return Math.max(min, Math.min(max, numeric));
  };
  // KLUCZOWA ZMIANA: 'remnants' też dostaje pełną głębokość przeszukiwania,
  // tak samo jak 'production'. Dawniej non-production miał płytsze beam search,
  // przez co rzadko trafiał na układy "Cutlistowe" z dużymi scalonymi odpadami.
  const useDeepStripSearch = (target === 'production' || target === 'remnants' || target === 'waste');
  const strictItemCount = itemsToPlace.length;
  const defaultStripBeamWidth = strictItemCount > 48
    ? 1
    : (useDeepStripSearch ? (strictItemCount <= 24 ? (carpenterFirst ? 3 : 2) : 2) : 2);
  const defaultStripBeamDepth = strictItemCount > 36
    ? 1
    : (useDeepStripSearch ? (strictItemCount <= 24 ? 2 : 1) : 1);
  const defaultStripBeamBranchLimit = strictItemCount > 48
    ? 2
    : (useDeepStripSearch ? (strictItemCount <= 24 ? (carpenterFirst ? 3 : 2) : 2) : 2);
  const defaultSubStripBeamWidth = strictItemCount > 48
    ? 1
    : (useDeepStripSearch ? (strictItemCount <= 24 ? (carpenterFirst ? 3 : 2) : 2) : 2);
  const defaultSubStripBeamDepth = strictItemCount > 36
    ? 1
    : (useDeepStripSearch ? (strictItemCount <= 24 ? 2 : 1) : 1);
  const defaultSubStripBeamBranchLimit = strictItemCount > 48
    ? 2
    : (useDeepStripSearch ? (strictItemCount <= 24 ? (carpenterFirst ? 3 : 2) : 2) : 2);
  const stripLookaheadAreaWeight = (useDeepStripSearch ? 0.36 : 0.22) * clampStrictWeight(strictOptions.stripLookaheadMultiplier, 1);
  const subStripLookaheadAreaWeight = (useDeepStripSearch ? 0.42 : 0.28) * clampStrictWeight(strictOptions.subStripLookaheadMultiplier, 1);
  const blockedPenaltyWeight = clampStrictWeight(strictOptions.blockedPenaltyWeight, 1);
  const laneBonusWeight = clampStrictWeight(strictOptions.laneBonusWeight, 1);
  const familyBonusWeight = clampStrictWeight(strictOptions.familyBonusWeight, 1);
  const allowDeepInnerBeam = !!strictOptions.deepMode && strictItemCount <= 20;
  const maxOuterWidth = strictItemCount > 48 ? 1 : (strictItemCount > 24 ? 2 : 3);
  const maxOuterDepth = strictItemCount > 24 ? 1 : 2;
  const maxOuterBranch = strictItemCount > 48 ? 2 : (strictItemCount > 24 ? 2 : 3);
  const maxInnerWidth = strictItemCount > 48 ? 1 : (strictItemCount > 24 ? 2 : (allowDeepInnerBeam ? 2 : 2));
  const maxInnerDepth = allowDeepInnerBeam ? 2 : 1;
  const maxInnerBranch = strictItemCount > 48 ? 2 : (strictItemCount > 24 ? 2 : 3);
  const stripBeamWidth = clampStrictInt(strictOptions.stripBeamWidth, defaultStripBeamWidth, 1, maxOuterWidth);
  const stripBeamDepth = clampStrictInt(strictOptions.stripBeamDepth, defaultStripBeamDepth, 1, maxOuterDepth);
  const stripBeamBranchLimit = clampStrictInt(strictOptions.stripBeamBranchLimit, defaultStripBeamBranchLimit, 1, maxOuterBranch);
  const stripBeamFutureWeight = clampStrictWeight(strictOptions.stripBeamFutureWeight, target === 'production' ? 0.68 : 0.56);
  const subStripBeamWidth = clampStrictInt(strictOptions.subStripBeamWidth, defaultSubStripBeamWidth, 1, maxInnerWidth);
  const subStripBeamDepth = clampStrictInt(strictOptions.subStripBeamDepth, defaultSubStripBeamDepth, 1, maxInnerDepth);
  const subStripBeamBranchLimit = clampStrictInt(strictOptions.subStripBeamBranchLimit, defaultSubStripBeamBranchLimit, 1, maxInnerBranch);
  const subStripBeamFutureWeight = clampStrictWeight(strictOptions.subStripBeamFutureWeight, target === 'production' ? 0.70 : 0.58);
  const enableStripBeamSearch = stripBeamWidth > 1 && stripBeamDepth > 1;
  const enableSubStripBeamSearch = subStripBeamWidth > 1 && subStripBeamDepth > 1;
  const enableStripBeamDiversity = carpenterFirst && enableStripBeamSearch;
  const enableSubStripBeamDiversity = carpenterFirst && enableSubStripBeamSearch;
  const stripBeamCandidatePoolLimit = enableStripBeamDiversity ? Math.max(stripBeamBranchLimit, Math.min(6, stripBeamWidth * 2)) : stripBeamBranchLimit;
  const subStripBeamCandidatePoolLimit = enableSubStripBeamDiversity ? Math.max(subStripBeamBranchLimit, Math.min(6, subStripBeamWidth * 2)) : subStripBeamBranchLimit;
  const strictSheetAreaU2 = Math.max(1, usableSwU * usableShU);
  const stripWorkshopImmediateWeight = target === 'production' ? 0.32 : 0.18;
  const stripWorkshopFutureWeight = target === 'production' ? 0.24 : 0.12;
  const crossWorkshopImmediateWeight = target === 'production' ? 0.28 : 0.16;
  const crossWorkshopFutureWeight = target === 'production' ? 0.20 : 0.10;
  const stripFamilyImmediateWeight = target === 'production' ? 0.38 : 0.22;
  const stripFamilyFutureWeight = target === 'production' ? 0.28 : 0.16;
  const crossFamilyImmediateWeight = target === 'production' ? 0.36 : 0.20;
  const crossFamilyFutureWeight = target === 'production' ? 0.24 : 0.14;
  const stripSharedBandImmediateWeight = target === 'production' ? 0.30 : 0.18;
  const stripSharedBandFutureWeight = target === 'production' ? 0.22 : 0.12;
  const crossSharedBandImmediateWeight = target === 'production' ? 0.32 : 0.18;
  const crossSharedBandFutureWeight = target === 'production' ? 0.24 : 0.14;
  const familySourceCompareThreshold = target === 'production' ? 0.006 : 0.010;
  const workshopSourceCompareThreshold = target === 'production' ? 0.010 : 0.014;
  const sharedBandSourceCompareThreshold = target === 'production' ? 0.010 : 0.014;
  const adjacentCutLineToleranceU = Math.max(EPSU, toU(2));
  const workshopLookaheadTopCandidates = target === 'production' ? (carpenterFirst ? 9 : 6) : 4;

  const uwU = Math.max(0, toU(parseFloat(usableWasteMinW) || 0));
  const uhU = Math.max(0, toU(parseFloat(usableWasteMinH) || 0));
  const isUsableWasteDimsU = (wU, hU) => {
    const wwU = Math.max(0, wU || 0);
    const hhU = Math.max(0, hU || 0);
    if (autoWorkshopThresholds) {
      const shortReqU = Math.min(uwU, uhU);
      const longReqU = Math.max(uwU, uhU);
      const shortDimU = Math.min(wwU, hhU);
      const longDimU = Math.max(wwU, hhU);
      return (shortDimU + EPSU >= shortReqU) && (longDimU + EPSU >= longReqU);
    }
    return (wwU + EPSU >= uwU) && (hhU + EPSU >= uhU);
  };
  const usableWasteAreaIfUsableU = (wU, hU) => {
    const wwU = Math.max(0, wU || 0);
    const hhU = Math.max(0, hU || 0);
    if (wwU <= 0 || hhU <= 0) return 0;
    return isUsableWasteDimsU(wwU, hhU) ? (wwU * hhU) : 0;
  };
  const usableWasteQualityIfUsableU = (wU, hU) => {
    const wwU = Math.max(0, wU || 0);
    const hhU = Math.max(0, hU || 0);
    if (wwU <= 0 || hhU <= 0 || !isUsableWasteDimsU(wwU, hhU)) return 0;
    return computeUsableRemnantQuality(fromU(wwU), fromU(hhU));
  };

  const usedAreaTotal = () => sheetsOut.reduce((sum, s) => sum + s.rects.reduce((a, r) => a + r.w * r.h, 0), 0);

  while (remaining.length > 0 && sheetsOut.length < maxSheets) {
    if (usableSwU <= 0 || usableShU <= 0) break;
    const sheet = createSheet(sw, sh);
    sheet.strategy = (firstStage === 'horizontal') ? 'strict-2stage-H' : 'strict-2stage-V';
    sheet.solverFamily = 'strict2stage';

    const placedIds = new Set();
    const strips = [];

    // Build item "placement dims" once per item for current sheet grain direction
    const prepared = remaining.map(it => {
      const dims = getItemPlacementDimsStrict2Stage(it, sheetGrainDirection, usableSw, usableSh, firstStage);
      return {
        item: it,
        pw: dims.w,
        ph: dims.h,
        pwU: toU(dims.w),
        phU: toU(dims.h),
        rotated: dims.rotated,
        familyKey: computeRectFamilyLayoutKey(it)
      };
    });

    const primarySizeOfU = (p) => (firstStage === 'horizontal') ? p.phU : p.pwU;
    const crossSizeOfU = (p) => (firstStage === 'horizontal') ? p.pwU : p.phU;
    const primaryLimitU = (firstStage === 'horizontal') ? usableShU : usableSwU;
    const crossLimitU = (firstStage === 'horizontal') ? usableSwU : usableShU;

    const stripSizeCounts = new Map();
    const subSizeCounts = new Map();

    const preparedItemListKeyCache = new WeakMap();
    const preparedFamilyStatsCache = new Map();
    const familySeriesBonusCache = new Map();
    const blockedDimensionPenaltyCache = new Map();
    const preservedLaneBonusCache = new Map();
    const crossEvaluationCache = new Map();
    const stripSimulationCache = new Map();
    const stripEvaluationCache = new Map();
    const setBoundedCache = (cache, key, value, maxSize) => {
      if (cache.size >= maxSize) cache.clear();
      cache.set(key, value);
    };

    const getPreparedItemListKey = (items) => {
      if (!Array.isArray(items) || items.length === 0) return '';
      const cached = preparedItemListKeyCache.get(items);
      if (typeof cached === 'string') return cached;
      let key = '';
      for (let i = 0; i < items.length; i++) {
        const p = items[i];
        if (i > 0) key += '|';
        key += (p && p.item) ? p.item.id : '';
      }
      preparedItemListKeyCache.set(items, key);
      return key;
    };

    const getDimensionSelectorCacheTag = (sizeSelector) => {
      if (sizeSelector === primarySizeOfU) return 'primary';
      if (sizeSelector === crossSizeOfU) return 'cross';
      return 'custom';
    };

    const resetCrossMemoCaches = () => {
      crossEvaluationCache.clear();
      stripSimulationCache.clear();
      stripEvaluationCache.clear();
    };

    const resetStripMemoCaches = () => {
      stripSimulationCache.clear();
      stripEvaluationCache.clear();
    };

    const normalizeCutLinesU = (lines, limitU = crossLimitU) => {
      if (!Array.isArray(lines) || lines.length === 0) return [];
      const maxBound = limitU > 0 ? (limitU - adjacentCutLineToleranceU) : Infinity;
      const buf = [];
      for (let idx = 0; idx < lines.length; idx++) {
        const raw = Number(lines[idx]);
        const line = raw > 0 ? raw : 0;
        if (line > adjacentCutLineToleranceU && line < maxBound) {
          buf.push(Math.round(line / adjacentCutLineToleranceU) * adjacentCutLineToleranceU);
        }
      }
      const len = buf.length;
      if (len <= 1) return buf;
      buf.sort((a, b) => a - b);
      let write = 1;
      for (let read = 1; read < len; read++) {
        if (buf[read] !== buf[write - 1]) buf[write++] = buf[read];
      }
      buf.length = write;
      return buf;
    };

    const buildStripCutLinesUFromSimulation = (simulation) => {
      const details = Array.isArray(simulation && simulation.columnDetails) ? simulation.columnDetails : [];
      let cursorU = 0;
      let bandIndex = 0;
      const cutLines = [];
      for (const detail of details) {
        const bandU = Math.max(0, Number(detail && detail.bandU) || 0);
        if (bandU <= 0) continue;
        const startU = cursorU + (bandIndex > 0 ? kerfU : 0);
        const endU = startU + bandU;
        if (endU < crossLimitU - adjacentCutLineToleranceU) cutLines.push(endU);
        cursorU = endU;
        bandIndex += 1;
      }
      return normalizeCutLinesU(cutLines, crossLimitU);
    };

    const buildStripCutLinesUFromBuiltStrip = (strip) => {
      const subs = (Array.isArray(strip && strip.subStrips) ? strip.subStrips : []).slice().sort((a, b) => {
        const aStartU = (typeof (a && a.startU) === 'number') ? a.startU : toU(a && a.start);
        const bStartU = (typeof (b && b.startU) === 'number') ? b.startU : toU(b && b.start);
        return aStartU - bStartU;
      });
      return normalizeCutLinesU(subs.map(sub => {
        const startU = (typeof (sub && sub.startU) === 'number') ? sub.startU : toU(sub && sub.start);
        const sizeU = (typeof (sub && sub.sizeU) === 'number') ? sub.sizeU : toU(sub && sub.size);
        return startU + sizeU;
      }), crossLimitU);
    };

    const computeStripAdjacentCutLineSourceMetrics = (candidateCutLinesU, referenceCutLinesU) => {
      if (referenceCutLinesU == null) {
        return {
          score: 0,
          mergeScore: 0,
          fragmentPenalty: 0,
          matchCount: 0,
          candidateCount: Array.isArray(candidateCutLinesU) ? candidateCutLinesU.length : 0,
          referenceCount: 0
        };
      }
      const candidate = normalizeCutLinesU(candidateCutLinesU, crossLimitU);
      const reference = normalizeCutLinesU(referenceCutLinesU, crossLimitU);
      return computeAdjacentCutLineAlignmentMetrics(candidate, reference, crossLimitU, adjacentCutLineToleranceU);
    };

    const computeStripAdjacentCutLineSourceScore = (alignment, phase = 'immediate') => {
      const immediate = phase !== 'future';
      const mergeWeight = immediate ? (target === 'production' ? 1.18 : 0.88) : (target === 'production' ? 0.82 : 0.62);
      const fragmentWeight = immediate ? (target === 'production' ? 1.34 : 1.04) : (target === 'production' ? 0.92 : 0.72);
      return (Math.max(0, Number(alignment && alignment.mergeScore) || 0) * mergeWeight)
        - (Math.max(0, Number(alignment && alignment.fragmentPenalty) || 0) * fragmentWeight);
    };

    const getNormalizedCutLineSignatureU = (lines, limitU = crossLimitU) => normalizeCutLinesU(lines, limitU).join('|');

    const selectDiverseBeamEntries = (entries, limit, compareEntries, signatureOfEntry, profileScoreFns) => {
      const ranked = Array.isArray(entries) ? entries.slice().sort(compareEntries) : [];
      const cappedLimit = Math.max(0, Math.min(limit, ranked.length));
      if (cappedLimit <= 0) return [];
      if (ranked.length <= cappedLimit || !Array.isArray(profileScoreFns) || profileScoreFns.length === 0) {
        return ranked.slice(0, cappedLimit);
      }

      const selected = [];
      const selectedEntries = new Set();
      const selectedSignatures = new Set();
      const getSignature = (entry) => {
        const signature = typeof signatureOfEntry === 'function' ? signatureOfEntry(entry) : '';
        return String(signature || '');
      };
      const addEntry = (entry) => {
        if (!entry || selectedEntries.has(entry)) return false;
        selectedEntries.add(entry);
        selected.push(entry);
        const signature = getSignature(entry);
        if (signature) selectedSignatures.add(signature);
        return true;
      };
      const pickNextEntry = (orderedEntries, requireFreshSignature = true) => {
        for (const entry of orderedEntries) {
          if (!entry || selectedEntries.has(entry)) continue;
          const signature = getSignature(entry);
          if (requireFreshSignature && signature && selectedSignatures.has(signature)) continue;
          return addEntry(entry);
        }
        return false;
      };

      addEntry(ranked[0]);

      for (const scoreFn of profileScoreFns) {
        if (selected.length >= cappedLimit || typeof scoreFn !== 'function') break;
        const orderedByProfile = ranked.slice().sort((a, b) => {
          const scoreA = Number(scoreFn(a)) || 0;
          const scoreB = Number(scoreFn(b)) || 0;
          const scoreDiff = scoreB - scoreA;
          if (Math.abs(scoreDiff) > 0.000001) return scoreDiff;
          return compareEntries(a, b);
        });
        if (!pickNextEntry(orderedByProfile, true)) pickNextEntry(orderedByProfile, false);
      }

      while (selected.length < cappedLimit && pickNextEntry(ranked, true)) {}
      while (selected.length < cappedLimit && pickNextEntry(ranked, false)) {}

      selected.sort(compareEntries);
      return selected;
    };

    const buildProjectedCutLinesU = (currentCutLinesU, nextLineU = null) => {
      const projected = Array.isArray(currentCutLinesU) ? currentCutLinesU.slice() : [];
      if (typeof nextLineU === 'number' && Number.isFinite(nextLineU)) projected.push(nextLineU);
      return normalizeCutLinesU(projected, crossLimitU);
    };

    const computeCrossAdjacentCutLineSourceMetrics = (currentCutLinesU, referenceCutLinesU, nextLineU = null) => {
      const projectedCutLinesU = buildProjectedCutLinesU(currentCutLinesU, nextLineU);
      if (referenceCutLinesU == null) {
        return {
          score: 0,
          mergeScore: 0,
          fragmentPenalty: 0,
          matchCount: 0,
          candidateCount: projectedCutLinesU.length,
          referenceCount: 0,
          deltaScore: 0,
          deltaMergeScore: 0,
          deltaFragmentPenalty: 0,
          projectedCutLinesU
        };
      }
      const reference = normalizeCutLinesU(referenceCutLinesU, crossLimitU);
      const current = buildProjectedCutLinesU(currentCutLinesU, null);
      const currentAlignment = computeAdjacentCutLineAlignmentMetrics(current, reference, crossLimitU, adjacentCutLineToleranceU);
      const projectedAlignment = computeAdjacentCutLineAlignmentMetrics(projectedCutLinesU, reference, crossLimitU, adjacentCutLineToleranceU);
      return {
        score: projectedAlignment.score,
        mergeScore: projectedAlignment.mergeScore,
        fragmentPenalty: projectedAlignment.fragmentPenalty,
        matchCount: projectedAlignment.matchCount,
        candidateCount: projectedAlignment.candidateCount,
        referenceCount: projectedAlignment.referenceCount,
        deltaScore: projectedAlignment.score - currentAlignment.score,
        deltaMergeScore: projectedAlignment.mergeScore - currentAlignment.mergeScore,
        deltaFragmentPenalty: projectedAlignment.fragmentPenalty - currentAlignment.fragmentPenalty,
        projectedCutLinesU
      };
    };

    const computeCrossAdjacentCutLineSourceScore = (alignment, phase = 'immediate') => {
      const immediate = phase !== 'future';
      const mergeWeight = immediate ? (target === 'production' ? 1.26 : 0.92) : (target === 'production' ? 0.88 : 0.68);
      const fragmentWeight = immediate ? (target === 'production' ? 1.52 : 1.14) : (target === 'production' ? 1.02 : 0.78);
      const totalWeight = immediate ? (target === 'production' ? 0.30 : 0.22) : (target === 'production' ? 0.18 : 0.12);
      const deltaMerge = Number(alignment && alignment.deltaMergeScore) || 0;
      const deltaFragment = Number(alignment && alignment.deltaFragmentPenalty) || 0;
      const score = Number(alignment && alignment.score) || 0;
      return (deltaMerge * mergeWeight)
        - (deltaFragment * fragmentWeight)
        + (score * totalWeight);
    };

    const rankStripEvaluationsWithReference = (evaluations, referenceCutLinesU) => {
      const hasReference = referenceCutLinesU != null;
      const reference = hasReference ? normalizeCutLinesU(referenceCutLinesU, crossLimitU) : null;
      if (!Array.isArray(evaluations) || evaluations.length <= 1 || !hasReference) {
        return Array.isArray(evaluations) ? evaluations.slice() : [];
      }
      const ranked = evaluations.map(evaluation => {
        const alignment = computeStripAdjacentCutLineSourceMetrics(evaluation && evaluation.cutLinesU, reference);
        return {
          evaluation,
          alignment,
          alignmentScore: computeStripAdjacentCutLineSourceScore(alignment, 'immediate')
        };
      });
      ranked.sort((a, b) => {
        const fragmentDiff = (a.alignment.fragmentPenalty || 0) - (b.alignment.fragmentPenalty || 0);
        if (Math.abs(fragmentDiff) > sharedBandSourceCompareThreshold * 0.75) return fragmentDiff;
        const mergeDiff = (b.alignment.mergeScore || 0) - (a.alignment.mergeScore || 0);
        if (Math.abs(mergeDiff) > sharedBandSourceCompareThreshold * 0.75) return mergeDiff;
        const scoreDiff = (b.alignmentScore || 0) - (a.alignmentScore || 0);
        if (Math.abs(scoreDiff) > sharedBandSourceCompareThreshold * 0.45) return scoreDiff;
        return compareStripCandidateScore(a.evaluation, b.evaluation);
      });
      return ranked.map(entry => entry.evaluation);
    };

    const buildSizeHistogram = (items, sizeSelector) => {
      const histogram = new Map();
      for (const p of (items || [])) {
        const sizeU = sizeSelector(p);
        if (sizeU <= 0) continue;
        const entry = histogram.get(sizeU) || { sizeU, count: 0, area: 0 };
        entry.count += 1;
        entry.area += (p.pwU * p.phU);
        histogram.set(sizeU, entry);
      }
      return Array.from(histogram.values());
    };

    const computeBlockedDimensionPenalty = (items, currentLimitU, futureLimitU, sizeSelector) => {
      if (!Array.isArray(items) || items.length === 0) return 0;
      if (futureLimitU >= currentLimitU - EPSU) return 0;
      const cacheKey = `${getDimensionSelectorCacheTag(sizeSelector)}|${currentLimitU}|${futureLimitU}|${getPreparedItemListKey(items)}`;
      if (blockedDimensionPenaltyCache.has(cacheKey)) return blockedDimensionPenaltyCache.get(cacheKey) || 0;
      let penalty = 0;
      for (const family of buildSizeHistogram(items, sizeSelector)) {
        if (family.sizeU > currentLimitU + EPSU) continue;
        if (family.sizeU <= futureLimitU + EPSU) continue;
        const repetitionFactor = 1 + (Math.min(5, Math.max(0, family.count - 1)) * 0.25);
        penalty += family.area * repetitionFactor;
      }
      setBoundedCache(blockedDimensionPenaltyCache, cacheKey, penalty, 500);
      return penalty;
    };

    const computePreservedLaneBonus = (items, futureLimitU, sizeSelector) => {
      if (!Array.isArray(items) || items.length === 0 || futureLimitU <= 0) return 0;
      const cacheKey = `${getDimensionSelectorCacheTag(sizeSelector)}|${futureLimitU}|${getPreparedItemListKey(items)}`;
      if (preservedLaneBonusCache.has(cacheKey)) return preservedLaneBonusCache.get(cacheKey) || 0;
      let bestBonus = 0;
      for (const family of buildSizeHistogram(items, sizeSelector)) {
        if (family.sizeU > futureLimitU + EPSU) continue;
        const slackU = Math.max(0, futureLimitU - family.sizeU);
        const closeness = 1 - Math.min(1, slackU / Math.max(1, family.sizeU * 2));
        const repetitionFactor = 1 + (Math.min(4, Math.max(0, family.count - 1)) * 0.18);
        const bonus = family.area * closeness * repetitionFactor;
        if (bonus > bestBonus) bestBonus = bonus;
      }
      setBoundedCache(preservedLaneBonusCache, cacheKey, bestBonus, 500);
      return bestBonus;
    };

    const computeFamilySeriesBonus = (items) => {
      if (!Array.isArray(items) || items.length === 0) return 0;
      const cacheKey = getPreparedItemListKey(items);
      if (familySeriesBonusCache.has(cacheKey)) return familySeriesBonusCache.get(cacheKey) || 0;
      const families = new Map();
      for (const p of items) {
        const key = `${primarySizeOfU(p)}x${crossSizeOfU(p)}`;
        families.set(key, (families.get(key) || 0) + 1);
      }
      let bonus = 0;
      for (const count of families.values()) {
        if (count > 1) bonus += (count - 1) * (count - 1);
      }
      setBoundedCache(familySeriesBonusCache, cacheKey, bonus, 400);
      return bonus;
    };

    const isWorkshopLargePrepared = (p) => {
      if (!p || !p.item) return false;
      const sourceW = Math.max(0, Number(p.item.w) || 0);
      const sourceH = Math.max(0, Number(p.item.h) || 0);
      if (sourceW <= 0 || sourceH <= 0) return false;
      const area = sourceW * sourceH;
      const sheetArea = Math.max(1, usableSw * usableSh);
      const shortSide = Math.min(sourceW, sourceH);
      const longSide = Math.max(sourceW, sourceH);
      const areaThreshold = Math.min(950000, sheetArea * 0.13);
      return area >= areaThreshold
        || (longSide >= (Math.max(usableSw, usableSh) * 0.42) && shortSide >= (Math.min(usableSw, usableSh) * 0.22));
    };

    const computeWorkshopBandMetrics = (picked, context = {}) => {
      const pickedList = Array.isArray(picked) ? picked : [];
      if (pickedList.length === 0) {
        return {
          largePieceCount: 0,
          dominantLargeAreaShare: 0,
          isolatedLargePenalty: 0,
          sharedLargeBonus: 0,
          workshopBandScore: 0
        };
      }

      const largePicked = pickedList.filter(isWorkshopLargePrepared);
      if (largePicked.length === 0) {
        return {
          largePieceCount: 0,
          dominantLargeAreaShare: 0,
          isolatedLargePenalty: 0,
          sharedLargeBonus: 0,
          workshopBandScore: 0
        };
      }

      let dominantLargeArea = 0;
      for (const entry of largePicked) dominantLargeArea = Math.max(dominantLargeArea, entry.pwU * entry.phU);

      const dominantLargeAreaShare = dominantLargeArea / strictSheetAreaU2;
      const sameBandCount = Math.max(0, Number(context.sameBandCount) || 0);
      const dominantBandCount = Math.max(0, Number(context.dominantBandCount) || 0);
      const currentBandU = Math.max(0, Number(context.currentBandU) || 0);
      const dominantBandU = Math.max(0, Number(context.dominantBandU) || 0);
      const availableBandU = Math.max(0, Number(context.availableBandU) || 0);
      const leftoverShare = availableBandU > 0 ? Math.max(0, availableBandU - currentBandU) / availableBandU : 0;
      const bandGapRatio = dominantBandU > 0 ? Math.abs(currentBandU - dominantBandU) / dominantBandU : 0;
      const repetitionPressure = dominantBandCount >= 2 ? (1 + (Math.max(0, dominantBandCount - 2) * 0.18)) : 1;

      let isolatedLargePenalty = 0;
      if (pickedList.length === 1 && sameBandCount <= 1) {
        isolatedLargePenalty += dominantLargeAreaShare * (1.12 + (bandGapRatio * 2.8) + (leftoverShare * 0.9)) * repetitionPressure;
      }

      let sharedLargeBonus = 0;
      if (pickedList.length > 1 || sameBandCount > 1 || largePicked.length > 1) {
        sharedLargeBonus += dominantLargeAreaShare
          * (0.78 + Math.min(0.42, Math.max(0, pickedList.length - 1) * 0.16) + Math.min(0.22, Math.max(0, sameBandCount - 1) * 0.10));
      }

      return {
        largePieceCount: largePicked.length,
        dominantLargeAreaShare,
        isolatedLargePenalty,
        sharedLargeBonus,
        workshopBandScore: sharedLargeBonus - isolatedLargePenalty
      };
    };

    const computeSharedBandMetrics = (pieceCount, context = {}) => {
      const selectedPieceCount = Math.max(0, Number(pieceCount) || 0);
      const sameBandCount = Math.max(0, Number(context.sameBandCount) || 0);
      const dominantBandCount = Math.max(0, Number(context.dominantBandCount) || 0);
      const bandAreaShare = Math.max(0, Number(context.bandAreaShare) || 0);
      const currentBandU = Math.max(0, Number(context.currentBandU) || 0);
      const dominantBandU = Math.max(0, Number(context.dominantBandU) || 0);
      const usedPrimaryShare = Math.max(0, Math.min(1, Number(context.usedPrimaryShare) || 0));
      const exactPatternCount = Math.max(0, Number(context.exactPatternCount) || 0);
      const approxPatternCount = Math.max(exactPatternCount, Number(context.approxPatternCount) || 0);
      const cutCount = Math.max(0, Number(context.cutCount) || 0);
      const remainingCompatible = Math.max(0, sameBandCount - selectedPieceCount);
      const bandGapRatio = dominantBandU > 0 ? Math.abs(currentBandU - dominantBandU) / dominantBandU : 0;
      const patternRepeatCount = Math.max(0, exactPatternCount - 1);
      const nearPatternRepeatCount = Math.max(0, approxPatternCount - exactPatternCount);
      const patternSupport = patternRepeatCount + (nearPatternRepeatCount * 0.45);
      const patternRewardFactor = cutCount > 0 && patternSupport > 0
        ? (1.05 + Math.min(0.30, patternSupport * 0.10))
        : 1;
      const patternPenaltyFactor = patternSupport > 0
        ? (1.08 + Math.min(0.40, patternSupport * 0.12))
        : 1;
      let sharedBandFragmentPenalty = 0;
      let sharedBandMergeScore = 0;

      if (selectedPieceCount >= 2) {
        sharedBandMergeScore += bandAreaShare
          * (0.82 + Math.min(0.78, Math.max(0, selectedPieceCount - 1) * 0.24) + Math.min(0.24, remainingCompatible * 0.05))
          * (0.88 + (usedPrimaryShare * 0.24))
          * patternRewardFactor;
      }
      if (selectedPieceCount >= 2 && sameBandCount >= 2) {
        sharedBandMergeScore += bandAreaShare
          * (0.18 + Math.min(0.16, Math.max(0, dominantBandCount - 1) * 0.04))
          * (bandGapRatio <= 0.08 ? 1.08 : 0.96)
          * (patternSupport > 0 ? (1.04 + Math.min(0.20, patternSupport * 0.08)) : 0.98);
      }
      if (selectedPieceCount === 1 && (remainingCompatible > 0 || patternSupport > 0)) {
        sharedBandFragmentPenalty += bandAreaShare
          * (0.96 + Math.min(0.62, remainingCompatible * 0.14) + Math.min(0.24, Math.max(0, dominantBandCount - 2) * 0.06))
          * (1.02 + (bandGapRatio * 0.75))
          * patternPenaltyFactor;
      }
      if (selectedPieceCount === 1 && (sameBandCount >= 2 || approxPatternCount >= 2) && usedPrimaryShare < 0.72) {
        sharedBandFragmentPenalty += bandAreaShare
          * (0.22 + ((0.72 - usedPrimaryShare) * 0.35))
          * (patternSupport > 0 ? patternPenaltyFactor : 1);
      }

      return {
        sharedBandFragmentPenalty,
        sharedBandMergeScore,
        sharedBandScore: sharedBandMergeScore - sharedBandFragmentPenalty
      };
    };

    const preparedFamilyKeyOf = (p) => (p && typeof p.familyKey === 'string') ? p.familyKey : computeRectFamilyLayoutKey(p && p.item ? p.item : p);
    const preparedAreaOf = (p) => Math.max(0, Number(p && p.pwU) || 0) * Math.max(0, Number(p && p.phU) || 0);

    const buildPreparedFamilyStats = (items) => {
      const itemsList = Array.isArray(items) ? items : [];
      const cacheKey = getPreparedItemListKey(itemsList);
      if (preparedFamilyStatsCache.has(cacheKey)) return preparedFamilyStatsCache.get(cacheKey);
      const stats = new Map();
      for (const p of itemsList) {
        const key = preparedFamilyKeyOf(p);
        if (!key) continue;
        const area = preparedAreaOf(p);
        if (area <= 0) continue;
        if (!stats.has(key)) stats.set(key, { count: 0, totalArea: 0, maxArea: 0 });
        const entry = stats.get(key);
        entry.count += 1;
        entry.totalArea += area;
        if (area > entry.maxArea) entry.maxArea = area;
      }
      setBoundedCache(preparedFamilyStatsCache, cacheKey, stats, 400);
      return stats;
    };

    const isRelevantPreparedFamily = (stats) => {
      return !!stats && stats.count >= 2 && stats.maxArea >= (strictSheetAreaU2 * 0.038);
    };

    const buildPreparedBandPresenceCounts = (bands, familyTotals = null) => {
      const bandList = Array.isArray(bands) ? bands : [];
      const counts = new Map();
      const totals = familyTotals instanceof Map ? familyTotals : buildPreparedFamilyStats(bandList.reduce((all, band) => {
        if (Array.isArray(band)) {
          for (const item of band) all.push(item);
        }
        return all;
      }, []));
      for (const band of bandList) {
        const seen = new Set();
        for (const p of (band || [])) {
          const key = preparedFamilyKeyOf(p);
          if (!key || seen.has(key)) continue;
          const stats = totals.get(key);
          if (!isRelevantPreparedFamily(stats)) continue;
          seen.add(key);
        }
        for (const key of seen) counts.set(key, (counts.get(key) || 0) + 1);
      }
      return counts;
    };

    const computePreparedFamilyBandMetrics = (picked, context = {}) => {
      const pickedList = Array.isArray(picked) ? picked : [];
      if (pickedList.length === 0) {
        return {
          familyBandSplitPenalty: 0,
          familyBandCohesionScore: 0,
          familyBandScore: 0,
          repeatedFamilyCount: 0
        };
      }

      const familyTotals = context.familyTotals instanceof Map ? context.familyTotals : buildPreparedFamilyStats(context.candidatePool || pickedList);
      const bandTotals = context.bandTotals instanceof Map ? context.bandTotals : buildPreparedFamilyStats(context.bandPool || pickedList);
      const bandPresenceCounts = context.bandPresenceCounts instanceof Map ? context.bandPresenceCounts : new Map();
      const familyCounts = new Map();
      const familyAreas = new Map();
      let totalArea = 0;

      for (const p of pickedList) {
        const key = preparedFamilyKeyOf(p);
        if (!key) continue;
        const area = preparedAreaOf(p);
        if (area <= 0) continue;
        familyCounts.set(key, (familyCounts.get(key) || 0) + 1);
        familyAreas.set(key, (familyAreas.get(key) || 0) + area);
        totalArea += area;
      }

      let familyBandSplitPenalty = 0;
      let familyBandCohesionScore = 0;
      let repeatedFamilyCount = 0;

      for (const [key, count] of familyCounts.entries()) {
        const totalStats = familyTotals.get(key);
        if (!isRelevantPreparedFamily(totalStats)) continue;

        repeatedFamilyCount += 1;
        const bandCount = Math.max(0, (bandTotals.get(key) && bandTotals.get(key).count) || 0);
        const remainingCount = Math.max(0, totalStats.count - count);
        const presenceCount = Math.max(0, bandPresenceCounts.get(key) || 0);
        const areaShare = totalStats.maxArea / strictSheetAreaU2;
        const dominance = totalArea > 0 ? ((familyAreas.get(key) || 0) / totalArea) : 0;

        if (count >= 2) {
          familyBandCohesionScore += areaShare
            * (0.76 + Math.min(0.34, Math.max(0, count - 1) * 0.14) + Math.min(0.14, Math.max(0, bandCount - count) * 0.05) + Math.min(0.18, Math.max(0, presenceCount - 1) * 0.06))
            * (dominance >= 0.55 ? 1.12 : 1);
        }
        if (count === totalStats.count && totalStats.count >= 2) {
          familyBandCohesionScore += areaShare * (0.26 + Math.min(0.18, totalStats.count * 0.05));
        }
        if (count === 1 && bandCount >= 2) {
          familyBandSplitPenalty += areaShare
            * (1.04 + Math.min(0.44, Math.max(0, bandCount - 1) * 0.12))
            * ((pickedList.length <= 2 || context.singletonBand) ? 1.24 : 1.08);
        }
        if (count === 1 && remainingCount >= 2) {
          familyBandSplitPenalty += areaShare
            * (0.62 + Math.min(0.34, remainingCount * 0.10))
            * (presenceCount >= 2 ? 1.10 : 1);
        } else if (count === 1 && remainingCount >= 1 && presenceCount >= 2 && dominance < 0.55) {
          familyBandSplitPenalty += areaShare * 0.38;
        }
      }

      return {
        familyBandSplitPenalty,
        familyBandCohesionScore,
        familyBandScore: familyBandCohesionScore - familyBandSplitPenalty,
        repeatedFamilyCount
      };
    };

    const evaluateWorkshopStripFlow = (columnDetails) => {
      const details = Array.isArray(columnDetails) ? columnDetails : [];
      if (details.length === 0) {
        return {
          isolatedLargePenalty: 0,
          sharedLargeBonus: 0,
          workshopBandScore: 0,
          sharedBandFragmentPenalty: 0,
          sharedBandMergeScore: 0,
          sharedBandScore: 0
        };
      }

      const bandCounts = new Map();
      for (const detail of details) {
        const bandU = Math.max(0, Number(detail && detail.bandU) || 0);
        if (bandU > 0) bandCounts.set(bandU, (bandCounts.get(bandU) || 0) + 1);
      }

      let dominantBandU = 0;
      let dominantBandCount = 0;
      for (const [bandU, count] of bandCounts.entries()) {
        if (count > dominantBandCount || (count === dominantBandCount && bandU > dominantBandU)) {
          dominantBandU = bandU;
          dominantBandCount = count;
        }
      }
      const patternPresenceCounts = buildBandPatternPresenceCounts(details.map(detail => ({
        exactKey: detail && detail.patternExactKey ? detail.patternExactKey : '',
        approxKey: detail && detail.patternApproxKey ? detail.patternApproxKey : ''
      })));

      let isolatedLargePenalty = 0;
      let sharedLargeBonus = 0;
      let sharedBandFragmentPenalty = 0;
      let sharedBandMergeScore = 0;
      for (const detail of details) {
        isolatedLargePenalty += (detail && detail.isolatedLargePenalty ? detail.isolatedLargePenalty : 0) * 0.55;
        sharedLargeBonus += (detail && detail.sharedLargeBonus ? detail.sharedLargeBonus : 0) * 0.75;
        sharedBandFragmentPenalty += (detail && detail.sharedBandFragmentPenalty ? detail.sharedBandFragmentPenalty : 0) * 0.82;
        sharedBandMergeScore += (detail && detail.sharedBandMergeScore ? detail.sharedBandMergeScore : 0) * 0.88;

        const bandU = Math.max(0, Number(detail && detail.bandU) || 0);
        const selectedCount = bandCounts.get(bandU) || 0;
        const pieceCount = Math.max(0, Number(detail && detail.pieceCount) || 0);
        const patternStats = getBandPatternRepeatStats({
          exactKey: detail && detail.patternExactKey ? detail.patternExactKey : '',
          approxKey: detail && detail.patternApproxKey ? detail.patternApproxKey : ''
        }, patternPresenceCounts);
        const patternCutCount = Math.max(0, Number(detail && detail.patternCutCount) || 0);
        const patternSupport = patternStats.repeatCount + (patternStats.nearRepeatCount * 0.45);
        const areaShare = Math.max(0, Number(detail && detail.areaShare) || 0);
        const bandGapRatio = dominantBandU > 0 ? Math.abs(bandU - dominantBandU) / dominantBandU : 0;
        const repetitionPressure = dominantBandCount >= 2 ? (1 + (Math.max(0, dominantBandCount - 2) * 0.18)) : 1;
        const patternRewardFactor = patternCutCount > 0 && patternSupport > 0
          ? (1.04 + Math.min(0.26, patternSupport * 0.08))
          : 1;
        const patternPenaltyFactor = patternSupport > 0
          ? (1.08 + Math.min(0.34, patternSupport * 0.10))
          : 1;

        if (areaShare > 0) {
          if (pieceCount === 1 && selectedCount === 1 && dominantBandCount >= 2) {
            sharedBandFragmentPenalty += areaShare * (0.88 + (bandGapRatio * 2.8)) * repetitionPressure * 1.08 * patternPenaltyFactor;
          } else if (pieceCount === 1 && (selectedCount >= 2 || patternSupport > 0)) {
            sharedBandFragmentPenalty += areaShare
              * (0.24 + Math.min(0.20, Math.max(0, selectedCount - 1) * 0.06))
              * (patternSupport > 0 ? patternPenaltyFactor : 1);
          } else if (pieceCount > 1) {
            sharedBandMergeScore += areaShare
              * (0.42 + Math.min(0.34, Math.max(0, pieceCount - 1) * 0.10) + Math.min(0.18, Math.max(0, selectedCount - 1) * 0.06))
              * (bandGapRatio <= 0.08 ? 1.08 : 0.96)
              * patternRewardFactor;
          }
        }

        const largePieceCount = Math.max(0, Number(detail && detail.largePieceCount) || 0);
        const dominantLargeAreaShare = Math.max(0, Number(detail && detail.dominantLargeAreaShare) || 0);
        if (largePieceCount <= 0 || dominantLargeAreaShare <= 0) continue;

        if (pieceCount === 1 && selectedCount === 1 && dominantBandCount >= 2) {
          isolatedLargePenalty += dominantLargeAreaShare * (1.20 + (bandGapRatio * 3.40)) * repetitionPressure * 1.22;
        } else if (selectedCount > 1 || pieceCount > 1) {
          sharedLargeBonus += dominantLargeAreaShare
            * (0.36 + Math.min(0.30, Math.max(0, selectedCount - 1) * 0.11) + Math.min(0.18, Math.max(0, pieceCount - 1) * 0.08));
        }
      }

      return {
        isolatedLargePenalty,
        sharedLargeBonus,
        workshopBandScore: sharedLargeBonus - isolatedLargePenalty,
        sharedBandFragmentPenalty,
        sharedBandMergeScore,
        sharedBandScore: sharedBandMergeScore - sharedBandFragmentPenalty
      };
    };

    const buildBestFitStack = (candidates, maxPrimaryU) => {
      const pool = candidates.slice().sort((a, b) => {
        const pa = primarySizeOfU(a);
        const pb = primarySizeOfU(b);
        if (pb !== pa) return pb - pa;
        const areaDiff = (b.pwU * b.phU) - (a.pwU * a.phU);
        if (areaDiff !== 0) return areaDiff;
        const ida = String(a.item && a.item.id);
        const idb = String(b.item && b.item.id);
        if (ida < idb) return -1;
        if (ida > idb) return 1;
        return 0;
      });

      const picked = [];
      let cursorU = 0;

      while (pool.length > 0) {
        const needsKerf = picked.length > 0;
        const startU = cursorU + (needsKerf ? kerfU : 0);
        const availU = maxPrimaryU - startU;
        if (availU <= 0) break;

        let bestIdx = -1;
        let bestPrimaryU = -1;
        for (let i = 0; i < pool.length; i++) {
          const sU = primarySizeOfU(pool[i]);
          if (sU <= availU + EPSU && sU > bestPrimaryU + EPSU) {
            bestPrimaryU = sU;
            bestIdx = i;
          }
        }
        if (bestIdx < 0) break;

        const chosen = pool.splice(bestIdx, 1)[0];
        picked.push(chosen);
        cursorU = startU + bestPrimaryU;
      }

      const areaU2 = picked.reduce((sum, p) => sum + (p.pwU * p.phU), 0);
      return { picked, area: areaU2, usedPrimaryEndU: cursorU };
    };

    const compareImmediateCrossCandidateScore = (a, b) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;

      const familySplitDiff = (a.familyBandSplitPenalty || 0) - (b.familyBandSplitPenalty || 0);
      if (Math.abs(familySplitDiff) > familySourceCompareThreshold) return familySplitDiff;

      const familyCohesionDiff = (b.familyBandCohesionScore || 0) - (a.familyBandCohesionScore || 0);
      if (Math.abs(familyCohesionDiff) > familySourceCompareThreshold) return familyCohesionDiff;

      const familyBandDiff = (b.familyBandScore || 0) - (a.familyBandScore || 0);
      if (Math.abs(familyBandDiff) > familySourceCompareThreshold * 0.75) return familyBandDiff;

      const workshopDiff = (b.workshopBandScore || 0) - (a.workshopBandScore || 0);
      if (Math.abs(workshopDiff) > workshopSourceCompareThreshold) return workshopDiff;

      const sharedBandFragmentDiff = (a.sharedBandFragmentPenalty || 0) - (b.sharedBandFragmentPenalty || 0);
      if (Math.abs(sharedBandFragmentDiff) > sharedBandSourceCompareThreshold) return sharedBandFragmentDiff;

      const sharedBandMergeDiff = (b.sharedBandMergeScore || 0) - (a.sharedBandMergeScore || 0);
      if (Math.abs(sharedBandMergeDiff) > sharedBandSourceCompareThreshold) return sharedBandMergeDiff;

      const sharedBandDiff = (b.sharedBandScore || 0) - (a.sharedBandScore || 0);
      if (Math.abs(sharedBandDiff) > sharedBandSourceCompareThreshold * 0.75) return sharedBandDiff;

      const adjacentFragmentDiff = (a.adjacentFragmentPenalty || 0) - (b.adjacentFragmentPenalty || 0);
      if (Math.abs(adjacentFragmentDiff) > sharedBandSourceCompareThreshold * 0.65) return adjacentFragmentDiff;

      const adjacentMergeDiff = (b.adjacentMergeScore || 0) - (a.adjacentMergeScore || 0);
      if (Math.abs(adjacentMergeDiff) > sharedBandSourceCompareThreshold * 0.65) return adjacentMergeDiff;

      const adjacentScoreDiff = (b.adjacentSourceScore || 0) - (a.adjacentSourceScore || 0);
      if (Math.abs(adjacentScoreDiff) > sharedBandSourceCompareThreshold * 0.38) return adjacentScoreDiff;

      const areaDiff = (b.area || 0) - (a.area || 0);
      if (Math.abs(areaDiff) > EPSU) return areaDiff;

      const ratioDiff = (b.ratio || 0) - (a.ratio || 0);
      if (Math.abs(ratioDiff) > 0.000001) return ratioDiff;

      const blockedDiff = (a.blockedCrossPenalty || 0) - (b.blockedCrossPenalty || 0);
      if (Math.abs(blockedDiff) > EPSU) return blockedDiff;

      const laneDiff = (b.preservedLaneBonus || 0) - (a.preservedLaneBonus || 0);
      if (Math.abs(laneDiff) > EPSU) return laneDiff;

      const familyDiff = (b.familySeriesBonus || 0) - (a.familySeriesBonus || 0);
      if (familyDiff !== 0) return familyDiff;

      const seriesDiff = (b.series || 0) - (a.series || 0);
      if (seriesDiff !== 0) return seriesDiff;

      const reuseDiff = (b.reuse || 0) - (a.reuse || 0);
      if (reuseDiff !== 0) return reuseDiff;

      if (!!a.thinRem !== !!b.thinRem) return a.thinRem ? 1 : -1;

      return (b.crossU || 0) - (a.crossU || 0);
    };

    const buildImmediateCrossCandidateEvaluations = (candidates, stripSizeU, availableCrossU, referenceCutLinesU = null, currentCutLinesU = null) => {
      const referenceSignature = referenceCutLinesU == null ? 'none' : getNormalizedCutLineSignatureU(referenceCutLinesU);
      const currentSignature = getNormalizedCutLineSignatureU(currentCutLinesU);
      const crossCacheKey = `${stripSizeU}|${availableCrossU}|${referenceSignature}|${currentSignature}|${getPreparedItemListKey(candidates)}`;
      if (crossEvaluationCache.has(crossCacheKey)) return crossEvaluationCache.get(crossCacheKey) || [];
      const byCross = new Map();
      for (const p of (candidates || [])) {
        const csU = crossSizeOfU(p);
        if (csU <= 0 || csU > availableCrossU + EPSU) continue;
        if (!byCross.has(csU)) byCross.set(csU, []);
        byCross.get(csU).push(p);
      }

      const evaluations = [];
      let byCrossEntries = Array.from(byCross.entries());
      if (byCrossEntries.length > 32) {
        const bucketLimit = byCrossEntries.length > 80 ? 16 : 24;
        byCrossEntries.sort((a, b) => {
          let areaA = 0;
          for (let i = 0; i < a[1].length; i++) areaA += (a[1][i].pwU * a[1][i].phU);
          let areaB = 0;
          for (let i = 0; i < b[1].length; i++) areaB += (b[1][i].pwU * b[1][i].phU);
          if (areaB !== areaA) return areaB - areaA;
          return b[0] - a[0];
        });
        byCrossEntries = byCrossEntries.slice(0, bucketLimit);
      }
      byCrossEntries.sort((a, b) => b[0] - a[0]);
      let dominantCrossU = 0;
      let dominantCrossCount = 0;
      for (const [csKey, bucket] of byCrossEntries) {
        if (bucket.length > dominantCrossCount || (bucket.length === dominantCrossCount && csKey > dominantCrossU)) {
          dominantCrossU = csKey;
          dominantCrossCount = bucket.length;
        }
      }
      const candidateFamilyTotals = buildPreparedFamilyStats(candidates);
      const crossFamilyPresenceCounts = buildPreparedBandPresenceCounts(byCrossEntries.map(entry => entry[1]), candidateFamilyTotals);
      const preparedCrossBuckets = [];
      for (const [csKey, bucket] of byCrossEntries) {
        const stack = buildBestFitStack(bucket, stripSizeU);
        if (!stack || !Array.isArray(stack.picked) || stack.picked.length === 0) continue;
        preparedCrossBuckets.push({
          csKey,
          bucket,
          stack,
          patternProfile: buildPreparedBandPatternProfile(stack.picked, primarySizeOfU, stripSizeU)
        });
      }
      const crossPatternPresenceCounts = buildBandPatternPresenceCounts(preparedCrossBuckets.map(entry => entry.patternProfile));
      for (const { csKey, bucket, stack, patternProfile } of preparedCrossBuckets) {

        const denom = (csKey * stripSizeU) || 1;
        let ratio = stack.area / denom;
        const leftoverAfterChoiceU = Math.max(0, availableCrossU - csKey);
        const thinRem = leftoverAfterChoiceU > 0 && (leftoverAfterChoiceU + EPSU < minSubU);
        if (thinRem) ratio -= 0.03;

        const reuse = subSizeCounts.get(csKey) || 0;
        ratio += reuse * 0.002;

        const series = Math.min(3, Math.max(0, bucket.length - 1));
        ratio += series * 0.001;

        const futureAvailableCrossU = Math.max(0, availableCrossU - csKey - kerfU);
        const pickedItemIds = Array.isArray(stack.picked) ? stack.picked.map(p => p.item.id) : [];
        const pickedIds = new Set(pickedItemIds);
        const remainingCandidates = (candidates || []).filter(p => !pickedIds.has(p.item.id));
        const blockedCrossPenalty = computeBlockedDimensionPenalty(remainingCandidates, availableCrossU, futureAvailableCrossU, crossSizeOfU);
        const preservedLaneBonus = computePreservedLaneBonus(remainingCandidates, futureAvailableCrossU, crossSizeOfU);
        const familySeriesBonus = computeFamilySeriesBonus(stack.picked);
        const familyBand = computePreparedFamilyBandMetrics(stack.picked, {
          familyTotals: candidateFamilyTotals,
          bandTotals: buildPreparedFamilyStats(bucket),
          bandPresenceCounts: crossFamilyPresenceCounts,
          singletonBand: stack.picked.length <= 1
        });
        const workshopBand = computeWorkshopBandMetrics(stack.picked, {
          sameBandCount: bucket.length,
          dominantBandCount: dominantCrossCount,
          dominantBandU: dominantCrossU,
          currentBandU: csKey,
          availableBandU: availableCrossU
        });
        const patternStats = getBandPatternRepeatStats(patternProfile, crossPatternPresenceCounts);
        const sharedBand = computeSharedBandMetrics(stack.picked.length, {
          sameBandCount: bucket.length,
          dominantBandCount: dominantCrossCount,
          dominantBandU: dominantCrossU,
          currentBandU: csKey,
          bandAreaShare: stack.area / strictSheetAreaU2,
          usedPrimaryShare: stripSizeU > 0 ? (stack.usedPrimaryEndU / stripSizeU) : 0,
          exactPatternCount: patternStats.exactCount,
          approxPatternCount: patternStats.approxCount,
          cutCount: patternProfile.cutCount
        });
        const projectedCutLineU = (crossLimitU - availableCrossU) + csKey;
        const adjacentAlignment = computeCrossAdjacentCutLineSourceMetrics(currentCutLinesU, referenceCutLinesU, projectedCutLineU);
        const adjacentSourceScore = computeCrossAdjacentCutLineSourceScore(adjacentAlignment, 'immediate');
        ratio += (familySeriesBonus * 0.0014 * familyBonusWeight);
        ratio += (familyBand.familyBandScore * crossFamilyImmediateWeight * familyBonusWeight);
        ratio += ((preservedLaneBonus / denom) * 0.16 * laneBonusWeight);
        ratio -= ((blockedCrossPenalty / denom) * 0.28 * blockedPenaltyWeight);
        ratio += (workshopBand.workshopBandScore * (target === 'production' ? 0.26 : 0.16));
        ratio += (sharedBand.sharedBandScore * crossSharedBandImmediateWeight);
        ratio += (adjacentSourceScore * (target === 'production' ? 0.14 : 0.10));

        evaluations.push({
          crossU: csKey,
          stack,
          area: stack.area,
          ratio,
          thinRem,
          reuse,
          series,
          blockedCrossPenalty,
          preservedLaneBonus,
          familySeriesBonus,
          familyBandSplitPenalty: familyBand.familyBandSplitPenalty,
          familyBandCohesionScore: familyBand.familyBandCohesionScore,
          familyBandScore: familyBand.familyBandScore,
          repeatedFamilyCount: familyBand.repeatedFamilyCount,
          pieceCount: stack.picked.length,
          sameBandCount: bucket.length,
          dominantBandCount: dominantCrossCount,
          dominantBandU: dominantCrossU,
          largePieceCount: workshopBand.largePieceCount,
          dominantLargeAreaShare: workshopBand.dominantLargeAreaShare,
          isolatedLargePenalty: workshopBand.isolatedLargePenalty,
          sharedLargeBonus: workshopBand.sharedLargeBonus,
          workshopBandScore: workshopBand.workshopBandScore,
          sharedBandFragmentPenalty: sharedBand.sharedBandFragmentPenalty,
          sharedBandMergeScore: sharedBand.sharedBandMergeScore,
          sharedBandScore: sharedBand.sharedBandScore,
          adjacentFragmentPenalty: adjacentAlignment.fragmentPenalty,
          adjacentMergeScore: adjacentAlignment.mergeScore,
          adjacentSourceScore,
          projectedCutLinesU: adjacentAlignment.projectedCutLinesU,
          patternExactKey: patternProfile.exactKey,
          patternApproxKey: patternProfile.approxKey,
          patternCutCount: patternProfile.cutCount,
          familyKeys: Array.from(new Set(stack.picked.map(preparedFamilyKeyOf).filter(Boolean))),
          remainingCandidates
        });
      }

      evaluations.sort(compareImmediateCrossCandidateScore);
      setBoundedCache(crossEvaluationCache, crossCacheKey, evaluations, 250);
      return evaluations;
    };

    const scoreCrossEvaluationForContinuation = (evaluation, stripSizeU, availableCrossU, referenceCutLinesU = null, currentCutLinesU = null) => {
      const remainingCandidates = Array.isArray(evaluation && evaluation.remainingCandidates) ? evaluation.remainingCandidates : [];
      const futureAvailableCrossU = Math.max(0, availableCrossU - (evaluation.crossU || 0));
      const blockedPrimaryPenalty = computeBlockedDimensionPenalty(remainingCandidates, availableCrossU, futureAvailableCrossU, crossSizeOfU);
      const preservedPrimaryLaneBonus = computePreservedLaneBonus(remainingCandidates, futureAvailableCrossU, crossSizeOfU);
      const stripAreaScaleU2 = Math.max(1, stripSizeU * crossLimitU);
      const projectedCutLinesU = Array.isArray(evaluation && evaluation.projectedCutLinesU)
        ? evaluation.projectedCutLinesU
        : buildProjectedCutLinesU(currentCutLinesU, (crossLimitU - availableCrossU) + (evaluation.crossU || 0));
      const adjacentSourceScore = (typeof (evaluation && evaluation.adjacentSourceScore) === 'number')
        ? evaluation.adjacentSourceScore
        : computeCrossAdjacentCutLineSourceScore(computeCrossAdjacentCutLineSourceMetrics(currentCutLinesU, referenceCutLinesU, (crossLimitU - availableCrossU) + (evaluation.crossU || 0)), 'immediate');
      const future = (futureAvailableCrossU + EPSU >= minSubU && remainingCandidates.length > 0)
        ? buildImmediateCrossCandidateEvaluations(remainingCandidates, stripSizeU, futureAvailableCrossU, referenceCutLinesU, projectedCutLinesU)[0]
        : null;
      const futureAdjacentSourceScore = future ? (future.adjacentSourceScore || 0) : 0;

      const directScore = (evaluation.area || 0)
        + ((evaluation.area || 0) * (evaluation.familyBandScore || 0) * crossFamilyImmediateWeight * familyBonusWeight)
        + ((evaluation.area || 0) * (evaluation.workshopBandScore || 0) * crossWorkshopImmediateWeight)
        + ((evaluation.area || 0) * (evaluation.sharedBandScore || 0) * crossSharedBandImmediateWeight)
        + (stripAreaScaleU2 * adjacentSourceScore * (target === 'production' ? 0.024 : 0.016))
        + ((evaluation.preservedLaneBonus || 0) * 0.12 * laneBonusWeight)
        - ((evaluation.blockedCrossPenalty || 0) * 0.08 * blockedPenaltyWeight);

      const heuristicFutureScore = future
        ? ((future.area || 0) * subStripLookaheadAreaWeight)
          + ((future.area || 0) * (future.familyBandScore || 0) * crossFamilyFutureWeight * familyBonusWeight)
          + ((future.area || 0) * (future.workshopBandScore || 0) * crossWorkshopFutureWeight)
          + ((future.area || 0) * (future.sharedBandScore || 0) * crossSharedBandFutureWeight)
          + (stripAreaScaleU2 * futureAdjacentSourceScore * (target === 'production' ? 0.014 : 0.010))
          + ((future.preservedLaneBonus || 0) * 0.08 * laneBonusWeight)
          - ((future.blockedCrossPenalty || 0) * 0.12 * blockedPenaltyWeight)
        : 0;

      return {
        futureAvailableCrossU,
        remainingCandidates,
        future,
        projectedCutLinesU,
        blockedPrimaryPenalty,
        preservedPrimaryLaneBonus,
        adjacentSourceScore,
        directScore,
        heuristicFutureScore
      };
    };

    const getCrossBeamStateDiversitySignature = (state) => {
      const evaluation = (state && state.firstEvaluation) ? state.firstEvaluation : ((state && state.currentEvaluation) ? state.currentEvaluation : null);
      if (!evaluation) return '';
      return [
        evaluation.crossU || 0,
        evaluation.patternApproxKey || '',
        evaluation.patternCutCount || 0,
        evaluation.sameBandCount || 0,
        getNormalizedCutLineSignatureU(evaluation.projectedCutLinesU)
      ].join('|');
    };

    const getCrossBeamWorkshopProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      return ((evaluation.workshopBandScore || 0) * 1.18)
        + ((evaluation.familyBandScore || 0) * 1.04)
        + ((evaluation.sharedBandScore || 0) * 0.92)
        + ((evaluation.sharedLargeBonus || 0) * 0.72)
        - ((evaluation.familyBandSplitPenalty || 0) * 1.08)
        - ((evaluation.sharedBandFragmentPenalty || 0) * 0.88)
        - ((evaluation.isolatedLargePenalty || 0) * 0.70);
    };

    const getCrossBeamAlignmentProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      const adjacentScore = Number(state && state.currentAdjacentSourceScore) || 0;
      return (adjacentScore * 1.55)
        + ((evaluation.adjacentMergeScore || 0) * 1.08)
        + ((evaluation.sharedBandMergeScore || 0) * 0.62)
        - ((evaluation.adjacentFragmentPenalty || 0) * 1.18)
        - ((evaluation.sharedBandFragmentPenalty || 0) * 0.52);
    };

    const getCrossBeamPatternProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      return ((evaluation.sameBandCount || 0) * 0.36)
        + ((evaluation.dominantBandCount || 0) * 0.32)
        + ((evaluation.familyBandCohesionScore || 0) * 0.54)
        + ((evaluation.familySeriesBonus || 0) * 0.22)
        + ((evaluation.sharedBandMergeScore || 0) * 0.28)
        - ((evaluation.patternCutCount || 0) * 0.24)
        - (Math.max(0, (evaluation.pieceCount || 0) - 3) * 0.10)
        - ((evaluation.familyBandSplitPenalty || 0) * 0.32);
    };

    const getCrossBeamLaneProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      const blockedFutureShare = (Number(state && state.blockedPrimaryPenalty) || 0) / Math.max(1, crossLimitU);
      const preservedFutureShare = (Number(state && state.preservedPrimaryLaneBonus) || 0) / Math.max(1, crossLimitU);
      const blockedCurrentShare = (Number(evaluation.blockedCrossPenalty) || 0) / Math.max(1, crossLimitU);
      const preservedCurrentShare = (Number(evaluation.preservedLaneBonus) || 0) / Math.max(1, crossLimitU);
      return (preservedFutureShare * 1.30)
        + (preservedCurrentShare * 1.05)
        + ((evaluation.sharedBandScore || 0) * 0.38)
        + ((evaluation.sameBandCount || 0) * 0.16)
        - (blockedFutureShare * 1.22)
        - (blockedCurrentShare * 1.05)
        - ((evaluation.patternCutCount || 0) * 0.18);
    };

    const crossBeamDiversityProfiles = [
      getCrossBeamWorkshopProfileScore,
      getCrossBeamAlignmentProfileScore,
      getCrossBeamPatternProfileScore,
      getCrossBeamLaneProfileScore
    ];

    const compareCrossBeamStates = (a, b) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;

      const rankA = (typeof a.rankScore === 'number') ? a.rankScore : -Infinity;
      const rankB = (typeof b.rankScore === 'number') ? b.rankScore : -Infinity;
      const rankDiff = rankB - rankA;
      if (Math.abs(rankDiff) > EPSU) return rankDiff;

      const scoreA = (typeof a.score === 'number') ? a.score : -Infinity;
      const scoreB = (typeof b.score === 'number') ? b.score : -Infinity;
      const scoreDiff = scoreB - scoreA;
      if (Math.abs(scoreDiff) > EPSU) return scoreDiff;

      const areaDiff = (b.area || 0) - (a.area || 0);
      if (Math.abs(areaDiff) > EPSU) return areaDiff;

      const remainingDiff = (a.remainingCandidatesCount || 0) - (b.remainingCandidatesCount || 0);
      if (remainingDiff !== 0) return remainingDiff;

      return compareImmediateCrossCandidateScore(a.firstEvaluation, b.firstEvaluation);
    };

    const runCrossBeamSearch = (candidates, stripSizeU, availableCrossU, initialEvaluations = null, referenceCutLinesU = null, currentCutLinesU = null) => {
      const evaluations = Array.isArray(initialEvaluations) ? initialEvaluations.slice() : buildImmediateCrossCandidateEvaluations(candidates, stripSizeU, availableCrossU, referenceCutLinesU, currentCutLinesU);
      if (evaluations.length === 0) return null;

      const initialTop = evaluations.slice(0, Math.min(subStripBeamCandidatePoolLimit, evaluations.length));
      let frontier = initialTop.map(evaluation => {
        const analysis = scoreCrossEvaluationForContinuation(evaluation, stripSizeU, availableCrossU, referenceCutLinesU, currentCutLinesU);
        return {
          firstEvaluation: evaluation,
          currentEvaluation: evaluation,
          currentCutLinesU: Array.isArray(analysis.projectedCutLinesU) ? analysis.projectedCutLinesU : buildProjectedCutLinesU(currentCutLinesU, null),
          depth: 1,
          score: analysis.directScore,
          rankScore: analysis.directScore + (analysis.heuristicFutureScore * subStripBeamFutureWeight),
          area: evaluation.area || 0,
          currentAdjacentSourceScore: analysis.adjacentSourceScore,
          blockedPrimaryPenalty: analysis.blockedPrimaryPenalty,
          preservedPrimaryLaneBonus: analysis.preservedPrimaryLaneBonus,
          remainingCandidates: analysis.remainingCandidates,
          remainingCandidatesCount: analysis.remainingCandidates.length,
          availableCrossU: analysis.futureAvailableCrossU
        };
      });

      frontier.sort(compareCrossBeamStates);
      frontier = enableSubStripBeamDiversity
        ? selectDiverseBeamEntries(frontier, subStripBeamWidth, compareCrossBeamStates, getCrossBeamStateDiversitySignature, crossBeamDiversityProfiles)
        : frontier.slice(0, Math.min(subStripBeamWidth, frontier.length));
      let bestState = frontier[0] || null;

      for (let depth = 1; depth < subStripBeamDepth; depth++) {
        const expanded = [];

        for (const state of frontier) {
          if (!Array.isArray(state.remainingCandidates) || state.remainingCandidates.length === 0 || state.availableCrossU + EPSU < minSubU) {
            expanded.push(state);
            continue;
          }

          const nextEvaluations = buildImmediateCrossCandidateEvaluations(state.remainingCandidates, stripSizeU, state.availableCrossU, referenceCutLinesU, state.currentCutLinesU);
          if (nextEvaluations.length === 0) {
            expanded.push(state);
            continue;
          }

          const nextTop = nextEvaluations.slice(0, Math.min(subStripBeamCandidatePoolLimit, nextEvaluations.length));
          for (const evaluation of nextTop) {
            const analysis = scoreCrossEvaluationForContinuation(evaluation, stripSizeU, state.availableCrossU, referenceCutLinesU, state.currentCutLinesU);
            const depthWeight = Math.pow(subStripBeamFutureWeight, state.depth);
            const score = state.score + (analysis.directScore * depthWeight);
            const rankScore = score + (analysis.heuristicFutureScore * Math.pow(subStripBeamFutureWeight, state.depth + 1));

            expanded.push({
              firstEvaluation: state.firstEvaluation,
              currentEvaluation: evaluation,
              currentCutLinesU: Array.isArray(analysis.projectedCutLinesU) ? analysis.projectedCutLinesU : state.currentCutLinesU,
              depth: state.depth + 1,
              score,
              rankScore,
              area: state.area + (evaluation.area || 0),
              currentAdjacentSourceScore: analysis.adjacentSourceScore,
              blockedPrimaryPenalty: analysis.blockedPrimaryPenalty,
              preservedPrimaryLaneBonus: analysis.preservedPrimaryLaneBonus,
              remainingCandidates: analysis.remainingCandidates,
              remainingCandidatesCount: analysis.remainingCandidates.length,
              availableCrossU: analysis.futureAvailableCrossU
            });
          }
        }

        if (expanded.length === 0) break;

        expanded.sort(compareCrossBeamStates);
        frontier = enableSubStripBeamDiversity
          ? selectDiverseBeamEntries(expanded, subStripBeamWidth, compareCrossBeamStates, getCrossBeamStateDiversitySignature, crossBeamDiversityProfiles)
          : expanded.slice(0, Math.min(subStripBeamWidth, expanded.length));

        if (frontier[0] && (!bestState || compareCrossBeamStates(frontier[0], bestState) < 0)) {
          bestState = frontier[0];
        }
      }

      return bestState;
    };

    const pickBestCrossCandidate = (candidates, stripSizeU, availableCrossU, referenceCutLinesU = null, currentCutLinesU = null) => {
      const evaluations = buildImmediateCrossCandidateEvaluations(candidates, stripSizeU, availableCrossU, referenceCutLinesU, currentCutLinesU);
      if (evaluations.length === 0) return null;
      if (evaluations.length === 1) return evaluations[0];

      if (enableSubStripBeamSearch) {
        const beamState = runCrossBeamSearch(candidates, stripSizeU, availableCrossU, evaluations, referenceCutLinesU, currentCutLinesU);
        if (beamState && beamState.firstEvaluation) {
          return beamState.firstEvaluation;
        }
      }

      if (candidates.length > 64) {
        return evaluations[0];
      }

      if (candidates.length > 64) {
        return evaluations[0];
      }

      const crossLookaheadLimit = candidates.length > 28
        ? Math.min(2, workshopLookaheadTopCandidates)
        : (candidates.length > 16 ? Math.min(3, workshopLookaheadTopCandidates) : workshopLookaheadTopCandidates);
      const topCandidates = evaluations.slice(0, Math.min(crossLookaheadLimit, evaluations.length));
      let bestEvaluation = topCandidates[0];
      let bestLookaheadScore = -Infinity;

      for (const evaluation of topCandidates) {
        const stripAreaScaleU2 = Math.max(1, stripSizeU * crossLimitU);
        const projectedCutLinesU = Array.isArray(evaluation && evaluation.projectedCutLinesU)
          ? evaluation.projectedCutLinesU
          : buildProjectedCutLinesU(currentCutLinesU, (crossLimitU - availableCrossU) + (evaluation.crossU || 0));
        const currentAdjacentSourceScore = (typeof (evaluation && evaluation.adjacentSourceScore) === 'number')
          ? evaluation.adjacentSourceScore
          : computeCrossAdjacentCutLineSourceScore(computeCrossAdjacentCutLineSourceMetrics(currentCutLinesU, referenceCutLinesU, (crossLimitU - availableCrossU) + (evaluation.crossU || 0)), 'immediate');
        const futureAvailableCrossU = Math.max(0, availableCrossU - evaluation.crossU - kerfU);
        const future = (futureAvailableCrossU + EPSU >= minSubU && evaluation.remainingCandidates.length > 0)
          ? buildImmediateCrossCandidateEvaluations(evaluation.remainingCandidates, stripSizeU, futureAvailableCrossU, referenceCutLinesU, projectedCutLinesU)[0]
          : null;

        const futureArea = future ? future.area : 0;
        const futureFamilyBandScore = future ? (future.familyBandScore || 0) : 0;
        const futureWorkshopBandScore = future ? (future.workshopBandScore || 0) : 0;
        const futureSharedBandScore = future ? (future.sharedBandScore || 0) : 0;
        const futureAdjacentSourceScore = future ? (future.adjacentSourceScore || 0) : 0;
        const lookaheadScore = evaluation.area
          + ((evaluation.area || 0) * (evaluation.familyBandScore || 0) * crossFamilyImmediateWeight * familyBonusWeight)
          + ((evaluation.area || 0) * (evaluation.workshopBandScore || 0) * crossWorkshopImmediateWeight)
          + ((evaluation.area || 0) * (evaluation.sharedBandScore || 0) * crossSharedBandImmediateWeight)
          + (stripAreaScaleU2 * currentAdjacentSourceScore * (target === 'production' ? 0.020 : 0.014))
          + (futureArea * subStripLookaheadAreaWeight)
          + (futureArea * futureFamilyBandScore * crossFamilyFutureWeight * familyBonusWeight)
          + (futureArea * futureWorkshopBandScore * crossWorkshopFutureWeight)
          + (futureArea * futureSharedBandScore * crossSharedBandFutureWeight)
          + (stripAreaScaleU2 * futureAdjacentSourceScore * (target === 'production' ? 0.012 : 0.008))
          + ((evaluation.preservedLaneBonus || 0) * 0.12 * laneBonusWeight)
          + ((future ? (future.preservedLaneBonus || 0) : 0) * 0.08 * laneBonusWeight)
          - ((evaluation.blockedCrossPenalty || 0) * 0.08 * blockedPenaltyWeight)
          - ((future ? (future.blockedCrossPenalty || 0) : 0) * 0.12 * blockedPenaltyWeight);

        if (
          lookaheadScore > bestLookaheadScore + EPSU ||
          (
            Math.abs(lookaheadScore - bestLookaheadScore) <= EPSU &&
            compareImmediateCrossCandidateScore(evaluation, bestEvaluation) < 0
          )
        ) {
          bestLookaheadScore = lookaheadScore;
          bestEvaluation = evaluation;
        }
      }

      return bestEvaluation;
    };

    const shouldPreserveTrailingCrossRemnant = (stripSizeU, availableCrossU, bestCrossCandidate, currentArea, columnDetails) => {
      if (!bestCrossCandidate || !Array.isArray(columnDetails) || columnDetails.length < 3) return false;

      const currentRemnantAreaU2 = usableWasteAreaIfUsableU(availableCrossU, stripSizeU);
      if (currentRemnantAreaU2 <= 0) return false;

      const currentWidthShare = availableCrossU / Math.max(1, crossLimitU);
      const placedAreaShare = Math.max(0, currentArea || 0) / strictSheetAreaU2;
      if (currentWidthShare < (target === 'production' ? 0.27 : 0.33)) return false;
      if (placedAreaShare < (target === 'production' ? 0.16 : 0.20)) return false;

      const currentRemnantAreaShare = currentRemnantAreaU2 / strictSheetAreaU2;
      const currentRemnantQuality = usableWasteQualityIfUsableU(availableCrossU, stripSizeU);
      if (currentRemnantQuality <= 0 && currentRemnantAreaShare < 0.12) return false;

      const nextAvailableCrossU = Math.max(0, availableCrossU - (bestCrossCandidate.crossU || 0));
      const nextRemnantAreaShare = usableWasteAreaIfUsableU(nextAvailableCrossU, stripSizeU) / strictSheetAreaU2;
      const nextRemnantQuality = usableWasteQualityIfUsableU(nextAvailableCrossU, stripSizeU);
      const existingWorkshopFlow = evaluateWorkshopStripFlow(columnDetails);
      const existingFamilyBandScore = columnDetails.reduce((sum, detail) => {
        const score = Number(detail && detail.familyBandScore) || 0;
        return sum + Math.max(0, score);
      }, 0);

      const preserveScore = (currentRemnantAreaShare * (target === 'production' ? 6.4 : 4.4))
        + (currentRemnantQuality * (target === 'production' ? 0.082 : 0.055))
        + (currentWidthShare * (target === 'production' ? 0.95 : 0.70))
        + (existingFamilyBandScore * (target === 'production' ? 0.75 : 0.48) * familyBonusWeight)
        + ((existingWorkshopFlow.workshopBandScore || 0) * (target === 'production' ? 0.65 : 0.42))
        + ((existingWorkshopFlow.sharedBandScore || 0) * (target === 'production' ? 0.58 : 0.36));

      const continueScore = (((bestCrossCandidate.area || 0) / strictSheetAreaU2) * (target === 'production' ? 4.6 : 3.4))
        + ((bestCrossCandidate.familyBandScore || 0) * (target === 'production' ? 1.0 : 0.62) * familyBonusWeight)
        + ((bestCrossCandidate.workshopBandScore || 0) * (target === 'production' ? 0.86 : 0.54))
        + ((bestCrossCandidate.sharedBandScore || 0) * (target === 'production' ? 0.72 : 0.46))
        + (nextRemnantAreaShare * (target === 'production' ? 1.4 : 1.0))
        + (nextRemnantQuality * (target === 'production' ? 0.028 : 0.018));

      return preserveScore > continueScore + (target === 'production' ? 0.12 : 0.18);
    };

    const simulateStripArea = (stripSize, items, referenceCutLinesU = null) => {
      const stripSizeU = stripSize;
      const referenceSignature = referenceCutLinesU == null ? 'none' : getNormalizedCutLineSignatureU(referenceCutLinesU);
      const stripSimulationKey = `${stripSizeU}|${referenceSignature}|${getPreparedItemListKey(items)}`;
      if (stripSimulationCache.has(stripSimulationKey)) return stripSimulationCache.get(stripSimulationKey);
      let remainingFit = items.filter(p => primarySizeOfU(p) <= stripSizeU + EPSU);
      const pickedIds = new Set();
      let cursorCrossSimU = 0;
      let area = 0;
      let columns = 0;
      const columnDetails = [];
      let currentSimCutLinesU = [];
      let usedPrimaryU = 0;

      while (remainingFit.length > 0) {
        const needsKerf = columns > 0;
        const colStartU = cursorCrossSimU + (needsKerf ? kerfU : 0);
        const availableCrossU = crossLimitU - colStartU;
        if (availableCrossU <= 0) break;

        const bestCrossCandidate = pickBestCrossCandidate(remainingFit, stripSizeU, availableCrossU, referenceCutLinesU, currentSimCutLinesU);
        if (!bestCrossCandidate || bestCrossCandidate.area <= EPSU) break;
        if (shouldPreserveTrailingCrossRemnant(stripSizeU, availableCrossU, bestCrossCandidate, area, columnDetails)) break;

        area += bestCrossCandidate.area;
        columns += 1;
        cursorCrossSimU = colStartU + bestCrossCandidate.crossU;
        const pickedStack = (bestCrossCandidate.stack && Array.isArray(bestCrossCandidate.stack.picked)) ? bestCrossCandidate.stack.picked : [];
        const columnUsedPrimaryU = Math.max(0, Number(bestCrossCandidate && bestCrossCandidate.stack && bestCrossCandidate.stack.usedPrimaryEndU) || 0);
        if (columnUsedPrimaryU > usedPrimaryU) usedPrimaryU = columnUsedPrimaryU;
        columnDetails.push({
          bandU: bestCrossCandidate.crossU || 0,
          pieceCount: pickedStack.length,
          sameBandCount: bestCrossCandidate.sameBandCount || 0,
          dominantBandCount: bestCrossCandidate.dominantBandCount || 0,
          area: bestCrossCandidate.area || 0,
          areaShare: (bestCrossCandidate.area || 0) / strictSheetAreaU2,
          largePieceCount: bestCrossCandidate.largePieceCount || 0,
          dominantLargeAreaShare: bestCrossCandidate.dominantLargeAreaShare || 0,
          isolatedLargePenalty: bestCrossCandidate.isolatedLargePenalty || 0,
          sharedLargeBonus: bestCrossCandidate.sharedLargeBonus || 0,
          workshopBandScore: bestCrossCandidate.workshopBandScore || 0,
          sharedBandFragmentPenalty: bestCrossCandidate.sharedBandFragmentPenalty || 0,
          sharedBandMergeScore: bestCrossCandidate.sharedBandMergeScore || 0,
          sharedBandScore: bestCrossCandidate.sharedBandScore || 0,
          patternExactKey: bestCrossCandidate.patternExactKey || '',
          patternApproxKey: bestCrossCandidate.patternApproxKey || '',
          patternCutCount: bestCrossCandidate.patternCutCount || 0,
          familyBandSplitPenalty: bestCrossCandidate.familyBandSplitPenalty || 0,
          familyBandCohesionScore: bestCrossCandidate.familyBandCohesionScore || 0,
          familyBandScore: bestCrossCandidate.familyBandScore || 0,
          familyKeys: Array.from(new Set(pickedStack.map(preparedFamilyKeyOf).filter(Boolean)))
        });
        for (const picked of pickedStack) {
          pickedIds.add(picked.item.id);
        }
        currentSimCutLinesU = Array.isArray(bestCrossCandidate.projectedCutLinesU)
          ? bestCrossCandidate.projectedCutLinesU.slice()
          : buildProjectedCutLinesU(currentSimCutLinesU, colStartU + (bestCrossCandidate.crossU || 0));
        remainingFit = bestCrossCandidate.remainingCandidates.slice();
      }

      const effectiveStripPrimaryU = Math.max(0, Math.min(stripSizeU, usedPrimaryU || stripSizeU));
      const leftoverCrossU = crossLimitU - cursorCrossSimU;
      const thinRemainder = leftoverCrossU > 0 && (leftoverCrossU + EPSU < minSubU);
      const usableWasteArea = usableWasteAreaIfUsableU(leftoverCrossU, effectiveStripPrimaryU);
      const usableWasteQuality = usableWasteQualityIfUsableU(leftoverCrossU, effectiveStripPrimaryU);
      const trailingRemnantAreaShare = usableWasteArea / strictSheetAreaU2;
      const trailingRemnantWidthShare = leftoverCrossU / Math.max(1, crossLimitU);
      const trailingRemnantScore = (trailingRemnantAreaShare * (target === 'production' ? 1.24 : 0.92))
        + (usableWasteQuality * (target === 'production' ? 0.022 : 0.016))
        + (trailingRemnantWidthShare * (target === 'production' ? 0.38 : 0.24))
        - ((thinRemainder ? 1 : 0) * (target === 'production' ? 0.14 : 0.10));
      const remainingItems = (items || []).filter(p => !pickedIds.has(p.item.id));
      const placedItems = (items || []).filter(p => pickedIds.has(p.item.id));
      const workshopFlow = evaluateWorkshopStripFlow(columnDetails);
      const familyBandPresenceCounts = new Map();
      let familyBandSplitPenalty = 0;
      let familyBandCohesionScore = 0;
      for (const detail of columnDetails) {
        familyBandSplitPenalty += (detail && detail.familyBandSplitPenalty ? detail.familyBandSplitPenalty : 0) * 0.72;
        familyBandCohesionScore += (detail && detail.familyBandCohesionScore ? detail.familyBandCohesionScore : 0) * 0.86;
        for (const key of (detail && Array.isArray(detail.familyKeys) ? detail.familyKeys : [])) {
          if (!key) continue;
          familyBandPresenceCounts.set(key, (familyBandPresenceCounts.get(key) || 0) + 1);
        }
      }
      const stripFamilyBand = computePreparedFamilyBandMetrics(placedItems, {
        familyTotals: buildPreparedFamilyStats(items),
        bandPresenceCounts: familyBandPresenceCounts,
        singletonBand: placedItems.length <= 1
      });
      familyBandSplitPenalty += stripFamilyBand.familyBandSplitPenalty;
      familyBandCohesionScore += stripFamilyBand.familyBandCohesionScore;
      const familyBandScore = familyBandCohesionScore - familyBandSplitPenalty;
      const simulation = {
        area,
        columns,
        usedPrimaryU: effectiveStripPrimaryU,
        leftoverCrossU,
        leftoverCross: fromU(leftoverCrossU),
        thinRemainder,
        usableWasteArea,
        usableWasteQuality,
        remainingFitItems: remainingFit.slice(),
        remainingItems,
        placedItems,
        columnDetails,
        isolatedLargePenalty: workshopFlow.isolatedLargePenalty,
        sharedLargeBonus: workshopFlow.sharedLargeBonus,
        workshopBandScore: workshopFlow.workshopBandScore,
        sharedBandFragmentPenalty: workshopFlow.sharedBandFragmentPenalty,
        sharedBandMergeScore: workshopFlow.sharedBandMergeScore,
        sharedBandScore: workshopFlow.sharedBandScore,
        familyBandSplitPenalty,
        familyBandCohesionScore,
        familyBandScore,
        trailingRemnantScore
      };
      setBoundedCache(stripSimulationCache, stripSimulationKey, simulation, 200);
      return simulation;
    };

    const buildStripSizeCandidates = (candidates, availablePrimaryU) => {
      const hist = new Map();
      for (const p of (candidates || [])) {
        const sU = primarySizeOfU(p);
        if (sU > availablePrimaryU + EPSU) continue;
        const v = hist.get(sU) || 0;
        hist.set(sU, v + (p.pwU * p.phU));
      }

      let sizesByArea = Array.from(hist.entries())
        .sort((a, b) => b[1] - a[1])
        .map(e => e[0]);

      if (sizesByArea.length === 0) return { hist, sizes: [] };

      const largeStripPool = candidates.length > 32;
      const hugeStripPool = candidates.length > 64;
      sizesByArea = sizesByArea.slice(0, hugeStripPool ? 5 : (largeStripPool ? 6 : (target === 'production' ? (carpenterFirst ? 12 : 10) : 8)));
      const maxS = Math.max(...candidates.map(p => primarySizeOfU(p)));
      if (!sizesByArea.includes(maxS) && maxS <= availablePrimaryU + EPSU) sizesByArea.push(maxS);

      const sizesSet = new Set(sizesByArea.filter(s => s > 0 && s <= availablePrimaryU + EPSU));

      // "Stolarskie" pasy: pozwól na pas większy niż pojedyncza formatka,
      // aby można było ułożyć 2-3 różne wysokości/szerokości w stosie w tej samej kolumnie.
      // Ograniczamy bazę kombinacji dla większych zleceń, aby uniknąć wybuchu O(m^3).
      if (!hugeStripPool) {
        const comboBase = sizesByArea.slice(0, largeStripPool ? 4 : (target === 'production' ? (carpenterFirst ? 5 : 4) : 4));
        for (let i = 0; i < comboBase.length; i++) {
          for (let j = i; j < comboBase.length; j++) {
            const s2 = comboBase[i] + comboBase[j] + kerfU;
            if (s2 <= availablePrimaryU + EPSU) sizesSet.add(Math.round(s2));
            if (!largeStripPool) {
              for (let k = j; k < comboBase.length; k++) {
                const s3 = comboBase[i] + comboBase[j] + comboBase[k] + 2 * kerfU;
                if (s3 <= availablePrimaryU + EPSU) sizesSet.add(Math.round(s3));
              }
            }
          }
        }
      }

      let sizes = Array.from(sizesSet).filter(s => s > 0 && s <= availablePrimaryU + EPSU).sort((a, b) => b - a);
      if (hugeStripPool && sizes.length > 6) {
        sizes = sizes.slice(0, 6);
      } else if (largeStripPool && sizes.length > 12) {
        sizes = sizes.slice(0, 12);
      }

      return { hist, sizes };
    };

    const compareStripCandidateScore = (a, b) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;

      const familySplitDiff = (a.familyBandSplitPenalty || 0) - (b.familyBandSplitPenalty || 0);
      if (Math.abs(familySplitDiff) > familySourceCompareThreshold) return familySplitDiff;

      const familyCohesionDiff = (b.familyBandCohesionScore || 0) - (a.familyBandCohesionScore || 0);
      if (Math.abs(familyCohesionDiff) > familySourceCompareThreshold) return familyCohesionDiff;

      const familyBandDiff = (b.familyBandScore || 0) - (a.familyBandScore || 0);
      if (Math.abs(familyBandDiff) > familySourceCompareThreshold * 0.75) return familyBandDiff;

      const workshopDiff = (b.workshopBandScore || 0) - (a.workshopBandScore || 0);
      if (Math.abs(workshopDiff) > workshopSourceCompareThreshold) return workshopDiff;

      const sharedBandFragmentDiff = (a.sharedBandFragmentPenalty || 0) - (b.sharedBandFragmentPenalty || 0);
      if (Math.abs(sharedBandFragmentDiff) > sharedBandSourceCompareThreshold) return sharedBandFragmentDiff;

      const sharedBandMergeDiff = (b.sharedBandMergeScore || 0) - (a.sharedBandMergeScore || 0);
      if (Math.abs(sharedBandMergeDiff) > sharedBandSourceCompareThreshold) return sharedBandMergeDiff;

      const sharedBandDiff = (b.sharedBandScore || 0) - (a.sharedBandScore || 0);
      if (Math.abs(sharedBandDiff) > sharedBandSourceCompareThreshold * 0.75) return sharedBandDiff;

      const trailingRemnantDiff = (b.trailingRemnantScore || 0) - (a.trailingRemnantScore || 0);
      if (Math.abs(trailingRemnantDiff) > (target === 'production' ? 0.055 : 0.08)) return trailingRemnantDiff;

      const areaBand = Math.max(a.stripRectArea || 0, b.stripRectArea || 0) * 0.002;
      const areaDiff = (b.area || 0) - (a.area || 0);
      if (Math.abs(areaDiff) > areaBand) return areaDiff;

      const ratioDiff = (b.ratio || 0) - (a.ratio || 0);
      if (Math.abs(ratioDiff) > 0.000001) return ratioDiff;

      const blockedDiff = (a.blockedCrossPenalty || 0) - (b.blockedCrossPenalty || 0);
      if (Math.abs(blockedDiff) > EPSU) return blockedDiff;

      const laneDiff = (b.preservedLaneBonus || 0) - (a.preservedLaneBonus || 0);
      if (Math.abs(laneDiff) > EPSU) return laneDiff;

      const familyDiff = (b.familySeriesBonus || 0) - (a.familySeriesBonus || 0);
      if (familyDiff !== 0) return familyDiff;

      const wasteBand = Math.max(a.stripRectArea || 0, b.stripRectArea || 0) * 0.001;
      const wasteDiff = (a.stripWasteArea || 0) - (b.stripWasteArea || 0);
      if (Math.abs(wasteDiff) > wasteBand) return wasteDiff;

      const leftoverDiff = (a.leftoverCrossU || 0) - (b.leftoverCrossU || 0);
      if (Math.abs(leftoverDiff) > EPSU) return leftoverDiff;

      const reuseDiff = (b.reuse || 0) - (a.reuse || 0);
      if (reuseDiff !== 0) return reuseDiff;

      if (!!a.isCombo !== !!b.isCombo) return a.isCombo ? 1 : -1;
      if (!!a.thinRem !== !!b.thinRem) return a.thinRem ? 1 : -1;

      const qualityDiff = (b.usableWasteQuality || 0) - (a.usableWasteQuality || 0);
      if (Math.abs(qualityDiff) > 0.000001) return qualityDiff;

      const usableDiff = (b.usableWasteArea || 0) - (a.usableWasteArea || 0);
      if (usableDiff !== 0) return usableDiff;

      return (b.sizeU || 0) - (a.sizeU || 0);
    };

    const evaluateStripCandidates = (candidates, availablePrimaryU, referenceCutLinesU = null) => {
      const referenceSignature = referenceCutLinesU == null ? 'none' : getNormalizedCutLineSignatureU(referenceCutLinesU);
      const stripEvaluationKey = `${availablePrimaryU}|${referenceSignature}|${getPreparedItemListKey(candidates)}`;
      if (stripEvaluationCache.has(stripEvaluationKey)) return stripEvaluationCache.get(stripEvaluationKey) || [];
      const { hist, sizes } = buildStripSizeCandidates(candidates, availablePrimaryU);
      const evaluations = [];

      for (const s of sizes) {
        const sim = simulateStripArea(s, candidates, referenceCutLinesU);
        if (!sim || sim.area <= EPS) continue;

        const effectiveSizeU = Math.max(0, Number(sim.usedPrimaryU) || 0) || s;
        const denom = (effectiveSizeU * crossLimitU) || 1;
        let ratio = sim.area / denom;
        const isCombo = !hist.has(s);
        const thinRem = !!sim.thinRemainder;
        const reuse = stripSizeCounts.get(effectiveSizeU) || stripSizeCounts.get(s) || 0;
        const stripRectArea = effectiveSizeU * crossLimitU;
        const stripWasteArea = Math.max(0, stripRectArea - sim.area);
        const leftoverCrossU = Math.max(0, sim.leftoverCrossU || 0);
        const futureCrossAvailableU = Math.max(0, leftoverCrossU - ((sim.columns || 0) > 0 ? kerfU : 0));
        const remainingFitItems = Array.isArray(sim.remainingFitItems) ? sim.remainingFitItems : [];
        const blockedCrossPenalty = computeBlockedDimensionPenalty(remainingFitItems, crossLimitU, futureCrossAvailableU, crossSizeOfU);
        const preservedLaneBonus = computePreservedLaneBonus(remainingFitItems, futureCrossAvailableU, crossSizeOfU);
        const familySeriesBonus = computeFamilySeriesBonus(sim.placedItems);
        const cutLinesU = buildStripCutLinesUFromSimulation(sim);
        ratio += (familySeriesBonus * 0.0011 * familyBonusWeight);
        ratio += ((sim.familyBandScore || 0) * stripFamilyImmediateWeight * familyBonusWeight);
        ratio += ((sim.sharedBandScore || 0) * stripSharedBandImmediateWeight);
        ratio += ((sim.trailingRemnantScore || 0) * (target === 'production' ? 0.32 : 0.22));
        ratio += ((preservedLaneBonus / denom) * 0.12 * laneBonusWeight);
        ratio -= ((blockedCrossPenalty / denom) * 0.18 * blockedPenaltyWeight);
        ratio += ((sim.workshopBandScore || 0) * (target === 'production' ? 0.22 : 0.12));

        evaluations.push({
          sizeU: effectiveSizeU,
          plannedSizeU: s,
          sim,
          area: sim.area,
          ratio,
          isCombo,
          thinRem,
          reuse,
          stripRectArea,
          stripWasteArea,
          leftoverCrossU,
          blockedCrossPenalty,
          preservedLaneBonus,
          familySeriesBonus,
          usableWasteArea: sim.usableWasteArea || 0,
          usableWasteQuality: sim.usableWasteQuality || 0,
          isolatedLargePenalty: sim.isolatedLargePenalty || 0,
          sharedLargeBonus: sim.sharedLargeBonus || 0,
          workshopBandScore: sim.workshopBandScore || 0,
          sharedBandFragmentPenalty: sim.sharedBandFragmentPenalty || 0,
          sharedBandMergeScore: sim.sharedBandMergeScore || 0,
          sharedBandScore: sim.sharedBandScore || 0,
          familyBandSplitPenalty: sim.familyBandSplitPenalty || 0,
          familyBandCohesionScore: sim.familyBandCohesionScore || 0,
          familyBandScore: sim.familyBandScore || 0,
          trailingRemnantScore: sim.trailingRemnantScore || 0,
          cutLinesU
        });
      }

      evaluations.sort(compareStripCandidateScore);
      setBoundedCache(stripEvaluationCache, stripEvaluationKey, evaluations, 100);
      return evaluations;
    };

    const estimateBestFollowUpStrip = (candidates, availablePrimaryU, referenceCutLinesU = null) => {
      if (!Array.isArray(candidates) || candidates.length === 0) return null;
      if (availablePrimaryU + EPSU < minStripU) return null;
      const evaluations = evaluateStripCandidates(candidates, availablePrimaryU, referenceCutLinesU);
      if (evaluations.length === 0) return null;
      const ranked = rankStripEvaluationsWithReference(evaluations, referenceCutLinesU);
      return ranked.length > 0 ? ranked[0] : evaluations[0];
    };

    const scoreStripEvaluationForContinuation = (evaluation, availablePrimaryU, referenceCutLinesU = null) => {
      const remainingItems = Array.isArray(evaluation && evaluation.sim && evaluation.sim.remainingItems) ? evaluation.sim.remainingItems : [];
      const futureAvailablePrimaryU = Math.max(0, availablePrimaryU - (evaluation.sizeU || 0) - kerfU);
      const blockedPrimaryPenalty = computeBlockedDimensionPenalty(remainingItems, availablePrimaryU, futureAvailablePrimaryU, primarySizeOfU);
      const preservedPrimaryLaneBonus = computePreservedLaneBonus(remainingItems, futureAvailablePrimaryU, primarySizeOfU);
      const adjacentAlignment = computeStripAdjacentCutLineSourceMetrics(evaluation && evaluation.cutLinesU, referenceCutLinesU);
      const adjacentSourceScore = computeStripAdjacentCutLineSourceScore(adjacentAlignment, 'immediate');
      const future = (futureAvailablePrimaryU + EPSU >= minStripU && remainingItems.length > 0)
        ? estimateBestFollowUpStrip(remainingItems, futureAvailablePrimaryU, evaluation && evaluation.cutLinesU)
        : null;
      const futureAdjacentAlignment = future
        ? computeStripAdjacentCutLineSourceMetrics(future.cutLinesU, evaluation && evaluation.cutLinesU)
        : null;
      const futureAdjacentSourceScore = computeStripAdjacentCutLineSourceScore(futureAdjacentAlignment, 'future');

      const directScore = (evaluation.area || 0)
        + ((evaluation.area || 0) * (evaluation.familyBandScore || 0) * stripFamilyImmediateWeight * familyBonusWeight)
        + ((evaluation.area || 0) * (evaluation.workshopBandScore || 0) * stripWorkshopImmediateWeight)
        + ((evaluation.area || 0) * (evaluation.sharedBandScore || 0) * stripSharedBandImmediateWeight)
        + (strictSheetAreaU2 * adjacentSourceScore * (target === 'production' ? 0.040 : 0.026))
        + (strictSheetAreaU2 * (evaluation.trailingRemnantScore || 0) * (target === 'production' ? 0.065 : 0.045))
        + ((evaluation.usableWasteArea || 0) * 0.05)
        + ((evaluation.usableWasteQuality || 0) * 0.08)
        + ((evaluation.preservedLaneBonus || 0) * 0.05 * laneBonusWeight)
        + (preservedPrimaryLaneBonus * (target === 'production' ? 0.26 : 0.16) * laneBonusWeight)
        - ((evaluation.blockedCrossPenalty || 0) * 0.04 * blockedPenaltyWeight)
        - (blockedPrimaryPenalty * (target === 'production' ? 0.42 : 0.28) * blockedPenaltyWeight);

      const heuristicFutureScore = future
        ? ((future.area || 0) * stripLookaheadAreaWeight)
          + ((future.area || 0) * (future.familyBandScore || 0) * stripFamilyFutureWeight * familyBonusWeight)
          + ((future.area || 0) * (future.workshopBandScore || 0) * stripWorkshopFutureWeight)
          + ((future.area || 0) * (future.sharedBandScore || 0) * stripSharedBandFutureWeight)
          + (strictSheetAreaU2 * futureAdjacentSourceScore * (target === 'production' ? 0.022 : 0.015))
          + (strictSheetAreaU2 * (future.trailingRemnantScore || 0) * (target === 'production' ? 0.032 : 0.022))
          + ((future.usableWasteArea || 0) * 0.02)
          + ((future.usableWasteQuality || 0) * 0.03)
          + ((future.preservedLaneBonus || 0) * 0.03 * laneBonusWeight)
          - ((future.blockedCrossPenalty || 0) * 0.03 * blockedPenaltyWeight)
        : 0;

      return {
        remainingItems,
        futureAvailablePrimaryU,
        blockedPrimaryPenalty,
        preservedPrimaryLaneBonus,
        future,
        adjacentAlignment,
        adjacentSourceScore,
        directScore,
        heuristicFutureScore
      };
    };

    const getStripBeamStateDiversitySignature = (state) => {
      const evaluation = (state && state.firstEvaluation) ? state.firstEvaluation : ((state && state.currentEvaluation) ? state.currentEvaluation : null);
      if (!evaluation) return '';
      return [
        evaluation.plannedSizeU || 0,
        evaluation.sizeU || 0,
        evaluation.isCombo ? 1 : 0,
        evaluation.thinRem ? 1 : 0,
        getNormalizedCutLineSignatureU(evaluation.cutLinesU)
      ].join('|');
    };

    const getStripBeamWorkshopProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      return ((evaluation.workshopBandScore || 0) * 1.22)
        + ((evaluation.familyBandScore || 0) * 1.08)
        + ((evaluation.sharedBandScore || 0) * 0.96)
        + ((evaluation.sharedLargeBonus || 0) * 0.78)
        - ((evaluation.familyBandSplitPenalty || 0) * 1.12)
        - ((evaluation.sharedBandFragmentPenalty || 0) * 0.90)
        - ((evaluation.isolatedLargePenalty || 0) * 0.74);
    };

    const getStripBeamAlignmentProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      const adjacentScore = Number(state && state.currentAdjacentSourceScore) || 0;
      return (adjacentScore * 1.62)
        + ((evaluation.sharedBandMergeScore || 0) * 0.86)
        + ((evaluation.familyBandCohesionScore || 0) * 0.34)
        - ((evaluation.sharedBandFragmentPenalty || 0) * 0.82)
        - ((evaluation.familyBandSplitPenalty || 0) * 0.38);
    };

    const getStripBeamRemnantProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      const blockedPrimaryShare = (Number(state && state.blockedPrimaryPenalty) || 0) / Math.max(1, primaryLimitU);
      const preservedPrimaryShare = (Number(state && state.preservedPrimaryLaneBonus) || 0) / Math.max(1, primaryLimitU);
      const blockedCrossShare = (Number(evaluation.blockedCrossPenalty) || 0) / Math.max(1, crossLimitU);
      const preservedCrossShare = (Number(evaluation.preservedLaneBonus) || 0) / Math.max(1, crossLimitU);
      const usableWasteAreaShare = (Number(evaluation.usableWasteArea) || 0) / strictSheetAreaU2;
      return ((evaluation.trailingRemnantScore || 0) * 1.58)
        + ((evaluation.usableWasteQuality || 0) * 0.12)
        + (usableWasteAreaShare * 1.18)
        + (preservedPrimaryShare * 0.92)
        + (preservedCrossShare * 0.68)
        - (blockedPrimaryShare * 1.08)
        - (blockedCrossShare * 0.72);
    };

    const getStripBeamFlowProfileScore = (state) => {
      const evaluation = (state && state.currentEvaluation) ? state.currentEvaluation : ((state && state.firstEvaluation) ? state.firstEvaluation : null);
      if (!evaluation) return -Infinity;
      const blockedPrimaryShare = (Number(state && state.blockedPrimaryPenalty) || 0) / Math.max(1, primaryLimitU);
      const preservedPrimaryShare = (Number(state && state.preservedPrimaryLaneBonus) || 0) / Math.max(1, primaryLimitU);
      const blockedCrossShare = (Number(evaluation.blockedCrossPenalty) || 0) / Math.max(1, crossLimitU);
      const preservedCrossShare = (Number(evaluation.preservedLaneBonus) || 0) / Math.max(1, crossLimitU);
      const columnPenalty = Math.max(0, (((evaluation.sim && evaluation.sim.columns) || 0) - 2));
      return (preservedPrimaryShare * 1.12)
        + (preservedCrossShare * 0.82)
        + ((evaluation.familySeriesBonus || 0) * 0.28)
        + ((evaluation.familyBandCohesionScore || 0) * 0.58)
        + ((evaluation.sharedBandMergeScore || 0) * 0.36)
        - (blockedPrimaryShare * 1.15)
        - (blockedCrossShare * 0.86)
        - (columnPenalty * 0.14)
        - ((evaluation.sharedBandFragmentPenalty || 0) * 0.32);
    };

    const stripBeamDiversityProfiles = [
      getStripBeamWorkshopProfileScore,
      getStripBeamAlignmentProfileScore,
      getStripBeamRemnantProfileScore,
      getStripBeamFlowProfileScore
    ];

    const compareStripBeamStates = (a, b) => {
      if (!a && !b) return 0;
      if (!a) return 1;
      if (!b) return -1;

      const rankA = (typeof a.rankScore === 'number') ? a.rankScore : -Infinity;
      const rankB = (typeof b.rankScore === 'number') ? b.rankScore : -Infinity;
      const rankDiff = rankB - rankA;
      if (Math.abs(rankDiff) > EPS) return rankDiff;

      const scoreA = (typeof a.score === 'number') ? a.score : -Infinity;
      const scoreB = (typeof b.score === 'number') ? b.score : -Infinity;
      const scoreDiff = scoreB - scoreA;
      if (Math.abs(scoreDiff) > EPS) return scoreDiff;

      const areaDiff = (b.area || 0) - (a.area || 0);
      if (Math.abs(areaDiff) > EPSU) return areaDiff;

      const remainingDiff = (a.remainingItemsCount || 0) - (b.remainingItemsCount || 0);
      if (remainingDiff !== 0) return remainingDiff;

      return compareStripCandidateScore(a.firstEvaluation, b.firstEvaluation);
    };

    const runStripBeamSearch = (candidates, availablePrimaryU, initialEvaluations = null, referenceCutLinesU = null) => {
      const evaluations = Array.isArray(initialEvaluations) ? initialEvaluations.slice() : evaluateStripCandidates(candidates, availablePrimaryU, referenceCutLinesU);
      if (evaluations.length === 0) return null;

      const initialTop = evaluations.slice(0, Math.min(stripBeamCandidatePoolLimit, evaluations.length));
      let frontier = initialTop.map(evaluation => {
        const analysis = scoreStripEvaluationForContinuation(evaluation, availablePrimaryU, referenceCutLinesU);
        return {
          firstEvaluation: evaluation,
          currentEvaluation: evaluation,
          currentCutLinesU: Array.isArray(evaluation && evaluation.cutLinesU) ? evaluation.cutLinesU : [],
          depth: 1,
          score: analysis.directScore,
          rankScore: analysis.directScore + (analysis.heuristicFutureScore * stripBeamFutureWeight),
          area: evaluation.area || 0,
          currentAdjacentSourceScore: analysis.adjacentSourceScore,
          blockedPrimaryPenalty: analysis.blockedPrimaryPenalty,
          preservedPrimaryLaneBonus: analysis.preservedPrimaryLaneBonus,
          remainingItems: analysis.remainingItems,
          remainingItemsCount: analysis.remainingItems.length,
          availablePrimaryU: analysis.futureAvailablePrimaryU
        };
      });

      frontier.sort(compareStripBeamStates);
      frontier = enableStripBeamDiversity
        ? selectDiverseBeamEntries(frontier, stripBeamWidth, compareStripBeamStates, getStripBeamStateDiversitySignature, stripBeamDiversityProfiles)
        : frontier.slice(0, Math.min(stripBeamWidth, frontier.length));
      let bestState = frontier[0] || null;

      for (let depth = 1; depth < stripBeamDepth; depth++) {
        const expanded = [];

        for (const state of frontier) {
          if (!Array.isArray(state.remainingItems) || state.remainingItems.length === 0 || state.availablePrimaryU + EPSU < minStripU) {
            expanded.push(state);
            continue;
          }

          const nextEvaluations = evaluateStripCandidates(state.remainingItems, state.availablePrimaryU, state.currentCutLinesU);
          if (nextEvaluations.length === 0) {
            expanded.push(state);
            continue;
          }

          const rankedNextEvaluations = rankStripEvaluationsWithReference(nextEvaluations, state.currentCutLinesU);
          const nextTop = rankedNextEvaluations.slice(0, Math.min(stripBeamCandidatePoolLimit, rankedNextEvaluations.length));
          for (const evaluation of nextTop) {
            const analysis = scoreStripEvaluationForContinuation(evaluation, state.availablePrimaryU, state.currentCutLinesU);
            const depthWeight = Math.pow(stripBeamFutureWeight, state.depth);
            const score = state.score + (analysis.directScore * depthWeight);
            const rankScore = score + (analysis.heuristicFutureScore * Math.pow(stripBeamFutureWeight, state.depth + 1));

            expanded.push({
              firstEvaluation: state.firstEvaluation,
              currentEvaluation: evaluation,
              currentCutLinesU: Array.isArray(evaluation && evaluation.cutLinesU) ? evaluation.cutLinesU : [],
              depth: state.depth + 1,
              score,
              rankScore,
              area: state.area + (evaluation.area || 0),
              currentAdjacentSourceScore: analysis.adjacentSourceScore,
              blockedPrimaryPenalty: analysis.blockedPrimaryPenalty,
              preservedPrimaryLaneBonus: analysis.preservedPrimaryLaneBonus,
              remainingItems: analysis.remainingItems,
              remainingItemsCount: analysis.remainingItems.length,
              availablePrimaryU: analysis.futureAvailablePrimaryU
            });
          }
        }

        if (expanded.length === 0) break;

        expanded.sort(compareStripBeamStates);
        frontier = enableStripBeamDiversity
          ? selectDiverseBeamEntries(expanded, stripBeamWidth, compareStripBeamStates, getStripBeamStateDiversitySignature, stripBeamDiversityProfiles)
          : expanded.slice(0, Math.min(stripBeamWidth, expanded.length));

        if (frontier[0] && (!bestState || compareStripBeamStates(frontier[0], bestState) < 0)) {
          bestState = frontier[0];
        }
      }

      return bestState;
    };

    const pickStripSize = (candidates, availablePrimaryU) => {
      const previousStripCutLinesU = strips.length > 0 ? buildStripCutLinesUFromBuiltStrip(strips[strips.length - 1]) : null;
      const evaluations = evaluateStripCandidates(candidates, availablePrimaryU, previousStripCutLinesU);
      if (evaluations.length === 0) return null;
      if (evaluations.length === 1) return evaluations[0];
      const orderedEvaluations = rankStripEvaluationsWithReference(evaluations, previousStripCutLinesU);

      if (enableStripBeamSearch) {
        const beamState = runStripBeamSearch(candidates, availablePrimaryU, orderedEvaluations, previousStripCutLinesU);
        if (beamState && beamState.firstEvaluation && beamState.firstEvaluation.sizeU > 0) {
          return beamState.firstEvaluation;
        }
      }

      if (candidates.length > 64) {
        return orderedEvaluations[0];
      }

      if (candidates.length > 64) {
        return orderedEvaluations[0];
      }

      const stripLookaheadLimit = candidates.length > 35
        ? Math.min(2, workshopLookaheadTopCandidates)
        : (candidates.length > 20 ? Math.min(3, workshopLookaheadTopCandidates) : workshopLookaheadTopCandidates);
      const topCandidates = orderedEvaluations.slice(0, Math.min(stripLookaheadLimit, orderedEvaluations.length));
      let bestEvaluation = topCandidates[0];
      let bestLookaheadScore = -Infinity;

      for (const evaluation of topCandidates) {
        const remainingItems = Array.isArray(evaluation.sim && evaluation.sim.remainingItems) ? evaluation.sim.remainingItems : [];
        const futureAvailablePrimaryU = availablePrimaryU - evaluation.sizeU - kerfU;
        const currentAdjacentAlignment = computeStripAdjacentCutLineSourceMetrics(evaluation && evaluation.cutLinesU, previousStripCutLinesU);
        const currentAdjacentSourceScore = computeStripAdjacentCutLineSourceScore(currentAdjacentAlignment, 'immediate');
        const future = (futureAvailablePrimaryU + EPSU >= minStripU && remainingItems.length > 0)
          ? estimateBestFollowUpStrip(remainingItems, futureAvailablePrimaryU, evaluation && evaluation.cutLinesU)
          : null;

        const futureArea = future ? future.area : 0;
        const futureUsableWasteArea = future ? (future.usableWasteArea || 0) : 0;
        const futureUsableWasteQuality = future ? (future.usableWasteQuality || 0) : 0;
        const futureFamilyBandScore = future ? (future.familyBandScore || 0) : 0;
        const futureWorkshopBandScore = future ? (future.workshopBandScore || 0) : 0;
        const futureSharedBandScore = future ? (future.sharedBandScore || 0) : 0;
        const futureTrailingRemnantScore = future ? (future.trailingRemnantScore || 0) : 0;
        const futureAdjacentAlignment = future
          ? computeStripAdjacentCutLineSourceMetrics(future.cutLinesU, evaluation && evaluation.cutLinesU)
          : null;
        const futureAdjacentSourceScore = computeStripAdjacentCutLineSourceScore(futureAdjacentAlignment, 'future');
        const blockedPrimaryPenalty = computeBlockedDimensionPenalty(remainingItems, availablePrimaryU, futureAvailablePrimaryU, primarySizeOfU);
        const preservedPrimaryLaneBonus = computePreservedLaneBonus(remainingItems, futureAvailablePrimaryU, primarySizeOfU);
        const lookaheadScore = evaluation.area
          + ((evaluation.area || 0) * (evaluation.familyBandScore || 0) * stripFamilyImmediateWeight * familyBonusWeight)
          + ((evaluation.area || 0) * (evaluation.workshopBandScore || 0) * stripWorkshopImmediateWeight)
          + ((evaluation.area || 0) * (evaluation.sharedBandScore || 0) * stripSharedBandImmediateWeight)
          + (strictSheetAreaU2 * currentAdjacentSourceScore * (target === 'production' ? 0.040 : 0.026))
          + (strictSheetAreaU2 * (evaluation.trailingRemnantScore || 0) * (target === 'production' ? 0.058 : 0.038))
          + (futureArea * stripLookaheadAreaWeight)
          + (futureArea * futureFamilyBandScore * stripFamilyFutureWeight * familyBonusWeight)
          + (futureArea * futureWorkshopBandScore * stripWorkshopFutureWeight)
          + (futureArea * futureSharedBandScore * stripSharedBandFutureWeight)
          + (strictSheetAreaU2 * futureAdjacentSourceScore * (target === 'production' ? 0.022 : 0.015))
          + (strictSheetAreaU2 * futureTrailingRemnantScore * (target === 'production' ? 0.026 : 0.018))
          + (evaluation.usableWasteArea * 0.05)
          + (futureUsableWasteArea * 0.02)
          + (evaluation.usableWasteQuality * 0.08)
          + (futureUsableWasteQuality * 0.03)
          + ((evaluation.preservedLaneBonus || 0) * 0.05 * laneBonusWeight)
          + ((future ? (future.preservedLaneBonus || 0) : 0) * 0.03 * laneBonusWeight)
          + (preservedPrimaryLaneBonus * (target === 'production' ? 0.26 : 0.16) * laneBonusWeight)
          - ((evaluation.blockedCrossPenalty || 0) * 0.04 * blockedPenaltyWeight)
          - ((future ? (future.blockedCrossPenalty || 0) : 0) * 0.03 * blockedPenaltyWeight)
          - (blockedPrimaryPenalty * (target === 'production' ? 0.42 : 0.28) * blockedPenaltyWeight);

        if (
          lookaheadScore > bestLookaheadScore + EPS ||
          (
            Math.abs(lookaheadScore - bestLookaheadScore) <= EPS &&
            compareStripCandidateScore(evaluation, bestEvaluation) < 0
          )
        ) {
          bestLookaheadScore = lookaheadScore;
          bestEvaluation = evaluation;
        }
      }

      return bestEvaluation;
    };

    let unplaced = prepared.slice();
    let cursorPrimaryU = 0; // y for horizontal strips, x for vertical strips

    while (unplaced.length > 0) {
      const needsKerfBetweenStrips = (strips.length > 0);
      const stripStartU = cursorPrimaryU + (needsKerfBetweenStrips ? kerfU : 0);
      const availablePrimaryU = primaryLimitU - stripStartU;
      if (availablePrimaryU <= 0) break;

      const candidatesForStrip = unplaced.filter(p => primarySizeOfU(p) <= availablePrimaryU + EPSU);
      if (candidatesForStrip.length === 0) break;

      const chosenStripEvaluation = pickStripSize(candidatesForStrip, availablePrimaryU);
      if (!chosenStripEvaluation) break;

      const plannedStripSizeU = (typeof (chosenStripEvaluation && chosenStripEvaluation.plannedSizeU) === 'number' && chosenStripEvaluation.plannedSizeU > 0)
        ? chosenStripEvaluation.plannedSizeU
        : (chosenStripEvaluation.sizeU || 0);
      const evaluatedStripSizeU = (typeof (chosenStripEvaluation && chosenStripEvaluation.sizeU) === 'number' && chosenStripEvaluation.sizeU > 0)
        ? chosenStripEvaluation.sizeU
        : plannedStripSizeU;
      if (plannedStripSizeU <= 0) break;

      const stripSizeU = plannedStripSizeU;
      const stripEndU = stripStartU + stripSizeU;
      if (stripEndU > primaryLimitU + EPSU) break;

      const allowedInStrip = unplaced.filter(p => primarySizeOfU(p) <= plannedStripSizeU + EPSU);

      let anchor = allowedInStrip[0];
      for (const p of allowedInStrip) {
        const sp = primarySizeOfU(p);
        const sa = primarySizeOfU(anchor);
        if (sp > sa + EPSU) anchor = p;
        else if (Math.abs(sp - sa) <= EPSU) {
          if (crossSizeOfU(p) > crossSizeOfU(anchor) + EPSU) anchor = p;
          else if (Math.abs(crossSizeOfU(p) - crossSizeOfU(anchor)) <= EPSU) {
            const ida = String(anchor.item && anchor.item.id);
            const idb = String(p.item && p.item.id);
            if (idb < ida) anchor = p;
          }
        }
      }

      let cursorCrossU = 0;
      const subStrips = [];
      const placedRectsInStrip = [];
      const placedInThisStrip = new Set();
      const previousStripCutLinesU = strips.length > 0 ? buildStripCutLinesUFromBuiltStrip(strips[strips.length - 1]) : null;
      let currentStripCutLinesU = [];
      let builtStripAreaU2 = 0;
      const builtColumnDetails = [];
      let usedStripPrimaryU = 0;

      while (true) {
        const needsKerfBetweenSubs = (subStrips.length > 0);
        const subStartU = cursorCrossU + (needsKerfBetweenSubs ? kerfU : 0);
        const availableCrossU = crossLimitU - subStartU;
        if (availableCrossU <= 0) break;

        const candidatesForSub = allowedInStrip.filter(p =>
          !placedInThisStrip.has(p.item.id) &&
          crossSizeOfU(p) <= availableCrossU + EPSU
        );
        if (candidatesForSub.length === 0) break;

        const bestCrossCandidate = pickBestCrossCandidate(candidatesForSub, stripSizeU, availableCrossU, previousStripCutLinesU, currentStripCutLinesU);
        if (!bestCrossCandidate || !bestCrossCandidate.stack || bestCrossCandidate.area <= EPSU) break;
        if (shouldPreserveTrailingCrossRemnant(stripSizeU, availableCrossU, bestCrossCandidate, builtStripAreaU2, builtColumnDetails)) break;

        const subSizeU = bestCrossCandidate.crossU;
        const subEndU = subStartU + subSizeU;
        if (subEndU > crossLimitU + EPSU) break;

        let cursorPrimaryInSubU = 0;
        const placedRectsInSub = [];

        for (const p of bestCrossCandidate.stack.picked) {
          const primarySizeU = primarySizeOfU(p);
          const needsKerfBetweenPieces = (placedRectsInSub.length > 0);
          const pieceStartU = cursorPrimaryInSubU + (needsKerfBetweenPieces ? kerfU : 0);
          const pieceEndU = pieceStartU + primarySizeU;

          if (pieceEndU > stripSizeU + EPSU) continue;

          const xU = (firstStage === 'horizontal')
            ? (originXU + subStartU)
            : (originXU + stripStartU + pieceStartU);
          const yU = (firstStage === 'horizontal')
            ? (originYU + stripStartU + pieceStartU)
            : (originYU + subStartU);

          const rect = {
            id: p.item.id,
            groupId: p.item.groupId,
            x: roundDim(fromU(xU)),
            y: roundDim(fromU(yU)),
            w: roundDim(fromU(p.pwU)),
            h: roundDim(fromU(p.phU)),
            rotated: p.rotated,
            origW: p.item.w,
            origH: p.item.h,
            grain: p.item.grain,
            edges: p.item.edges,
            colorIndex: p.item.colorIndex,
            name: p.item.name
          };

          sheet.rects.push(rect);
          placedRectsInSub.push(rect);
          placedRectsInStrip.push(rect);
          placedInThisStrip.add(p.item.id);
          placedIds.add(p.item.id);

          cursorPrimaryInSubU = pieceEndU;
        }

        if (placedRectsInSub.length === 0) break;
        if (cursorPrimaryInSubU > usedStripPrimaryU) usedStripPrimaryU = cursorPrimaryInSubU;

        subStrips.push({
          start: fromU(subStartU),
          size: fromU(subSizeU),
          startU: subStartU,
          sizeU: subSizeU,
          rects: placedRectsInSub
        });

        subSizeCounts.set(subSizeU, (subSizeCounts.get(subSizeU) || 0) + 1);
        resetCrossMemoCaches();

        const pickedStack = (bestCrossCandidate.stack && Array.isArray(bestCrossCandidate.stack.picked)) ? bestCrossCandidate.stack.picked : [];
        builtStripAreaU2 += bestCrossCandidate.area || 0;
        builtColumnDetails.push({
          bandU: bestCrossCandidate.crossU || 0,
          pieceCount: pickedStack.length,
          sameBandCount: bestCrossCandidate.sameBandCount || 0,
          dominantBandCount: bestCrossCandidate.dominantBandCount || 0,
          area: bestCrossCandidate.area || 0,
          areaShare: (bestCrossCandidate.area || 0) / strictSheetAreaU2,
          largePieceCount: bestCrossCandidate.largePieceCount || 0,
          dominantLargeAreaShare: bestCrossCandidate.dominantLargeAreaShare || 0,
          isolatedLargePenalty: bestCrossCandidate.isolatedLargePenalty || 0,
          sharedLargeBonus: bestCrossCandidate.sharedLargeBonus || 0,
          workshopBandScore: bestCrossCandidate.workshopBandScore || 0,
          sharedBandFragmentPenalty: bestCrossCandidate.sharedBandFragmentPenalty || 0,
          sharedBandMergeScore: bestCrossCandidate.sharedBandMergeScore || 0,
          sharedBandScore: bestCrossCandidate.sharedBandScore || 0,
          patternExactKey: bestCrossCandidate.patternExactKey || '',
          patternApproxKey: bestCrossCandidate.patternApproxKey || '',
          patternCutCount: bestCrossCandidate.patternCutCount || 0,
          familyBandSplitPenalty: bestCrossCandidate.familyBandSplitPenalty || 0,
          familyBandCohesionScore: bestCrossCandidate.familyBandCohesionScore || 0,
          familyBandScore: bestCrossCandidate.familyBandScore || 0,
          familyKeys: Array.from(new Set(pickedStack.map(preparedFamilyKeyOf).filter(Boolean)))
        });
        currentStripCutLinesU = Array.isArray(bestCrossCandidate.projectedCutLinesU)
          ? bestCrossCandidate.projectedCutLinesU.slice()
          : buildProjectedCutLinesU(currentStripCutLinesU, subEndU);

        cursorCrossU = subEndU;
      }

      if (placedRectsInStrip.length === 0) break;

      if (subStrips.length > 0) {
        const subsSorted = subStrips.slice().sort((a, b) => a.start - b.start);
        let newCursorU = 0;
        const compacted = [];
        for (const sub of subsSorted) {
          const rects = (sub.rects || []).slice();
          if (rects.length === 0) continue;

          const sizeUsed = (firstStage === 'horizontal')
            ? rects.reduce((m, r) => Math.max(m, r.w), 0)
            : rects.reduce((m, r) => Math.max(m, r.h), 0);

          const sizeUsedU = toU(sizeUsed);
          const startU = (typeof sub.startU === 'number') ? sub.startU : toU(sub.start);

          const deltaU = newCursorU - startU;
          if (Math.abs(deltaU) > 0) {
            for (const r of rects) {
              if (firstStage === 'horizontal') r.x = roundDim(r.x + fromU(deltaU));
              else r.y = roundDim(r.y + fromU(deltaU));
            }
          }

          compacted.push({
            start: fromU(newCursorU),
            size: fromU(sizeUsedU),
            startU: newCursorU,
            sizeU: sizeUsedU,
            rects
          });

          newCursorU = newCursorU + sizeUsedU + kerfU;
        }
        subStrips.length = 0;
        subStrips.push(...compacted);
      }

      const finalStripSizeU = Math.max(0, Math.min(plannedStripSizeU, usedStripPrimaryU || evaluatedStripSizeU || plannedStripSizeU));

      strips.push({
        start: fromU(stripStartU),
        size: fromU(finalStripSizeU),
        startU: stripStartU,
        sizeU: finalStripSizeU,
        rects: placedRectsInStrip,
        subStrips
      });

      stripSizeCounts.set(finalStripSizeU, (stripSizeCounts.get(finalStripSizeU) || 0) + 1);
      resetStripMemoCaches();

      cursorPrimaryU = stripStartU + finalStripSizeU;
      unplaced = unplaced.filter(p => !placedInThisStrip.has(p.item.id));
    }

    if (sheet.rects.length === 0) {
      // Nothing can be placed on a fresh sheet -> stop
      break;
    }

    // Build strict 2-stage cut plan from strips + placed rects
    const cutPlan = { mode: 'strict-2stage', firstStage, steps: [] };

    if (firstStage === 'horizontal') {
      // Stage 1: horizontal cuts to create strips (full width)
      for (let i = 0; i < strips.length; i++) {
        const strip = strips[i];
        const cutYU = (typeof strip.startU === 'number') ? (strip.startU + strip.sizeU) : toU(strip.start + strip.size);
        // no need cut after last strip if it ends at bottom exactly, but in practice you may still cut for waste separation
        if (cutYU < usableShU - EPSU) {
          cutPlan.steps.push({ stage: 1, direction: 'horizontal', position: roundDim(fromU(originYU + cutYU)), lengthMm: roundDim(sw), startMm: 0, endMm: roundDim(sw) });
        }
      }

      // Stage 2: for each strip, vertical cuts inside strip (full strip height)
      for (const strip of strips) {
        const subs = (strip.subStrips || []).slice().sort((a, b) => a.start - b.start);
        for (const sub of subs) {
          const cutXU = (typeof sub.startU === 'number') ? (sub.startU + sub.sizeU) : toU(sub.start + sub.size);
          if (cutXU < usableSwU - EPSU) {
            const stripStartU = (typeof strip.startU === 'number') ? strip.startU : toU(strip.start);
            const stripSizeU = (typeof strip.sizeU === 'number') ? strip.sizeU : toU(strip.size);
            cutPlan.steps.push({ stage: 2, direction: 'vertical', position: roundDim(fromU(originXU + cutXU)), lengthMm: roundDim(fromU(stripSizeU)), startMm: roundDim(fromU(originYU + stripStartU)), endMm: roundDim(fromU(originYU + stripStartU + stripSizeU)) });
          }
        }

        for (const sub of subs) {
          const rectsByY = (sub.rects || []).slice().sort((a, b) => a.y - b.y);
          for (const r of rectsByY) {
            const cutYU = toU(r.y + r.h);
            const stripStartU = (typeof strip.startU === 'number') ? strip.startU : toU(strip.start);
            const stripSizeU = (typeof strip.sizeU === 'number') ? strip.sizeU : toU(strip.size);
            const subStartU = (typeof sub.startU === 'number') ? sub.startU : toU(sub.start);
            const subSizeU = (typeof sub.sizeU === 'number') ? sub.sizeU : toU(sub.size);
            if (cutYU < originYU + stripStartU + stripSizeU - EPSU) {
              cutPlan.steps.push({ stage: 3, direction: 'horizontal', position: roundDim(fromU(cutYU)), lengthMm: roundDim(fromU(subSizeU)), startMm: roundDim(fromU(originXU + subStartU)), endMm: roundDim(fromU(originXU + subStartU + subSizeU)) });
            }
          }
        }
      }
    } else {
      // firstStage === 'vertical'
      // Stage 1: vertical cuts to create strips (full height)
      for (let i = 0; i < strips.length; i++) {
        const strip = strips[i];
        const cutXU = (typeof strip.startU === 'number') ? (strip.startU + strip.sizeU) : toU(strip.start + strip.size);
        if (cutXU < usableSwU - EPSU) {
          cutPlan.steps.push({ stage: 1, direction: 'vertical', position: roundDim(fromU(originXU + cutXU)), lengthMm: roundDim(sh), startMm: 0, endMm: roundDim(sh) });
        }
      }

      // Stage 2: for each strip, horizontal cuts inside strip (full strip width)
      for (const strip of strips) {
        const subs = (strip.subStrips || []).slice().sort((a, b) => a.start - b.start);
        for (const sub of subs) {
          const cutYU = (typeof sub.startU === 'number') ? (sub.startU + sub.sizeU) : toU(sub.start + sub.size);
          if (cutYU < usableShU - EPSU) {
            const stripStartU = (typeof strip.startU === 'number') ? strip.startU : toU(strip.start);
            const stripSizeU = (typeof strip.sizeU === 'number') ? strip.sizeU : toU(strip.size);
            cutPlan.steps.push({ stage: 2, direction: 'horizontal', position: roundDim(fromU(originYU + cutYU)), lengthMm: roundDim(fromU(stripSizeU)), startMm: roundDim(fromU(originXU + stripStartU)), endMm: roundDim(fromU(originXU + stripStartU + stripSizeU)) });
          }
        }

        for (const sub of subs) {
          const rectsByX = (sub.rects || []).slice().sort((a, b) => a.x - b.x);
          for (const r of rectsByX) {
            const cutXU = toU(r.x + r.w);
            const stripStartU = (typeof strip.startU === 'number') ? strip.startU : toU(strip.start);
            const stripSizeU = (typeof strip.sizeU === 'number') ? strip.sizeU : toU(strip.size);
            const subStartU = (typeof sub.startU === 'number') ? sub.startU : toU(sub.start);
            const subSizeU = (typeof sub.sizeU === 'number') ? sub.sizeU : toU(sub.size);
            if (cutXU < originXU + stripStartU + stripSizeU - EPSU && cutXU < swU - EPSU) {
              cutPlan.steps.push({ stage: 3, direction: 'vertical', position: roundDim(fromU(cutXU)), lengthMm: roundDim(fromU(subSizeU)), startMm: roundDim(fromU(originYU + subStartU)), endMm: roundDim(fromU(originYU + subStartU + subSizeU)) });
            }
          }
        }
      }
    }

    // Fizycznie obróć/przerzuć układ na rysunku tak, aby węższy pas/odpad był zawsze przy krawędzi bazowej
    // (u góry dla cięć poziomych, z lewej dla pionowych) — 1:1 tak jak płyta leży na pile panelowej.
    {
      const getSStartU = (o) => (typeof (o && o.startU) === 'number') ? o.startU : toU(o && o.start);
      const getSSizeU = (o) => (typeof (o && o.sizeU) === 'number') ? o.sizeU : toU(o && o.size);
      const primaryLimitU = firstStage === 'horizontal' ? usableShU : usableSwU;
      const crossLimitU = firstStage === 'horizontal' ? usableSwU : usableShU;
      const primaryOriginU = firstStage === 'horizontal' ? originYU : originXU;
      const crossOriginU = firstStage === 'horizontal' ? originXU : originYU;

      const sortedStrips = strips.slice().sort((a, b) => getSStartU(a) - getSStartU(b));
      if (sortedStrips.length > 0) {
        const firstStripStartU = getSStartU(sortedStrips[0]);
        const firstStripEndU = firstStripStartU + getSSizeU(sortedStrips[0]);
        const lastStripStartU = getSStartU(sortedStrips[sortedStrips.length - 1]);
        const lastStripEndU = lastStripStartU + getSSizeU(sortedStrips[sortedStrips.length - 1]);
        const nearPrimaryU = firstStripStartU > EPSU ? firstStripStartU : firstStripEndU;
        const farPrimaryU = (lastStripEndU < primaryLimitU - EPSU)
          ? (primaryLimitU - lastStripEndU)
          : (primaryLimitU - lastStripStartU);
        const flipPrimary = farPrimaryU + EPSU < nearPrimaryU;

        const flippedPrimaryRects = new Set();
        const flipRectPrimary = (r) => {
          if (!r || flippedPrimaryRects.has(r)) return;
          flippedPrimaryRects.add(r);
          if (firstStage === 'horizontal') {
            r.y = roundDim(fromU(2 * primaryOriginU + primaryLimitU - toU(r.y) - toU(r.h)));
            if (r.edges && typeof r.edges === 'object') {
              const tmp = r.edges.t; r.edges.t = r.edges.b; r.edges.b = tmp;
            }
          } else {
            r.x = roundDim(fromU(2 * primaryOriginU + primaryLimitU - toU(r.x) - toU(r.w)));
            if (r.edges && typeof r.edges === 'object') {
              const tmp = r.edges.l; r.edges.l = r.edges.r; r.edges.r = tmp;
            }
          }
        };

        if (flipPrimary) {
          for (const strip of sortedStrips) {
            const sStartU = getSStartU(strip);
            const sSizeU = getSSizeU(strip);
            const newStartU = Math.max(0, primaryLimitU - (sStartU + sSizeU));
            strip.startU = newStartU;
            strip.start = fromU(newStartU);
            for (const r of (strip.rects || [])) flipRectPrimary(r);
            for (const sub of (strip.subStrips || [])) {
              for (const r of (sub.rects || [])) flipRectPrimary(r);
            }
          }
          for (const r of (sheet.rects || [])) flipRectPrimary(r);
          strips.sort((a, b) => getSStartU(a) - getSStartU(b));
        }

        // Scal sąsiednie kompatybilne pasy w jeden jednorodny blok (mniej cięć, brak rozbitych odpadów)
        const mergedStrips = mergeCompatibleStrict2StageStrips(strips, firstStage, {
          toU, fromU, originXU, originYU, crossLimitU, kerfU, EPSU, isUsableWasteDims
        });
        if (mergedStrips !== strips) {
          strips.length = 0;
          strips.push(...mergedStrips);
        }

        // Globalna optymalizacja orientacji poprzecznej (S2) wszystkich pasów naraz (DP 2-stanowe O(k)):
        // utrzymuje wspólne linie cięcia i ciągłość odpadów po jednej krawędzi bazowej zamiast obracać pasy osobno.
        optimizeStrict2StageStripCrossOrientations(strips, firstStage, {
          toU, fromU, originXU, originYU, crossLimitU, EPSU
        });
      }
    }

    sheet.trimMm = trim;
    sheet.kerfMm = kerf;
    cutPlan.steps = buildStrict2StageCutPlanSteps(strips, firstStage, { toU, fromU, originXU, originYU, usableSwU, usableShU, sw, sh, swU, EPSU, kerfU, trim });

    sheet.cutPlan = cutPlan;
    sheet.cutMetrics = buildCutPlanMetrics(cutPlan);
    sheet.strict2Stage = { firstStage, variantName: strictVariantName, strips: deepClonePlainData(strips) };
    // Zapisz plan strict-2stage do cache — umożliwia odtworzenie po powrocie do pozycji
    storeCutPlanInCache(sheet, cutPlan);

    // Odpady wyliczane ściśle z podziału strict 2-stage (S1/S2 subStrips/S3) bez scalania przez linie rzazu
    const wastes = computeStrict2StageWastes(
      sheet.strict2Stage,
      originX,
      originY,
      usableSw,
      usableSh,
      sw,
      sh,
      kerf,
      trim
    );

    for (const w of wastes) {
      if (w && typeof w.w === 'number' && typeof w.h === 'number') {
        w.type = isUsableWasteDims(w.w, w.h) ? 'usable' : 'scrap';
      }
    }

    sheet.wastes = sortStrict2StageWastesByCutOrder(
      wastes.filter(w => w.w > 5 && w.h > 5),
      sheet.strict2Stage,
      originX,
      originY,
      usableSw,
      usableSh
    );
    sheetsOut.push(sheet);

    remaining = remaining.filter(it => !placedIds.has(it.id));
  }

  const skipped = remaining.length;
  const totalArea = sheetsOut.length * sw * sh;
  const usedArea = usedAreaTotal();
  const utilization = totalArea > 0 ? (usedArea / totalArea) * 100 : 0;

  const totals = {
    totalWasteArea: sheetsOut.reduce((sum, s) => sum + computeWasteAreaFromWastes(s.wastes), 0),
    totalScrapArea: sheetsOut.reduce((sum, s) => sum + computeScrapAreaFromWastes(s.wastes), 0),
    totalUsableArea: sheetsOut.reduce((sum, s) => sum + computeUsableAreaFromWastes(s.wastes), 0),
    totalUsableRemnantScore: sheetsOut.reduce((sum, s) => sum + computeUsableRemnantQualityFromWastes(s.wastes), 0),
    totalCutSteps: sheetsOut.reduce((sum, s) => sum + (s.cutMetrics ? s.cutMetrics.steps : 0), 0),
    totalSetups: sheetsOut.reduce((sum, s) => sum + (s.cutMetrics ? s.cutMetrics.setups : 0), 0),
    totalDirectionChanges: sheetsOut.reduce((sum, s) => sum + (s.cutMetrics ? s.cutMetrics.directionChanges : 0), 0),
    totalCutLengthMm: sheetsOut.reduce((sum, s) => sum + (s.cutMetrics ? s.cutMetrics.totalCutLengthMm : 0), 0)
  };

  const shop = computeStrict2StageShopMetrics(sheetsOut);
  totals.totalUniqueStripSizes = shop.uniqueStripSizes;
  totals.totalUniqueSubstripSizes = shop.uniqueSubstripSizes;
  totals.totalVarietyPenalty = shop.varietyPenalty;
  totals.totalSeriesScore = shop.seriesScore;
  totals.largeRectIsolationPenalty = shop.largeRectIsolationPenalty;
  totals.largeRectBandSharingScore = shop.largeRectBandSharingScore;
  totals.familyBandSplitPenalty = shop.familyBandSplitPenalty;
  totals.familyBandCohesionScore = shop.familyBandCohesionScore;

  const result = {
    sheets: sheetsOut,
    skipped,
    utilization: utilization.toFixed(1),
    strictVariantName,
    solverFamily: 'strict2stage',
    ...totals
  };
  return finishStrictPack(result);
}

function tryPlaceInFreeSpaces(sheet, itemsToPlace, kerf) {
  const placed = [];
  const notPlaced = [];
  
  // Zbuduj listę wolnych prostokątów
  let freeRects = [{x: 0, y: 0, w: sheet.sheetW, h: sheet.sheetH}];
  
  for (const r of sheet.rects) {
    const next = [];
    for (const fr of freeRects) {
      next.push(...subtractRectFromFree(fr, r, kerf));
    }
    freeRects = next;
  }
  
  // Sortuj wolne obszary: największe pole pierwsze
  freeRects.sort((a, b) => (b.w * b.h) - (a.w * a.h));
  
  for (const item of itemsToPlace) {
    let placedItem = null;
    
    // Spróbuj obu orientacji (jeśli usłojenie wyłączone lub grain = 'any')
    const orientations = [];
    const grain = item.grain || 'any';
    if (!sheetGrainEnabled || grain === 'any' || grain === 'none') {
      orientations.push({w: item.w, h: item.h, rot: false});
      if (item.w !== item.h) {
        orientations.push({w: item.h, h: item.w, rot: true});
      }
    } else {
      // Jeśli usłojenie aktywne i grain ≠ 'any' - używaj tylko jednej orientacji zgodnej z usłojeniem
      const dims = getItemPlacementDims(item, sheetGrainDirection);
      orientations.push({w: dims.w, h: dims.h, rot: dims.rotated});
      
      // DEBUG: Logowanie dopasowania usłojenia
      console.log(`Formatka ${item.w}x${item.h}mm (grain: ${item.grain}) na płycie (grain: ${sheetGrainDirection}) -> orientacja: ${dims.w}x${dims.h}mm, obrócona: ${dims.rotated}`);
    }
    
    for (const orient of orientations) {
      for (let i = 0; i < freeRects.length; i++) {
        const fr = freeRects[i];
        
        // Sprawdź kerf tylko przy prawej/dolnej krawędzi
        const needsKerfRight = (fr.x + orient.w < sheet.sheetW - 0.1);
        const needsKerfBottom = (fr.y + orient.h < sheet.sheetH - 0.1);
        const effectiveW = orient.w + (needsKerfRight ? kerf : 0);
        const effectiveH = orient.h + (needsKerfBottom ? kerf : 0);
        
        if (effectiveW <= fr.w + DIM_EPS && effectiveH <= fr.h + DIM_EPS) {
          // Umieść
          placedItem = {
            id: item.id,
            groupId: item.groupId,
            x: fr.x,
            y: fr.y,
            w: orient.w,
            h: orient.h,
            rotated: orient.rot,
            origW: item.w,
            origH: item.h,
            grain: item.grain,
            edges: item.edges,
            colorIndex: item.colorIndex,
            name: item.name
          };
          
          sheet.rects.push(placedItem);
          placed.push(item);
          
          // Zaktualizuj wolne obszary
          const newFree = [];
          for (const fr2 of freeRects) {
            if (fr2 === fr) continue;
            newFree.push(fr2);
          }
          const pieces = subtractRectFromFree(fr, placedItem, kerf);
          freeRects = [...newFree, ...pieces];
          freeRects.sort((a, b) => (b.w * b.h) - (a.w * a.h));
          break;
        }
      }
      if (placedItem) break;
    }
    
    if (!placedItem) {
      notPlaced.push(item);
    }
  }
  
  return { placed, notPlaced };
}

function levelPack(itemsToPlace, sw, sh, kerf) {
  const sheet = createSheet(sw, sh);
  sheet.solverFamily = 'custom';
  const placed = [];
  const notPlaced = [];
  
  // NOWA LOGIKA STOLARSKA:
  // 1. Grupuj po wysokości dla cięć pionowych (z uwzględnieniem usłojenia)
  const heightGroups = {};
  const preparedItems = itemsToPlace.map(item => {
    const orientations = [];

    const grain = item.grain || 'any';
    if (!sheetGrainEnabled || grain === 'any' || grain === 'none') {
      orientations.push({ w: item.w, h: item.h, rot: false, item: item });
      if (item.w !== item.h) {
        orientations.push({ w: item.h, h: item.w, rot: true, item: item });
      }
    } else {
      const dims = getItemPlacementDims(item, sheetGrainDirection);
      orientations.push({ w: dims.w, h: dims.h, rot: dims.rotated, item: item });
    }

    const uniqueOrientations = [];
    const seenOrientations = new Set();
    for (const orient of orientations) {
      const key = `${roundDim(orient.w)}x${roundDim(orient.h)}`;
      if (seenOrientations.has(key)) continue;
      seenOrientations.add(key);
      uniqueOrientations.push(orient);

      const h = roundDim(orient.h);
      if (!heightGroups[h]) heightGroups[h] = 0;
      heightGroups[h] += 1;
    }
    
    // DEBUG: Pokaż szczegóły dla formatki 350x200
    if (item.w === 350 && item.h === 200) {
      console.log(`DEBUG: Formatka 350x200 - grain: ${item.grain}, sheetGrainDir: ${sheetGrainDirection}`);
      console.log(`DEBUG: Dostępne orientacje: ${uniqueOrientations.map(orient => `${orient.w}x${orient.h}, rotated: ${orient.rot}`).join(' | ')}`);
    }

    return { item, orientations: uniqueOrientations };
  });
  
  // 2. Sortuj grupy wysokości malejąco
  const sortedHeights = Object.keys(heightGroups).map(Number).sort((a, b) => b - a);
  
  let currentY = 0;
  const levels = [];
  const reserveItems = []; // NOWE: Poziom rezerwowy dla formatek z usłojeniem
  const placedIds = new Set();

  const pickOrientationForHeight = (prepared, height) => {
    let bestOrientation = null;
    for (const orient of (prepared && Array.isArray(prepared.orientations) ? prepared.orientations : [])) {
      const grain = (prepared && prepared.item && prepared.item.grain) ? prepared.item.grain : 'any';
      const tolerance = (sheetGrainEnabled && grain !== 'any' && grain !== 'none') ? 5 : 0.1;
      if (Math.abs(orient.h - height) > tolerance) continue;
      if (!bestOrientation || orient.w > bestOrientation.w + DIM_EPS) bestOrientation = orient;
      else if (Math.abs(orient.w - bestOrientation.w) <= DIM_EPS) {
        if (orient.h < bestOrientation.h - DIM_EPS) bestOrientation = orient;
        else if (Math.abs(orient.h - bestOrientation.h) <= DIM_EPS && orient.rot && !bestOrientation.rot) bestOrientation = orient;
      }
    }
    return bestOrientation;
  };

  const compareLevelOrientations = (a, b) => {
    if (b.w !== a.w) return b.w - a.w;
    const areaDiff = (b.w * b.h) - (a.w * a.h);
    if (Math.abs(areaDiff) > DIM_EPS) return areaDiff;
    const ida = String(a.item && a.item.id);
    const idb = String(b.item && b.item.id);
    if (ida < idb) return -1;
    if (ida > idb) return 1;
    return 0;
  };

  const buildBestLevelCandidate = () => {
    const availableHeight = sh - currentY;
    let best = null;

    for (const height of sortedHeights) {
      if (height <= 0 || height > availableHeight + DIM_EPS) continue;

      const candidates = [];
      for (const prepared of preparedItems) {
        if (!prepared || placedIds.has(prepared.item.id)) continue;
        const orient = pickOrientationForHeight(prepared, height);
        if (!orient) continue;
        if (orient.w > sw + DIM_EPS || orient.h > availableHeight + DIM_EPS) continue;
        candidates.push(orient);
      }

      if (candidates.length === 0) continue;
      candidates.sort(compareLevelOrientations);

      let simulatedX = 0;
      const fitted = [];
      for (const orient of candidates) {
        const needsKerfRight = (simulatedX + orient.w < sw - 0.1);
        const effectiveW = orient.w + (needsKerfRight ? kerf : 0);
        if (simulatedX + effectiveW <= sw + DIM_EPS) {
          fitted.push(orient);
          simulatedX += effectiveW;
        }
      }

      if (fitted.length === 0) continue;

      const usedArea = fitted.reduce((sum, orient) => sum + (orient.w * orient.h), 0);
      const fillRatio = usedArea / Math.max(1, height * sw);
      const leftoverWidth = Math.max(0, sw - simulatedX);
      const familyCount = new Set(fitted.map(orient => `${orient.w}x${orient.h}`)).size;
      const repeatedCount = Math.max(0, fitted.length - familyCount);
      const score = (fillRatio * 1000000)
        + (usedArea * 0.01)
        + (repeatedCount * 6000)
        + (fitted.length * 250)
        - (leftoverWidth * Math.max(40, height) * 0.2);

      const candidate = {
        height,
        items: fitted,
        usedWidth: simulatedX,
        usedArea,
        fillRatio,
        leftoverWidth,
        score
      };

      if (
        !best ||
        candidate.score > best.score + DIM_EPS ||
        (
          Math.abs(candidate.score - best.score) <= DIM_EPS &&
          (
            candidate.fillRatio > best.fillRatio + 0.000001 ||
            (
              Math.abs(candidate.fillRatio - best.fillRatio) <= 0.000001 &&
              (
                candidate.usedArea > best.usedArea + DIM_EPS ||
                (
                  Math.abs(candidate.usedArea - best.usedArea) <= DIM_EPS &&
                  candidate.height < best.height - DIM_EPS
                )
              )
            )
          )
        )
      ) {
        best = candidate;
      }
    }

    return best;
  };
  
  while (currentY < sh - 0.1) {
    const levelCandidate = buildBestLevelCandidate();
    if (!levelCandidate) break;

    const height = levelCandidate.height;
    
    // 3. Wypełnij ten poziom optymalnie
    const sortedLevelItems = levelCandidate.items.slice();
    
    // 4. Pakuj poziom od lewej do prawej
    let currentX = 0;
    const placedInLevel = [];
    
    for (const orient of sortedLevelItems) {
      if (placedIds.has(orient.item.id)) continue;
      const needsKerfRight = (currentX + orient.w < sw - 0.1);
      const effectiveW = orient.w + (needsKerfRight ? kerf : 0);
      
      if (currentX + effectiveW <= sw + DIM_EPS) {
        console.log(`STOLARZ: Umieszczam ${orient.w}x${orient.h} na poziomie ${height}mm, x=${currentX}`);
        
        const placedItem = {
          id: orient.item.id,
          groupId: orient.item.groupId,
          x: currentX,
          y: currentY,
          w: orient.w,
          h: orient.h,
          rotated: orient.rot,
          origW: orient.item.w,
          origH: orient.item.h,
          grain: orient.item.grain,
          edges: orient.item.edges,
          colorIndex: orient.item.colorIndex,
          name: orient.item.name
        };
        
        sheet.rects.push(placedItem);
        placed.push(orient.item);
        placedIds.add(orient.item.id);
        placedInLevel.push(placedItem);
        currentX += effectiveW;
      } else {
        // Nie mieści się w tym poziomie - dodaj do rezerwy jeśli ma usłojenie
      }
    }
    
    // 5. Zapisz poziom
    if (placedInLevel.length > 0) {
      const level = {
        y: currentY,
        height: height,
        currentX: currentX,
        items: placedInLevel,
        grainDirection: placedInLevel[0].grain,
        levelOrientation: !sheetGrainEnabled ? {w: placedInLevel[0].w, h: placedInLevel[0].h} : null
      };
      levels.push(level);
      currentY += height + kerf;
    } else {
      break;
    }
  }
  
  // NOWE: Przetwarzanie poziomów rezerwowych dla formatek z usłojeniem
  if (reserveItems.length > 0 && currentY < sh - 50) { // 50mm margines
    console.log(`Przetwarzam ${reserveItems.length} formatek rezerwowych`);
    
    // Sortuj rezerwowe po szerokości malejąco
    reserveItems.sort((a, b) => b.w - a.w);
    
    let reserveX = 0;
    const reserveY = currentY;
    const availableHeight = sh - reserveY - kerf;
    
    for (const orient of reserveItems) {
      if (orient.h <= availableHeight && reserveX + orient.w + kerf <= sw) {
        const placedItem = {
          id: orient.item.id,
          groupId: orient.item.groupId,
          x: reserveX,
          y: reserveY,
          w: orient.w,
          h: orient.h,
          rotated: orient.rot,
          origW: orient.item.w,
          origH: orient.item.h,
          grain: orient.item.grain,
          edges: orient.item.edges,
          colorIndex: orient.item.colorIndex,
          name: orient.item.name
        };
        
        sheet.rects.push(placedItem);
        placed.push(orient.item);
        reserveX += orient.w + kerf;
        
        console.log(`Umieszczono rezerwową ${orient.w}x${orient.h} na pozycji (${reserveX - orient.w - kerf}, ${reserveY})`);
      } else {
        notPlaced.push(orient.item);
        console.log(`Rezerwowa ${orient.w}x${orient.h} nie zmieściła się - pominięta`);
      }
    }
  }

  notPlaced.push(...preparedItems.filter(prepared => !placedIds.has(prepared.item.id)).map(prepared => prepared.item));
  
  sheet.levels = levels;
  
  // 6. Oblicz cięcia pionowe
  sheet.verticalCuts = [];
  let maxUsedWidth = 0;
  for (const rect of sheet.rects) {
    maxUsedWidth = Math.max(maxUsedWidth, rect.x + rect.w);
  }
  if (maxUsedWidth < sw - 0.1) {
    sheet.verticalCuts.push(maxUsedWidth);
  }
  
  console.log(`STOLARZ: Ułożyłem ${placed.length} formatek, ${notPlaced.length} zostało`);
  
  return { sheet, placed, notPlaced, solverFamily: 'custom' };
}

function hybridPack(itemsToPlace, sw, sh, kerf) {
  const sheet = createSheet(sw, sh);
  sheet.solverFamily = 'custom';
  const placed = [];
  const notPlaced = [];
  
  let freeRects = [{x: 0, y: 0, w: sw, h: sh}];
  
  function getKerfForPosition(x, y, w, h) {
    const needsKerfRight = (x + w < sw - 0.1);
    const needsKerfBottom = (y + h < sh - 0.1);
    return {
      right: needsKerfRight ? kerf : 0,
      bottom: needsKerfBottom ? kerf : 0
    };
  }
  
  function findBestFit(rw, rh) {
    let best = null;
    let bestScore = Infinity;
    
    for (let i = 0; i < freeRects.length; i++) {
      const fr = freeRects[i];
      const kerfNeeded = getKerfForPosition(fr.x, fr.y, rw, rh);
      const effectiveW = rw + kerfNeeded.right;
      const effectiveH = rh + kerfNeeded.bottom;
      
      if (effectiveW <= fr.w + DIM_EPS && effectiveH <= fr.h + DIM_EPS) {
        const leftoverShort = Math.min(fr.w - effectiveW, fr.h - effectiveH);
        const leftoverLong = Math.max(fr.w - effectiveW, fr.h - effectiveH);
        
        let score = leftoverShort * 1000 + leftoverLong;
        
        // Premie za preferencje pozycji
        if (fr.y < 1) score -= 500;
        if (fr.x < 1) score -= 300;
        if (Math.abs(fr.w - effectiveW) < 1 || Math.abs(fr.h - effectiveH) < 1) score -= 200;
        
        // NOWE: Dodatkowa premia za wypełnianie mniejszych przestrzeni
        const frArea = fr.w * fr.h;
        const itemArea = rw * rh;
        const fillRatio = itemArea / frArea;
        
        // Premia za wysoki stosunek wypełnienia (agresywne wypełnianie)
        if (fillRatio > 0.8) score -= 1000;
        if (fillRatio > 0.9) score -= 2000;
        
        // Premia za wypełnianie wąskich przestrzeni (jak 591x400)
        if (fr.w < 800 && fr.h < 600) score -= 1500;
        
        // Premia za dopasowanie do istniejących poziomów
        if (fr.y > 0 && fr.y < 100) score -= 300; // Blisko początku płyty
        
        if (score < bestScore) {
          bestScore = score;
          best = {
            frIndex: i,
            x: fr.x,
            y: fr.y,
            effectiveW,
            effectiveH,
            actualW: rw,
            actualH: rh,
            kerfRight: kerfNeeded.right,
            kerfBottom: kerfNeeded.bottom
          };
        }
      }
    }
    return best;
  }
  
  function updateFreeRects(placement) {
    const fr = freeRects[placement.frIndex];
    const newRects = [];
    
    const cutX = placement.x + placement.effectiveW;
    const cutY = placement.y + placement.effectiveH;
    
    const rightW = fr.x + fr.w - cutX;
    const bottomH = fr.y + fr.h - cutY;
    
    if (rightW > 10) {
      newRects.push({
        x: cutX,
        y: fr.y,
        w: rightW,
        h: fr.h
      });
    }
    
    if (bottomH > 10) {
      newRects.push({
        x: fr.x,
        y: cutY,
        w: placement.effectiveW,
        h: bottomH
      });
    }
    
    freeRects.splice(placement.frIndex, 1);
    for (const nr of newRects) {
      freeRects.push(nr);
    }
    
    freeRects.sort((a, b) => {
      // NOWE: Priorytetyzuj mniejsze przestrzenie dla agresywnego wypełniania
      const areaA = a.w * a.h;
      const areaB = b.w * b.h;
      
      // Najpierw sortuj po Y (pozycja pozioma)
      if (Math.abs(a.y - b.y) > 0.1) return a.y - b.y;
      
      // Jeśli na tym samym poziomie, priorytetyzuj mniejsze obszary
      if (Math.abs(areaA - areaB) > 100) {
        return areaA - areaB; // Mniejsze obszary pierwsze
      }
      
      return a.x - b.x;
    });
    
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < freeRects.length && !changed; i++) {
        for (let j = i + 1; j < freeRects.length && !changed; j++) {
          const a = freeRects[i];
          const b = freeRects[j];
          
          if (Math.abs(a.x - b.x) < 0.1 && Math.abs(a.w - b.w) < 0.1 && Math.abs(a.y + a.h - b.y) < 0.1) {
            a.h += b.h;
            freeRects.splice(j, 1);
            changed = true;
          } else if (Math.abs(a.y - b.y) < 0.1 && Math.abs(a.h - b.h) < 0.1 && Math.abs(a.x + a.w - b.x) < 0.1) {
            a.w += b.w;
            freeRects.splice(j, 1);
            changed = true;
          }
        }
      }
    }
  }
  
  for (const item of itemsToPlace) {
    const dims = getItemPlacementDims(item, sheetGrainDirection);
    let placementFound = false;
    
    const grain = item.grain || 'any';
    const grainLocked = sheetGrainEnabled && grain !== 'any' && grain !== 'none';
    const orientations = [];
    if (grainLocked) {
      orientations.push({w: dims.w, h: dims.h, rot: dims.rotated});
    } else {
      orientations.push({w: item.w, h: item.h, rot: false});
      if (item.w !== item.h) {
        orientations.push({w: item.h, h: item.w, rot: true});
      }
    }
    
    let bestPlacement = null;
    let bestOrientation = null;
    let bestScore = Infinity;
    
    for (const orient of orientations) {
      const pos = findBestFit(orient.w, orient.h);
      if (pos) {
        const areaWaste = (pos.effectiveW * pos.effectiveH) - (orient.w * orient.h);
        const score = pos.y * 10000 + pos.x * 100 + areaWaste * 0.001;
        if (score < bestScore) {
          bestScore = score;
          bestPlacement = pos;
          bestOrientation = orient;
        }
      }
    }
    
    if (bestPlacement && bestOrientation) {
      const placedItem = {
        id: item.id,
        groupId: item.groupId,
        x: bestPlacement.x,
        y: bestPlacement.y,
        w: bestOrientation.w,
        h: bestOrientation.h,
        rotated: bestOrientation.rot,
        origW: item.w,
        origH: item.h,
        grain: item.grain,
        edges: item.edges,
        colorIndex: item.colorIndex,
        name: item.name
      };
      
      sheet.rects.push(placedItem);
      placed.push(item);
      updateFreeRects(bestPlacement);
      placementFound = true;
    }
    
    if (!placementFound) {
      notPlaced.push(item);
    }
  }
  
  sheet.freeRects = freeRects;
  return { sheet, placed, notPlaced, solverFamily: 'custom' };
}

function maxRectsPack(itemsToPlace, sw, sh, kerf, options = {}) {
  const sheet = createSheet(sw, sh);
  const rawTrim = options && options.trimMm != null
    ? Number(options.trimMm)
    : (typeof sheetTrimMm !== 'undefined' ? Number(sheetTrimMm) : 0);
  const trim = roundDim(Math.max(0, Number.isFinite(rawTrim) ? rawTrim : 0));
  const safeTrim = (sw > 2 * trim + DIM_EPS && sh > 2 * trim + DIM_EPS) ? trim : 0;
  const maxX = sw - safeTrim;
  const maxY = sh - safeTrim;
  sheet.solverFamily = 'maxrects';
  sheet.trimMm = safeTrim;
  sheet.kerfMm = kerf;
  const placed = [];
  const notPlaced = [];
  let freeRects = [{ x: safeTrim, y: safeTrim, w: Math.max(0, sw - 2 * safeTrim), h: Math.max(0, sh - 2 * safeTrim) }];
  const rawHeuristic = (options && options.heuristic) ? String(options.heuristic) : 'short-side';
  const heuristic = ({
    'bssf': 'short-side',
    'short-side': 'short-side',
    'short-side-fit': 'short-side',
    'blsf': 'long-side',
    'long-side': 'long-side',
    'long-side-fit': 'long-side',
    'baf': 'area-fit',
    'area-fit': 'area-fit',
    'bl': 'bottom-left',
    'bottom-left': 'bottom-left'
  })[(rawHeuristic || 'short-side').toLowerCase()] || 'short-side';

  const buildOrientations = (item) => {
    const grain = item.grain || 'any';
    if (sheetGrainEnabled && grain !== 'any' && grain !== 'none') {
      const dims = getItemPlacementDims(item, sheetGrainDirection);
      return [{ w: dims.w, h: dims.h, rot: dims.rotated }];
    }

    const orientations = [{ w: item.w, h: item.h, rot: false }];
    if (item.w !== item.h) orientations.push({ w: item.h, h: item.w, rot: true });
    return orientations;
  };

  const comparePlacements = (a, b) => {
    if (!a && !b) return 0;
    if (!a) return 1;
    if (!b) return -1;

    if (heuristic === 'area-fit') {
      if (a.areaFit !== b.areaFit) return a.areaFit - b.areaFit;
      if (a.shortSideFit !== b.shortSideFit) return a.shortSideFit - b.shortSideFit;
      if (a.longSideFit !== b.longSideFit) return a.longSideFit - b.longSideFit;
    } else if (heuristic === 'bottom-left') {
      if (a.y !== b.y) return a.y - b.y;
      if (a.x !== b.x) return a.x - b.x;
      if (a.shortSideFit !== b.shortSideFit) return a.shortSideFit - b.shortSideFit;
      if (a.longSideFit !== b.longSideFit) return a.longSideFit - b.longSideFit;
    } else if (heuristic === 'long-side') {
      if (a.longSideFit !== b.longSideFit) return a.longSideFit - b.longSideFit;
      if (a.shortSideFit !== b.shortSideFit) return a.shortSideFit - b.shortSideFit;
      if (a.areaFit !== b.areaFit) return a.areaFit - b.areaFit;
    } else {
      if (a.shortSideFit !== b.shortSideFit) return a.shortSideFit - b.shortSideFit;
      if (a.longSideFit !== b.longSideFit) return a.longSideFit - b.longSideFit;
      if (a.areaFit !== b.areaFit) return a.areaFit - b.areaFit;
    }

    if (a.y !== b.y) return a.y - b.y;
    if (a.x !== b.x) return a.x - b.x;
    if (a.effectiveW !== b.effectiveW) return a.effectiveW - b.effectiveW;
    if (a.effectiveH !== b.effectiveH) return a.effectiveH - b.effectiveH;
    return 0;
  };

  const pruneFreeRects = (rects) => {
    const filtered = (rects || []).filter(rect => rect && rect.w > 5 && rect.h > 5);
    const pruned = [];

    for (let i = 0; i < filtered.length; i++) {
      const a = filtered[i];
      let contained = false;
      for (let j = 0; j < filtered.length; j++) {
        if (i === j) continue;
        const b = filtered[j];
        if (
          a.x >= b.x - 0.1 &&
          a.y >= b.y - 0.1 &&
          a.x + a.w <= b.x + b.w + 0.1 &&
          a.y + a.h <= b.y + b.h + 0.1 &&
          ((a.w * a.h) < (b.w * b.h) - 0.1)
        ) {
          contained = true;
          break;
        }
      }
      if (!contained) pruned.push(a);
    }

    return pruned;
  };

  const findBestPlacement = (item) => {
    let best = null;
    const orientations = buildOrientations(item);

    for (const orient of orientations) {
      for (let i = 0; i < freeRects.length; i++) {
        const fr = freeRects[i];
        const needsKerfRight = (fr.x + orient.w < maxX - 0.1);
        const needsKerfBottom = (fr.y + orient.h < maxY - 0.1);
        const effectiveW = orient.w + (needsKerfRight ? kerf : 0);
        const effectiveH = orient.h + (needsKerfBottom ? kerf : 0);

        if (effectiveW > fr.w + DIM_EPS || effectiveH > fr.h + DIM_EPS) continue;

        const leftoverW = Math.max(0, fr.w - effectiveW);
        const leftoverH = Math.max(0, fr.h - effectiveH);
        const candidate = {
          frIndex: i,
          x: fr.x,
          y: fr.y,
          w: orient.w,
          h: orient.h,
          rot: orient.rot,
          effectiveW,
          effectiveH,
          shortSideFit: Math.min(leftoverW, leftoverH),
          longSideFit: Math.max(leftoverW, leftoverH),
          areaFit: (fr.w * fr.h) - (effectiveW * effectiveH)
        };

        if (!best || comparePlacements(candidate, best) < 0) best = candidate;
      }
    }

    return best;
  };

  const occupy = (placement) => {
    const occupied = {
      x: placement.x,
      y: placement.y,
      w: placement.effectiveW,
      h: placement.effectiveH
    };
    const nextFree = [];
    for (const fr of freeRects) {
      nextFree.push(...subtractRectFromFree(fr, occupied, kerf));
    }
    freeRects = mergeAdjacentFreeRects(pruneFreeRects(nextFree), kerf, sheet.rects);
  };

  for (const item of itemsToPlace) {
    const placement = findBestPlacement(item);
    if (!placement) {
      notPlaced.push(item);
      continue;
    }

    const placedItem = {
      id: item.id,
      groupId: item.groupId,
      x: placement.x,
      y: placement.y,
      w: placement.w,
      h: placement.h,
      rotated: placement.rot,
      origW: item.w,
      origH: item.h,
      grain: item.grain,
      edges: item.edges,
      colorIndex: item.colorIndex,
      name: item.name
    };

    sheet.rects.push(placedItem);
    placed.push(item);
    occupy(placement);
  }

  sheet.freeRects = freeRects;
  return { sheet, placed, notPlaced, solverFamily: 'maxrects' };
}

// ============================================================================
// CUTLIST-STYLE GUILLOTINE FREE-RECT PACKER
// ----------------------------------------------------------------------------
// Klasyczny algorytm bin-packingu używany przez programy typu Cutlist Optimizer,
// MaxCut, OptiCut. Bazuje na pracy Jukka Jylänkiego "A Thousand Ways to Pack
// the Bin" (2010). NIE dzieli płyty na pasy — utrzymuje listę wolnych
// prostokątów i dla każdej formatki wybiera najlepszy "free rect", po czym
// dzieli go cięciem gilotynowym na dwa nowe wolne prostokąty.
//
// Skutek: formatki upakowane w jednym rogu, cały odpad konsoliduje się
// w przeciwnym rogu jako jeden duży blok = "Cutlist-look".
//
// Algorytm wykonuje multi-pass: próbuje wszystkie kombinacje sortowania
// + heurystyki Best-Fit + heurystyki Split (jak Cutlist), wybiera najlepszą.
// ============================================================================

function cutlistGuillotineSinglePass(items, sw, sh, kerf, opts = {}) {
  // opts: { sortMode, fitMode, splitMode, allowRotate, firstCutDirection }
  const sortMode = opts.sortMode || 'maxSide';
  const fitMode = opts.fitMode || 'BSSF';      // BSSF | BLSF | BAF
  const splitMode = opts.splitMode || 'SLAS';  // SLAS | LLAS | minArea
  const allowRotate = !!opts.allowRotate;
  const preferredFirstCut = normalizeFirstCutDirection(opts.firstCutDirection);
  const eps = (typeof DIM_EPS === 'number') ? DIM_EPS : 1e-6;
  const safeKerf = Math.max(0, Number(kerf) || 0);

  // 1) Sortuj formatki malejąco wg wybranego kryterium
  const sortKeyFn = {
    maxSide: (it) => Math.max(it.w, it.h),
    minSide: (it) => Math.min(it.w, it.h),
    area: (it) => it.w * it.h,
    width: (it) => it.w,
    height: (it) => it.h
  }[sortMode] || ((it) => Math.max(it.w, it.h));

  const sorted = items.slice().sort((a, b) => {
    const va = sortKeyFn(a);
    const vb = sortKeyFn(b);
    if (vb !== va) return vb - va;
    // tie-breaker: większa krótsza strona, potem większa powierzchnia
    const sa = Math.min(a.w, a.h), sb = Math.min(b.w, b.h);
    if (sb !== sa) return sb - sa;
    return (b.w * b.h) - (a.w * a.h);
  });

  const placed = [];
  const skippedItems = [];
  let freeRects = [{ x: 0, y: 0, w: sw, h: sh }];

  const buildOrientations = (item) => {
    const grain = item.grain || 'any';
    const grainLocked = (typeof sheetGrainEnabled !== 'undefined' && sheetGrainEnabled && grain !== 'any' && grain !== 'none');
    if (grainLocked) {
      const dims = getItemPlacementDims(item, (typeof sheetGrainDirection !== 'undefined' ? sheetGrainDirection : 'horizontal'));
      return [{ w: dims.w, h: dims.h, rotated: dims.rotated }];
    }

    const tries = [{ w: item.w, h: item.h, rotated: false }];
    if (allowRotate && item.w !== item.h) {
      tries.push({ w: item.h, h: item.w, rotated: true });
    }
    return tries;
  };

  const shouldUseHorizontalSplit = (mode, fr, placedRect, leftoverW, leftoverH) => {
    const w = Math.max(0, leftoverW);
    const h = Math.max(0, leftoverH);
    if (mode === 'LLAS') return w > h;
    if (mode === 'MINAS' || mode === 'minArea') return placedRect.w * h > w * placedRect.h;
    if (mode === 'MAXAS' || mode === 'maxArea') return placedRect.w * h <= w * placedRect.h;
    if (mode === 'SAS' || mode === 'shortAxis') return fr.w <= fr.h;
    if (mode === 'LAS' || mode === 'longAxis') return fr.w > fr.h;
    return w <= h;
  };

  for (const item of sorted) {
    let best = null;

    // Próbujemy wszystkie wolne prostokąty
    for (let fi = 0; fi < freeRects.length; fi++) {
      const fr = freeRects[fi];

      // Próbujemy obie orientacje (jeśli grain pozwala)
      const tries = buildOrientations(item);

      for (const t of tries) {
        if (t.w > fr.w + eps) continue;
        if (t.h > fr.h + eps) continue;

        const rawLeftoverW = fr.w - t.w;
        const rawLeftoverH = fr.h - t.h;
        const effectiveW = t.w + (rawLeftoverW > eps ? safeKerf : 0);
        const effectiveH = t.h + (rawLeftoverH > eps ? safeKerf : 0);
        if (effectiveW > fr.w + eps) continue;
        if (effectiveH > fr.h + eps) continue;

        const leftoverW = Math.max(0, fr.w - effectiveW);
        const leftoverH = Math.max(0, fr.h - effectiveH);
        let score;
        if (fitMode === 'BLSF') {
          // Best Long Side Fit
          score = Math.max(leftoverW, leftoverH) * 1e6 + Math.min(leftoverW, leftoverH);
        } else if (fitMode === 'BAF') {
          // Best Area Fit (preferuje min powierzchnię odpadu w tym free)
          score = (fr.w * fr.h - effectiveW * effectiveH) * 1e3 + Math.min(leftoverW, leftoverH);
        } else {
          // BSSF: Best Short Side Fit (default Cutlist)
          score = Math.min(leftoverW, leftoverH) * 1e6 + Math.max(leftoverW, leftoverH);
        }

        if (
          !best ||
          score < best.score ||
          (Math.abs(score - best.score) <= eps && (fr.y < best.fr.y || (Math.abs(fr.y - best.fr.y) <= eps && fr.x < best.fr.x)))
        ) {
          best = { fi, fr, t, score, leftoverW, leftoverH, rawLeftoverW, rawLeftoverH, effectiveW, effectiveH };
        }
      }
    }

    if (!best) {
      skippedItems.push(item);
      continue;
    }

    const { fi, fr, t } = best;
    const placement = {
      ...item,
      x: fr.x,
      y: fr.y,
      w: t.w,
      h: t.h,
      origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
      origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
      rotated: !!t.rotated,
      rot: t.rotated ? 90 : 0
    };
    placed.push(placement);

    // GUILLOTINE SPLIT — dzielimy fr na 2 nowe wolne prostokąty
    // Dwa warianty cięcia:
    //   (A) "horizontal" cięcie idzie poziomo na górze formatki:
    //       free_right = obok formatki, wysokość = wysokość formatki
    //       free_above = nad formatką, szerokość = szerokość całego fr
    //   (B) "vertical" cięcie idzie pionowo z prawej strony formatki:
    //       free_right = obok formatki, wysokość = wysokość całego fr
    //       free_above = nad formatką, szerokość = szerokość formatki
    const remW = Math.max(0, fr.w - t.w - (best.rawLeftoverW > eps ? safeKerf : 0));
    const remH = Math.max(0, fr.h - t.h - (best.rawLeftoverH > eps ? safeKerf : 0));

    const splitX = fr.x + t.w + (best.rawLeftoverW > eps ? safeKerf : 0);
    const splitY = fr.y + t.h + (best.rawLeftoverH > eps ? safeKerf : 0);
    const A_right = { x: splitX, y: fr.y, w: remW, h: t.h };
    const A_above = { x: fr.x, y: splitY, w: fr.w, h: remH };
    const B_right = { x: splitX, y: fr.y, w: remW, h: fr.h };
    const B_above = { x: fr.x, y: splitY, w: t.w, h: remH };

    const isInitialFullSheetCut = placed.length === 1
      && Math.abs(fr.x) <= eps
      && Math.abs(fr.y) <= eps
      && Math.abs(fr.w - sw) <= eps
      && Math.abs(fr.h - sh) <= eps;
    let useHorizontalSplit;
    if (isInitialFullSheetCut && preferredFirstCut === 'horizontal') useHorizontalSplit = true;
    else if (isInitialFullSheetCut && preferredFirstCut === 'vertical') useHorizontalSplit = false;
    else useHorizontalSplit = shouldUseHorizontalSplit(splitMode, fr, t, best.rawLeftoverW, best.rawLeftoverH);

    let chosenSplit;
    if (useHorizontalSplit) chosenSplit = [A_right, A_above];
    else chosenSplit = [B_right, B_above];

    // Zastąp fr nowymi wolnymi prostokątami (filtruj zerowe)
    freeRects.splice(fi, 1);
    for (const nr of chosenSplit) {
      if (nr.w > eps && nr.h > eps) freeRects.push(nr);
    }
  }

  return { placed, skipped: skippedItems, freeRects };
}

// Multi-pass: próbujemy wszystkie sensowne kombinacje sortowanie × fit × split
// i wybieramy najlepszy wynik. Cutlist robi to samo (kilkadziesiąt prób).
function cutlistGuillotinePack(itemsToPlace, sw, sh, kerf, options = {}) {
  const cutlistPackStartedAt = getSolverNowMs();
  const cutlistPackCacheKey = buildCutlistGuillotinePackCacheKey(itemsToPlace, sw, sh, kerf, options);
  const cachedCutlistPack = getSolverCacheEntry(solverCutlistGuillotinePackResultCache, cutlistPackCacheKey);
  if (cachedCutlistPack !== undefined) {
    recordOptimizationTiming('cutlistGuillotinePack', getSolverNowMs() - cutlistPackStartedAt, { cacheHit: true });
    return cachedCutlistPack;
  }
  const finishCutlistPack = (result) => {
    rememberSolverCacheEntry(solverCutlistGuillotinePackResultCache, cutlistPackCacheKey, result, SOLVER_RESULT_CACHE_LIMIT);
    recordOptimizationTiming('cutlistGuillotinePack', getSolverNowMs() - cutlistPackStartedAt, { cacheMiss: true });
    return result;
  };
  const allowRotate = options.allowRotate !== false;
  const preferredFirstCut = normalizeFirstCutDirection(options.firstCutDirection != null ? options.firstCutDirection : getFirstCutDirection());
  const packTarget = normalizeOptimizationTarget(options.target != null ? options.target : getOptimizationTarget());
  const trim = roundDim(Math.max(0, parseFloat(typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0) || 0));
  const usableSw = Math.max(0, sw - 2 * trim);
  const usableSh = Math.max(0, sh - 2 * trim);
  const maxSheets = Number.isFinite(Number(options.maxSheets)) && Number(options.maxSheets) > 0 ? Math.floor(Number(options.maxSheets)) : Infinity;

  const sortModes = ['maxSide', 'area', 'minSide', 'height', 'width'];
  const fitModes = ['BSSF', 'BLSF', 'BAF'];
  const splitModes = ['SLAS', 'LLAS', 'MINAS', 'MAXAS', 'SAS', 'LAS'];

  const classifyWasteRect = (rect, forceScrap) => {
    const w = roundDim(Math.max(0, Number(rect && rect.w) || 0));
    const h = roundDim(Math.max(0, Number(rect && rect.h) || 0));
    if (w <= 5 || h <= 5) return null;
    const x = roundDim(Math.max(0, Number(rect && rect.x) || 0));
    const y = roundDim(Math.max(0, Number(rect && rect.y) || 0));
    const minWSetting = typeof usableWasteMinW !== 'undefined' ? usableWasteMinW : 0;
    const minHSetting = typeof usableWasteMinH !== 'undefined' ? usableWasteMinH : 0;
    const hasExplicitUsableThreshold = (typeof autoWorkshopThresholds !== 'undefined' && autoWorkshopThresholds) || (Math.max(0, parseFloat(minWSetting) || 0) > 0) || (Math.max(0, parseFloat(minHSetting) || 0) > 0);
    const isBottomWaste = (y + h) >= sh - 1;
    const usableWidthThreshold = sw > 1500 ? 600 : sw * 0.3;
    const fallbackUsable = (!isBottomWaste && w >= usableWidthThreshold && h >= 20) || (Math.min(w, h) >= 150 && w * h >= 60000);
    const type = forceScrap ? 'scrap' : (hasExplicitUsableThreshold && typeof isUsableWasteDims === 'function' ? (isUsableWasteDims(w, h) ? 'usable' : 'scrap') : (fallbackUsable ? 'usable' : 'scrap'));
    return { x, y, w, h, type };
  };

  const buildWastesFromFreeRects = (freeRects) => {
    const wastes = [];
    for (const fr of (Array.isArray(freeRects) ? freeRects : [])) {
      const waste = classifyWasteRect({ x: fr.x + trim, y: fr.y + trim, w: fr.w, h: fr.h }, false);
      if (waste) wastes.push(waste);
    }
    if (trim > 0) {
      [
        { x: 0, y: 0, w: trim, h: sh },
        { x: sw - trim, y: 0, w: trim, h: sh },
        { x: trim, y: 0, w: usableSw, h: trim },
        { x: trim, y: sh - trim, w: usableSw, h: trim }
      ].forEach(rect => {
        const waste = classifyWasteRect(rect, true);
        if (waste) wastes.push(waste);
      });
    }
    return wastes;
  };

  const buildSheetFromPass = (pass, passDescription) => {
    const sheet = createSheet(sw, sh);
    sheet.strategy = 'cutlist-freerect';
    sheet.solverFamily = 'cutlist';
    sheet.trimMm = trim;
    sheet.kerfMm = kerf;
    sheet.cutlistPass = passDescription;
    sheet.rects = pass.placed.map(p => ({
      ...p,
      x: roundDim(p.x + trim),
      y: roundDim(p.y + trim),
      rotated: !!p.rotated,
      rot: p.rotated ? 90 : 0
    }));
    sheet.freeRects = (Array.isArray(pass.freeRects) ? pass.freeRects : []).map(fr => ({
      x: roundDim(fr.x + trim),
      y: roundDim(fr.y + trim),
      w: roundDim(fr.w),
      h: roundDim(fr.h)
    }));
    sheet.wastes = buildWastesFromFreeRects(pass.freeRects);
    return sheet;
  };

  const findBestSingleSheet = (itemsForSheet) => {
    let bestSheet = null;
    let bestPass = null;
    let bestSkippedCount = Infinity;
    let bestLargestRemnantArea = -1;
    let bestUsedArea = -1;
    let bestScrapArea = Infinity;
    let bestSetups = Infinity;
    let bestDirectionChanges = Infinity;
    let bestSteps = Infinity;
    let bestCutLengthMm = Infinity;
    let bestPassDescription = '';

    for (const sortMode of sortModes) {
      for (const fitMode of fitModes) {
        for (const splitMode of splitModes) {
          const pass = cutlistGuillotineSinglePass(
            itemsForSheet,
            usableSw,
            usableSh,
            kerf,
            { sortMode, fitMode, splitMode, allowRotate, firstCutDirection: preferredFirstCut }
          );

          // Buduj sheet kompatybilny z resztą kodu
          const passDescription = `${sortMode}+${fitMode}+${splitMode}`;
          const sheet = buildSheetFromPass(pass, passDescription);
          const usedArea = sheet.rects.reduce((s, r) => s + r.w * r.h, 0);
          const largestRemnantArea = computeLargestUsableRemnantArea(sheet.wastes);
          const scrapArea = computeScrapAreaFromWastes(sheet.wastes);
          const skippedCount = pass.skipped.length;

          // Rzeczywiste metryki cięcia (dla 'production' oceniamy wszystkie niedominowane kandydaty, zamiast traktować je jak 'remnants')
          let setups = packTarget === 'production' ? Infinity : 0;
          let directionChanges = packTarget === 'production' ? Infinity : 0;
          let steps = packTarget === 'production' ? Infinity : 0;
          let cutLengthMm = packTarget === 'production' ? Infinity : 0;
          if (packTarget === 'production' && skippedCount <= bestSkippedCount && sheet.rects.length > 0) {
            const slicingPlan = (typeof tryBuildSlicingCutPlanFromRects === 'function')
              ? tryBuildSlicingCutPlanFromRects(sheet)
              : null;
            if (slicingPlan && typeof buildCutPlanMetrics === 'function') {
              const metrics = buildCutPlanMetrics(slicingPlan);
              sheet.cutPlan = slicingPlan;
              sheet.cutMetrics = metrics;
              setups = Number(metrics.setups) || 0;
              directionChanges = Number(metrics.directionChanges) || 0;
              steps = Number(metrics.steps) || 0;
              cutLengthMm = Number(metrics.totalCutLengthMm) || 0;
            }
          }

          // Wybór best zależy od celu:
          // - 'sheets':     min skipped -> max usedArea -> min scrapArea -> max largestRemnant
          // - 'waste':      min skipped -> min scrapArea -> max usedArea -> max largestRemnant
          // - 'production': min skipped -> min setups -> min directionChanges -> min steps -> min cutLengthMm -> min scrapArea -> max usedArea -> max largestRemnant
          // - 'remnants':   min skipped -> max largestRemnant -> max usedArea -> min scrapArea
          let isBetter = false;
          if (skippedCount < bestSkippedCount) {
            isBetter = true;
          } else if (skippedCount === bestSkippedCount) {
            if (packTarget === 'waste') {
              isBetter =
                (scrapArea < bestScrapArea - 100) ||
                (Math.abs(scrapArea - bestScrapArea) <= 100 && usedArea > bestUsedArea + 100) ||
                (Math.abs(scrapArea - bestScrapArea) <= 100 && Math.abs(usedArea - bestUsedArea) <= 100 && largestRemnantArea > bestLargestRemnantArea + 100);
            } else if (packTarget === 'sheets') {
              isBetter =
                (usedArea > bestUsedArea + 100) ||
                (Math.abs(usedArea - bestUsedArea) <= 100 && scrapArea < bestScrapArea - 100) ||
                (Math.abs(usedArea - bestUsedArea) <= 100 && Math.abs(scrapArea - bestScrapArea) <= 100 && largestRemnantArea > bestLargestRemnantArea + 100);
            } else if (packTarget === 'production') {
              isBetter =
                (setups < bestSetups) ||
                (setups === bestSetups && directionChanges < bestDirectionChanges) ||
                (setups === bestSetups && directionChanges === bestDirectionChanges && steps < bestSteps) ||
                (setups === bestSetups && directionChanges === bestDirectionChanges && steps === bestSteps && cutLengthMm < bestCutLengthMm - 1) ||
                (setups === bestSetups && directionChanges === bestDirectionChanges && steps === bestSteps && Math.abs(cutLengthMm - bestCutLengthMm) <= 1 && scrapArea < bestScrapArea - 100) ||
                (setups === bestSetups && directionChanges === bestDirectionChanges && steps === bestSteps && Math.abs(cutLengthMm - bestCutLengthMm) <= 1 && Math.abs(scrapArea - bestScrapArea) <= 100 && usedArea > bestUsedArea + 100) ||
                (setups === bestSetups && directionChanges === bestDirectionChanges && steps === bestSteps && Math.abs(cutLengthMm - bestCutLengthMm) <= 1 && Math.abs(scrapArea - bestScrapArea) <= 100 && Math.abs(usedArea - bestUsedArea) <= 100 && largestRemnantArea > bestLargestRemnantArea + 100);
            } else {
              isBetter =
                (largestRemnantArea > bestLargestRemnantArea + 100) ||
                (Math.abs(largestRemnantArea - bestLargestRemnantArea) <= 100 && usedArea > bestUsedArea + 100) ||
                (Math.abs(largestRemnantArea - bestLargestRemnantArea) <= 100 && Math.abs(usedArea - bestUsedArea) <= 100 && scrapArea < bestScrapArea - 100);
            }
          }

          if (isBetter) {
            bestSkippedCount = skippedCount;
            bestLargestRemnantArea = largestRemnantArea;
            bestUsedArea = usedArea;
            bestScrapArea = scrapArea;
            bestSetups = setups;
            bestDirectionChanges = directionChanges;
            bestSteps = steps;
            bestCutLengthMm = cutLengthMm;
            bestSheet = sheet;
            bestPass = pass;
            bestPassDescription = passDescription;
          }
        }
      }
    }
    return bestSheet ? { sheet: bestSheet, pass: bestPass, description: bestPassDescription } : null;
  };

  const sheets = [];
  const passDescriptions = [];
  let remaining = itemsToPlace.slice();

  if (usableSw > 0 && usableSh > 0) {
    while (remaining.length > 0 && sheets.length < maxSheets) {
      const best = findBestSingleSheet(remaining);
      if (!best || !best.sheet || !Array.isArray(best.sheet.rects) || best.sheet.rects.length === 0) break;
      sheets.push(best.sheet);
      passDescriptions.push(best.description);
      remaining = best.pass && Array.isArray(best.pass.skipped) ? best.pass.skipped : [];
    }
  }

  const totalArea = sheets.length * sw * sh;
  const usedArea = sheets.reduce((s, sheet) => s + sheet.rects.reduce((a, r) => a + r.w * r.h, 0), 0);
  const utilization = totalArea > 0 ? (usedArea / totalArea) * 100 : 0;

  return finishCutlistPack({
    sheets,
    skipped: remaining.length,
    utilization: utilization.toFixed(1),
    solverFamily: 'cutlist',
    strictVariantName: 'cutlist-freerect',
    cutlistPass: passDescriptions.join(' | '),
    totalWasteArea: sheets.reduce((sum, s) => sum + computeWasteAreaFromWastes(s.wastes), 0),
    totalScrapArea: sheets.reduce((sum, s) => sum + computeScrapAreaFromWastes(s.wastes), 0),
    totalUsableArea: sheets.reduce((sum, s) => sum + computeUsableAreaFromWastes(s.wastes), 0),
    totalUsableRemnantScore: sheets.reduce((sum, s) => sum + computeUsableRemnantQualityFromWastes(s.wastes), 0),
    totalCutSteps: sheets.reduce((sum, s) => sum + (s.cutMetrics ? (s.cutMetrics.steps || 0) : 0), 0),
    totalSetups: sheets.reduce((sum, s) => sum + (s.cutMetrics ? (s.cutMetrics.setups || 0) : 0), 0),
    totalDirectionChanges: sheets.reduce((sum, s) => sum + (s.cutMetrics ? (s.cutMetrics.directionChanges || 0) : 0), 0),
    totalCutLengthMm: sheets.reduce((sum, s) => sum + (s.cutMetrics ? (s.cutMetrics.totalCutLengthMm || 0) : 0), 0)
  });
}

// Dokładny solver branch-and-bound (exact guillotine backtracking) dla małych końcówek (≤ 12 formatek na arkusz).
// Łamie symetrię identycznych elementów, przycina gałęzie ograniczeniem pola z rzazem (padded area bound)
// i respektuje ścisły limit węzłów oraz czasu, więc nigdy nie zawiesi przeglądarki.
function exactGuillotineTailPack(itemsToPlace, sw, sh, kerf, options = {}) {
  const validItems = Array.isArray(itemsToPlace) ? itemsToPlace.filter(Boolean) : [];
  if (validItems.length === 0 || validItems.length > 12) return null;

  const trim = roundDim(Math.max(0, Number(options.trimMm != null ? options.trimMm : (typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0)) || 0));
  const usableW = roundDim(Math.max(0, (Number(sw) || 0) - 2 * trim));
  const usableH = roundDim(Math.max(0, (Number(sh) || 0) - 2 * trim));
  const safeKerf = Math.max(0, Number(kerf) || 0);
  if (usableW <= 0 || usableH <= 0) return null;

  const maxNodes = Math.max(500, Math.min(80000, Math.round(Number(options.maxNodes) || 24000)));
  const maxMs = Math.max(20, Math.min(1000, Number(options.maxMs) || 140));
  const eps = (typeof DIM_EPS === 'number') ? DIM_EPS : 1e-6;
  const startedAt = getSolverNowMs();
  const grainEnabled = typeof sheetGrainEnabled !== 'undefined' ? !!sheetGrainEnabled : false;
  const grainDir = typeof sheetGrainDirection !== 'undefined' ? sheetGrainDirection : 'horizontal';
  const allowRotate = options.allowRotate !== false;
  const strict2StageOnly = !!options.strict2Stage;

  const sortedItems = validItems.slice().sort((a, b) =>
    ((b.w || 0) * (b.h || 0)) - ((a.w || 0) * (a.h || 0)) ||
    Math.max(b.w || 0, b.h || 0) - Math.max(a.w || 0, a.h || 0)
  );

  // Szybki warunek konieczny pola (z dokładnym rzazem +k)
  const sheetPaddedArea = (usableW + safeKerf) * (usableH + safeKerf);
  const totalItemPaddedArea = sortedItems.reduce((s, it) => s + ((it.w || 0) + safeKerf) * ((it.h || 0) + safeKerf), 0);
  if (totalItemPaddedArea > sheetPaddedArea + 1) return null;

  const itemOrientations = sortedItems.map((item) => {
    const grain = item.grain || 'any';
    if (grainEnabled && grain !== 'any' && grain !== 'none') {
      const dims = getItemPlacementDims(item, grainDir);
      return [{ w: dims.w, h: dims.h, rotated: !!dims.rotated }];
    }
    const list = [{ w: item.w, h: item.h, rotated: false }];
    if (allowRotate && Math.abs((item.w || 0) - (item.h || 0)) > eps) {
      list.push({ w: item.h, h: item.w, rotated: true });
    }
    return list;
  });

  // Prawdziwa deduplikacja symetrii: sygnatura geometryczna dla identycznych formatek
  const itemSig = sortedItems.map((item, idx) => {
    const o = itemOrientations[idx];
    const dimsKey = o.map(t => `${roundDim(t.w)}x${roundDim(t.h)}:${t.rotated ? 1 : 0}`).join(',');
    return `${dimsKey}|${item.grain || 'any'}`;
  });

  const itemPaddedArea = sortedItems.map(it => ((it.w || 0) + safeKerf) * ((it.h || 0) + safeKerf));

  // Sprawdzenie, czy każda formatka w ogóle mieści się w pustym arkuszu
  for (let i = 0; i < sortedItems.length; i++) {
    const fitsAny = itemOrientations[i].some(t => t.w <= usableW + eps && t.h <= usableH + eps);
    if (!fitsAny) return null;
  }

  let nodes = 0;
  let aborted = false;

  // === TRYB EXACT STRICT-2STAGE (2-stopniowy podział pasami z deduplikacją symetrii) ===
  if (strict2StageOnly) {
    let strictSolution = null;
    const used = new Uint8Array(sortedItems.length);
    const tryStrictOrientation = (firstStage) => {
      if (strictSolution || aborted) return;
      const isH = firstStage === 'horizontal';
      const alongCap = isH ? usableW : usableH;
      const acrossCap = isH ? usableH : usableW;
      const stripsBuf = [];

      const packBands = (cursorAcross, remainingCount) => {
        if (strictSolution || aborted) return;
        if (remainingCount === 0) {
          strictSolution = { firstStage, strips: stripsBuf.map(st => ({ ...st, items: st.items.slice() })) };
          return;
        }
        nodes++;
        if (nodes > maxNodes || ((nodes & 63) === 0 && (getSolverNowMs() - startedAt) > maxMs)) {
          aborted = true;
          return;
        }
        const remAcross = acrossCap - cursorAcross;
        if (remAcross <= eps) return;

        // Fail-first: wybierz największą nieułożoną formatkę jako kotwicę nowego pasa (z łamaniem symetrii)
        let anchorIdx = -1;
        for (let i = 0; i < sortedItems.length; i++) {
          if (!used[i]) { anchorIdx = i; break; }
        }
        if (anchorIdx < 0) return;

        const triedBandSizes = new Set();
        const anchorOrients = itemOrientations[anchorIdx];
        for (const ao of anchorOrients) {
          if (strictSolution || aborted) break;
          const anchorAlong = isH ? ao.w : ao.h;
          const anchorAcross = isH ? ao.h : ao.w;
          if (anchorAlong > alongCap + eps || anchorAcross > remAcross + eps) continue;
          const bandSize = roundDim(anchorAcross);
          if (triedBandSizes.has(bandSize)) continue;
          triedBandSizes.add(bandSize);

          const curStrip = { start: cursorAcross, size: bandSize, items: [{ idx: anchorIdx, t: ao, along: anchorAlong, across: anchorAcross }] };
          used[anchorIdx] = 1;
          stripsBuf.push(curStrip);

          const fillStrip = (cursorAlong, remCountInStrip) => {
            if (strictSolution || aborted) return;
            // Opcja 1: zamknij pas i otwórz kolejny
            const nextAcross = cursorAcross + bandSize + (remCountInStrip > 0 ? safeKerf : 0);
            if (remCountInStrip === 0) {
              strictSolution = { firstStage, strips: stripsBuf.map(st => ({ ...st, items: st.items.slice() })) };
              return;
            }
            // Opcja 2: dołóż pasującą formatkę do bieżącego pasa (deduplikując identyczne sygnatury)
            const remAlong = alongCap - cursorAlong;
            if (remAlong > eps) {
              const triedChildSigs = new Set();
              for (let j = 0; j < sortedItems.length; j++) {
                if (strictSolution || aborted) break;
                if (used[j]) continue;
                const sig = itemSig[j];
                if (triedChildSigs.has(sig)) continue;
                let bestFit = null;
                for (const jo of itemOrientations[j]) {
                  const jl = isH ? jo.w : jo.h;
                  const ja = isH ? jo.h : jo.w;
                  if (ja <= bandSize + eps && jl + safeKerf <= remAlong + eps) {
                    if (!bestFit || ja > bestFit.across || (Math.abs(ja - bestFit.across) <= eps && jl > bestFit.along)) {
                      bestFit = { idx: j, t: jo, along: jl, across: ja };
                    }
                  }
                }
                if (!bestFit) continue;
                triedChildSigs.add(sig);
                used[j] = 1;
                curStrip.items.push(bestFit);
                fillStrip(cursorAlong + safeKerf + bestFit.along, remCountInStrip - 1);
                curStrip.items.pop();
                used[j] = 0;
              }
            }
            // Zamknij pas
            packBands(nextAcross, remCountInStrip);
          };

          fillStrip(anchorAlong, remainingCount - 1);
          stripsBuf.pop();
          used[anchorIdx] = 0;
        }
      };

      packBands(0, sortedItems.length);
    };

    tryStrictOrientation('horizontal');
    if (!strictSolution && !aborted) tryStrictOrientation('vertical');
    if (!strictSolution) return null;

    const isH = strictSolution.firstStage === 'horizontal';
    const rects = [];
    const builtStrips = [];
    for (const st of strictSolution.strips) {
      let cursorAlong = trim;
      const subStrips = [];
      const stripRects = [];
      for (const entry of st.items) {
        const item = sortedItems[entry.idx];
        const x = roundDim(isH ? cursorAlong : (trim + st.start));
        const y = roundDim(isH ? (trim + st.start) : cursorAlong);
        const placed = {
          ...item,
          x,
          y,
          w: roundDim(entry.t.w),
          h: roundDim(entry.t.h),
          origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
          origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
          rotated: !!entry.t.rotated,
          rot: entry.t.rotated ? 90 : 0
        };
        rects.push(placed);
        stripRects.push(placed);
        subStrips.push({ start: roundDim(cursorAlong - trim), size: roundDim(entry.along), rects: [placed] });
        cursorAlong = roundDim(cursorAlong + entry.along + safeKerf);
      }
      builtStrips.push({ start: roundDim(st.start), size: roundDim(st.size), rects: stripRects, subStrips });
    }
    const sheet = createSheet(sw, sh);
    sheet.strategy = 'exact-strict2stage-bb';
    sheet.solverFamily = 'strict2stage';
    sheet.trimMm = trim;
    sheet.kerfMm = safeKerf;
    sheet.rects = rects;
    sheet.strict2Stage = { firstStage: strictSolution.firstStage, strips: builtStrips };
    if (typeof computeStrict2StageWastes === 'function' && typeof buildStrict2StageCutPlanSteps === 'function') {
      const strictWastes = computeStrict2StageWastes(sheet.strict2Stage, trim, trim, usableW, usableH, sw, sh, safeKerf, trim);
      for (const w of strictWastes) {
        if (w && typeof w.w === 'number' && typeof w.h === 'number') {
          w.type = (typeof isUsableWasteDims === 'function' && isUsableWasteDims(w.w, w.h)) ? 'usable' : 'scrap';
        }
      }
      sheet.wastes = typeof sortStrict2StageWastesByCutOrder === 'function'
        ? sortStrict2StageWastesByCutOrder(strictWastes.filter(w => w.w > 5 && w.h > 5), sheet.strict2Stage, trim, trim, usableW, usableH)
        : strictWastes.filter(w => w.w > 5 && w.h > 5);
      const F = typeof DIM_ROUND_FACTOR === 'number' ? DIM_ROUND_FACTOR : 10;
      const toU = (mm) => Math.round((mm || 0) * F);
      const fromU = (u) => (u || 0) / F;
      const strictSteps = buildStrict2StageCutPlanSteps(builtStrips, strictSolution.firstStage, {
        toU, fromU, originXU: toU(trim), originYU: toU(trim),
        usableSwU: toU(usableW), usableShU: toU(usableH),
        sw, sh, swU: toU(sw), EPSU: 1, kerfU: toU(safeKerf), trim
      });
      sheet.cutPlan = { mode: 'strict-2stage', firstStage: strictSolution.firstStage, steps: strictSteps };
      if (typeof buildCutPlanMetrics === 'function') sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
      if (typeof storeCutPlanInCache === 'function') storeCutPlanInCache(sheet, sheet.cutPlan);
    } else {
      calculateWastes(sheet, safeKerf);
      rebuildCutPlanFromLayout(sheet);
    }
    if (validateSheetPhysicalFeasibility(sheet, safeKerf, { requireGuillotinePlan: true }).length > 0) {
      return null;
    }
    return sheet;
  }

  let solutionPlacements = null;
  const placedBuf = [];
  const used = new Uint8Array(sortedItems.length);

  // Pamięć kanonicznego stanu (deduplikacja identycznych podproblemów w drzewie B&B)
  const failedStateKeys = new Set();

  const buildCanonicalStateKey = (freeRects) => {
    const fKeys = freeRects.map(fr => `${roundDim(fr.w)}x${roundDim(fr.h)}`).sort().join(',');
    const uKeys = [];
    for (let i = 0; i < sortedItems.length; i++) {
      if (!used[i]) uKeys.push(itemSig[i]);
    }
    return `${fKeys}#${uKeys.join(',')}`;
  };

  const dfs = (freeRects, remainingCount, remainingPaddedArea) => {
    if (solutionPlacements || aborted) return;
    if (remainingCount === 0) {
      solutionPlacements = placedBuf.slice();
      return;
    }
    nodes++;
    if (nodes > maxNodes || ((nodes & 63) === 0 && (getSolverNowMs() - startedAt) > maxMs)) {
      aborted = true;
      return;
    }
    if (freeRects.length === 0) return;

    // Przycinanie po łącznym polu z rzazem
    let availPaddedArea = 0;
    for (let i = 0; i < freeRects.length; i++) {
      availPaddedArea += (freeRects[i].w + safeKerf) * (freeRects[i].h + safeKerf);
    }
    if (remainingPaddedArea > availPaddedArea + 1) return;

    // Przycinanie kanoniczne po stanie (wyklucza identyczne symetryczne gałęzie)
    const stateKey = buildCanonicalStateKey(freeRects);
    if (failedStateKeys.has(stateKey)) return;

    // Sprawdź czy każda nieułożona formatka mieści się w KTÓRYMKOLWIEK wolnym prostokącie.
    for (let i = 0; i < sortedItems.length; i++) {
      if (used[i]) continue;
      let canFitAnywhere = false;
      const orients = itemOrientations[i];
      for (let fi = 0; fi < freeRects.length && !canFitAnywhere; fi++) {
        const fr = freeRects[fi];
        for (let oi = 0; oi < orients.length; oi++) {
          if (orients[oi].w <= fr.w + eps && orients[oi].h <= fr.h + eps) {
            canFitAnywhere = true;
            break;
          }
        }
      }
      if (!canFitAnywhere) {
        if (failedStateKeys.size < 16000) failedStateKeys.add(stateKey);
        return;
      }
    }

    // Wybierz największą nieułożoną formatkę (fail-first) i rozgałęziaj jej umieszczenie
    let nextIdx = -1;
    for (let i = 0; i < sortedItems.length; i++) {
      if (!used[i]) { nextIdx = i; break; }
    }
    if (nextIdx < 0) return;

    const item = sortedItems[nextIdx];
    const orients = itemOrientations[nextIdx];
    const triedFreeRects = new Set();

    // Sortuj wolne prostokąty po najlepszym dopasowaniu (MRV / BSSF) żeby jak najszybciej trafić rozwiązanie
    const candidateMoves = [];
    for (let fi = 0; fi < freeRects.length; fi++) {
      const fr = freeRects[fi];
      const frKey = `${roundDim(fr.w)}x${roundDim(fr.h)}`;
      if (triedFreeRects.has(frKey)) continue;
      triedFreeRects.add(frKey);
      for (let oi = 0; oi < orients.length; oi++) {
        const t = orients[oi];
        if (t.w > fr.w + eps || t.h > fr.h + eps) continue;
        const rawRemW = fr.w - t.w;
        const rawRemH = fr.h - t.h;
        const effW = t.w + (rawRemW > eps ? safeKerf : 0);
        const effH = t.h + (rawRemH > eps ? safeKerf : 0);
        if (effW > fr.w + eps || effH > fr.h + eps) continue;
        const remW = Math.max(0, fr.w - effW);
        const remH = Math.max(0, fr.h - effH);
        const score = Math.min(remW, remH) * 1e6 + Math.max(remW, remH);
        candidateMoves.push({ fi, fr, t, remW, remH, effW, effH, rawRemW, rawRemH, score });
      }
    }

    candidateMoves.sort((a, b) => a.score - b.score);

    used[nextIdx] = 1;
    const nextRemArea = remainingPaddedArea - itemPaddedArea[nextIdx];
    for (let mi = 0; mi < candidateMoves.length; mi++) {
      if (solutionPlacements || aborted) break;
      const m = candidateMoves[mi];
      const splitX = m.fr.x + m.t.w + (m.rawRemW > eps ? safeKerf : 0);
      const splitY = m.fr.y + m.t.h + (m.rawRemH > eps ? safeKerf : 0);

      placedBuf.push({
        ...item,
        x: roundDim(m.fr.x + trim),
        y: roundDim(m.fr.y + trim),
        w: roundDim(m.t.w),
        h: roundDim(m.t.h),
        origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
        origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
        rotated: !!m.t.rotated,
        rot: m.t.rotated ? 90 : 0
      });

      const baseFree = freeRects.slice(0, m.fi).concat(freeRects.slice(m.fi + 1));

      // Split A (poziome cięcie oddzielające pas górny od prawego) i Split B (pionowe cięcie)
      const splitA = [];
      if (m.remW > eps && m.t.h > eps) splitA.push({ x: splitX, y: m.fr.y, w: m.remW, h: m.t.h });
      if (m.fr.w > eps && m.remH > eps) splitA.push({ x: m.fr.x, y: splitY, w: m.fr.w, h: m.remH });
      const splitB = [];
      if (m.remW > eps && m.fr.h > eps) splitB.push({ x: splitX, y: m.fr.y, w: m.remW, h: m.fr.h });
      if (m.t.w > eps && m.remH > eps) splitB.push({ x: m.fr.x, y: splitY, w: m.t.w, h: m.remH });

      const prefersHorizontalFirst = m.remW <= m.remH;
      const splitOrder = (m.remW <= eps || m.remH <= eps)
        ? [splitA]
        : (prefersHorizontalFirst ? [splitA, splitB] : [splitB, splitA]);

      for (const sp of splitOrder) {
        if (solutionPlacements || aborted) break;
        const nextFree = sp.length > 0 ? baseFree.concat(sp) : baseFree;
        dfs(nextFree, remainingCount - 1, nextRemArea);
      }

      placedBuf.pop();
    }
    used[nextIdx] = 0;

    if (!solutionPlacements && !aborted && failedStateKeys.size < 16000) {
      failedStateKeys.add(stateKey);
    }
  };

  dfs([{ x: 0, y: 0, w: usableW, h: usableH }], sortedItems.length, totalItemPaddedArea);

  if (!solutionPlacements || solutionPlacements.length !== sortedItems.length) return null;

  const sheet = createSheet(sw, sh);
  sheet.strategy = 'exact-guillotine-bb';
  sheet.solverFamily = 'cutlist';
  sheet.trimMm = trim;
  sheet.kerfMm = safeKerf;
  sheet.rects = solutionPlacements;
  calculateWastes(sheet, safeKerf);
  rebuildCutPlanFromLayout(sheet);
  if (validateSheetPhysicalFeasibility(sheet, safeKerf, { requireGuillotinePlan: true }).length > 0) {
    return null;
  }
  return sheet;
}

function optimizedMultiStrategy(itemsToPlace, sw, sh, kerf) {
  panelSawStrict2Stage = isStrict2StageMode();
  const optimizedStrategyStartedAt = getSolverNowMs();
  const optimizedStrategyCacheKey = buildOptimizedMultiStrategyCacheKey(itemsToPlace, sw, sh, kerf);
  const cachedOptimizedStrategy = getSolverCacheEntry(solverOptimizedStrategyResultCache, optimizedStrategyCacheKey);
  if (cachedOptimizedStrategy !== undefined) {
    recordOptimizationTiming('optimizedMultiStrategy', getSolverNowMs() - optimizedStrategyStartedAt, { cacheHit: true });
    return cachedOptimizedStrategy;
  }
  const finishOptimizedStrategy = (result) => {
    rememberSolverCacheEntry(solverOptimizedStrategyResultCache, optimizedStrategyCacheKey, result, SOLVER_RESULT_CACHE_LIMIT);
    recordOptimizationTiming('optimizedMultiStrategy', getSolverNowMs() - optimizedStrategyStartedAt, { cacheMiss: true });
    return result;
  };

  {
    const baseItems = groupIdenticalRects(itemsToPlace, { preserveOrder: true });
    const target = getOptimizationTarget();
    const itemCount = baseItems.length;
    const aspectRatio = Math.max(sw, sh) / Math.max(1, Math.min(sw, sh));
    const familyCount = new Set(baseItems.map(item => `${Math.min(item.w, item.h)}x${Math.max(item.w, item.h)}_${item.grain || 'any'}`)).size;
    const strictSearchMode = activeOptimizationProfile && activeOptimizationProfile.resolvedMode
      ? activeOptimizationProfile.resolvedMode
      : (activeOptimizationProfile && activeOptimizationProfile.name ? activeOptimizationProfile.name : 'standard');
    const strictDeepMode = strictSearchMode === 'deep';
    const useDeepSearch = strictDeepMode && (target === 'production' || target === 'remnants' || target === 'waste');
    const strictFastMode = strictSearchMode === 'fast';
    const allStrictVariantDefs = [
      {
        name: 'cutlist-core',
        options: {
          stripLookaheadMultiplier: useDeepSearch ? 1.28 : 1.18,
          subStripLookaheadMultiplier: useDeepSearch ? 1.32 : 1.20,
          blockedPenaltyWeight: useDeepSearch ? 1.85 : 1.65,
          laneBonusWeight: useDeepSearch ? 1.72 : 1.48,
          familyBonusWeight: useDeepSearch ? 1.90 : 1.60,
          deepMode: useDeepSearch,
          stripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : (itemCount <= 24 ? 3 : 2),
          stripBeamDepth: (strictFastMode || itemCount > 24) ? 1 : 2,
          stripBeamBranchLimit: (strictFastMode || itemCount > 48) ? 2 : 3,
          stripBeamFutureWeight: useDeepSearch ? 0.80 : 0.72,
          subStripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          subStripBeamDepth: (useDeepSearch && itemCount <= 20) ? 2 : 1,
          subStripBeamBranchLimit: (strictFastMode || itemCount > 48) ? 2 : 3,
          subStripBeamFutureWeight: useDeepSearch ? 0.82 : 0.74
        }
      },
      {
        name: 'balanced',
        options: {
          deepMode: useDeepSearch,
          stripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : (itemCount <= 24 ? 2 : 2),
          stripBeamDepth: (strictFastMode || itemCount > 24) ? 1 : 2,
          stripBeamBranchLimit: 2,
          stripBeamFutureWeight: useDeepSearch ? 0.68 : 0.58,
          subStripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          subStripBeamDepth: 1,
          subStripBeamBranchLimit: 2,
          subStripBeamFutureWeight: useDeepSearch ? 0.70 : 0.60
        }
      },
      {
        name: 'preserve-lanes',
        options: {
          stripLookaheadMultiplier: useDeepSearch ? 1.12 : 1.08,
          subStripLookaheadMultiplier: useDeepSearch ? 1.16 : 1.10,
          blockedPenaltyWeight: useDeepSearch ? 1.40 : 1.28,
          laneBonusWeight: 1.28,
          familyBonusWeight: 1.05,
          deepMode: useDeepSearch,
          stripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : (itemCount <= 24 ? 3 : 2),
          stripBeamDepth: (strictFastMode || itemCount > 24) ? 1 : 2,
          stripBeamBranchLimit: (strictFastMode || itemCount > 48) ? 2 : 3,
          stripBeamFutureWeight: useDeepSearch ? 0.74 : 0.64,
          subStripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          subStripBeamDepth: 1,
          subStripBeamBranchLimit: 2,
          subStripBeamFutureWeight: useDeepSearch ? 0.76 : 0.66
        }
      },
      {
        name: 'family-series',
        options: {
          stripLookaheadMultiplier: 1.02,
          subStripLookaheadMultiplier: 1.04,
          blockedPenaltyWeight: 1.18,
          laneBonusWeight: 1.08,
          familyBonusWeight: 1.55,
          deepMode: useDeepSearch,
          stripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          stripBeamDepth: (strictFastMode || itemCount > 24) ? 1 : 2,
          stripBeamBranchLimit: 2,
          stripBeamFutureWeight: 0.66,
          subStripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          subStripBeamDepth: 1,
          subStripBeamBranchLimit: 2,
          subStripBeamFutureWeight: 0.68
        }
      }
    ];
    if (itemCount <= 32 || aspectRatio >= 1.7 || familyCount >= 4) {
      allStrictVariantDefs.push({
        name: 'compact-fill',
        options: {
          stripLookaheadMultiplier: target === 'production' ? 1.18 : 1.12,
          subStripLookaheadMultiplier: 1.10,
          blockedPenaltyWeight: 0.90,
          laneBonusWeight: 0.92,
          familyBonusWeight: 0.90,
          deepMode: useDeepSearch,
          stripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          stripBeamDepth: (strictFastMode || itemCount > 24) ? 1 : 2,
          stripBeamBranchLimit: 2,
          stripBeamFutureWeight: 0.52,
          subStripBeamWidth: (strictFastMode || itemCount > 48) ? 1 : 2,
          subStripBeamDepth: 1,
          subStripBeamBranchLimit: 2,
          subStripBeamFutureWeight: 0.54
        }
      });
    }
    // Odblokuj 5. wariant 'compact-fill' dla małych/średnich zleceń (<= 24 elementów)
    const baseStrictVariantLimit = itemCount > 48 ? 2 : (itemCount > 24 ? 3 : 5);
    const strictVariantLimit = strictDeepMode
      ? baseStrictVariantLimit
      : Math.min(baseStrictVariantLimit, strictSearchMode === 'fast' ? 1 : (itemCount > 24 ? 2 : (allStrictVariantDefs.length >= 5 && itemCount <= 20 ? 4 : 3)));
    const strictVariantDefs = allStrictVariantDefs.slice(0, strictVariantLimit);

    const buildStrictCandidate = (items, firstStage, variantDef) => {
      const candidate = strict2StageStripPack(items, sw, sh, kerf, firstStage, 1, {
        ...((variantDef && variantDef.options) ? variantDef.options : {}),
        variantName: (variantDef && variantDef.name) ? variantDef.name : 'balanced'
      });
      if (candidate) {
        candidate.searchKey = candidate.searchKey || `strict2stage|${(variantDef && variantDef.name) ? variantDef.name : 'balanced'}|${firstStage}`;
      }
      return candidate;
    };

    const normalizeSingleSheetCandidate = (sheet, skippedCount, searchKey) => {
      if (sheet) {
        calculateWastes(sheet, kerf);
        rebuildCutPlanFromLayout(sheet);
      }
      const normalized = summarizeOptimizationResult({
        sheets: sheet ? [sheet] : [],
        skipped: Math.max(0, Number(skippedCount) || 0),
        searchKey: searchKey || ''
      }, 1);
      normalized.searchKey = searchKey || normalized.searchKey;
      return normalized;
    };

    const isPanelSawStrictSummary = (summary) => {
      if (!summary || !Array.isArray(summary.sheets)) return false;
      for (const sheet of summary.sheets) {
        if (!sheet || !Array.isArray(sheet.rects) || sheet.rects.length === 0) continue;
        if (!sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') return false;
        if (!sheet.strict2Stage || !Array.isArray(sheet.strict2Stage.strips)) return false;
        if (!doesStrict2StageMatchRects(sheet)) return false;
      }
      return validateStrict2StageSheets(summary.sheets, kerf).length === 0;
    };

    const improveSingleSheetByGapFill = (candidate) => {
      if (!candidate || !Array.isArray(candidate.sheets) || candidate.sheets.length === 0) {
        const emptySummary = summarizeOptimizationResult(candidate, 1);
        if (emptySummary && candidate && candidate.searchKey) emptySummary.searchKey = candidate.searchKey;
        return emptySummary;
      }

      const firstSheet = candidate.sheets[0];
      const placedIds = new Set((firstSheet && Array.isArray(firstSheet.rects) ? firstSheet.rects : []).map(rect => rect.id));
      const remainingItems = baseItems.filter(item => !placedIds.has(item.id));
      return normalizeSingleSheetCandidate(firstSheet, remainingItems.length, candidate.searchKey || 'strict2stage');
    };

    const evaluateStrictSingleSheetLookahead = (candidate) => improveSingleSheetByGapFill(candidate);

    const portfolioEntries = [];
    let bestEntry = null;
    const firstCutDirections = getFirstCutDirectionsToTry();
    for (const variantDef of strictVariantDefs) {
      for (const firstStage of firstCutDirections) {
        const candidate = buildStrictCandidate(baseItems, firstStage, variantDef);
        if (!candidate) continue;
        const summary = evaluateStrictSingleSheetLookahead(candidate);
        if (panelSawStrict2Stage && !isPanelSawStrictSummary(summary)) continue;
        const entry = { candidate: summary, summary, variantName: variantDef.name, firstStage };
        portfolioEntries.push(entry);
        if (!bestEntry || compareStrict2StageResults(bestEntry.summary, summary) === summary) bestEntry = entry;
      }
    }

    if (!panelSawStrict2Stage) {
      const shouldRunFallbackPortfolio = true;

      if (shouldRunFallbackPortfolio) {
        const fallbackVariantLimit = strictDeepMode
          ? (itemCount <= 24 ? 5 : (itemCount <= 48 ? 4 : 3))
          : (strictSearchMode === 'fast' ? 2 : (itemCount <= 16 ? 4 : 3));
        const fallbackItemVariants = buildItemOrderVariants(baseItems).slice(0, fallbackVariantLimit);
        const fallbackPackers = [
          { name: 'fallback-maxrects-ssf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'short-side' }) },
          { name: 'fallback-maxrects-lsf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'long-side' }) },
          { name: 'fallback-maxrects-baf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'area-fit' }) },
          { name: 'fallback-maxrects-bl', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'bottom-left' }) }
        ];

        for (const packerDef of fallbackPackers) {
          for (const itemVariant of fallbackItemVariants) {
            const result = packerDef.pack(itemVariant.items, sw, sh, kerf);
            const packedSheet = result && result.sheet ? result.sheet : null;
            if (!packedSheet || !Array.isArray(packedSheet.rects) || packedSheet.rects.length === 0) continue;

            packedSheet.strategy = packerDef.name;
            packedSheet.solverFamily = 'maxrects';
            calculateWastes(packedSheet, kerf);
            rebuildCutPlanFromLayout(packedSheet);
            const planMode = packedSheet.cutPlan && packedSheet.cutPlan.mode;
            const planStepsCount = packedSheet.cutPlan && Array.isArray(packedSheet.cutPlan.steps)
              ? packedSheet.cutPlan.steps.filter(s => s && !s.isTrim && s.stage !== 0).length
              : 0;
            // odrzucamy układy niegilotynowe (np. layout-edges) oraz niespełniające ograniczeń fizycznych
            if (planMode !== 'layout-slicing' && planMode !== 'strict-2stage') continue;
            if (packedSheet.rects.length >= 2 && planStepsCount < Math.max(1, packedSheet.rects.length - 1)) continue;
            if (validateSheetPhysicalFeasibility(packedSheet, kerf, { requireGuillotinePlan: true }).length > 0) continue;
            const normalized = normalizeSingleSheetCandidate(
              packedSheet,
              Array.isArray(result.notPlaced) ? result.notPlaced.length : Math.max(0, baseItems.length - packedSheet.rects.length),
              `${packerDef.name}|${itemVariant.name}`
            );
            const entry = { candidate: normalized, summary: normalized, variantName: packerDef.name, firstStage: 'free' };
            portfolioEntries.push(entry);
            if (!bestEntry || compareStrict2StageResults(bestEntry.summary, normalized) === normalized) bestEntry = entry;
          }
        }
      }

      // === CUTLIST-STYLE RECURSIVE GUILLOTINE PACKER (90 kombinacji sort×fit×split) ===
      // W trybie 'cutlist-multi' konkuruje bezpośrednio ze strict-2stage i maxrects.
      // Na arkuszu wywołujemy calculateWastes() oraz rebuildCutPlanFromLayout(),
      // aby podgląd SVG, lista cięć, odpady, PDF i etykiety działały 1:1.
      try {
        const cutlistRaw = cutlistGuillotinePack(baseItems, sw, sh, kerf, {
          maxSheets: 1,
          firstCutDirection: getFirstCutDirection(),
          target
        });
        const cutlistSheets = (cutlistRaw && Array.isArray(cutlistRaw.sheets)) ? cutlistRaw.sheets.filter(sheet => sheet && Array.isArray(sheet.rects) && sheet.rects.length > 0) : [];
        if (cutlistSheets.length > 0) {
          const cutlistSheet = cutlistSheets[0];
          cutlistSheet.strategy = 'cutlist-freerect';
          cutlistSheet.solverFamily = 'cutlist';
          const cutlistNormalized = normalizeSingleSheetCandidate(
            cutlistSheet,
            Math.max(0, Number(cutlistRaw.skipped) || (baseItems.length - cutlistSheet.rects.length)),
            `cutlist-freerect|${cutlistRaw.cutlistPass || 'multi'}`
          );
          const cutlistEntry = {
            candidate: cutlistNormalized,
            summary: cutlistNormalized,
            variantName: 'cutlist-freerect',
            firstStage: cutlistRaw.cutlistPass || 'multi'
          };
          portfolioEntries.push(cutlistEntry);
          if (!bestEntry || compareStrict2StageResults(bestEntry.summary, cutlistNormalized) === cutlistNormalized) {
            bestEntry = cutlistEntry;
          }
        }
      } catch (e) {
        console.warn('[cutlist-freerect] błąd packera:', e && e.message ? e.message : e);
      }

      // === EXACT GUILLOTINE BRANCH-AND-BOUND (dla małych końcówek ≤ 12 formatek) ===
      // Gdy żadna heurystyka nie zmieściła wszystkich elementów na 1 arkuszu,
      // dokładny solver drzewowy sprawdza, czy fizyczne ułożenie gilotynowe istnieje.
      if (baseItems.length > 0 && baseItems.length <= 12 && (!bestEntry || (bestEntry.summary && (bestEntry.summary.skipped || 0) > 0))) {
        try {
          const exactSheet = exactGuillotineTailPack(baseItems, sw, sh, kerf, { maxNodes: 24000, maxMs: 140 });
          if (exactSheet) {
            const exactNormalized = normalizeSingleSheetCandidate(exactSheet, 0, 'exact-guillotine-bb');
            const exactEntry = {
              candidate: exactNormalized,
              summary: exactNormalized,
              variantName: 'exact-guillotine-bb',
              firstStage: 'exact'
            };
            portfolioEntries.push(exactEntry);
            if (!bestEntry || compareStrict2StageResults(bestEntry.summary, exactNormalized) === exactNormalized) {
              bestEntry = exactEntry;
            }
          }
        } catch (e) {
          console.warn('[exact-guillotine-bb] błąd:', e && e.message ? e.message : e);
        }
      }
    } else if (baseItems.length > 0 && baseItems.length <= 12 && (!bestEntry || (bestEntry.summary && (bestEntry.summary.skipped || 0) > 0))) {
      // === EXACT STRICT-2STAGE BRANCH-AND-BOUND (dla małych końcówek ≤ 12 formatek w trybie strict-2stage) ===
      try {
        const exactStrictSheet = exactGuillotineTailPack(baseItems, sw, sh, kerf, { strict2Stage: true, maxNodes: 20000, maxMs: 140 });
        if (exactStrictSheet) {
          const exactStrictNormalized = normalizeSingleSheetCandidate(exactStrictSheet, 0, 'exact-strict2stage-bb');
          if (isPanelSawStrictSummary(exactStrictNormalized)) {
            const exactStrictEntry = {
              candidate: exactStrictNormalized,
              summary: exactStrictNormalized,
              variantName: 'exact-strict2stage-bb',
              firstStage: exactStrictSheet.strict2Stage ? exactStrictSheet.strict2Stage.firstStage : 'exact'
            };
            portfolioEntries.push(exactStrictEntry);
            if (!bestEntry || compareStrict2StageResults(bestEntry.summary, exactStrictNormalized) === exactStrictNormalized) {
              bestEntry = exactStrictEntry;
            }
          }
        }
      } catch (e) {
        console.warn('[exact-strict2stage-bb] błąd:', e && e.message ? e.message : e);
      }
    }

    const chosen = bestEntry && bestEntry.candidate
      ? bestEntry.candidate
      : summarizeOptimizationResult({ sheets: [], skipped: baseItems.length, searchKey: 'strict2stage|none', solverFamily: 'strict2stage' }, 0);
    if (chosen && bestEntry && bestEntry.summary) {
      chosen.searchKey = chosen.searchKey || bestEntry.summary.searchKey || `strict2stage|${bestEntry.variantName}|${bestEntry.firstStage}`;
    }
    if (STRICT_2_STAGE_PORTFOLIO_DEBUG_LOGS) try {
      // ROZSZERZONY LOG: pokazuje metryki, które realnie odróżniają układy.
      const fmt = (v) => (typeof v === 'number' && Number.isFinite(v))
        ? (Math.abs(v) >= 1000 ? Math.round(v).toString() : v.toFixed(2))
        : '?';
      const label = portfolioEntries.map(entry => {
        const cand = entry.candidate || {};
        const sheetCount = (cand.sheets || []).length;
        const skipped = cand.skipped || 0;
        const frag = cand.totalWasteFragmentationPenalty;
        const spread = cand.fillSpreadPenalty;
        const scrap = cand.totalScrapArea;
        const remnant = cand.totalUsableRemnantScore;
        const lgArea = cand.largestUsableRemnantArea;
        const lgDims = cand.largestUsableRemnantDims || { w: 0, h: 0 };
        const lgLabel = (lgDims.w && lgDims.h)
          ? `${Math.round(lgDims.w)}x${Math.round(lgDims.h)}=${fmt(lgArea)}`
          : '0';
        return `${entry.variantName}/${entry.firstStage}: sheets=${sheetCount}, skipped=${skipped}, frag=${fmt(frag)}, spread=${fmt(spread)}, scrap=${fmt(scrap)}, remnant=${fmt(remnant)}, largest=${lgLabel}`;
      }).join(' | ');
      const chosenLabel = bestEntry ? `${bestEntry.variantName}/${bestEntry.firstStage}` : 'balanced/horizontal';
      console.log(`[strict 2-stage] Portfolio dla płyty ${sw}x${sh} (kerf=${kerf}, target=${target}): ${label} => wybrano ${chosenLabel}`);
    } catch (err) {
      recordSolverDiagnostic('strict2StagePortfolio.log', err);
    }
    return finishOptimizedStrategy(chosen);
  }

  // Inteligentne grupowanie identycznych formatek przed optymalizacją
  const groupedItems = groupIdenticalRects(itemsToPlace);
  let canonicalBest = null;

  try {
    const cutlistRaw = cutlistGuillotinePack(groupedItems, sw, sh, kerf);
    const cutlistSheets = (cutlistRaw && Array.isArray(cutlistRaw.sheets)) ? cutlistRaw.sheets.filter(sheet => sheet && Array.isArray(sheet.rects) && sheet.rects.length > 0) : [];
    if (cutlistSheets.length > 0) {
      const cutlistNormalized = summarizeOptimizationResult({
        ...cutlistRaw,
        sheets: cutlistSheets,
        skipped: cutlistRaw.skipped || 0,
        searchKey: `cutlist-freerect|${cutlistRaw.cutlistPass || 'multi'}`
      }, cutlistSheets.length);
      cutlistNormalized.searchKey = cutlistNormalized.searchKey || `cutlist-freerect|${cutlistRaw.cutlistPass || 'multi'}`;
      canonicalBest = compareStrict2StageResults(canonicalBest, cutlistNormalized);
    }
  } catch (e) {
    console.warn('[cutlist-freerect] błąd packera:', e && e.message ? e.message : e);
  }

  const canonicalVariantLimit = groupedItems.length <= 16 ? 5 : (groupedItems.length <= 32 ? 4 : 3);
  const canonicalItemVariants = buildItemOrderVariants(groupedItems).slice(0, canonicalVariantLimit);
  const canonicalPackers = [
    { name: 'fallback-maxrects-ssf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'short-side' }) },
    { name: 'fallback-maxrects-lsf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'long-side' }) },
    { name: 'fallback-maxrects-baf', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'area-fit' }) },
    { name: 'fallback-maxrects-bl', pack: (items, pw, ph, pk) => maxRectsPack(items, pw, ph, pk, { heuristic: 'bottom-left' }) }
  ];

  for (const packerDef of canonicalPackers) {
    for (const itemVariant of canonicalItemVariants) {
      const result = packerDef.pack(itemVariant.items, sw, sh, kerf);
      const packedSheet = result && result.sheet ? result.sheet : null;
      if (!packedSheet || !Array.isArray(packedSheet.rects) || packedSheet.rects.length === 0) continue;

      packedSheet.strategy = packerDef.name;
      calculateWastes(packedSheet, kerf);
      rebuildCutPlanFromLayout(packedSheet);

      const normalized = summarizeOptimizationResult({
        sheets: [packedSheet],
        skipped: Array.isArray(result.notPlaced) ? result.notPlaced.length : Math.max(0, groupedItems.length - packedSheet.rects.length),
        searchKey: `${packerDef.name}|${itemVariant.name}`
      }, 1);
      normalized.searchKey = normalized.searchKey || `${packerDef.name}|${itemVariant.name}`;
      canonicalBest = compareStrict2StageResults(canonicalBest, normalized);
    }
  }
  
  // Bardziej precyzyjna klasyfikacja płyt
  const isSmallSheet = sw <= 1000 || sh <= 1000;
  const isMediumSheet = (sw > 1000 && sw <= 2000) || (sh > 1000 && sh <= 2000);
  const isLargeSheet = sw > 2000 || sh > 2000;
  const isVeryNarrow = Math.min(sw, sh) <= 600;
  const isSquareish = Math.abs(sw - sh) <= 200;
  
  // Analiza formatek dla lepszej strategii
  const hasLargeItems = groupedItems.some(item => Math.max(item.w, item.h) > Math.min(sw, sh) * 0.6);
  const hasManySmallItems = groupedItems.filter(item => Math.max(item.w, item.h) < 300).length > 5;
  const hasVariedSizes = new Set(groupedItems.map(item => `${item.w}x${item.h}`)).size > 3;
  
  let strategies = [];
  
  if (isSmallSheet) {
    strategies = [
      // Specjalistyczne strategie dla małych płyt
      { 
        name: "small-fill-gaps", 
        sort: (a, b) => (b.w * b.h) - (a.w * a.h),
        packer: "hybrid"
      },
      { 
        name: "small-height-first", 
        sort: (a, b) => b.h - a.h || (b.w * b.h) - (a.w * a.h),
        packer: "level"
      },
      { 
        name: "small-width-first", 
        sort: (a, b) => b.w - a.w || (b.w * b.h) - (a.w * a.h),
        packer: "level"
      }
    ];
  } else if (isMediumSheet) {
    strategies = [
      // Uniwersalne strategie dla średnich płyt
      { 
        name: "medium-hybrid", 
        sort: (a, b) => (b.w * b.h) - (a.w * a.h),
        packer: "hybrid"
      },
      { 
        name: "medium-level", 
        sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h) - (a.w * a.h),
        packer: "level"
      },
      { 
        name: "medium-guillotine", 
        sort: (a, b) => b.w - a.w || b.h - a.h,
        packer: "guillotine"
      }
    ];
  } else if (isVeryNarrow) {
    // Specjalne strategie dla wąskich płyt (jak 1400x530)
    strategies = [
      { 
        name: "narrow-fill", 
        sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h) - (a.w * a.h),
        packer: "hybrid"
      },
      { 
        name: "narrow-level", 
        sort: (a, b) => b.h - a.h || b.w - a.w,
        packer: "level"
      }
    ];
  } else {
    // Standardowe strategie dla dużych płyt
    strategies = [
      { 
        name: "large-vertical", 
        sort: (a, b) => b.w - a.w || b.h - a.h,
        packer: "level"
      },
      { 
        name: "large-area", 
        sort: (a, b) => (b.w * b.h) - (a.w * a.h),
        packer: "level"
      },
      { 
        name: "large-hybrid", 
        sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h),
        packer: "hybrid"
      }
    ];
  }
  
  let bestResult = null;
  let bestSummary = null;
  let bestScore = Infinity;
  
  for (const strategy of strategies) {
    const sorted = groupedItems.slice().sort(strategy.sort);
    let allSheets = [];
    let remaining = sorted.slice();
    let totalSkipped = 0;
    
    while (remaining.length > 0) {
      let result;
      if (strategy.packer === "hybrid") {
        result = hybridPack(remaining, sw, sh, kerf);
      } else if (strategy.packer === "guillotine") {
        result = guillotinePack(remaining, sw, sh, kerf);
      } else {
        result = levelPack(remaining, sw, sh, kerf);
      }
      if (result.placed.length === 0) {
        totalSkipped += remaining.length;
        break;
      }
      allSheets.push(result.sheet);
      remaining = result.notPlaced;
      
      // NOWE: Debugowanie pominiętych formatek przy usłojeniu
      if (sheetGrainEnabled && result.notPlaced.length > 0) {
        console.log(`Pominięte formatki (strategia: ${strategy.name}):`, result.notPlaced.map(item => 
          `${item.w}x${item.h}mm (grain: ${item.grain || 'any'})`
        ));
      }
    }
    
    let totalUsed = 0;
    let totalArea = allSheets.length * sw * sh;
    let totalScrapArea = 0;
    let totalUsableArea = 0;
    for (const sheet of allSheets) {
      totalUsed += sheet.rects.reduce((s, r) => s + r.w * r.h, 0);
      // Oblicz odpady dla każdej płyty
      calculateWastes(sheet, kerf);
      rebuildCutPlanFromLayout(sheet);
      totalScrapArea += computeScrapAreaFromWastes(sheet.wastes);
      totalUsableArea += computeUsableAreaFromWastes(sheet.wastes);
    }
    
    const utilization = totalArea > 0 ? (totalUsed / totalArea) * 100 : 0;
    const effectiveUtilization = totalArea > 0 ? ((totalUsed + totalUsableArea) / totalArea) * 100 : 0;
    const candidateSummary = summarizeOptimizationResult({
      sheets: allSheets,
      skipped: totalSkipped,
      utilization: utilization.toFixed(1),
      searchKey: `custom|${strategy.name}`,
      solverFamily: 'custom'
    }, allSheets.length);
    candidateSummary.searchKey = candidateSummary.searchKey || `custom|${strategy.name}`;
    
    // Inteligentny scoring - adaptacyjny w zależności od typu płyty
    let score = ((candidateSummary.usedSheetsCount || allSheets.length) * 260000)
      + ((candidateSummary.skipped || 0) * 75000)
      + ((candidateSummary.totalPanelSawPenalty || 0) * 120000)
      + ((candidateSummary.nonStrictSheetCount || 0) * 85000)
      + ((candidateSummary.totalStripMixPenalty || 0) * 28000)
      + ((candidateSummary.totalOrientationMixPenalty || 0) * 24000)
      + ((candidateSummary.largeRectIsolationPenalty || 0) * 46000)
      + ((candidateSummary.familyBandSplitPenalty || 0) * 58000)
      + ((candidateSummary.sharedBandFragmentPenalty || 0) * 36000)
      + ((candidateSummary.adjacentCutLineFragmentPenalty || 0) * 42000)
      + ((candidateSummary.smallPartIntrusionPenalty || 0) * 42000)
      + ((candidateSummary.smallPartScatterPenalty || 0) * 26000)
      + ((candidateSummary.totalVarietyPenalty || 0) * 4500)
      + ((candidateSummary.totalSetups || 0) * 9500)
      + ((candidateSummary.totalDirectionChanges || 0) * 7500)
      + ((candidateSummary.totalCutSteps || 0) * 1800)
      + ((candidateSummary.totalCutLengthMm || 0) * 0.16)
      + ((candidateSummary.fillSpreadPenalty || 0) * 24000)
      + ((candidateSummary.tailFillPenalty || 0) * 12000)
      + ((candidateSummary.totalWasteFragmentationPenalty || 0) * 15000)
      + ((candidateSummary.totalUnderfilledSheetPenalty || 0) * 10000)
      + ((candidateSummary.totalScrapArea || 0) * 0.012)
      - ((candidateSummary.totalSeriesScore || 0) * 18000)
      - ((candidateSummary.totalStripPurityScore || 0) * 9000)
      - ((candidateSummary.largeRectBandSharingScore || 0) * 26000)
      - ((candidateSummary.familyBandCohesionScore || 0) * 34000)
      - ((candidateSummary.sharedBandMergeScore || 0) * 28000)
      - ((candidateSummary.adjacentCutLineMergeScore || 0) * 32000)
      - ((candidateSummary.smallPartEdgeBandScore || 0) * 22000)
      - ((candidateSummary.dominantSmallPartBandShare || 0) * 9000)
      - ((candidateSummary.largestUsableRemnantArea || 0) * 0.08)
      - ((candidateSummary.largestUsableRemnantShortSide || 0) * 35)
      - ((candidateSummary.closedSheetCount || 0) * 6000)
      - ((candidateSummary.firstSheetFill || 0) * 14000)
      - ((parseFloat(candidateSummary.utilization) || effectiveUtilization) * 400);
    
    // Specjalne premie dla różnych typów strategii
    if (strategy.name.includes("fill-gaps") || strategy.name.includes("narrow-fill")) {
      score -= 5000; // Premia za agresywne wypełnianie
    }
    
    if (strategy.name.includes("hybrid") && (isSmallSheet || isVeryNarrow)) {
      score -= 5000; // Premia dla hybrid na małych/wąskich płytach
    }
    
    // Premia za minimalizację odpadów na małych płytach
    if (isSmallSheet || isVeryNarrow) {
      const scrapRatio = totalArea > 0 ? (totalScrapArea / totalArea) : 0;
      score += scrapRatio * 70000; // Kara za scrap
    }
    
    // Premia za strategie stolarskie (level, guillotine) na dużych płytach
    if (isLargeSheet && (strategy.packer === "level" || strategy.packer === "guillotine")) {
      score -= 55000;
    }
    
    const preferredCustomSummary = compareStrict2StageResults(bestSummary, candidateSummary);
    if (
      !bestSummary ||
      preferredCustomSummary === candidateSummary ||
      (
        preferredCustomSummary === bestSummary &&
        score < bestScore - 1e-6
      )
    ) {
      bestScore = score;
      bestSummary = candidateSummary;
      bestResult = {
        sheets: allSheets,
        skipped: totalSkipped,
        utilization: utilization.toFixed(1),
        searchKey: `custom|${strategy.name}`,
        solverFamily: 'custom'
      };
    }
  }
  const normalizedCustomResult = bestSummary || (bestResult
    ? summarizeOptimizationResult(bestResult, Array.isArray(bestResult.sheets) ? bestResult.sheets.length : 0)
    : null);

  if (normalizedCustomResult && canonicalBest) {
    return finishOptimizedStrategy(compareStrict2StageResults(normalizedCustomResult, canonicalBest));
  }
  if (canonicalBest) return finishOptimizedStrategy(canonicalBest);
  if (normalizedCustomResult) return finishOptimizedStrategy(normalizedCustomResult);
  return finishOptimizedStrategy(summarizeOptimizationResult({ sheets: [], skipped: groupedItems.length, solverFamily: 'custom' }, 0));
}

function calculateWastes(sheet, kerf = 0) {
  if (sheet && sheet.cutPlan && sheet.cutPlan.mode === 'strict-2stage' && Array.isArray(sheet.cutPlan.steps)) {
    // W trybie strict 2-stage odpady są wyliczane z symulacji cięć w solverze (S1/S2/S3).
    // Nie nadpisuj ich geometrią freeRects, bo to scala odpady przez linie cięcia.
    if (!Array.isArray(sheet.wastes)) sheet.wastes = [];
    return;
  }

  const minWasteDim = 5; 
  // Zawsze obliczaj freeRects od nowa dla pewności
  let freeRects = [{x: 0, y: 0, w: sheet.sheetW, h: sheet.sheetH}];
  
  for (const r of sheet.rects) {
    const next = [];
    for (const fr of freeRects) {
      next.push(...subtractRectFromFree(fr, r, kerf));
    }
    freeRects = next;
  }
  
  freeRects = mergeAdjacentFreeRects(freeRects, kerf, sheet.rects);
  const realWastes = freeRects.filter(fr => fr.w > minWasteDim && fr.h > minWasteDim);
  sheet.wastes = realWastes.map(fr => {
    const isBottomWaste = (fr.y + fr.h) >= sheet.sheetH - 1;
    // Dynamiczny próg użyteczności: 600mm dla dużych płyt, 30% szerokości dla małych
    const usableWidthThreshold = sheet.sheetW > 1500 ? 600 : sheet.sheetW * 0.3;
    const hasExplicitUsableThreshold = autoWorkshopThresholds || (Math.max(0, parseFloat(usableWasteMinW) || 0) > 0) || (Math.max(0, parseFloat(usableWasteMinH) || 0) > 0);
    return {
      x: fr.x, y: fr.y, w: fr.w, h: fr.h,
      type: hasExplicitUsableThreshold ? (isUsableWasteDims(fr.w, fr.h) ? "usable" : "scrap") : ((!isBottomWaste && fr.w >= usableWidthThreshold && fr.h >= 20) ? "usable" : "scrap")
    };
  });
}

function mergeAdjacentFreeRects(rects, kerf, placedRects) {
  const kerfTol = kerf + 0.5;
  let merged = true;
  let result = rects.slice();

  while (merged) {
    merged = false;
    for (let i = 0; i < result.length && !merged; i++) {
      for (let j = i + 1; j < result.length && !merged; j++) {
        const a = result[i];
        const b = result[j];

        const hasRectBetween = placedRects.some(r =>
          r.x < Math.max(a.x + a.w, b.x + b.w) &&
          r.x + r.w > Math.min(a.x, b.x) &&
          r.y < Math.max(a.y + a.h, b.y + b.h) &&
          r.y + r.h > Math.min(a.y, b.y)
        );

        if (hasRectBetween) continue;

        if (Math.abs(a.x - b.x) < 0.1 && Math.abs(a.w - b.w) < 0.1) {
          if (Math.abs(a.y + a.h - b.y) < kerfTol) {
            const nextY = Math.min(a.y, b.y);
            a.h = Math.max(a.y + a.h, b.y + b.h) - nextY;
            a.y = nextY;
            result.splice(j, 1);
            merged = true;
          } else if (Math.abs(b.y + b.h - a.y) < kerfTol) {
            const nextY = Math.min(a.y, b.y);
            a.h = Math.max(a.y + a.h, b.y + b.h) - nextY;
            a.y = nextY;
            result.splice(j, 1);
            merged = true;
          }
        }

        if (!merged && Math.abs(a.y - b.y) < 0.1 && Math.abs(a.h - b.h) < 0.1) {
          if (Math.abs(a.x + a.w - b.x) < kerfTol) {
            const nextX = Math.min(a.x, b.x);
            a.w = Math.max(a.x + a.w, b.x + b.w) - nextX;
            a.x = nextX;
            result.splice(j, 1);
            merged = true;
          } else if (Math.abs(b.x + b.w - a.x) < kerfTol) {
            const nextX = Math.min(a.x, b.x);
            a.w = Math.max(a.x + a.w, b.x + b.w) - nextX;
            a.x = nextX;
            result.splice(j, 1);
            merged = true;
          }
        }
      }
    }
  }

  return result;
}

function subtractRectFromFree(fr, placed, kerf) {
  const result = [];
  const occX = placed.x, occY = placed.y, occW = placed.w, occH = placed.h;
  if (occX >= fr.x + fr.w || occX + occW <= fr.x || occY >= fr.y + fr.h || occY + occH <= fr.y) return [fr];
  if (occY > fr.y + 0.1) result.push({x: fr.x, y: fr.y, w: fr.w, h: occY - fr.y});
  if (occY + occH < fr.y + fr.h - 0.1) result.push({x: fr.x, y: occY + occH, w: fr.w, h: fr.y + fr.h - (occY + occH)});
  const overlapTop = Math.max(fr.y, occY), overlapBottom = Math.min(fr.y + fr.h, occY + occH);
  if (occX > fr.x + 0.1) result.push({x: fr.x, y: overlapTop, w: occX - fr.x, h: overlapBottom - overlapTop});
  if (occX + occW < fr.x + fr.w - 0.1) result.push({x: occX + occW, y: overlapTop, w: fr.x + fr.w - (occX + occW), h: overlapBottom - overlapTop});
  
  return result.filter(r => r.w > 5 && r.h > 5);
}

function countCuts() {
  // POPRAWKA 1: Zawsze używaj cutPlan.steps jako głównego źródła prawdy.
  // Jeśli plan nie istnieje — wymuś jego zbudowanie przed liczeniem.
  // Fallback geometryczny jest zachowany jako zabezpieczenie, ale poprawiony.

  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round((mm || 0) * F);

  // POPRAWKA 3 + 4: Poprawiony fallback geometryczny (używany tylko gdy cutPlan
  // jest niedostępny pomimo próby odbudowy).
  const countCutsByRects = (sheet) => {
    if (!sheet) return 0;
    const sheetWU = toU(sheet.sheetW);
    const sheetHU = toU(sheet.sheetH);
    const rects = (sheet.rects || []);
    if (rects.length === 0) return 0;

    // POPRAWKA 4: Math.max(0.01,...) zabezpiecza przed kerf=0 który mógłby
    const rawKerfStr = el('kerf') ? String(el('kerf').value).trim() : '';
    const rawKerfVal = rawKerfStr !== '' ? parseFloat(rawKerfStr) : NaN;
    const kerfMm = Math.max(0.01, Number.isFinite(rawKerfVal) && rawKerfVal >= 0 ? rawKerfVal : 3);
    // POPRAWKA 3: usunięto błędne +1 mm — tolerancja równa dokładnie kerf
    const KERF_U = toU(kerfMm);
    const EPSU = 1;

    const vertCutRaw = new Set();
    for (const r of rects) {
      const x0 = toU(r.x);
      const x1 = toU(r.x + r.w);
      if (x0 > EPSU) vertCutRaw.add(x0);
      if (x1 < sheetWU - EPSU) vertCutRaw.add(x1);
    }

    const sortedVCuts = Array.from(vertCutRaw).sort((a, b) => a - b);
    const mergedVCuts = [];
    for (const c of sortedVCuts) {
      if (mergedVCuts.length === 0 || c - mergedVCuts[mergedVCuts.length - 1] > KERF_U) {
        mergedVCuts.push(c);
      }
    }
    const vertCuts = mergedVCuts.length;

    const xBounds = [0, ...mergedVCuts, sheetWU];
    let horzCuts = 0;
    for (let i = 0; i + 1 < xBounds.length; i++) {
      const xL = xBounds[i];
      const xR = xBounds[i + 1];
      const hCutSet = new Set();
      for (const r of rects) {
        const rx0 = toU(r.x);
        const rx1 = toU(r.x + r.w);
        if (rx0 < xR - EPSU && rx1 > xL + EPSU) {
          // POPRAWKA 4: dodano górną krawędź ry0 — wcześniej pomijana
          const ry0 = toU(r.y);
          const ry1 = toU(r.y + r.h);
          if (ry0 > EPSU && ry0 < sheetHU - EPSU) hCutSet.add(ry0);
          if (ry1 > EPSU && ry1 < sheetHU - EPSU) hCutSet.add(ry1);
        }
      }
      horzCuts += hCutSet.size;
    }

    return vertCuts + horzCuts;
  };

  // POPRAWKA 1: Dla każdej płyty — jeśli brak planu cięć, zbuduj go teraz.
  // rebuildCutPlanFromLayout nie nadpisuje planów strict-2stage (zachowuje je).
  let total = 0;
  for (const sheet of sheets) {
    if (!sheet || !Array.isArray(sheet.rects) || sheet.rects.length === 0) continue;
    if (isManualCutPlanEditActive(sheet)) {
      total += getSheetCutPlanSteps(sheet).length;
      continue;
    }
    // POPRAWKA 2 (wydajność): rebuild tylko raz gdy plan brakuje,
    // nie przy każdym wywołaniu countCuts
    if (!sheet.cutPlan || !Array.isArray(sheet.cutPlan.steps) || sheet.cutPlan.steps.length === 0) {
      // Próba jednorazowego odbudowania — bez strict-2stage (te są budowane przez solver)
      if (!sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') {
        rebuildCutPlanFromLayout(sheet);
      }
    }
    if (sheet.cutPlan && Array.isArray(sheet.cutPlan.steps) && sheet.cutPlan.steps.length > 0) {
      total += sheet.cutPlan.steps.length;
    } else {
      // Ostateczny fallback geometryczny
      total += countCutsByRects(sheet);
    }
  }
  return total;
}

function refreshListImpl(){
  const totalItems = itemGroups.reduce((sum, g) => sum + g.qty, 0);
  if (el('itemCount')) el('itemCount').textContent = totalItems;
  if (el('groupCount')) el('groupCount').textContent = itemGroups.length;
  const entryCountEl = el('itemEntryCount');
  if (entryCountEl) {
    if (totalItems > 0) {
      entryCountEl.textContent = totalItems + ' szt.';
      entryCountEl.style.display = '';
    } else {
      entryCountEl.style.display = 'none';
    }
  }
  
  const list = el('itemList');
  if(list){
    if(itemGroups.length === 0){
      list.innerHTML = '<div class="empty-state" style="padding:18px;color:var(--muted)">Brak formatek. Dodaj formatki powyżej.</div>';
    } else {
      list.innerHTML = '<div class="empty-state" style="padding:18px;color:var(--muted)">Formatki są widoczne bezpośrednio w tabeli powyżej.</div>';
    }
  }
  
  updateTotalEdge();
  renderItemEntryRows();
}

function rotateGroup(groupId) {
  const group = itemGroups.find(g => g.id === groupId);
  if (!group) return;
  
  // Zamień wymiary miejscami
  const tempW = group.w;
  const tempH = group.h;
  group.w = tempH;
  group.h = tempW;
  
  // Zamień też krawędzie (L/P z G/D)
  const tempEdgesL = group.edges.l;
  const tempEdgesR = group.edges.r;
  const tempEdgesT = group.edges.t;
  const tempEdgesB = group.edges.b;
  group.edges.l = tempEdgesT;  // Lewa staje się górną
  group.edges.r = tempEdgesB;  // Prawa staje się dolną
  group.edges.t = tempEdgesL;  // Górna staje się lewą
  group.edges.b = tempEdgesR;  // Dolna staje się prawą
  
  // Jeśli usłojenie jest aktywne, zamień też kierunek
  if (sheetGrainEnabled && group.grain !== 'any' && group.grain !== 'none') {
    group.grain = group.grain === 'horizontal' ? 'vertical' : 'horizontal';
  }
  
  // Odśwież listę
  commitItemStateChange('item-rotated');
}

function toggleGroupEdge(groupId, edge) {
  const group = itemGroups.find(g => g.id === groupId);
  if(group) {
    group.edges[edge] = !group.edges[edge];
    commitItemStateChange('item-edge-toggled');
  }
}

function setAllGroupEdges(groupId, val) {
  const group = itemGroups.find(g => g.id === groupId);
  if(group) {
    group.edges = {l: val, r: val, t: val, b: val};
    commitItemStateChange('item-edges-updated');
  }
}

function setGroupGrain(groupId, grain) {
  const group = itemGroups.find(g => g.id === groupId);
  if(group) {
    group.grain = grain;
    commitItemStateChange('item-grain-updated');
  }
}

function changeGroupQtyImpl(groupId, delta) {
  const group = itemGroups.find(g => g.id === groupId);
  if(group) {
    group.qty = Math.max(1, group.qty + delta);
    commitItemStateChange('item-qty-updated');
  }
}

function removeGroupImpl(groupId) {
  itemGroups = itemGroups.filter(g => g.id !== groupId);
  commitItemStateChange('item-removed');
}

function toggleNewEdgeImpl(side){
  newEdges[side] = !newEdges[side];
  updateNewEdgeLabels();
}

function setAllNewEdgesImpl(val){
  ['l','r','t','b'].forEach(s => {
    newEdges[s] = val;
  });
  updateNewEdgeLabels();
}

function addItemImpl(){
  const w = parseDim(el('newW').value, 0);
  const h = parseDim(el('newH').value, 0);
  const qty = parseInt(el('newQty').value) || 1;
  const name = el('newName').value.trim();
  
  if(!w || !h || w < 1 || h < 1){
    alert('Podaj prawidłowe wymiary formatki (szerokość i wysokość > 0)');
    return;
  }
  
  const grain = sheetGrainEnabled ? newGrain : 'horizontal';
  const edges = {l: newEdges.l, r: newEdges.r, t: newEdges.t, b: newEdges.b};
  addItemGroupRecord({ name, w, h, qty, edges, grain });
  
  clearNewItemInputs();
  commitItemStateChange('item-added');
}

function clearAllImpl(){
  itemGroups = [];
  availableSheets = [];
  itemDraftRows = [];
  sheetDraftRows = [];
  skipped = 0;  // FIX: Reset licznika pominiętych formatek
  resetPanelSawWorkshopConfig('standard');
  setActiveOptimizationProfile(OPTIMIZATION_PROFILE_PRESETS.standard);
  setOptimizationMode('auto');
  setOptimizationTarget('waste');
  if (el('kerf')) el('kerf').value = '3';
  if (el('sheetTrim')) el('sheetTrim').value = String(sheetTrimMm);
  setAllNewEdges(false);
  updateNewEdgeLabels();
  setNewGrain('horizontal');
  setSheetGrain('horizontal');
  setSheetGrainEnabled(false, false);
  initializeDraftRows();
  refreshList();
  syncSheetManagementUi();
  clearCurrentLayout();
  autoSaveInProgress = false;
  pendingAutoSaveRequest = null;
  setAutoSaveStatus(AUTO_SAVE_DEFAULT_STATUS, 'muted');
}

function loadSampleImpl(){
  if (!Array.isArray(itemGroups)) itemGroups = [];

  const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  const choice = (arr) => arr[randInt(0, arr.length - 1)];
  const snap10 = (v) => Math.max(10, Math.round(v / 10) * 10);

  const names = ['Front', 'Bok', 'Półka', 'Blat', 'Listwa', 'Drzwi', 'Pion', 'Poziom', 'Plecy', 'Wypełnienie'];
  const grains = ['any', 'horizontal', 'vertical'];

  const sheetTemplates = [
    { name: 'Płyta meblowa (pełna)', w: 2800, h: 2070 },
    { name: 'Płyta meblowa (połówka)', w: 2800, h: 1035 },
    { name: 'Płyta meblowa (ćwiartka)', w: 1400, h: 1035 },
    { name: 'MDF (pełna)', w: 2800, h: 2070 },
    { name: 'MDF (format 2440×1220)', w: 2440, h: 1220 },
    { name: 'HDF (format 2440×1220)', w: 2440, h: 1220 }
  ];

  const groupsToAdd = randInt(4, 9);
  const startLen = itemGroups.length;
  for (let i = 0; i < groupsToAdd; i++) {
    const kind = Math.random();

    let w, h, qty;
    if (kind < 0.35) {
      w = snap10(randInt(120, 520));
      h = snap10(randInt(60, 320));
      qty = randInt(2, 12);
    } else if (kind < 0.75) {
      w = snap10(randInt(300, 1000));
      h = snap10(randInt(160, 720));
      qty = randInt(1, 6);
    } else {
      w = snap10(randInt(800, 1400));
      h = snap10(randInt(300, 900));
      qty = randInt(1, 3);
    }

    const name = `${choice(names)} ${randInt(1, 99)}`;
    const grain = choice(grains);

    const sampleGroup = buildItemGroupRecord({
      w,
      h,
      edges: { l: Math.random() < 0.35, r: Math.random() < 0.35, t: Math.random() < 0.35, b: Math.random() < 0.35 },
      grain,
      qty,
      name
    });
    if (sampleGroup) itemGroups.push(sampleGroup);
  }

  // Losuj też płyty: zawsze jeden rodzaj płyt na rozkroju, ale losowy przy każdym kliknięciu "Przykład".
  const template = choice(sheetTemplates);
  const groupsAdded = itemGroups.slice(startLen);
  const addedArea = groupsAdded.reduce((sum, g) => sum + (parseDim(g.w, 0) * parseDim(g.h, 0) * Math.max(1, Math.round(parseDim(g.qty, 1)))), 0);
  const sheetArea = (template.w * template.h) || 1;

  // Szacowanie liczby płyt: zależnie od tego ile dodaliśmy formatek, z losową "sprawnością" upakowania.
  const efficiency = 0.55 + Math.random() * 0.25; // 0.55..0.80
  let qtySheets = Math.ceil(addedArea / (sheetArea * efficiency));
  qtySheets = Math.max(1, Math.min(8, qtySheets));

  availableSheets = [];
  appendLooseSheetCopies({
    w: template.w,
    h: template.h,
    name: template.name,
    type: 'sample'
  }, qtySheets);
  syncSheetManagementUi();

  commitItemStateChange('sample-loaded');
}

function tryOptimizeWastes(initialSheets, sw, sh, kerf) {
  // Deep copy - nie psujemy oryginału
  const sheets = deepClonePlainData(initialSheets);
  let improved = true;
  let iterations = 0;
  const maxIterations = 3; // Ograniczamy iteracje
  
  console.log('=== DEBUG OPTYMALIZACJI ===');
  console.log(`Liczba płyt PRZED: ${sheets.length}`);
  
  while (improved && iterations < maxIterations) {
    improved = false;
    iterations++;
    
    console.log(`--- Iteracja ${iterations} ---`);
    
    // Sprawdź każdą płytę pod kątem przenoszenia formatek
    for (let i = 0; i < sheets.length; i++) {
      const sheet = sheets[i];
      console.log(`Płyta ${i+1}: ${sheet.rects.length} formatek`);
      
      // Znajdź odpady na tej płycie
      const wastes = calculateSheetWastes(sheet, kerf);
      console.log(`Odpady na płycie ${i+1}:`, wastes.map(w => `${w.w}x${w.h}`));
      
      // Sprawdź inne płyty pod kątem formatek do przeniesienia
      for (let j = 0; j < sheets.length; j++) {
        if (i === j) continue;
        
        const otherSheet = sheets[j];
        console.log(`Sprawdzam przeniesienie z płyty ${j+1} do płyty ${i+1}`);
        console.log(`Formatki do przeniesienia:`, otherSheet.rects.map(r => `${r.w}x${r.h}`));
        
        const candidates = findItemsForWaste(otherSheet.rects, wastes, kerf);
        console.log(`Kandydaci do przeniesienia:`, candidates.length);
        
        if (candidates.length > 0) {
          console.log(`Najlepszy kandydat: ${candidates[0].rect.w}x${candidates[0].rect.h} do odpadu ${candidates[0].waste.w}x${candidates[0].waste.h}`);
          
          // Przenieś najlepszą kandydatkę
          const moved = moveItemToWaste(otherSheet, sheet, candidates[0], kerf);
          
          if (moved) {
            console.log(`PRZENIESIONO! Płyta ${j+1} ma teraz ${otherSheet.rects.length} formatek`);
            improved = true;
            
            // Jeśli płyta źródłowa jest pusta - usuń ją
            if (otherSheet.rects.length === 0) {
              console.log(`Płyta ${j+1} jest pusta - usuwam`);
              sheets.splice(j, 1);
              if (j < i) i--;
              j--;
            }
            
            break; // Zacznij od nowa
          } else {
            console.log(`Nie udało się przenieść`);
          }
        }
      }
    }
  }
  
  console.log(`Liczba płyt PO: ${sheets.length}`);
  console.log('=== KONIEC DEBUG ===');
  
  // Oblicz wykorzystanie
  let totalUsed = 0;
  let totalArea = sheets.length * sw * sh;
  for (const sheet of sheets) {
    totalUsed += sheet.rects.reduce((s, r) => s + r.w * r.h, 0);
  }
  const utilization = totalArea > 0 ? (totalUsed / totalArea) * 100 : 0;
  
  return {
    sheets: sheets,
    skipped: 0,
    utilization: utilization.toFixed(1)
  };
}

function calculateSheetWastes(sheet, kerf) {
  // Używamy istniejącej funkcji calculateWastes
  calculateWastes(sheet, kerf);
  return sheet.wastes || [];
}

function findItemsForWaste(rects, wastes, kerf) {
  const candidates = [];
  
  for (const rect of rects) {
    for (const waste of wastes) {
      if (canFitInWaste(rect, waste, kerf)) {
        candidates.push({
          rect: rect,
          waste: waste,
          score: calculateFitScore(rect, waste)
        });
      }
    }
  }
  
  // Sortuj po najlepszym dopasowaniu
  candidates.sort((a, b) => b.score - a.score);
  return candidates.slice(0, 2); // Maks 2 na iterację
}

function getPlacedRectWasteOrientations(rect) {
  const grain = (rect && rect.grain) || 'any';
  const isRotatedNow = !!(rect && rect.rotated);
  if (!sheetGrainEnabled || grain === 'any' || grain === 'none') {
    if (rect.w === rect.h) {
      return [{ w: rect.w, h: rect.h, rotated: isRotatedNow, name: 'oryginalna' }];
    }
    return [
      { w: rect.w, h: rect.h, rotated: isRotatedNow, name: 'oryginalna' },
      { w: rect.h, h: rect.w, rotated: !isRotatedNow, name: 'obrócona' }
    ];
  }
  // Formatka z wymuszonym usłojeniem: przelicz od kanonicznego origW/origH, żeby nie obrócić jej drugi raz
  if (typeof rect.origW === 'number' && rect.origW > 0 && typeof rect.origH === 'number' && rect.origH > 0) {
    const dims = getItemPlacementDims({ w: rect.origW, h: rect.origH, grain }, sheetGrainDirection);
    return [{ w: dims.w, h: dims.h, rotated: !!dims.rotated, name: 'wg usłojenia' }];
  }
  if (isRotatedNow) {
    return [{ w: rect.w, h: rect.h, rotated: true, name: 'wg usłojenia' }];
  }
  const dims = getItemPlacementDims(rect, sheetGrainDirection);
  return [{ w: dims.w, h: dims.h, rotated: !!dims.rotated, name: 'wg usłojenia' }];
}

function canFitInWaste(rect, waste, kerf) {
  console.log(`Sprawdzam czy ${rect.w}x${rect.h} zmieści się w odpadzie ${waste.w}x${waste.h}`);
  const orientations = getPlacedRectWasteOrientations(rect);
  if (orientations.length > 1) {
    console.log(`Usłojenie wyłączone/obojętne - sprawdzam 2 orientacje`);
  } else {
    console.log(`Usłojenie aktywne - sprawdzam 1 orientację: ${orientations[0].w}x${orientations[0].h}`);
  }
  
  for (const orient of orientations) {
    console.log(`  Test orientacji ${orient.name}: ${orient.w}x${orient.h} vs odpad ${waste.w}x${waste.h}`);
    if (orient.w <= waste.w + 0.1 && orient.h <= waste.h + 0.1) {
      console.log(`  ✓ PASUJE!`);
      return true;
    } else {
      console.log(`  ✗ Nie pasuje - ${orient.w} > ${waste.w} lub ${orient.h} > ${waste.h}`);
    }
  }
  
  console.log(`✗ Żadna orientacja nie pasuje`);
  return false;
}

function calculateFitScore(rect, waste) {
  // Im mniejszy odpad po umieszczeniu, tym lepiej
  const wasteArea = waste.w * waste.h;
  const rectArea = rect.w * rect.h;
  const remainingArea = wasteArea - rectArea;
  
  // Premia za idealne dopasowanie
  let score = 1000 - remainingArea;
  
  // Dodatkowa premia jeśli wypełnia całą szerokość lub wysokość
  if (Math.abs(rect.w - waste.w) < 1 || Math.abs(rect.h - waste.h) < 1) {
    score += 500;
  }
  
  return score;
}

function moveItemToWaste(sourceSheet, targetSheet, candidate, kerf) {
  const rect = candidate.rect;
  const waste = candidate.waste;
  
  console.log(`Przenoszenie formatki ${rect.w}x${rect.h} (rotated: ${rect.rotated}) do odpadu ${waste.w}x${waste.h}`);
  
  const orientations = getPlacedRectWasteOrientations(rect);
  
  for (const orient of orientations) {
    if (orient.w <= waste.w + 0.1 && orient.h <= waste.h + 0.1) {
      console.log(`Używam orientacji: ${orient.w}x${orient.h} (rotated: ${orient.rotated})`);
      
      // Umieść w rogu odpadu
      const placedRect = {
        ...rect,
        x: waste.x,
        y: waste.y,
        w: orient.w,
        h: orient.h,
        rotated: orient.rotated,
        movedManually: true,
        movedFromSheetIndex: sheets.indexOf(sourceSheet)
      };
      
      // Sprawdź kolizje
      let hasCollision = false;
      for (const existing of targetSheet.rects) {
        if (rectsOverlap(existing, placedRect)) {
          hasCollision = true;
          console.log(`Kolizja z istniejącą formatką: ${existing.w}x${existing.h} na pozycji ${existing.x},${existing.y}`);
          break;
        }
      }
      
      if (!hasCollision) {
        console.log(`Brak kolizji - przenoszę formatkę`);
        
        // Usuń z płyty źródłowej
        const index = sourceSheet.rects.findIndex(r => r.id === rect.id);
        if (index !== -1) {
          sourceSheet.rects.splice(index, 1);
          console.log(`Usunięto formatkę z płyty źródłowej (pozostało: ${sourceSheet.rects.length})`);
        }
        
        // Dodaj do płyty docelowej
        targetSheet.rects.push(placedRect);
        console.log(`Dodano formatkę do płyty docelowej (razem: ${targetSheet.rects.length})`);
        
        // Przelicz odpady dla obu płyt
        calculateWastes(sourceSheet, kerf);
        calculateWastes(targetSheet, kerf);
        
        return true;
      }
    }
  }
  
  console.log(`Nie udało się przenieść formatki - żadna orientacja nie pasuje`);
  return false;
}

function buildSolverRunOptions(options = {}, preserveExistingLayoutOnSheetAdd = false) {
  const source = options || {};
  const solverOptions = {};
  ['mode', 'profile', 'optimizationMode', 'silent'].forEach(key => {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      solverOptions[key] = source[key];
    }
  });
  if (preserveExistingLayoutOnSheetAdd) solverOptions.preserveExistingLayoutOnSheetAdd = true;
  return solverOptions;
}

function cloneSheetsForReuse(sheetList) {
  return Array.isArray(sheetList)
    ? sheetList.map(sheet => {
        if (!sheet || typeof sheet !== 'object') return null;
        return {
          sheetW: roundDim(sheet.sheetW),
          sheetH: roundDim(sheet.sheetH),
          grainDir: sheet && sheet.grainDir ? sheet.grainDir : sheetGrainDirection,
          sourceSheetId: sheet && sheet.sourceSheetId ? sheet.sourceSheetId : null,
          sourceSheetName: sheet && sheet.sourceSheetName ? sheet.sourceSheetName : '',
          sourceSheetDims: sheet && sheet.sourceSheetDims ? sheet.sourceSheetDims : '',
          sourceSheetType: sheet && sheet.sourceSheetType ? sheet.sourceSheetType : '',
          rects: (Array.isArray(sheet.rects) ? sheet.rects : []).map(rect => ({
            id: rect && rect.id ? String(rect.id) : '',
            groupId: rect && rect.groupId ? String(rect.groupId) : '',
            x: roundDim(rect && rect.x),
            y: roundDim(rect && rect.y),
            w: roundDim(rect && rect.w),
            h: roundDim(rect && rect.h),
            rotated: !!(rect && rect.rotated),
            origW: roundDim(rect && rect.origW),
            origH: roundDim(rect && rect.origH),
            grain: rect && rect.grain ? rect.grain : 'any',
            edges: cloneEdges(rect && rect.edges),
            colorIndex: Number(rect && rect.colorIndex) || 0,
            name: rect && rect.name ? String(rect.name) : ''
          })),
          levels: [],
          wastes: [],
          cutPlan: null,
          cutMetrics: null,
          strict2Stage: null,
          freeRects: []
        };
      }).filter(Boolean)
    : [];
}

function tryBuildPreservedLayoutResult(itemsToPlace, availableSheetsList, existingSheetsList, kerf, options = {}) {
  if (!options || !options.preserveExistingLayoutOnSheetAdd || !Array.isArray(existingSheetsList) || existingSheetsList.length === 0) return null;

  const preservedSheets = cloneSheetsForReuse(existingSheetsList);
  if (preservedSheets.length === 0) return null;

  const itemList = Array.isArray(itemsToPlace) ? itemsToPlace.filter(Boolean) : [];
  const sheetPool = Array.isArray(availableSheetsList) ? availableSheetsList.filter(Boolean) : [];
  const validItemIds = new Set(itemList.map(item => item && item.id).filter(Boolean));
  const placedItemIds = new Set();
  const usedSourceSheetIds = new Set();

  for (const sheet of preservedSheets) {
    if (!sheet || !sheet.sourceSheetId) return null;
    usedSourceSheetIds.add(sheet.sourceSheetId);
    for (const rect of (Array.isArray(sheet.rects) ? sheet.rects : [])) {
      if (!rect || !rect.id) continue;
      if (!validItemIds.has(rect.id)) return null;
      placedItemIds.add(rect.id);
    }
  }

  const remainingItems = itemList.filter(item => !placedItemIds.has(item.id));
  if (remainingItems.length === 0) {
    return summarizeOptimizationResult({
      sheets: preservedSheets,
      skipped: 0,
      searchKey: 'preserved-layout',
      requestedOptimizationMode: normalizeOptimizationMode(options && (options.mode ?? options.profile ?? options.optimizationMode ?? optimizationMode)),
      resolvedOptimizationMode: 'preserved',
      optimizationProfileName: 'preserved-sheets'
    }, sheetPool.length);
  }

  const appendableSheetPool = sheetPool.filter(sheet => !usedSourceSheetIds.has(sheet.id));
  if (appendableSheetPool.length === 0) return null;

  const appendResult = optimizeForMultipleSheets(remainingItems, appendableSheetPool, kerf, {
    ...options,
    silent: true
  });
  const appendedSheets = cloneSheetsForReuse(appendResult && appendResult.sheets);

  return summarizeOptimizationResult({
    sheets: preservedSheets.concat(appendedSheets),
    skipped: Math.max(0, (appendResult && typeof appendResult.skipped === 'number') ? appendResult.skipped : remainingItems.length),
    searchKey: `preserved|${appendResult && appendResult.searchKey ? appendResult.searchKey : 'append-only'}`,
    requestedOptimizationMode: appendResult && appendResult.requestedOptimizationMode ? appendResult.requestedOptimizationMode : normalizeOptimizationMode(options && (options.mode ?? options.profile ?? options.optimizationMode ?? optimizationMode)),
    resolvedOptimizationMode: appendResult && appendResult.resolvedOptimizationMode ? appendResult.resolvedOptimizationMode : 'preserved',
    optimizationProfileName: appendResult && appendResult.optimizationProfileName ? `${appendResult.optimizationProfileName}+preserved` : 'preserved-sheets'
  }, sheetPool.length);
}

function finalizeOptimizationResultForDisplay(result, kerf) {
  if (!result || !Array.isArray(result.sheets)) return result;
  for (const sheet of result.sheets) {
    refreshSheetDerivedLayoutState(sheet, kerf);
  }
  return result;
}

function captureSolverWorkerContext() {
  const context = captureOptimizationBenchmarkContext();
  if (!context || typeof context !== 'object') return {};
  const cloned = { ...context };
  delete cloned.activeOptimizationProfile;
  return cloned;
}

function getInlineAppScriptSourceForWorker() {
  if (solverWorkerCachedAppSource) return solverWorkerCachedAppSource;
  if (typeof window !== 'undefined' && window.__optimizerEngineSource) {
    solverWorkerCachedAppSource = window.__optimizerEngineSource;
    return solverWorkerCachedAppSource;
  }
  if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return '';
  const scriptNodes = Array.from(document.querySelectorAll('script'));
  for (let i = scriptNodes.length - 1; i >= 0; i--) {
    const scriptNode = scriptNodes[i];
    if (!scriptNode || scriptNode.src) continue;
    const source = scriptNode.textContent || '';
    if (source.includes('async function calculate') && source.includes('function optimizeForMultipleSheets')) {
      solverWorkerCachedAppSource = source;
      return source;
    }
  }
  return '';
}

function buildSolverWorkerBootstrapSource(appSource) {
  return `
self.window = self;
function createWorkerDomStubNode() {
  let textValue = '';
  return {
    tagName: 'DIV',
    style: {},
    classList: { add(){}, remove(){}, toggle(){ return false; } },
    appendChild(){},
    removeChild(){},
    remove(){},
    setAttribute(){},
    getAttribute(){ return null; },
    addEventListener(){},
    removeEventListener(){},
    focus(){},
    blur(){},
    querySelector(){ return null; },
    querySelectorAll(){ return []; },
    get textContent() { return textValue; },
    set textContent(value) { textValue = value == null ? '' : String(value); },
    get innerHTML() { return textValue; },
    set innerHTML(value) { textValue = value == null ? '' : String(value); }
  };
}
self.document = {
  activeElement: null,
  body: (() => {
    const node = createWorkerDomStubNode();
    node.style = {};
    return node;
  })(),
  addEventListener(){},
  removeEventListener(){},
  getElementById(){ return null; },
  querySelector(){ return null; },
  querySelectorAll(){ return []; },
  createElement(){ return createWorkerDomStubNode(); },
  createElementNS(){ return createWorkerDomStubNode(); }
};
self.alert = function(message) { throw new Error(String(message || 'alert() is not available in worker')); };
self.confirm = function() { return false; };
self.requestAnimationFrame = self.requestAnimationFrame || function(callback) {
  return setTimeout(function() { callback(Date.now()); }, 0);
};
self.cancelAnimationFrame = self.cancelAnimationFrame || function(handle) {
  clearTimeout(handle);
};

${appSource}

self.addEventListener('message', function(event) {
  const data = event && event.data ? event.data : {};
  if (data.type === 'warmup') {
    const requestId = data.requestId;
    const startedAt = performance.now();
    const previousContext = captureOptimizationBenchmarkContext();
    try {
      if (data.context) restoreOptimizationBenchmarkContext(data.context);
      const warmupItems = [{
        id: 'warmup-item',
        w: 120,
        h: 80,
        edges: { l: false, r: false, t: false, b: false },
        grain: 'any',
        colorIndex: 0,
        name: 'warmup'
      }];
      const warmupSheets = [{
        id: 'warmup-sheet',
        name: 'Warmup',
        w: 320,
        h: 240,
        type: 'warmup',
        grainEnabled: false,
        grainDir: 'horizontal'
      }];
      buildItemOrderVariants(warmupItems);
      buildSheetOrderVariants(warmupSheets);
      optimizeForMultipleSheets(warmupItems, warmupSheets, 3, { mode: 'fast', silent: true });
      self.postMessage({
        type: 'warmup-result',
        requestId,
        durationMs: roundDim(performance.now() - startedAt)
      });
    } catch (error) {
      self.postMessage({
        type: 'warmup-error',
        requestId,
        error: {
          message: error && error.message ? error.message : String(error),
          stack: error && error.stack ? error.stack : ''
        }
      });
    } finally {
      restoreOptimizationBenchmarkContext(previousContext);
    }
    return;
  }
  if (data.type !== 'solve') return;
  const requestId = data.requestId;
  const startedAt = performance.now();
  const previousContext = captureOptimizationBenchmarkContext();
  try {
    if (data.context) restoreOptimizationBenchmarkContext(data.context);
    const kerf = parseDim(data.kerf, 0);
    let result = tryBuildPreservedLayoutResult(data.items, data.availableSheets, data.existingSheets, kerf, data.options || {});
    if (!result) {
      result = optimizeForMultipleSheets(
        Array.isArray(data.items) ? data.items : [],
        Array.isArray(data.availableSheets) ? data.availableSheets : [],
        kerf,
        data.options || {}
      );
    }
    result = finalizeOptimizationResultForDisplay(result, kerf);
    self.postMessage({
      type: 'solve-result',
      requestId,
      result,
      durationMs: roundDim(performance.now() - startedAt)
    });
  } catch (error) {
    self.postMessage({
      type: 'solve-error',
      requestId,
      error: {
        message: error && error.message ? error.message : String(error),
        stack: error && error.stack ? error.stack : ''
      }
    });
  } finally {
    restoreOptimizationBenchmarkContext(previousContext);
  }
});
`;
}

function getSolverWorkerBootstrapSource() {
  if (solverWorkerCachedBootstrapSource) return solverWorkerCachedBootstrapSource;
  const appSource = getInlineAppScriptSourceForWorker();
  if (!appSource) throw new Error('Nie udało się przygotować kodu solvera do Web Workera.');
  solverWorkerCachedBootstrapSource = buildSolverWorkerBootstrapSource(appSource);
  return solverWorkerCachedBootstrapSource;
}

function disposeSolverWorkerBootstrapUrl() {
  disposeReusableFormatkiSolverWorker();
  if (!solverWorkerCachedBootstrapUrl || typeof URL === 'undefined' || typeof URL.revokeObjectURL !== 'function') return;
  try {
    URL.revokeObjectURL(solverWorkerCachedBootstrapUrl);
  } catch (err) {
    recordSolverDiagnostic('disposeSolverWorkerBootstrapUrl.revoke', err);
  }
  solverWorkerCachedBootstrapUrl = '';
}

function ensureSolverWorkerBootstrapCleanupBound() {
  if (solverWorkerBootstrapCleanupBound || typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
  solverWorkerBootstrapCleanupBound = true;
  window.addEventListener('pagehide', disposeSolverWorkerBootstrapUrl);
}

function getSolverWorkerBootstrapUrl() {
  if (solverWorkerCachedBootstrapUrl) return solverWorkerCachedBootstrapUrl;
  const workerSource = getSolverWorkerBootstrapSource();
  solverWorkerCachedBootstrapUrl = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  ensureSolverWorkerBootstrapCleanupBound();
  return solverWorkerCachedBootstrapUrl;
}

function buildSolverWorkerWarmupMessage(requestId) {
  return {
    type: 'warmup',
    requestId,
    context: captureSolverWorkerContext()
  };
}

function runReusableSolverWorkerWarmup(worker) {
  if (!worker || worker !== solverWorkerReusableInstance || solverWorkerReusableBusy) {
    return Promise.resolve(false);
  }
  const requestId = `warmup-${++solverWorkerWarmupRequestSeq}`;
  const WARMUP_TIMEOUT_MS = 8000;
  solverWorkerReusableBusy = true;
  let settled = false;
  let timeoutHandle = null;
  const warmupPromise = new Promise(resolve => {
    const settle = (success, shouldResetWorker = false) => {
      if (settled) return;
      settled = true;
      if (timeoutHandle !== null) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      if (shouldResetWorker) {
        resetFormatkiSolverWorkerAfterFailure(worker);
      } else if (worker === solverWorkerReusableInstance) {
        solverWorkerReusableBusy = false;
        worker.onerror = () => {
          if (worker === solverWorkerReusableInstance) disposeReusableFormatkiSolverWorker();
        };
      }
      resolve(!!success);
    };
    timeoutHandle = setTimeout(() => {
      settle(false, true);
    }, WARMUP_TIMEOUT_MS);
    worker.onmessage = event => {
      const data = event && event.data ? event.data : {};
      if (data.requestId !== requestId) return;
      if (data.type === 'warmup-result') {
        settle(true, false);
        return;
      }
      settle(false, true);
    };
    worker.onerror = () => {
      settle(false, true);
    };
    try {
      worker.postMessage(buildSolverWorkerWarmupMessage(requestId));
    } catch (_) {
      settle(false, true);
    }
  });
  solverWorkerReusableWarmupPromise = warmupPromise;
  warmupPromise.finally(() => {
    if (solverWorkerReusableWarmupPromise === warmupPromise) solverWorkerReusableWarmupPromise = null;
  });
  return warmupPromise;
}

function warmFormatkiSolverWorkerBootstrap() {
  if (!canUseSolverWorker()) return false;
  try {
    getSolverWorkerBootstrapUrl();
    if (!solverWorkerReusableInstance && !solverWorkerReusableBusy) {
      const worker = createFormatkiSolverWorker();
      solverWorkerReusableInstance = worker;
      runReusableSolverWorkerWarmup(worker);
    }
    return true;
  } catch (_) {
    return false;
  }
}

function scheduleSolverWorkerBootstrapWarmup() {
  const warmup = () => {
    const warmed = warmFormatkiSolverWorkerBootstrap();
    if (!warmed && !solverWorkerWarmupWarningShown) {
      solverWorkerWarmupWarningShown = true;
      try { console.warn('[solver] Nie udało się podgrzać Web Workera; pierwszy rozkrój może użyć fallbacku na głównym wątku.'); } catch (_) {}
    }
  };
  scheduleClientTask(warmup, { timeout: 250 });
}

function createFormatkiSolverWorker() {
  return new Worker(getSolverWorkerBootstrapUrl(), { name: 'formatki-solver-worker' });
}

function disposeReusableFormatkiSolverWorker() {
  if (!solverWorkerReusableInstance) return;
  try {
    solverWorkerReusableInstance.terminate();
  } catch (err) {
    recordSolverDiagnostic('disposeReusableFormatkiSolverWorker.terminate', err);
  }
  solverWorkerReusableInstance = null;
  solverWorkerReusableBusy = false;
}

function getReusableFormatkiSolverWorker() {
  if (solverWorkerReusableInstance && !solverWorkerReusableBusy) return solverWorkerReusableInstance;
  if (solverWorkerReusableBusy) return createFormatkiSolverWorker();
  solverWorkerReusableInstance = createFormatkiSolverWorker();
  return solverWorkerReusableInstance;
}

function cleanupFormatkiSolverWorker(worker) {
  if (!worker) return;
  if (worker === solverWorkerReusableInstance) {
    solverWorkerReusableBusy = false;
    return;
  }
  try {
    worker.terminate();
  } catch (err) {
    recordSolverDiagnostic('cleanupFormatkiSolverWorker.terminate', err);
  }
}

function resetFormatkiSolverWorkerAfterFailure(worker) {
  if (worker === solverWorkerReusableInstance) {
    disposeReusableFormatkiSolverWorker();
    return;
  }
  cleanupFormatkiSolverWorker(worker);
}

function buildSolverWorkerItemPayload(item) {
  if (!item || typeof item !== 'object') return null;
  const out = {
    id: item.id ? String(item.id) : '',
    groupId: item.groupId ? String(item.groupId) : '',
    w: roundDim(item.w),
    h: roundDim(item.h),
    edges: cloneEdges(item.edges),
    grain: item.grain == null ? item.grain : String(item.grain),
    colorIndex: Number(item.colorIndex) || 0,
    name: item.name ? String(item.name) : ''
  };
  if (typeof item.finW === 'number' && item.finW > 0) out.finW = roundDim(item.finW);
  if (typeof item.finH === 'number' && item.finH > 0) out.finH = roundDim(item.finH);
  if (item.edgeCompApplied) out.edgeCompApplied = true;
  if (typeof item.edgeThicknessMm === 'number' && item.edgeThicknessMm > 0) out.edgeThicknessMm = item.edgeThicknessMm;
  return out;
}

function buildSolverWorkerSheetPayload(sheet) {
  if (!sheet || typeof sheet !== 'object') return null;
  const w = roundDim(sheet.w);
  const h = roundDim(sheet.h);
  return {
    id: sheet.id ? String(sheet.id) : '',
    w,
    h,
    name: sheet.name ? String(sheet.name) : `Płyta ${w}×${h}`,
    type: sheet.type || 'custom',
    grainEnabled: sheet.grainEnabled !== false,
    grainDir: normalizeSheetGrainDirection(sheet.grainDir)
  };
}

function mapSolverWorkerPayloadList(list, mapper) {
  return Array.isArray(list)
    ? list.map(mapper).filter(Boolean)
    : [];
}

function buildSolverWorkerRequestMessage(requestId, payload) {
  return {
    type: 'solve',
    requestId,
    context: captureSolverWorkerContext(),
    items: mapSolverWorkerPayloadList(payload && payload.items, buildSolverWorkerItemPayload),
    availableSheets: mapSolverWorkerPayloadList(payload && payload.availableSheets, buildSolverWorkerSheetPayload),
    existingSheets: Array.isArray(payload && payload.existingSheets) ? payload.existingSheets : [],
    kerf: parseDim(payload && payload.kerf, 0),
    options: payload && payload.options ? payload.options : {}
  };
}

function runOptimizationInWorker(payload) {
  if (!canUseSolverWorker()) {
    return Promise.reject(new Error('Web Worker nie jest dostępny w tej przeglądarce.'));
  }
  const pendingWarmup = solverWorkerReusableWarmupPromise;
  if (pendingWarmup) {
    return pendingWarmup.then(() => {
      if (solverWorkerReusableWarmupPromise === pendingWarmup) solverWorkerReusableWarmupPromise = null;
      return runOptimizationInWorker(payload);
    });
  }
  const worker = getReusableFormatkiSolverWorker();
  const isReusableWorker = worker === solverWorkerReusableInstance;
  if (isReusableWorker) solverWorkerReusableBusy = true;
  const requestId = `solve-${++solverWorkerRequestSeq}`;
  const WORKER_TIMEOUT_MS = 180000;
  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutHandle = null;
    const settle = (callback, shouldResetWorker = false) => {
      if (timeoutHandle !== null) { clearTimeout(timeoutHandle); timeoutHandle = null; }
      if (settled) return;
      settled = true;
      if (shouldResetWorker) {
        resetFormatkiSolverWorkerAfterFailure(worker);
      } else {
        cleanupFormatkiSolverWorker(worker);
      }
      callback();
    };
    timeoutHandle = setTimeout(() => {
      settle(() => reject(new Error('Obliczenia w tle przekroczyły limit ' + Math.round(WORKER_TIMEOUT_MS / 1000) + 's i zostały przerwane.')), true);
    }, WORKER_TIMEOUT_MS);
    worker.onmessage = event => {
      const data = event && event.data ? event.data : {};
      if (data.requestId !== requestId) return;
      if (data.type === 'solve-result') {
        settle(() => resolve(data.result));
        return;
      }
      const workerError = new Error(data && data.error && data.error.message ? data.error.message : 'Błąd Workera obliczeń.');
      if (data && data.error && data.error.stack) workerError.stack = data.error.stack;
      settle(() => reject(workerError), true);
    };
    worker.onerror = event => {
      const message = event && event.message ? event.message : 'Błąd Workera obliczeń.';
      settle(() => reject(new Error(message)), true);
    };
    try {
      worker.postMessage(buildSolverWorkerRequestMessage(requestId, payload));
    } catch (error) {
      settle(() => reject(error), true);
    }
  });
}


async function runOptimizationChunkedFallback(itemsToPlace, sheetTypes, kerf, options) {
  panelSawStrict2Stage = isStrict2StageMode();
  const fallbackStartedAt = getSolverNowMs();
  const previousTimingAccumulator = optimizationTimingAccumulator;
  const fallbackTimingAccumulator = createOptimizationTimingAccumulator();
  optimizationTimingAccumulator = fallbackTimingAccumulator;
  const finishChunkedFallback = (result) => {
    recordOptimizationTiming('runOptimizationChunkedFallback', getSolverNowMs() - fallbackStartedAt);
    if (result && typeof result === 'object') {
      result.optimizationTiming = snapshotOptimizationTimingAccumulator(fallbackTimingAccumulator);
    }
    return result;
  };
  try {

  const sortedSheets = [...sheetTypes].sort((a, b) => (b.w * b.h) - (a.w * a.h));
  const sortedItems = [...itemsToPlace].sort((a, b) => (b.w * b.h) - (a.w * a.h));

  if (sortedItems.length === 0 || sortedSheets.length === 0) {
    return finishChunkedFallback(summarizeOptimizationResult({ sheets: [], skipped: sortedItems.length }, sheetTypes.length));
  }

  const problemSize = sortedItems.length * Math.max(1, sortedSheets.length);
  const requestedMode = normalizeOptimizationMode(
    options && (options.mode ?? options.profile ?? options.optimizationMode ?? optimizationMode)
  );
  const profile = resolveOptimizationProfile(problemSize, sortedItems.length, sortedSheets.length, requestedMode);
  setActiveOptimizationProfile(profile);

  const maxVariants = problemSize > 300 ? 1 : (problemSize > 100 ? 2 : 3);
  const itemVariants = buildItemOrderVariants(sortedItems).slice(0, Math.min(maxVariants, profile.maxItemVariants));
  const sheetVariants = buildSheetOrderVariants(sortedSheets).slice(0, Math.min(maxVariants, profile.maxSheetVariants));
  let bestResult = null;

  for (const itemVariant of itemVariants) {
    await yieldToClient();
    for (const sheetVariant of sheetVariants) {
      await yieldToClient();
      const candidate = runGreedyMultiSheetPass(itemVariant.items, sheetVariant.sheets, kerf);
      candidate.searchKey = `chunked|${itemVariant.name}|${sheetVariant.name}`;
      candidate.requestedOptimizationMode = profile.requestedMode;
      candidate.resolvedOptimizationMode = profile.resolvedMode;
      candidate.optimizationProfileName = profile.name;

      let normalized = summarizeOptimizationResult(candidate, sheetTypes.length);
      normalized.searchKey = normalized.searchKey || candidate.searchKey;

      if (panelSawStrict2Stage && normalized.sheets.length >= 2 && sortedItems.length <= 60) {
        await yieldToClient();
        normalized = compactStrictMultiSheetSolution(normalized, sortedItems, kerf);
        normalized.searchKey = normalized.searchKey || candidate.searchKey;
      }

      bestResult = compareStrict2StageResults(bestResult, normalized);
    }
  }

  const finalResult = summarizeOptimizationResult(bestResult || {
    sheets: [],
    skipped: sortedItems.length,
    requestedOptimizationMode: profile.requestedMode,
    resolvedOptimizationMode: profile.resolvedMode,
    optimizationProfileName: profile.name
  }, sheetTypes.length);
  finalResult.requestedOptimizationMode = finalResult.requestedOptimizationMode || profile.requestedMode;
  finalResult.resolvedOptimizationMode = finalResult.resolvedOptimizationMode || profile.resolvedMode;
  finalResult.optimizationProfileName = finalResult.optimizationProfileName || profile.name;
  return finishChunkedFallback(finalResult);
  } finally {
    optimizationTimingAccumulator = previousTimingAccumulator;
  }
}

function blurActiveEditableElement() {
  const activeElement = document.activeElement;
  if (
    activeElement
    && typeof activeElement.blur === 'function'
    && /^(INPUT|TEXTAREA|SELECT)$/.test(String(activeElement.tagName || ''))
  ) {
    activeElement.blur();
  }
}

function resolvePreserveExistingLayoutOnSheetAdd(options = {}) {
  const explicitPreserveExistingLayoutOnSheetAdd = !!(options && options.preserveExistingLayoutOnSheetAdd);
  return explicitPreserveExistingLayoutOnSheetAdd
    || (pendingPreserveLayoutOnNextCalculate
      && sheets.length > 0
      && buildItemGroupsCalculationSignature() === lastCalculatedItemGroupsSignature);
}

function resolveTrimUnusedSheetsOption(options = {}) {
  return Object.prototype.hasOwnProperty.call(options || {}, 'trimUnusedSheets')
    ? options.trimUnusedSheets === true
    : false;
}

function commitPendingCalculationDraftRows() {
  const committedDraftItems = commitPendingItemDraftRows();
  const committedDraftSheets = commitPendingSheetDraftRows();
  if (committedDraftItems) refreshList();
  if (committedDraftSheets) {
    syncSheetManagementUi();
  }
  expandGroupsToItems();
}

function hasValidCalculationInputs() {
  if(items.length === 0){
    alert('Dodaj przynajmniej jedną formatkę przed obliczeniem!');
    return false;
  }
  
  if(availableSheets.length === 0){
    alert('Dodaj co najmniej jedną płytę przed obliczeniem!');
    return false;
  }

  const kerfInput = el('kerf');
  const kerfValue = Number(kerfInput && kerfInput.value);
  if (!Number.isFinite(kerfValue) || kerfValue < 0) {
    alert('Kerf musi być liczbą większą lub równą 0.');
    return false;
  }

  const sheetTrimInput = el('sheetTrim');
  const sheetTrimValue = Number(sheetTrimInput && sheetTrimInput.value);
  if (!Number.isFinite(sheetTrimValue) || sheetTrimValue < 0) {
    alert('Margines płyty musi być liczbą większą lub równą 0.');
    return false;
  }

  const invalidTrimSheet = availableSheets.find(sheet => {
    const w = parseDim(sheet && sheet.w, 0);
    const h = parseDim(sheet && sheet.h, 0);
    return sheetTrimValue * 2 >= w || sheetTrimValue * 2 >= h;
  });
  if (invalidTrimSheet) {
    alert('Margines płyty jest zbyt duży dla co najmniej jednej płyty.');
    return false;
  }

  return true;
}

function setCalculationCursorState(isBusy) {
  if (el('mainSvg')) el('mainSvg').style.cursor = isBusy ? 'wait' : 'default';
  document.body.style.cursor = isBusy ? 'wait' : 'default';
}

function normalizeResultSkippedCount(result) {
  const actualSkipped = countUnplacedItemsInSheets(items, result && result.sheets);
  if (actualSkipped !== Math.max(0, Number(result && result.skipped) || 0)) {
    console.warn(`Korekta skipped: solver zwrócił ${result && result.skipped}, faktycznie nieumieszczonych jest ${actualSkipped}.`);
    return summarizeOptimizationResult({
      ...(result || {}),
      sheets: Array.isArray(result && result.sheets) ? result.sheets : [],
      skipped: actualSkipped
    }, result && result.originalSheetsCount);
  }
  return result;
}

function updateSolverExecutionInfo(result, solverPath, workerSolveDurationMs, fallbackSolveDurationMs, fallbackPhase, calculationStartedAt) {
  const totalSolveDurationMs = roundDim(getSolverNowMs() - calculationStartedAt);
  lastSolverExecutionInfo = {
    path: solverPath,
    workerSolveDurationMs,
    fallbackSolveDurationMs,
    fallbackPhase,
    totalSolveDurationMs,
    skipped: Math.max(0, Number(result && result.skipped) || 0),
    usedSheetsCount: Math.max(0, Number(result && result.usedSheetsCount) || ((result && Array.isArray(result.sheets)) ? result.sheets.length : 0)),
    originalSheetsCount: Math.max(0, Number(result && result.originalSheetsCount) || ((result && Array.isArray(result.sheets)) ? result.sheets.length : 0))
  };
  console.info(`[solver] Ukończono obliczenia (${lastSolverExecutionInfo.path}) w ${lastSolverExecutionInfo.totalSolveDurationMs} ms. Płyty: ${lastSolverExecutionInfo.usedSheetsCount}/${lastSolverExecutionInfo.originalSheetsCount}, pominięte: ${lastSolverExecutionInfo.skipped}.`);
}

function renderCalculationSheetsPreview() {
  selectedSheet = 0;
  if(sheets.length > 0) {
    drawSheet(sheets[0]);
    el('canvasHint').style.display = 'block';
  } else {
    drawPlaceholder();
    el('canvasHint').style.display = 'none';
  }
  renderThumbs();
}

function queueCalculationAutoSaveIfNeeded(shouldAutoSave, options, result, kerf) {
  if (shouldAutoSave && sheets.length > 0) {
    setAutoSaveStatus('Zapisuję PDF i JSON rozkroju na Google Drive...', 'working');
    queueAutoSaveCurrentCutlistToDrive({
      trigger: options.trigger || 'manual',
      skipped,
      usedSheetsCount: result.usedSheetsCount,
      originalSheetsCount: result.originalSheetsCount,
      kerf
    }, { silent: false, saveJson: true });
  }
}

function validateStrict2StageCalculationResult(kerf) {
  panelSawStrict2Stage = isStrict2StageMode();
  lastStrict2StageValidationErrors = [];
  const strictSheetsToCheck = (sheets || []).filter(sheet =>
    sheet && Array.isArray(sheet.rects) && sheet.rects.length > 0 && sheet.cutPlan && sheet.cutPlan.mode === 'strict-2stage'
  );
  if (strictSheetsToCheck.length > 0) {
    const validationErrors = [];
    for (let si = 0; si < (sheets || []).length; si++) {
      const sheet = sheets[si];
      const rectCount = Array.isArray(sheet && sheet.rects) ? sheet.rects.length : 0;
      if (rectCount === 0 || !sheet.cutPlan || sheet.cutPlan.mode !== 'strict-2stage') continue;
      if (!sheet.strict2Stage || !Array.isArray(sheet.strict2Stage.strips)) {
        validationErrors.push(`Płyta ${si + 1}: brak struktury pasów strict-2stage.`);
      }
      if (!doesStrict2StageMatchRects(sheet)) {
        validationErrors.push(`Płyta ${si + 1}: struktura strict-2stage nie zgadza się z rozmieszczeniem formatek.`);
      }
    }
    validationErrors.push(...validateStrict2StageSheets(strictSheetsToCheck, kerf));
    if (validationErrors.length > 0) {
      lastStrict2StageValidationErrors = validationErrors.filter(e => typeof e === 'string');
      console.error('Walidacja strict 2-stage: wykryto problemy:', validationErrors);
      const filteredErrors = lastStrict2StageValidationErrors;
      if (filteredErrors.length > 0) showValidationModal(filteredErrors);
    }
  }
}

function ensureCutlistExportAllowed() {
  if (panelSawStrict2Stage && lastStrict2StageValidationErrors.length > 0) {
    alert('Nie można eksportować niepoprawnego planu strict 2-stage. Popraw układ i oblicz rozkrój ponownie.');
    return false;
  }
  return true;
}

async function calculate(options = {}){
  panelSawStrict2Stage = isStrict2StageMode();
  blurActiveEditableElement();
  await waitForPendingEntryCommits();
  const runToken = ++calculateRunToken;
  const shouldAutoSave = false;
  const preserveExistingLayoutOnSheetAdd = resolvePreserveExistingLayoutOnSheetAdd(options);
  pendingPreserveLayoutOnNextCalculate = false;
  const trimUnusedSheets = resolveTrimUnusedSheetsOption(options);
  commitPendingCalculationDraftRows();
  if (!hasValidCalculationInputs()) return;

  // NOWE: Reset cache order variants oraz cutPlanCache przy każdym obliczeniu, aby nowe ustawienia zawsze były aktywne
  resetSolverOrderVariantsCache();
  clearCutPlanCache();
  
  const kerf = parseDim(el('kerf').value, 0);
  const rawTrimScalar = parseDim(el('sheetTrim')?.value, sheetTrimMm);
  const activeEdgeThick = getEffectiveEdgeThicknessMm();
  const activeTrimPerEdge = getEffectiveTrimPerEdge(rawTrimScalar);
  mergePanelSawWorkshopConfig({
    sheetTrimMm: rawTrimScalar,
    sheetTrimPerEdge: activeTrimPerEdge,
    sheetEdgeThicknessMm: activeEdgeThick
  });
  // Kompensacja grubości okleiny bezpośrednio na wejściu packera (zachowuje oryginalne wymiary netto w UI)
  const solverItems = applyEdgeCompensationToItems(items, activeEdgeThick);

  const solverOptions = buildSolverRunOptions(options, preserveExistingLayoutOnSheetAdd);
  const preservedSheetsPayload = preserveExistingLayoutOnSheetAdd ? cloneSheetsForReuse(sheets) : [];
  
  console.log(`Optymalizacja ${items.length} formatek na ${availableSheets.length} płytach (kerf: ${kerf}mm${activeEdgeThick > 0 ? `, okleina: ${activeEdgeThick}mm` : ''})`);
  if (preserveExistingLayoutOnSheetAdd) {
    console.log('Zachowuję obecny układ i próbuję dołożyć brakujące formatki na nowo dodane płyty.');
  }
  setCalculationUiState(true);
  setCalculationCursorState(true);
  lastSolverExecutionInfo = null;
  const calculationStartedAt = getSolverNowMs();
  let solverPath = 'worker';
  let workerSolveDurationMs = 0;
  let fallbackSolveDurationMs = 0;
  let fallbackPhase = '';

  try {
    await yieldToClient();
    if (runToken !== calculateRunToken) return;

    let result = null;
    try {
      result = await runOptimizationInWorker({
        items: solverItems,
        availableSheets,
        existingSheets: preservedSheetsPayload,
        kerf,
        options: solverOptions
      });
      workerSolveDurationMs = roundDim(getSolverNowMs() - calculationStartedAt);
      console.info(`[solver] Worker zakończył obliczenia w ${workerSolveDurationMs} ms.`);
    } catch (workerError) {
      if (runToken !== calculateRunToken) return;
      workerSolveDurationMs = roundDim(getSolverNowMs() - calculationStartedAt);
      solverPath = 'fallback';
      console.warn(`[solver] Worker niedostępny po ${workerSolveDurationMs} ms, przechodzę do fallbacku.`, workerError);
      await new Promise(r => setTimeout(r, 16));
      if (runToken !== calculateRunToken) return;
      const fallbackStartedAt = getSolverNowMs();
      result = tryBuildPreservedLayoutResult(solverItems, availableSheets, sheets, kerf, solverOptions);
      fallbackPhase = result ? 'preserved-layout' : 'chunked-fallback';
      if (!result) {
        result = await runOptimizationChunkedFallback(solverItems, availableSheets, kerf, solverOptions);
      }
      if (runToken !== calculateRunToken) return;
      result = finalizeOptimizationResultForDisplay(result, kerf);
      fallbackSolveDurationMs = roundDim(getSolverNowMs() - fallbackStartedAt);
      console.info(`[solver] Fallback (${fallbackPhase}) zakończył obliczenia w ${fallbackSolveDurationMs} ms.`);
    }
    if (runToken !== calculateRunToken) return;
    result = normalizeResultSkippedCount(result);
    updateSolverExecutionInfo(result, solverPath, workerSolveDurationMs, fallbackSolveDurationMs, fallbackPhase, calculationStartedAt);
  
    sheets = result.sheets;
    skipped = result.skipped;
    lastCalculatedItemGroupsSignature = buildItemGroupsCalculationSignature();
  
    // NOWE: Sprawdź czy użyto mniej płyt niż dostępnych
    const unusedSheets = result.originalSheetsCount - result.usedSheetsCount;
    if(unusedSheets > 0 && trimUnusedSheets) {
      console.log(`Użyto ${result.usedSheetsCount} z ${result.originalSheetsCount} płyt. ${unusedSheets} płyty są puste.`);
    
      // Usuń puste płyty z dostępnych
      const usedSheetIds = new Set();
      sheets.forEach(sheet => {
        if(sheet.sourceSheetId) {
          usedSheetIds.add(sheet.sourceSheetId);
        }
      });
    
      const removedCount = retainAvailableSheetsByIds(usedSheetIds);
    
      if(removedCount > 0) {
        console.log(`Usunięto ${removedCount} pustych płyt z listy dostępnych.`);
        syncSheetManagementUi();
      }
    }
  
    renderCalculationSheetsPreview();

    if (skipped > 0) {
      showSkippedModal();
    }

    updateSummary();

    queueCalculationAutoSaveIfNeeded(shouldAutoSave, options, result, kerf);

    validateStrict2StageCalculationResult(kerf);

    // Sprawdź czy wszystkie formatki się zmieściły
    if(skipped > 0) {
      console.log(`UWAGA: ${skipped} formatki nie zmieściły się na dostępnych płytach!`);
      showSkippedInfo();
    } else {
      hideSkippedInfo();
      hideSuggestedSheet();
    
      // NOWE: Pokaż informację o oszczędności płyt
      if(unusedSheets > 0) {
        showEfficiencyInfo(unusedSheets, result.originalSheetsCount, result.usedSheetsCount);
      } else {
        hideEfficiencyInfo();
      }
    }
  } finally {
    if (runToken === calculateRunToken) {
      setCalculationUiState(false);
      setCalculationCursorState(false);
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'calculate' } })); } catch (_) {}
    }
  }
}

function summarizeOptimizationResult(result, originalSheetsCount) {
  const summaryStartedAt = getSolverNowMs();
  const optimizationTargetName = getOptimizationTarget();
  const sheetsList = getOptimizationSummarySheetsList(result);
  const skipped = Math.max(0, Number(result && result.skipped) || 0);
  const resolvedOriginalSheetsCount = typeof originalSheetsCount === 'number' ? originalSheetsCount : (typeof ((result && result.originalSheetsCount)) === 'number' ? result.originalSheetsCount : sheetsList.length);
  if (canReuseOptimizationSummaryResult(result, sheetsList, skipped, resolvedOriginalSheetsCount, optimizationTargetName)) {
    recordOptimizationTiming('summarizeOptimizationResult', getSolverNowMs() - summaryStartedAt, { cacheHit: true });
    return result;
  }
  const summaryCacheKey = buildOptimizationSummaryMetricsCacheKey(result, sheetsList, skipped, resolvedOriginalSheetsCount, optimizationTargetName);
  const cachedMetrics = optimizationSummaryMetricsCache.get(summaryCacheKey);
  if (cachedMetrics) {
    recordOptimizationTiming('summarizeOptimizationResult', getSolverNowMs() - summaryStartedAt, { cacheHit: true });
    return buildOptimizationSummaryResult(result, sheetsList, skipped, cloneOptimizationSummaryMetrics(cachedMetrics), resolvedOriginalSheetsCount, optimizationTargetName);
  }

  let totalUsedArea = 0;
  let totalSheetArea = 0;
  let totalWasteArea = 0;
  let totalScrapArea = 0;
  let totalUsableArea = 0;
  let totalUsableRemnantScore = 0;
  let largestUsableRemnantArea = 0;       // CUTLIST: max area pojedynczego usable remnantu (po wszystkich płytach)
  let largestUsableRemnantShortSide = 0;  // CUTLIST: krótszy bok tego największego remnantu
  let largestUsableRemnantDims = { w: 0, h: 0 };
  let totalCutSteps = 0;
  let totalSetups = 0;
  let totalDirectionChanges = 0;
  let totalCutLengthMm = 0;
  let totalWasteFragmentationPenalty = 0;
  let totalUnderfilledSheetPenalty = 0;
  const sheetProfiles = [];

  for (const sheet of sheetsList) {
    const rects = Array.isArray(sheet && sheet.rects) ? sheet.rects : [];
    const usedArea = rects.reduce((sum, rect) => sum + ((rect.w || 0) * (rect.h || 0)), 0);
    const sheetArea = (sheet.sheetW || 0) * (sheet.sheetH || 0);
    totalUsedArea += usedArea;
    totalSheetArea += sheetArea;

    const wastes = Array.isArray(sheet && sheet.wastes) ? sheet.wastes : [];
    const wasteArea = computeWasteAreaFromWastes(wastes);
    const scrapArea = computeScrapAreaFromWastes(wastes);
    const usableArea = computeUsableAreaFromWastes(wastes);
    const usableRemnantScore = computeUsableRemnantQualityFromWastes(wastes);
    // CUTLIST-STYLE: śledzimy największy pojedynczy odpad globalnie
    const sheetLargestArea = computeLargestUsableRemnantArea(wastes);
    if (sheetLargestArea > largestUsableRemnantArea) {
      largestUsableRemnantArea = sheetLargestArea;
      largestUsableRemnantShortSide = computeLargestUsableRemnantShortSide(wastes);
      largestUsableRemnantDims = computeLargestUsableRemnantDims(wastes);
    }
    const fill = sheetArea > 0 ? (usedArea / sheetArea) : 0;
    const wasteFragmentationPenalty = computeWasteFragmentationPenalty(wastes);
    const underfilledSheetPenalty = computeSheetUnderfillPenalty(fill);
    totalWasteArea += wasteArea;
    totalScrapArea += scrapArea;
    totalUsableArea += usableArea;
    totalUsableRemnantScore += usableRemnantScore;
    totalWasteFragmentationPenalty += wasteFragmentationPenalty;
    totalUnderfilledSheetPenalty += underfilledSheetPenalty;
    sheetProfiles.push({
      usedArea,
      area: sheetArea,
      fill,
      scrapArea,
      usableArea,
      usableRemnantScore,
      wasteFragmentationPenalty,
      underfilledSheetPenalty
    });

    if (sheet && sheet.cutMetrics) {
      totalCutSteps += sheet.cutMetrics.steps || 0;
      totalSetups += sheet.cutMetrics.setups || 0;
      totalDirectionChanges += sheet.cutMetrics.directionChanges || 0;
      totalCutLengthMm += sheet.cutMetrics.totalCutLengthMm || 0;
    } else if (sheet && sheet.cutPlan && Array.isArray(sheet.cutPlan.steps)) {
      totalCutSteps += sheet.cutPlan.steps.length;
    }
  }

  const shop = computeStrict2StageShopMetrics(sheetsList);
  const panelSawLayout = computePanelSawLayoutMetrics(sheetsList);
  const familyLayout = computeRectFamilyLayoutMetrics(sheetsList);
  const smallPartLayout = computeSmallPartLayoutMetrics(sheetsList);
  const totalSeriesScore = shop.seriesScore + familyLayout.dominantOrientationSeriesScore;
  const utilization = totalSheetArea > 0 ? (totalUsedArea / totalSheetArea) * 100 : 0;
  const sortedProfiles = sheetProfiles.slice().sort((a, b) => a.usedArea - b.usedArea || a.fill - b.fill || a.area - b.area);
  const firstSheet = sheetsList.length > 0 ? sheetsList[0] : null;
  const firstSheetRects = Array.isArray(firstSheet && firstSheet.rects) ? firstSheet.rects : [];
  const firstSheetArea = (firstSheet && firstSheet.sheetW ? firstSheet.sheetW : 0) * (firstSheet && firstSheet.sheetH ? firstSheet.sheetH : 0);
  const firstSheetUsedArea = firstSheetRects.reduce((sum, rect) => sum + ((rect.w || 0) * (rect.h || 0)), 0);
  const firstSheetRectCount = firstSheetRects.length;
  const firstSheetFill = firstSheetArea > 0 ? (firstSheetUsedArea / firstSheetArea) : 0;
  const closedSheetCount = sheetProfiles.reduce((sum, profile) => sum + (profile.fill >= 0.72 ? 1 : 0), 0);
  const tailCount = Math.min(2, sortedProfiles.length);
  const tailUsedArea = sortedProfiles.slice(0, tailCount).reduce((sum, profile) => sum + profile.usedArea, 0);
  const weakestSheetUsedArea = sortedProfiles.length > 0 ? sortedProfiles[0].usedArea : 0;
  const weakestSheetFill = sortedProfiles.length > 0 ? sortedProfiles[0].fill : 0;
  const strongestSheetFill = sortedProfiles.length > 0 ? sortedProfiles[sortedProfiles.length - 1].fill : 0;
  const concentrationScore = sortedProfiles.reduce((sum, profile) => sum + (profile.fill * profile.fill), 0);
  const tailFillPenalty = sortedProfiles.slice(0, tailCount).reduce((sum, profile, index) => {
    const deficit = Math.max(0, 0.68 - profile.fill);
    return sum + (deficit * deficit * (index === 0 ? 14 : 8));
  }, 0);
  const fillSpreadPenalty = Math.max(0, strongestSheetFill - weakestSheetFill);
  const solverFamily = inferSolverFamily(result) || inferSolverFamily({ sheets: sheetsList });

  const metrics = {
    solverFamily,
    utilization: utilization.toFixed(1),
    totalWasteArea,
    totalScrapArea,
    totalUsableArea,
    totalUsableRemnantScore,
    largestUsableRemnantArea,
    largestUsableRemnantShortSide,
    largestUsableRemnantDims,
    totalCutSteps,
    totalSetups,
    totalDirectionChanges,
    totalCutLengthMm,
    totalWasteFragmentationPenalty,
    totalUnderfilledSheetPenalty,
    totalUniqueStripSizes: shop.uniqueStripSizes,
    totalUniqueSubstripSizes: shop.uniqueSubstripSizes,
    totalVarietyPenalty: shop.varietyPenalty,
    totalSeriesScore,
    totalOrientationSeriesScore: familyLayout.dominantOrientationSeriesScore,
    totalOrientationMixPenalty: familyLayout.orientationMixPenalty,
    totalStripMixPenalty: shop.stripMixPenalty,
    totalStripPurityScore: shop.stripPurityScore,
    largeRectIsolationPenalty: shop.largeRectIsolationPenalty,
    largeRectBandSharingScore: shop.largeRectBandSharingScore,
    familyBandSplitPenalty: shop.familyBandSplitPenalty,
    familyBandCohesionScore: shop.familyBandCohesionScore,
    sharedBandFragmentPenalty: shop.sharedBandFragmentPenalty,
    sharedBandMergeScore: shop.sharedBandMergeScore,
    adjacentCutLineFragmentPenalty: shop.adjacentCutLineFragmentPenalty,
    adjacentCutLineMergeScore: shop.adjacentCutLineMergeScore,
    smallPartCount: smallPartLayout.smallPartCount,
    smallPartIntrusionPenalty: smallPartLayout.smallPartIntrusionPenalty,
    smallPartEdgeBandScore: smallPartLayout.smallPartEdgeBandScore,
    smallPartScatterPenalty: smallPartLayout.smallPartScatterPenalty,
    dominantSmallPartBandShare: smallPartLayout.dominantSmallPartBandShare,
    strictSheetCount: panelSawLayout.strictSheetCount,
    slicingSheetCount: panelSawLayout.slicingSheetCount,
    edgeSheetCount: panelSawLayout.edgeSheetCount,
    nonStrictSheetCount: panelSawLayout.nonStrictSheetCount,
    totalPanelSawPenalty: panelSawLayout.totalPanelSawPenalty,
    firstSheetUsedArea,
    firstSheetRectCount,
    firstSheetFill,
    closedSheetCount,
    tailUsedArea,
    weakestSheetUsedArea,
    weakestSheetFill,
    strongestSheetFill,
    tailFillPenalty,
    fillSpreadPenalty,
    concentrationScore,
    originalSheetsCount: resolvedOriginalSheetsCount,
    usedSheetsCount: sheetsList.length
  };
  rememberOptimizationSummaryMetrics(summaryCacheKey, metrics);
  recordOptimizationTiming('summarizeOptimizationResult', getSolverNowMs() - summaryStartedAt, { cacheMiss: true });

  return buildOptimizationSummaryResult(result, sheetsList, skipped, metrics, resolvedOriginalSheetsCount, optimizationTargetName);
}

function buildItemOrderVariants(itemsToPlace) {
  const itemOrderCacheKey = [
    'buildItemOrderVariants',
    buildSolverCacheContextSignature(),
    buildSolverCacheItemsSignature(itemsToPlace)
  ].join('§');
  const cachedItemOrderVariants = buildCachedOrderVariants(
    getSolverCacheEntry(solverItemOrderVariantsCache, itemOrderCacheKey),
    itemsToPlace,
    'items'
  );
  if (cachedItemOrderVariants) return cachedItemOrderVariants;

  const getItemFamilyKey = (item) => {
    const key = computeRectFamilyLayoutKey(item);
    if (key) return key;
    const width = roundDim(Math.max(0, Number(item && item.w) || 0));
    const height = roundDim(Math.max(0, Number(item && item.h) || 0));
    return `${Math.min(width, height)}x${Math.max(width, height)}_${item && item.grain ? item.grain : 'any'}`;
  };
  const familyCounts = new Map();
  for (const item of (itemsToPlace || [])) {
    const key = getItemFamilyKey(item);
    familyCounts.set(key, (familyCounts.get(key) || 0) + 1);
  }
  const getFamilyCount = (item) => familyCounts.get(getItemFamilyKey(item)) || 0;
  const getSmallPartRank = (item) => isProductionSmallPartRect(item) ? 1 : 0;

  // NOWE: Funkcja do wykrywania konfliktu usłojenia
  // Formatka ma konflikt usłojenia gdy:
  // - usłojenie płyty jest aktywne
  // - formatka ma określone usłojenie (nie 'any'/'none')
  // - usłojenie formatki jest różne od usłojenia płyty (nie można obrócić)
  const hasGrainConflict = (item) => {
    if (!sheetGrainEnabled) return false;
    const itemGrain = normalizeItemGrainDirection(item && item.grain);
    if (itemGrain === 'any' || itemGrain === 'none') return false;
    return itemGrain !== sheetGrainDirection;
  };

  // NOWE: Uniwersalny priorytet dla formattek
  // Priorytet oparty na:
  // 1. Powierzchni (duże formatki zawsze pierwsze - uniwersalne dla wszystkich przypadków)
  // 2. Konflikcie usłojenia (dodatkowy priorytet gdy formatka nie może być obrócona)
  // Działa zarówno z usłojeniem jak i bez (gdy usłojenie wyłączone, hasGrainConflict zwraca false)
  const getUniversalItemPriority = (item) => {
    const area = (item.w || 0) * (item.h || 0);
    const grainConflictBonus = hasGrainConflict(item) ? area * 0.5 : 0; // 50% bonus dla konfliktu usłojenia
    return area + grainConflictBonus;
  };

  const variantDefs = [
    {
      name: 'universal-priority-first', // NOWE: Uniwersalny priorytet - duże formatki + konflikt usłojenia
      sort: (a, b) => getUniversalItemPriority(b) - getUniversalItemPriority(a) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h)
    },
    {
      name: 'family-series-desc',
      sort: (a, b) => getFamilyCount(b) - getFamilyCount(a) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.h - a.h || b.w - a.w || (b.w * b.h) - (a.w * a.h)
    },
    {
      name: 'large-first-small-tail',
      sort: (a, b) => getSmallPartRank(a) - getSmallPartRank(b) || getFamilyCount(b) - getFamilyCount(a) || (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h)
    },
    {
      name: 'area-desc',
      sort: (a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h)
    },
    {
      name: 'long-side-desc',
      sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h) - (a.w * a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h)
    },
    {
      name: 'short-side-desc',
      sort: (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)
    },
    {
      name: 'perimeter-desc',
      sort: (a, b) => (b.w + b.h) - (a.w + a.h) || (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)
    },
    {
      name: 'width-desc',
      sort: (a, b) => b.w - a.w || b.h - a.h || (b.w * b.h) - (a.w * a.h)
    },
    {
      name: 'height-desc',
      sort: (a, b) => b.h - a.h || b.w - a.w || (b.w * b.h) - (a.w * a.h)
    },
    {
      name: 'squareness-asc',
      sort: (a, b) => Math.abs((Math.max(a.w, a.h) / Math.max(1, Math.min(a.w, a.h))) - 1) - Math.abs((Math.max(b.w, b.h) / Math.max(1, Math.min(b.w, b.h))) - 1) || (b.w * b.h) - (a.w * a.h)
    }
  ];

  const variants = [];
  const seen = new Set();

  for (const variant of variantDefs) {
    const ordered = itemsToPlace.slice().sort(variant.sort);
    const signature = ordered.map(item => item.id).join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    variants.push({ name: variant.name, items: ordered });
  }

  if (variants.length === 0) variants.push({ name: 'default', items: itemsToPlace.slice() });
  return rememberOrderVariants(solverItemOrderVariantsCache, itemOrderCacheKey, variants, itemsToPlace, 'items');
}

function buildSheetOrderVariants(sheetTypes) {
  const sheetOrderCacheKey = [
    'buildSheetOrderVariants',
    buildSolverCacheContextSignature(),
    buildSolverCacheSheetsSignature(sheetTypes)
  ].join('§');
  const cachedSheetOrderVariants = buildCachedOrderVariants(
    getSolverCacheEntry(solverSheetOrderVariantsCache, sheetOrderCacheKey),
    sheetTypes,
    'sheets'
  );
  if (cachedSheetOrderVariants) return cachedSheetOrderVariants;

  const variantDefs = [
    {
      name: 'area-desc',
      sort: (a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)
    },
    {
      name: 'area-asc',
      sort: (a, b) => (a.w * a.h) - (b.w * b.h) || Math.max(a.w, a.h) - Math.max(b.w, b.h)
    },
    {
      name: 'long-side-desc',
      sort: (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h) || (b.w * b.h) - (a.w * a.h)
    },
    {
      name: 'short-side-desc',
      sort: (a, b) => Math.min(b.w, b.h) - Math.min(a.w, a.h) || (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)
    },
    {
      name: 'perimeter-desc',
      sort: (a, b) => (b.w + b.h) - (a.w + a.h) || (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h)
    },
    {
      name: 'squareness-asc',
      sort: (a, b) => Math.abs((Math.max(a.w, a.h) / Math.max(1, Math.min(a.w, a.h))) - 1) - Math.abs((Math.max(b.w, b.h) / Math.max(1, Math.min(b.w, b.h))) - 1) || (b.w * b.h) - (a.w * a.h)
    }
  ];

  const variants = [];
  const seen = new Set();

  for (const variant of variantDefs) {
    const ordered = sheetTypes.slice().sort(variant.sort);
    const signature = ordered.map(sheet => sheet.id).join('|');
    if (seen.has(signature)) continue;
    seen.add(signature);
    variants.push({ name: variant.name, sheets: ordered });
  }

  if (variants.length === 0) variants.push({ name: 'default', sheets: sheetTypes.slice() });
  return rememberOrderVariants(solverSheetOrderVariantsCache, sheetOrderCacheKey, variants, sheetTypes, 'sheets');
}

function runGreedyMultiSheetPass(itemsOrder, sheetsOrder, kerf) {
  const greedyPassStartedAt = getSolverNowMs();
  const finishGreedyPass = (result) => {
    recordOptimizationTiming('runGreedyMultiSheetPass', getSolverNowMs() - greedyPassStartedAt);
    return result;
  };

  const allSheets = [];
  const placedItems = new Set();

  const consumedSheetIndexes = new Set();
  const target = getOptimizationTarget();
  const tailPieceLimit = target === 'production' ? 10 : 6;
  const tailAreaRatio = target === 'production' ? 0.68 : 0.52;

  const applySourceMeta = (sheet, sheetType) => {
    if (!sheet || !sheetType) return null;
    sheet.sourceSheetId = sheetType.id;
    sheet.sourceSheetName = sheetType.name;
    sheet.sourceSheetDims = `${sheetType.w}×${sheetType.h}`;
    sheet.sourceSheetType = sheetType.type;
    return sheet;
  };

  const buildSingleSheetSummary = (sheet, remainingCount) => {
    const placedCount = Array.isArray(sheet && sheet.rects) ? sheet.rects.length : 0;
    return summarizeOptimizationResult({
      sheets: sheet ? [sheet] : [],
      skipped: Math.max(0, remainingCount - placedCount)
    }, 1);
  };

  const evaluateTailSheetChoices = (remainingItems, availableEntries) => {
    let best = null;

    for (const entry of availableEntries) {
      const result = optimizedMultiStrategy(remainingItems, entry.sheet.w, entry.sheet.h, kerf);
      const candidateSheet = result && Array.isArray(result.sheets) ? result.sheets[0] : null;

      if (!candidateSheet || !Array.isArray(candidateSheet.rects) || candidateSheet.rects.length === 0) {
        continue;
      }

      applySourceMeta(candidateSheet, entry.sheet);
      const summary = buildSingleSheetSummary(candidateSheet, remainingItems.length);
      summary._sheetIndex = entry.index;
      summary._sheet = candidateSheet;
      best = compareStrict2StageResults(best, summary);
    }

    return best;
  };

  while (placedItems.size < itemsOrder.length) {
    const remainingItems = itemsOrder.filter(item => !placedItems.has(item.id));
    if (remainingItems.length === 0) break;

    const availableEntries = sheetsOrder
      .map((sheet, index) => ({ sheet, index }))
      .filter(entry => !consumedSheetIndexes.has(entry.index));
    if (availableEntries.length === 0) break;

    const remainingArea = remainingItems.reduce((sum, item) => sum + ((item.w || 0) * (item.h || 0)), 0);
    const largestAvailableArea = availableEntries.reduce((maxArea, entry) => Math.max(maxArea, (entry.sheet.w || 0) * (entry.sheet.h || 0)), 0);
    const tailLike = remainingItems.length <= tailPieceLimit
      || availableEntries.length <= 3
      || (largestAvailableArea > 0 && remainingArea <= largestAvailableArea * tailAreaRatio);

    let chosen = null;

    if (tailLike) {
      chosen = evaluateTailSheetChoices(remainingItems, availableEntries);
      if (!chosen) break;
    }

    if (!chosen) {
      for (const entry of availableEntries) {
        const result = optimizedMultiStrategy(remainingItems, entry.sheet.w, entry.sheet.h, kerf);
        const candidateSheet = result && Array.isArray(result.sheets) ? result.sheets[0] : null;

        if (!candidateSheet || !Array.isArray(candidateSheet.rects) || candidateSheet.rects.length === 0) {
          continue;
        }

        applySourceMeta(candidateSheet, entry.sheet);
        chosen = buildSingleSheetSummary(candidateSheet, remainingItems.length);
        chosen._sheetIndex = entry.index;
        chosen._sheet = candidateSheet;
        break;
      }
      if (!chosen) break;
    }

    allSheets.push(chosen._sheet);
    consumedSheetIndexes.add(chosen._sheetIndex);

    for (const rect of chosen._sheet.rects) placedItems.add(rect.id);
  }

  return finishGreedyPass({
    sheets: allSheets,
    skipped: Math.max(0, itemsOrder.length - placedItems.size)
  });
}

function compactStrictMultiSheetSolution(baseResult, allItems, kerf) {
  if (!baseResult || !Array.isArray(baseResult.sheets) || baseResult.sheets.length < 2) {
    return summarizeOptimizationResult(baseResult, baseResult && baseResult.originalSheetsCount);
  }

  let workingSummary = summarizeOptimizationResult(baseResult, baseResult && baseResult.originalSheetsCount);
  let workingSheets = workingSummary.sheets.slice();
  const idToItem = new Map((allItems || []).map(item => [item.id, item]));
  let improved = true;

  while (improved && workingSheets.length >= 2) {
    improved = false;

    const sourceCandidates = workingSheets
      .map((sheet, index) => getPlacedSheetStats(sheet, index))
      .sort(compareClosingSourceSheetStats);

    for (const sourceInfo of sourceCandidates) {
      const source = workingSheets[sourceInfo.index];
      const sourceRects = Array.isArray(source && source.rects) ? source.rects : [];
      if (sourceRects.length === 0 || sourceRects.length > 16) continue;

      const targetCandidates = workingSheets
        .map((sheet, index) => getPlacedSheetStats(sheet, index))
        .filter(info => info.index !== sourceInfo.index)
        .sort(compareClosingTargetSheetStats);

      for (const targetInfo of targetCandidates) {
        const targetIdx = targetInfo.index;
        const target = workingSheets[targetIdx];
        const targetRects = Array.isArray(target && target.rects) ? target.rects : [];
        if (targetRects.length + sourceRects.length > (sourceRects.length <= 2 ? 72 : 60)) continue;

        const combinedItems = targetRects.concat(sourceRects).map(rect => idToItem.get(rect.id)).filter(Boolean);
        if (combinedItems.length !== targetRects.length + sourceRects.length) continue;

        const mergedSheet = repackItemsOnPlacedSheet(combinedItems, target, kerf);
        if (!mergedSheet) continue;

        const candidateSheets = workingSheets.slice();
        candidateSheets[targetIdx] = mergedSheet;
        candidateSheets.splice(sourceInfo.index, 1);
        const candidatePlacedIds = new Set();
        for (const sheet of candidateSheets) {
          for (const rect of (sheet && Array.isArray(sheet.rects) ? sheet.rects : [])) candidatePlacedIds.add(rect.id);
        }
        const candidateSummary = summarizeOptimizationResult({
          ...baseResult,
          sheets: candidateSheets,
          skipped: Math.max(0, (allItems || []).length - candidatePlacedIds.size)
        }, baseResult.originalSheetsCount);
        if (preferStrictResultWithWorkshopGuard(workingSummary, candidateSummary) !== candidateSummary) continue;

        workingSheets = candidateSheets;
        workingSummary = candidateSummary;
        improved = true;
        break;
      }

      if (improved) break;
    }
  }

  return workingSummary;
}

function applyPlacedSheetSourceMeta(sheet, templateSheet) {
  if (!sheet || !templateSheet) return sheet;
  sheet.sourceSheetId = templateSheet.sourceSheetId;
  sheet.sourceSheetName = templateSheet.sourceSheetName;
  sheet.sourceSheetDims = templateSheet.sourceSheetDims || `${templateSheet.sheetW}×${templateSheet.sheetH}`;
  sheet.sourceSheetType = templateSheet.sourceSheetType;
  return sheet;
}

function getPlacedSheetItems(rects, idToItem) {
  return (rects || []).map(rect => idToItem.get(rect.id)).filter(Boolean);
}

function getPlacedSheetStats(sheet, index) {
  const rects = Array.isArray(sheet && sheet.rects) ? sheet.rects : [];
  const usedArea = rects.reduce((sum, rect) => sum + ((rect.w || 0) * (rect.h || 0)), 0);
  const area = (sheet && sheet.sheetW ? sheet.sheetW : 0) * (sheet && sheet.sheetH ? sheet.sheetH : 0);
  return {
    index,
    count: rects.length,
    usedArea,
    area,
    freeArea: Math.max(0, area - usedArea),
    fill: area > 0 ? (usedArea / area) : 0
  };
}

function compareClosingSourceSheetStats(a, b) {
  return a.fill - b.fill || a.count - b.count || a.freeArea - b.freeArea || a.area - b.area || b.index - a.index;
}

function compareClosingTargetSheetStats(a, b) {
  if (getOptimizationTarget() === 'remnants') {
    return b.freeArea - a.freeArea || a.fill - b.fill || b.area - a.area || a.index - b.index;
  }
  return b.fill - a.fill || a.freeArea - b.freeArea || b.count - a.count || a.index - b.index;
}

function getLocalRepackVariantLimit(itemCount) {
  const profileLimit = Math.max(1, Math.round(Number(activeOptimizationProfile && activeOptimizationProfile.maxItemVariants) || 1));
  const wasteBias = getOptimizationTarget() === 'waste' ? 1 : 0;
  const productionBias = getOptimizationTarget() === 'production' ? 1 : 0;
  if (itemCount <= 12) return Math.max(1, Math.min(6, profileLimit + 2 + wasteBias + productionBias));
  if (itemCount <= 28) return Math.max(1, Math.min(5, profileLimit + 1 + wasteBias + productionBias));
  if (itemCount <= 44) return Math.max(1, Math.min(4, profileLimit + wasteBias + productionBias));
  return Math.max(1, Math.min(3, profileLimit + wasteBias + productionBias));
}

function repackItemsOnPlacedSheet(itemsForSheet, templateSheet, kerf, options = {}) {
  if (!Array.isArray(itemsForSheet) || itemsForSheet.length === 0) return null;
  const localRepackCacheKey = buildLocalRepackCacheKey(itemsForSheet, templateSheet, kerf);
  const cachedLocalRepack = getSolverCacheEntry(solverLocalRepackResultCache, localRepackCacheKey);
  if (cachedLocalRepack !== undefined) return cachedLocalRepack;

  const itemVariants = buildItemOrderVariants(itemsForSheet).slice(0, getLocalRepackVariantLimit(itemsForSheet.length));
  let bestPacked = null;

  for (const itemVariant of itemVariants) {
    const result = optimizedMultiStrategy(itemVariant.items, templateSheet.sheetW, templateSheet.sheetH, kerf);
    const packedSheet = result && Array.isArray(result.sheets) ? result.sheets[0] : null;
    if (!packedSheet) continue;
    if ((result.skipped || 0) !== 0) continue;
    if (!Array.isArray(packedSheet.rects) || packedSheet.rects.length !== itemsForSheet.length) continue;

    applyPlacedSheetSourceMeta(packedSheet, templateSheet);
    const normalized = summarizeOptimizationResult({
      ...result,
      sheets: [packedSheet],
      skipped: 0,
      searchKey: `${itemVariant.name}|local-sheet`
    }, 1);
    normalized.searchKey = normalized.searchKey || `${itemVariant.name}|local-sheet`;
    bestPacked = preferStrictResultWithWorkshopGuard(bestPacked, normalized);
  }

  let finalPackedSheet = bestPacked && Array.isArray(bestPacked.sheets) ? bestPacked.sheets[0] : null;
  if (!finalPackedSheet && !panelSawStrict2Stage && itemsForSheet.length <= 12) {
    try {
      const exactSheet = exactGuillotineTailPack(itemsForSheet, templateSheet.sheetW, templateSheet.sheetH, kerf, {
        maxNodes: 20000,
        maxMs: 110
      });
      if (exactSheet) {
        applyPlacedSheetSourceMeta(exactSheet, templateSheet);
        finalPackedSheet = exactSheet;
      }
    } catch (err) {
      recordSolverDiagnostic('localRepack.exactGuillotineTail', err);
    }
  }
  return rememberSolverCacheEntry(solverLocalRepackResultCache, localRepackCacheKey, finalPackedSheet, SOLVER_RESULT_CACHE_LIMIT);
}

function buildLocalMoveGroups(sourceItems) {
  const byAreaDesc = sourceItems.slice().sort((a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h));
  const byAreaAsc = byAreaDesc.slice().reverse();
  const groups = [];
  const seen = new Set();

  const addGroup = (group) => {
    if (!Array.isArray(group) || group.length === 0) return;
    const signature = group.map(item => String(item.id)).sort().join('|');
    if (!signature || seen.has(signature)) return;
    seen.add(signature);
    groups.push(group);
  };

  byAreaDesc.slice(0, Math.min(4, byAreaDesc.length)).forEach(item => addGroup([item]));
  byAreaAsc.slice(0, Math.min(4, byAreaAsc.length)).forEach(item => addGroup([item]));

  for (let i = 0; i < Math.min(3, byAreaAsc.length); i++) {
    for (let j = i + 1; j < Math.min(4, byAreaAsc.length); j++) {
      addGroup([byAreaAsc[i], byAreaAsc[j]]);
    }
  }

  if (byAreaAsc.length >= 3) addGroup([byAreaAsc[0], byAreaAsc[1], byAreaAsc[2]]);
  return groups;
}

function buildLocalSheetTypeFromPlacedSheet(sheet, fallbackIndex) {
  return {
    id: sheet.sourceSheetId || `local-sheet-${fallbackIndex}`,
    name: sheet.sourceSheetName || `Płyta ${fallbackIndex + 1}`,
    w: sheet.sheetW,
    h: sheet.sheetH,
    type: sheet.sourceSheetType || sheet.type || 'sheet'
  };
}

function tryStrictRelocationPass(currentResult, allItems, kerf, options = {}) {
  if (!currentResult || !Array.isArray(currentResult.sheets) || currentResult.sheets.length < 2) return currentResult;

  const idToItem = new Map((allItems || []).map(item => [item.id, item]));
  const sheetStats = currentResult.sheets.map((sheet, index) => getPlacedSheetStats(sheet, index));
  const sourceCandidates = sheetStats
    .slice()
    .sort(compareClosingSourceSheetStats)
    .slice(0, currentResult.sheets.length > 6 ? 3 : 5);
  let bestCandidate = currentResult;
  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasTimeBudgetDeadline = Number.isFinite(timeBudgetDeadlineMs);

  for (const sourceInfo of sourceCandidates) {
    if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
    const sourceSheet = currentResult.sheets[sourceInfo.index];
    const sourceItems = getPlacedSheetItems(sourceSheet.rects, idToItem);
    if (sourceItems.length !== sourceInfo.count || sourceItems.length === 0) continue;

    const moveGroups = buildLocalMoveGroups(sourceItems);
    const targetCandidates = sheetStats
      .filter(info => info.index !== sourceInfo.index)
      .sort(compareClosingTargetSheetStats)
      .slice(0, sourceItems.length <= 2 ? currentResult.sheets.length : (currentResult.sheets.length > 6 ? 4 : 6));

    for (const targetInfo of targetCandidates) {
      const targetSheet = currentResult.sheets[targetInfo.index];
      const targetItems = getPlacedSheetItems(targetSheet.rects, idToItem);
      if (targetItems.length !== targetInfo.count) continue;

      for (const group of moveGroups) {
        if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
        if (targetItems.length + group.length > 64) continue;

        const movedIds = new Set(group.map(item => item.id));
        const remainingSourceItems = sourceItems.filter(item => !movedIds.has(item.id));
        const packedTarget = repackItemsOnPlacedSheet(targetItems.concat(group), targetSheet, kerf, options);
        if (!packedTarget) continue;

        let packedSource = null;
        if (remainingSourceItems.length > 0) {
          packedSource = repackItemsOnPlacedSheet(remainingSourceItems, sourceSheet, kerf, options);
          if (!packedSource) continue;
        }

        const candidateSheets = currentResult.sheets.slice();
        candidateSheets[targetInfo.index] = packedTarget;
        candidateSheets[sourceInfo.index] = packedSource;

        const candidate = summarizeOptimizationResult({
          ...currentResult,
          sheets: candidateSheets.filter(Boolean),
          skipped: currentResult.skipped || 0
        }, currentResult.originalSheetsCount);

        candidate.searchKey = `${currentResult.searchKey || 'phase2'}|relocate-${group.length}`;
        if (preferStrictResultWithWorkshopGuard(bestCandidate, candidate) === candidate) bestCandidate = candidate;
      }
    }
  }

  return bestCandidate;
}

function tryStrictPairRepackPass(currentResult, allItems, kerf, options = {}) {
  if (!currentResult || !Array.isArray(currentResult.sheets) || currentResult.sheets.length < 2) return currentResult;

  const idToItem = new Map((allItems || []).map(item => [item.id, item]));
  const sheetStats = currentResult.sheets.map((sheet, index) => getPlacedSheetStats(sheet, index));
  const sourceCandidates = sheetStats
    .slice()
    .sort(compareClosingSourceSheetStats)
    .slice(0, currentResult.sheets.length > 6 ? 3 : 4);
  let bestCandidate = currentResult;
  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasTimeBudgetDeadline = Number.isFinite(timeBudgetDeadlineMs);

  for (const sourceInfo of sourceCandidates) {
    if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
    const sourceSheet = currentResult.sheets[sourceInfo.index];
    const sourceItems = getPlacedSheetItems(sourceSheet.rects, idToItem);
    if (sourceItems.length !== sourceInfo.count || sourceItems.length === 0) continue;

    const targetCandidates = sheetStats
      .filter(info => info.index !== sourceInfo.index)
      .sort(compareClosingTargetSheetStats)
      .slice(0, sourceItems.length <= 2 ? currentResult.sheets.length : (currentResult.sheets.length > 6 ? 4 : 6));

    for (const targetInfo of targetCandidates) {
      const targetSheet = currentResult.sheets[targetInfo.index];
      const targetItems = getPlacedSheetItems(targetSheet.rects, idToItem);
      if (targetItems.length !== targetInfo.count) continue;

      const pairItems = targetItems.concat(sourceItems);
      if (pairItems.length > (currentResult.sheets.length > 6 ? 36 : 48)) continue;

      const itemVariants = buildItemOrderVariants(pairItems).slice(0, pairItems.length > 24 ? 2 : 3);
      const targetTemplate = buildLocalSheetTypeFromPlacedSheet(targetSheet, targetInfo.index);
      const sourceTemplate = buildLocalSheetTypeFromPlacedSheet(sourceSheet, sourceInfo.index);
      const sheetOrders = [
        { sheets: [targetTemplate, sourceTemplate] },
        { sheets: [sourceTemplate, targetTemplate] }
      ];

      let bestLocal = null;
      for (const itemVariant of itemVariants) {
        if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
        for (const orderVariant of sheetOrders) {
          if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
          const localCandidate = runGreedyMultiSheetPass(itemVariant.items, orderVariant.sheets, kerf);
          if ((localCandidate.skipped || 0) !== 0) continue;
          const normalizedLocal = summarizeOptimizationResult(localCandidate, 2);
          bestLocal = preferStrictResultWithWorkshopGuard(bestLocal, normalizedLocal);
        }
      }

      if (!bestLocal || !Array.isArray(bestLocal.sheets) || bestLocal.sheets.length === 0) continue;

      const candidateSheets = currentResult.sheets.filter((_, idx) => idx !== sourceInfo.index && idx !== targetInfo.index);
      candidateSheets.splice(Math.min(sourceInfo.index, targetInfo.index), 0, ...bestLocal.sheets);

      const candidate = summarizeOptimizationResult({
        ...currentResult,
        sheets: candidateSheets,
        skipped: currentResult.skipped || 0
      }, currentResult.originalSheetsCount);

      candidate.searchKey = `${currentResult.searchKey || 'phase2'}|pair-repack`;
      if (preferStrictResultWithWorkshopGuard(bestCandidate, candidate) === candidate) bestCandidate = candidate;
    }
  }

  return bestCandidate;
}

function buildStrictClusterCandidates(sheetStats) {
  const focus = sheetStats
    .slice()
    .sort(compareClosingSourceSheetStats)
    .slice(0, Math.min(5, sheetStats.length));
  const clusters = [];
  const seen = new Set();

  const addCluster = (infos) => {
    if (!Array.isArray(infos) || infos.length < 2) return;
    const indexes = infos.map(info => info.index).sort((a, b) => a - b);
    const signature = indexes.join('|');
    if (!signature || seen.has(signature)) return;
    seen.add(signature);
    clusters.push(indexes);
  };

  for (let i = 0; i < focus.length; i++) {
    for (let j = i + 1; j < focus.length; j++) {
      addCluster([focus[i], focus[j]]);
    }
  }

  if (focus.length >= 3) addCluster([focus[0], focus[1], focus[2]]);
  if (focus.length >= 4) addCluster([focus[0], focus[1], focus[3]]);
  return clusters.slice(0, sheetStats.length > 6 ? 4 : 6);
}

function buildStrictClusterSheetPoolVariants(clusterSheets, allSheetTypes, usedSheetIds) {
  const variants = [];
  const seen = new Set();
  const areaSort = (a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h) || Math.min(b.w, b.h) - Math.min(a.w, a.h);
  const clusterTemplates = clusterSheets.map((sheet, index) => buildLocalSheetTypeFromPlacedSheet(sheet, index));
  const clusterIds = new Set(clusterTemplates.map(sheet => sheet.id));
  const extraCandidates = (allSheetTypes || [])
    .filter(sheet => sheet && !usedSheetIds.has(sheet.id) && !clusterIds.has(sheet.id))
    .slice()
    .sort(areaSort);

  const addVariant = (pool) => {
    const clean = [];
    const localIds = new Set();
    for (const sheet of (pool || [])) {
      if (!sheet || !sheet.id || localIds.has(sheet.id)) continue;
      localIds.add(sheet.id);
      clean.push({ id: sheet.id, name: sheet.name, w: sheet.w, h: sheet.h, type: sheet.type });
    }
    if (clean.length === 0) return;
    const signature = clean.map(sheet => sheet.id).sort().join('|');
    if (!signature || seen.has(signature)) return;
    seen.add(signature);
    variants.push(clean);
  };

  const clusterByArea = clusterTemplates.slice().sort(areaSort);
  addVariant(clusterTemplates);
  addVariant(clusterByArea);

  if (clusterTemplates.length > 1) {
    addVariant(clusterByArea.slice(0, clusterTemplates.length - 1));
  }

  if (extraCandidates.length > 0) {
    const merged = clusterTemplates.concat(extraCandidates.slice(0, Math.min(3, extraCandidates.length))).sort(areaSort);
    addVariant(merged.slice(0, clusterTemplates.length));
    if (clusterTemplates.length > 1) addVariant(merged.slice(0, clusterTemplates.length - 1));

    const withBestExtra = clusterByArea.slice(0, Math.max(0, clusterTemplates.length - 1)).concat(extraCandidates[0]).sort(areaSort);
    addVariant(withBestExtra.slice(0, clusterTemplates.length));
    if (clusterTemplates.length > 1) addVariant(withBestExtra.slice(0, clusterTemplates.length - 1));
  }

  return variants;
}

function tryStrictClusterRepackPass(currentResult, allItems, allSheetTypes, kerf, options = {}) {
  if (!currentResult || !Array.isArray(currentResult.sheets) || currentResult.sheets.length < 2) return currentResult;

  const idToItem = new Map((allItems || []).map(item => [item.id, item]));
  const usedSheetIds = new Set(currentResult.sheets.map(sheet => sheet && sheet.sourceSheetId).filter(Boolean));
  const sheetStats = currentResult.sheets.map((sheet, index) => getPlacedSheetStats(sheet, index));
  const clusterCandidates = buildStrictClusterCandidates(sheetStats);
  let bestCandidate = currentResult;
  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasTimeBudgetDeadline = Number.isFinite(timeBudgetDeadlineMs);

  for (const clusterIndexes of clusterCandidates) {
    if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
    const clusterSheets = clusterIndexes.map(index => currentResult.sheets[index]).filter(Boolean);
    if (clusterSheets.length < 2) continue;

    const clusterItems = [];
    let validCluster = true;
    for (const sheet of clusterSheets) {
      const localItems = getPlacedSheetItems(sheet.rects, idToItem);
      const rectCount = Array.isArray(sheet && sheet.rects) ? sheet.rects.length : 0;
      if (localItems.length !== rectCount) {
        validCluster = false;
        break;
      }
      clusterItems.push(...localItems);
    }
    if (!validCluster || clusterItems.length === 0) continue;
    if (clusterItems.length > (clusterSheets.length >= 3 ? 72 : 56)) continue;

    const poolVariants = buildStrictClusterSheetPoolVariants(clusterSheets, allSheetTypes, usedSheetIds);
    const itemVariants = buildItemOrderVariants(clusterItems).slice(0, clusterItems.length > 30 ? 2 : 3);
    let bestLocal = null;

    for (const itemVariant of itemVariants) {
      if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
      for (const poolVariant of poolVariants) {
        if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
        const localSheetVariants = buildSheetOrderVariants(poolVariant).slice(0, poolVariant.length > 2 ? 3 : 4);
        for (const sheetVariant of localSheetVariants) {
          if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) return bestCandidate;
          const localCandidate = runGreedyMultiSheetPass(itemVariant.items, sheetVariant.sheets, kerf);
          if ((localCandidate.skipped || 0) !== 0) continue;
          const normalizedLocal = summarizeOptimizationResult(localCandidate, poolVariant.length);
          bestLocal = preferStrictResultWithWorkshopGuard(bestLocal, normalizedLocal);
        }
      }
    }

    if (!bestLocal || !Array.isArray(bestLocal.sheets) || bestLocal.sheets.length === 0) continue;

    const clusterIndexSet = new Set(clusterIndexes);
    const candidateSheets = currentResult.sheets.filter((_, idx) => !clusterIndexSet.has(idx));
    const insertAt = Math.min(...clusterIndexes);
    candidateSheets.splice(insertAt, 0, ...bestLocal.sheets);

    const candidate = summarizeOptimizationResult({
      ...currentResult,
      sheets: candidateSheets,
      skipped: currentResult.skipped || 0
    }, currentResult.originalSheetsCount);

    candidate.searchKey = `${currentResult.searchKey || 'phase3'}|cluster-${clusterIndexes.length}`;
    if (preferStrictResultWithWorkshopGuard(bestCandidate, candidate) === candidate) bestCandidate = candidate;
  }

  return bestCandidate;
}

function localImproveStrictMultiSheetSolution(baseResult, allItems, allSheetTypes, kerf, options = {}) {
  const localImproveStartedAt = getSolverNowMs();
  const finishLocalImprove = (result) => {
    recordOptimizationTiming('localImproveStrictMultiSheetSolution', getSolverNowMs() - localImproveStartedAt);
    return result;
  };

  let current = summarizeOptimizationResult(baseResult, baseResult && baseResult.originalSheetsCount);
  if (!current || !Array.isArray(current.sheets) || current.sheets.length < 2) return finishLocalImprove(current);

  const enableRelocationPair = options.enableLocalSearch !== false;
  const enableClusterRepack = options.enableClusterRepack !== false;
  if (!enableRelocationPair && !enableClusterRepack) return finishLocalImprove(current);

  const fallbackRounds = enableRelocationPair
    ? (current.sheets.length > 6 ? 2 : 4)
    : (current.sheets.length > 6 ? 1 : 2);
  const configuredRounds = enableRelocationPair ? options.localSearchRounds : options.clusterOnlyRounds;
  const maxRounds = Math.max(1, Math.round(Number(configuredRounds) || fallbackRounds));
  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasTimeBudgetDeadline = Number.isFinite(timeBudgetDeadlineMs);
  for (let round = 0; round < maxRounds; round++) {
    if (hasTimeBudgetDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs)) break;
    if (enableRelocationPair) {
      const relocated = tryStrictRelocationPass(current, allItems, kerf, options);
      if (relocated !== current) {
        current = compactStrictMultiSheetSolution(relocated, allItems, kerf);
        continue;
      }

      const pairRepacked = tryStrictPairRepackPass(current, allItems, kerf, options);
      if (pairRepacked !== current) {
        current = compactStrictMultiSheetSolution(pairRepacked, allItems, kerf);
        continue;
      }
    }

    if (enableClusterRepack) {
      const clusterRepacked = tryStrictClusterRepackPass(current, allItems, allSheetTypes, kerf, options);
      if (clusterRepacked !== current) {
        current = compactStrictMultiSheetSolution(clusterRepacked, allItems, kerf);
        continue;
      }
    }

    break;
  }

  return finishLocalImprove(summarizeOptimizationResult(current, current.originalSheetsCount));
}

// Matematyczne dolne oszacowanie L0 z dokładnym uwzględnieniem rzazu (kerf) i trimu.
// Twierdzenie: rozszerzając każdą formatkę o +k w prawo i w dół otrzymujemy rozłączne prostokąty
// mieszczące się w arkuszu (W_eff + k) × (H_eff + k), więc L0 nigdy nie zawyża wymaganej liczby płyt.
function computeCuttingLowerBounds(itemsToPlace, sheetTypes, kerf, trimMm = 0) {
  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round(Math.max(0, Number(mm) || 0) * F);
  const kerfU = toU(kerf);
  const trimU = toU(trimMm);

  const validItems = Array.isArray(itemsToPlace) ? itemsToPlace.filter(Boolean) : [];
  const validSheets = Array.isArray(sheetTypes) ? sheetTypes.filter(s => s && (Number(s.w) || 0) > 0 && (Number(s.h) || 0) > 0) : [];
  if (validItems.length === 0 || validSheets.length === 0) {
    return {
      areaLowerBoundL0: 0,
      lowerBoundSheets: 0,
      totalItemAreaMm2: 0,
      totalItemPaddedAreaMm2: 0,
      largestSheetPaddedAreaMm2: 0,
      allUniformSheets: false,
      allItemsFitSingleSheetByArea: validItems.length === 0
    };
  }

  let totalItemAreaU2 = 0;
  let totalItemPaddedAreaU2 = 0;
  let maxItemPaddedAreaU2 = 0;
  for (const item of validItems) {
    const wU = toU(item.w);
    const hU = toU(item.h);
    const areaU2 = wU * hU;
    const paddedU2 = (wU + kerfU) * (hU + kerfU);
    totalItemAreaU2 += areaU2;
    totalItemPaddedAreaU2 += paddedU2;
    if (paddedU2 > maxItemPaddedAreaU2) maxItemPaddedAreaU2 = paddedU2;
  }

  const sheetPaddedAreasU2 = validSheets
    .map(s => {
      const usableWU = Math.max(0, toU(s.w) - 2 * trimU);
      const usableHU = Math.max(0, toU(s.h) - 2 * trimU);
      if (usableWU <= 0 || usableHU <= 0) return 0;
      return (usableWU + kerfU) * (usableHU + kerfU);
    })
    .sort((a, b) => b - a);

  const largestSheetPaddedU2 = sheetPaddedAreasU2[0] || 0;
  const firstSheet = validSheets[0];
  const allUniformSheets = validSheets.every(s =>
    Math.abs((Number(s.w) || 0) - (Number(firstSheet.w) || 0)) <= 0.01 &&
    Math.abs((Number(s.h) || 0) - (Number(firstSheet.h) || 0)) <= 0.01
  );

  let areaLowerBoundL0 = 0;
  if (largestSheetPaddedU2 > 0) {
    if (allUniformSheets) {
      areaLowerBoundL0 = Math.ceil(totalItemPaddedAreaU2 / largestSheetPaddedU2);
    } else {
      let coveredU2 = 0;
      for (let i = 0; i < sheetPaddedAreasU2.length; i++) {
        if (sheetPaddedAreasU2[i] <= 0) break;
        coveredU2 += sheetPaddedAreasU2[i];
        areaLowerBoundL0 = i + 1;
        if (coveredU2 >= totalItemPaddedAreaU2) break;
      }
      if (coveredU2 < totalItemPaddedAreaU2) {
        areaLowerBoundL0 = sheetPaddedAreasU2.length + Math.ceil((totalItemPaddedAreaU2 - coveredU2) / largestSheetPaddedU2);
      }
    }
  }

  const invF2 = 1 / (F * F);
  return {
    areaLowerBoundL0,
    lowerBoundSheets: areaLowerBoundL0,
    totalItemAreaMm2: Math.round(totalItemAreaU2 * invF2),
    totalItemPaddedAreaMm2: Math.round(totalItemPaddedAreaU2 * invF2),
    largestSheetPaddedAreaMm2: Math.round(largestSheetPaddedU2 * invF2),
    allUniformSheets,
    allItemsFitSingleSheetByArea: largestSheetPaddedU2 > 0 && maxItemPaddedAreaU2 <= largestSheetPaddedU2
  };
}

// Dokładny 1D Bounded Knapsack / Subset-Sum DP dla pojedynczego pasa (z podziałem binarnym krotności).
// Działa w jednostkach stałoprzecinkowych (0.01 mm) z automatycznym doborem kroku dla dużych płyt,
// a następnie weryfikuje dokładną sumę bez zaokrągleń, więc wynik jest zawsze fizycznie wykonalny.
function solveExact1DStripKnapsack(candidates, capacityMm, kerfMm, options = {}) {
  const F = DIM_ROUND_FACTOR;
  const toU = (mm) => Math.round(Math.max(0, Number(mm) || 0) * F);
  const kerfU = toU(kerfMm);
  const capRawU = toU(capacityMm);
  const capPaddedU = capRawU + kerfU;

  const usable = (Array.isArray(candidates) ? candidates : [])
    .map((c, idx) => {
      const sizeU = toU(c && c.sizeMm);
      const count = Math.max(0, Math.floor(Number(c && c.count != null ? c.count : 1) || 0));
      const value = Number(c && c.value != null ? c.value : (c ? c.sizeMm : 0));
      return {
        idx,
        ref: c,
        sizeU,
        paddedU: sizeU + kerfU,
        count,
        value: Number.isFinite(value) && value >= 0 ? value : 0
      };
    })
    .filter(c => c.sizeU > 0 && c.count > 0 && c.sizeU <= capRawU + 1);

  if (capRawU <= 0 || usable.length === 0) {
    return { selected: [], usedMm: 0, leftoverMm: Math.max(0, Number(capacityMm) || 0), totalValue: 0, exact: true };
  }

  const maxCells = Math.max(500, Math.min(8000, Math.round(Number(options.maxCells) || 4000)));
  // Wybierz najdokładniejszy krok dzielący dokładnie wszystkie wymiary i pojemność
  const allIntegers = capPaddedU % F === 0 && usable.every(u => u.paddedU % F === 0);
  let stepU = 1;
  if (allIntegers && Math.ceil(capPaddedU / F) <= maxCells) {
    stepU = F; // 1 mm -> 100% dokładne DP
  } else if (Math.ceil(capPaddedU / 10) <= maxCells && capPaddedU % 10 === 0 && usable.every(u => u.paddedU % 10 === 0)) {
    stepU = 10; // 0.1 mm -> 100% dokładne DP
  } else if (capPaddedU > maxCells) {
    stepU = Math.max(1, Math.ceil(capPaddedU / maxCells));
  }
  const isExactScale = usable.every(u => u.paddedU % stepU === 0) && (capPaddedU % stepU === 0);

  const capS = Math.floor(capPaddedU / stepU);
  if (capS <= 0) {
    return { selected: [], usedMm: 0, leftoverMm: Math.max(0, Number(capacityMm) || 0), totalValue: 0, exact: true };
  }

  // Binarny podział krotności (O(log q) paczek na grupę)
  const bundles = [];
  for (const item of usable) {
    const wS = isExactScale ? (item.paddedU / stepU) : Math.max(1, Math.ceil(item.paddedU / stepU));
    if (wS > capS) continue;
    let rem = item.count;
    let take = 1;
    while (rem > 0) {
      const k = Math.min(take, rem);
      const bundleWeight = k * wS;
      if (bundleWeight > capS) break;
      bundles.push({
        item,
        count: k,
        weight: bundleWeight,
        value: k * item.value
      });
      rem -= k;
      take *= 2;
    }
  }

  if (bundles.length === 0) {
    return { selected: [], usedMm: 0, leftoverMm: Math.max(0, Number(capacityMm) || 0), totalValue: 0, exact: isExactScale };
  }

  const dp = new Float64Array(capS + 1);
  // Tablica historii tylko dla indeksów paczek, które poprawiły stan (ślad pamięciowy minimalny)
  const prevCap = new Int32Array(bundles.length * (capS + 1));
  prevCap.fill(-1);

  const rowStride = capS + 1;
  for (let b = 0; b < bundles.length; b++) {
    const bw = bundles[b].weight;
    const bv = bundles[b].value;
    const rowOffset = b * rowStride;
    for (let c = capS; c >= bw; c--) {
      const candVal = dp[c - bw] + bv;
      if (candVal > dp[c] + 1e-9) {
        dp[c] = candVal;
        prevCap[rowOffset + c] = c - bw;
      }
    }
  }

  let bestC = 0;
  for (let c = 1; c <= capS; c++) {
    if (dp[c] > dp[bestC] + 1e-9) bestC = c;
  }

  const countsByIdx = new Map();
  let curC = bestC;
  for (let b = bundles.length - 1; b >= 0 && curC > 0; b--) {
    const prev = prevCap[b * rowStride + curC];
    if (prev >= 0) {
      const bundle = bundles[b];
      countsByIdx.set(bundle.item.idx, (countsByIdx.get(bundle.item.idx) || 0) + bundle.count);
      curC = prev;
    }
  }

  // Weryfikacja dokładnej sumy bez zaokrągleń
  const selected = [];
  let sumPaddedU = 0;
  let totalValue = 0;
  for (const [idx, count] of countsByIdx.entries()) {
    const entry = usable.find(u => u.idx === idx);
    if (!entry || count <= 0) continue;
    let take = count;
    while (take > 0 && sumPaddedU + entry.paddedU > capPaddedU + 1) take--;
    if (take > 0) {
      sumPaddedU += take * entry.paddedU;
      totalValue += take * entry.value;
      selected.push({ ref: entry.ref, count: take });
    }
  }

  const usedU = Math.max(0, sumPaddedU - kerfU);
  const usedMm = usedU / F;
  return {
    selected,
    usedMm,
    leftoverMm: Math.max(0, (capRawU - usedU) / F),
    totalValue,
    exact: isExactScale
  };
}

// Addytywny przebieg wieloarkuszowy (Gilmore-Gomory / exact 1D strip knapsack DP)
// dla jednolitych arkuszy i zleceń z powtarzającymi się formatkami.
// Nigdy nie pogarsza wyniku — konkuruje z głównym solverem przez compareStrict2StageResults.
function runExactPatternMultiSheetPass(itemsToPlace, sheetTypes, kerf, trimMm, deadlineMs) {
  if (!Array.isArray(itemsToPlace) || itemsToPlace.length < 12) return null;
  if (!Array.isArray(sheetTypes) || sheetTypes.length < 2) return null;
  if (typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) return null;

  const firstSheet = sheetTypes[0];
  if (!firstSheet || !(firstSheet.w > 0) || !(firstSheet.h > 0)) return null;
  const allUniform = sheetTypes.every(s =>
    s &&
    Math.abs((Number(s.w) || 0) - (Number(firstSheet.w) || 0)) <= 0.01 &&
    Math.abs((Number(s.h) || 0) - (Number(firstSheet.h) || 0)) <= 0.01
  );
  if (!allUniform) return null;

  const sw = roundDim(firstSheet.w);
  const sh = roundDim(firstSheet.h);
  const trim = roundDim(Math.max(0, Number(trimMm) || 0));
  const usableW = roundDim(sw - 2 * trim);
  const usableH = roundDim(sh - 2 * trim);
  const k = roundDim(Math.max(0, Number(kerf) || 0));
  if (usableW <= 0 || usableH <= 0) return null;

  const lbs = computeCuttingLowerBounds(itemsToPlace, sheetTypes, k, trim);
  if (lbs.areaLowerBoundL0 < 2) return null;

  const canRotateItem = (item) => {
    if (!sheetGrainEnabled) return true;
    return !item.grain || item.grain === 'any' || item.grain === 'none';
  };

  const getPlacedDims = (item, rotate) => {
    const base = getItemPlacementDims(item, sheetGrainDirection);
    if (rotate && canRotateItem(item)) return { w: base.h, h: base.w, rotated: !base.rotated };
    return base;
  };

  // Zgrupuj identyczne formatki
  const makeGroupKey = (item) => {
    const rot = canRotateItem(item);
    const d1 = rot ? Math.min(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).w);
    const d2 = rot ? Math.max(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).h);
    return `${d1}x${d2}|${rot ? 'rot' : 'fix'}`;
  };

  const groupMap = new Map();
  for (const item of itemsToPlace) {
    const key = makeGroupKey(item);
    if (!groupMap.has(key)) groupMap.set(key, { key, items: [] });
    groupMap.get(key).items.push(item);
  }
  if (groupMap.size > 24) return null;

  // Zbuduj układ jednego arkusza pasami przez dokładny 1D Knapsack DP
  const buildSingleSheetPattern = (remainingGroups, firstStage, valueMode) => {
    const isH = firstStage === 'horizontal';
    const stripCapMm = isH ? usableW : usableH;
    const stackCapMm = isH ? usableH : usableW;
    const workCounts = new Map();
    for (const [key, g] of remainingGroups.entries()) {
      if (g.items.length > 0) workCounts.set(key, g.items.slice());
    }
    const totalRemQty = Array.from(workCounts.values()).reduce((s, arr) => s + arr.length, 0);
    if (totalRemQty === 0) return null;

    const stripDefs = [];
    const maxStripsPerSheet = 40;
    for (let si = 0; si < maxStripsPerSheet; si++) {
      // Wybierz kandydata wyznaczającego szerokość/wysokość pasa
      const anchorHeights = new Set();
      for (const arr of workCounts.values()) {
        if (!arr || arr.length === 0) continue;
        const sample = arr[0];
        const d0 = getPlacedDims(sample, false);
        const h0 = isH ? d0.h : d0.w;
        if (h0 <= stackCapMm + DIM_EPS) anchorHeights.add(roundDim(h0));
        if (canRotateItem(sample)) {
          const d1 = getPlacedDims(sample, true);
          const h1 = isH ? d1.h : d1.w;
          if (h1 <= stackCapMm + DIM_EPS) anchorHeights.add(roundDim(h1));
        }
      }
      if (anchorHeights.size === 0) break;

      let bestStrip = null;
      let bestStripScore = -Infinity;
      const sortedHeights = Array.from(anchorHeights).sort((a, b) => b - a).slice(0, 16);
      for (const bandH of sortedHeights) {
        const dpCands = [];
        for (const [key, arr] of workCounts.entries()) {
          if (!arr || arr.length === 0) continue;
          const sample = arr[0];
          const opts = [];
          const d0 = getPlacedDims(sample, false);
          opts.push({ sizeAlong: isH ? d0.w : d0.h, sizeAcross: isH ? d0.h : d0.w, rotated: d0.rotated, w: d0.w, h: d0.h });
          if (canRotateItem(sample)) {
            const d1 = getPlacedDims(sample, true);
            if (Math.abs(d1.w - d0.w) > DIM_EPS || Math.abs(d1.h - d0.h) > DIM_EPS) {
              opts.push({ sizeAlong: isH ? d1.w : d1.h, sizeAcross: isH ? d1.h : d1.w, rotated: d1.rotated, w: d1.w, h: d1.h });
            }
          }
          // Wybierz orientację najlepiej pasującą do bandH (największe wypełnienie pasa)
          let chosen = null;
          for (const o of opts) {
            if (o.sizeAcross <= bandH + DIM_EPS && o.sizeAlong <= stripCapMm + DIM_EPS) {
              if (!chosen || o.sizeAcross > chosen.sizeAcross + DIM_EPS || (Math.abs(o.sizeAcross - chosen.sizeAcross) <= DIM_EPS && o.sizeAlong < chosen.sizeAlong)) {
                chosen = o;
              }
            }
          }
          if (!chosen) continue;
          const area = chosen.w * chosen.h;
          const scarcity = valueMode === 'scarcity' ? (1 + 0.65 * (arr.length / Math.max(1, totalRemQty))) : 1;
          dpCands.push({
            key,
            chosen,
            sizeMm: chosen.sizeAlong,
            count: arr.length,
            value: area * scarcity
          });
        }
        if (dpCands.length === 0) continue;
        const solved = solveExact1DStripKnapsack(dpCands, stripCapMm, k, { maxCells: 3000 });
        if (!solved || solved.selected.length === 0) continue;
        const bandArea = Math.max(1, bandH * stripCapMm);
        let filledArea = 0;
        let maxActualAcross = 0;
        for (const s of solved.selected) {
          filledArea += s.count * s.ref.chosen.w * s.ref.chosen.h;
          if (s.ref.chosen.sizeAcross > maxActualAcross) maxActualAcross = s.ref.chosen.sizeAcross;
        }
        const effectiveBandH = roundDim(maxActualAcross);
        const effBandArea = Math.max(1, effectiveBandH * stripCapMm);
        const score = (solved.totalValue / effBandArea) * 100 + (filledArea / bandArea) * 20;
        if (score > bestStripScore) {
          bestStripScore = score;
          bestStrip = {
            bandSizeMm: effectiveBandH,
            filledArea,
            selected: solved.selected
          };
        }
      }
      if (!bestStrip) break;

      const takenItems = [];
      for (const s of bestStrip.selected) {
        const arr = workCounts.get(s.ref.key);
        if (!arr) continue;
        for (let t = 0; t < s.count && arr.length > 0; t++) {
          takenItems.push({ item: arr.shift(), chosen: s.ref.chosen });
        }
      }
      if (takenItems.length === 0) break;
      stripDefs.push({
        bandSizeMm: bestStrip.bandSizeMm,
        filledArea: bestStrip.filledArea,
        takenItems
      });
    }

    if (stripDefs.length === 0) return null;
    // Złóż pasy w arkusz dokładnym 1D Knapsack DP
    const stripKnap = solveExact1DStripKnapsack(
      stripDefs.map((st, idx) => ({ idx, sizeMm: st.bandSizeMm, count: 1, value: st.filledArea })),
      stackCapMm,
      k,
      { maxCells: 2500 }
    );
    if (!stripKnap || stripKnap.selected.length === 0) return null;

    const chosenStrips = stripKnap.selected.map(s => stripDefs[s.ref.idx]).filter(Boolean);
    chosenStrips.sort((a, b) => b.bandSizeMm - a.bandSizeMm);

    const rects = [];
    const strips = [];
    const usedIds = new Set();
    let cursorAcross = trim;
    for (const st of chosenStrips) {
      let cursorAlong = trim;
      const stripRects = [];
      const subStrips = [];
      for (const { item, chosen } of st.takenItems) {
        const x = roundDim(isH ? cursorAlong : cursorAcross);
        const y = roundDim(isH ? cursorAcross : cursorAlong);
        const placedRect = {
          ...item,
          x,
          y,
          w: roundDim(chosen.w),
          h: roundDim(chosen.h),
          origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
          origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
          rotated: !!chosen.rotated
        };
        rects.push(placedRect);
        stripRects.push(placedRect);
        subStrips.push({
          start: roundDim(cursorAlong - trim),
          size: roundDim(chosen.sizeAlong),
          rects: [placedRect]
        });
        usedIds.add(item.id);
        cursorAlong = roundDim(cursorAlong + chosen.sizeAlong + k);
      }
      strips.push({
        start: roundDim(cursorAcross - trim),
        size: roundDim(st.bandSizeMm),
        rects: stripRects,
        subStrips
      });
      cursorAcross = roundDim(cursorAcross + st.bandSizeMm + k);
    }
    return rects.length > 0 ? { rects, usedIds, firstStage, strict2Stage: { firstStage, strips } } : null;
  };

  let bestMulti = null;
  const configs = [
    { firstStage: 'horizontal', valueMode: 'area' },
    { firstStage: 'vertical', valueMode: 'area' },
    { firstStage: 'horizontal', valueMode: 'scarcity' },
    { firstStage: 'vertical', valueMode: 'scarcity' }
  ];

  for (const cfg of configs) {
    if (typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) break;
    const remGroups = new Map();
    for (const [key, g] of groupMap.entries()) {
      remGroups.set(key, { key, items: g.items.slice() });
    }
    const sheets = [];
    let validRun = true;
    for (let sheetIdx = 0; sheetIdx < sheetTypes.length; sheetIdx++) {
      const remCount = Array.from(remGroups.values()).reduce((s, g) => s + g.items.length, 0);
      if (remCount === 0) break;
      const pattern = buildSingleSheetPattern(remGroups, cfg.firstStage, cfg.valueMode);
      if (!pattern || !pattern.rects.length) break;

      const sheet = createSheet(sw, sh);
      sheet.rects = pattern.rects;
      sheet.strict2Stage = pattern.strict2Stage;
      sheet.strategy = 'exact-1d-pattern-dp';
      sheet.solverFamily = 'strict2stage';
      sheet.kerfMm = k;
      sheet.trimMm = trim;
      const src = sheetTypes[sheetIdx] || firstSheet;
      if (src) {
        if (src.id != null) sheet.sourceSheetId = src.id;
        if (src.name) sheet.sourceSheetName = src.name;
        if (src.type) sheet.sourceSheetType = src.type;
      }
      const strictWastes = computeStrict2StageWastes(
        sheet.strict2Stage,
        trim,
        trim,
        usableW,
        usableH,
        sw,
        sh,
        k,
        trim
      );
      for (const w of strictWastes) {
        if (w && typeof w.w === 'number' && typeof w.h === 'number') {
          w.type = isUsableWasteDims(w.w, w.h) ? 'usable' : 'scrap';
        }
      }
      sheet.wastes = sortStrict2StageWastesByCutOrder(
        strictWastes.filter(w => w.w > 5 && w.h > 5),
        sheet.strict2Stage,
        trim,
        trim,
        usableW,
        usableH
      );
      const F = DIM_ROUND_FACTOR;
      const toU = (mm) => Math.round((mm || 0) * F);
      const fromU = (u) => (u || 0) / F;
      const strictSteps = buildStrict2StageCutPlanSteps(pattern.strict2Stage.strips, cfg.firstStage, {
        toU,
        fromU,
        originXU: toU(trim),
        originYU: toU(trim),
        usableSwU: toU(usableW),
        usableShU: toU(usableH),
        sw,
        sh,
        swU: toU(sw),
        EPSU: 1,
        kerfU: toU(k),
        trim
      });
      sheet.cutPlan = { mode: 'strict-2stage', firstStage: cfg.firstStage, steps: strictSteps };
      sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
      storeCutPlanInCache(sheet, sheet.cutPlan);
      if (validateSheetPhysicalFeasibility(sheet, k, { requireGuillotinePlan: true }).length > 0) {
        validRun = false;
        break;
      }
      sheets.push(sheet);
      for (const g of remGroups.values()) {
        g.items = g.items.filter(it => !pattern.usedIds.has(it.id));
      }
    }
    if (!validRun || sheets.length === 0) continue;
    const skipped = Array.from(remGroups.values()).reduce((s, g) => s + g.items.length, 0);
    const normalized = summarizeOptimizationResult({
      sheets,
      skipped,
      searchKey: `exact-1d-pattern-dp|${cfg.firstStage}|${cfg.valueMode}`
    }, sheetTypes.length);
    normalized.searchKey = `exact-1d-pattern-dp|${cfg.firstStage}|${cfg.valueMode}`;
    bestMulti = compareStrict2StageResults(bestMulti, normalized);
  }

  return bestMulti;
}

// Normalizacja stolarska orientacji arkusza: jeśli pierwsze cięcie użytkowe (po S0) ma cutSide='far'
// (np. 'Odpad 28 mm' na samym dole albo wąski pas na prawej krawędzi), odbijamy cały arkusz tak,
// aby to pierwsze cięcie wypadało od GÓRY (y=0) / od LEWEJ (x=0). Dzięki temu podgląd, lista cięć,
// SVG, PDF, PNG i okleina pozostają w 100% spójne z realną pracą stolarza na pile.
function normalizeSheetOrientationForBaseEdge(sheet, kerf = 0) {
  if (!sheet || !sheet.cutPlan || !Array.isArray(sheet.cutPlan.steps) || sheet.cutPlan.steps.length === 0) return false;
  if (typeof shouldPreserveManualCutPlan === 'function' && shouldPreserveManualCutPlan(sheet)) return false;

  const firstStep = sheet.cutPlan.steps.find(s => s && !s.isTrim && (Number(s.stage) || 0) >= 1);
  if (!firstStep || firstStep.cutSide !== 'far') return false;

  const flipY = firstStep.direction === 'horizontal';
  const flipX = firstStep.direction === 'vertical';
  if (!flipY && !flipX) return false;

  const sw = roundDim(Number(sheet.sheetW) || 0);
  const sh = roundDim(Number(sheet.sheetH) || 0);
  const kerfFallback = Math.max(0, Number(sheet.kerfMm != null ? sheet.kerfMm : kerf) || 0);
  const trimMm = roundDim(Math.max(0, Number(sheet.trimMm != null ? sheet.trimMm : (typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0)) || 0));
  const rawTrimPerEdge = (sheet && sheet.trimPerEdge && typeof sheet.trimPerEdge === 'object')
    ? sheet.trimPerEdge
    : (typeof sheetTrimPerEdge !== 'undefined' && sheetTrimPerEdge && typeof sheetTrimPerEdge === 'object' ? sheetTrimPerEdge : null);
  const trimObj = (typeof normalizeTrimPerEdge === 'function')
    ? normalizeTrimPerEdge(rawTrimPerEdge, trimMm)
    : { l: trimMm, r: trimMm, t: trimMm, b: trimMm };
  const tL = Math.max(0, Number(trimObj.l) || 0);
  const tR = Math.max(0, Number(trimObj.r) || 0);
  const tT = Math.max(0, Number(trimObj.t) || 0);
  const tB = Math.max(0, Number(trimObj.b) || 0);
  const innerX0 = tL;
  const innerX1 = Math.max(tL, sw - tR);
  const innerY0 = tT;
  const innerY1 = Math.max(tT, sh - tB);
  const usableW = Math.max(0, innerX1 - innerX0);
  const usableH = Math.max(0, innerY1 - innerY0);
  // Suma osi odbicia: dla równego obrzynu (L=R, T=B) równa dokładnie sw / sh;
  // dla asymetrycznego (L≠R lub T≠B) odbija wewnątrz [tL, sw-tR] × [tT, sh-tB],
  // nie przesuwając formatek na zakazany margines kroków isTrim.
  const reflectSumX = innerX0 + innerX1;
  const reflectSumY = innerY0 + innerY1;

  const flipEdges = (edges) => {
    if (!edges || typeof edges !== 'object') return edges;
    if (flipY) return { ...edges, t: edges.b, b: edges.t };
    return { ...edges, l: edges.r, r: edges.l };
  };

  const flipRect = (r) => {
    if (!r || typeof r !== 'object') return r;
    const next = { ...r };
    if (flipY) {
      next.y = roundDim(Math.max(innerY0, Math.min(innerY1 - (Number(r.h) || 0), reflectSumY - ((Number(r.y) || 0) + (Number(r.h) || 0)))));
    } else {
      next.x = roundDim(Math.max(innerX0, Math.min(innerX1 - (Number(r.w) || 0), reflectSumX - ((Number(r.x) || 0) + (Number(r.w) || 0)))));
    }
    if (r.edges) next.edges = flipEdges(r.edges);
    return next;
  };

  const rectsById = new Map();
  if (Array.isArray(sheet.rects)) {
    sheet.rects = sheet.rects.map(r => {
      const updated = flipRect(r);
      if (updated && updated.id != null) rectsById.set(String(updated.id), updated);
      return updated;
    });
  }

  const flipPlainRect = (rect) => {
    if (!rect || typeof rect !== 'object') return rect;
    const next = { ...rect };
    if (flipY) {
      next.y = roundDim(Math.max(0, Math.min(sh - (Number(rect.h) || 0), reflectSumY - ((Number(rect.y) || 0) + (Number(rect.h) || 0)))));
    } else {
      next.x = roundDim(Math.max(0, Math.min(sw - (Number(rect.w) || 0), reflectSumX - ((Number(rect.x) || 0) + (Number(rect.w) || 0)))));
    }
    return next;
  };

  if (Array.isArray(sheet.wastes)) {
    sheet.wastes = sheet.wastes.map(flipPlainRect);
    if (flipY && typeof isUsableWasteDims === 'function') {
      const usableWidthThreshold = sw > 1500 ? 600 : sw * 0.3;
      const hasExplicitUsableThreshold = (typeof autoWorkshopThresholds !== 'undefined' && autoWorkshopThresholds)
        || (Math.max(0, parseFloat(typeof usableWasteMinW !== 'undefined' ? usableWasteMinW : 0) || 0) > 0)
        || (Math.max(0, parseFloat(typeof usableWasteMinH !== 'undefined' ? usableWasteMinH : 0) || 0) > 0);
      sheet.wastes = sheet.wastes.map(w => {
        if (!w || typeof w !== 'object') return w;
        const isBottomWaste = (w.y + w.h) >= innerY1 - 1;
        const usable = hasExplicitUsableThreshold
          ? isUsableWasteDims(w.w, w.h)
          : ((!isBottomWaste && w.w >= usableWidthThreshold && w.h >= 20) || (Math.min(w.w, w.h) >= 150 && w.w * w.h >= 60000));
        return { ...w, type: usable ? 'usable' : 'scrap' };
      });
    }
  }

  if (Array.isArray(sheet.freeRects)) {
    sheet.freeRects = sheet.freeRects.map(flipPlainRect);
  }

  // Zaktualizuj metadane strict2Stage, aby walidacja doesStrict2StageMatchRects pozostała w 100% zgodna
  if (sheet.strict2Stage && Array.isArray(sheet.strict2Stage.strips)) {
    const F = typeof DIM_ROUND_FACTOR === 'number' ? DIM_ROUND_FACTOR : 100;
    const axisIsStrip = (flipY && sheet.strict2Stage.firstStage === 'horizontal')
      || (flipX && sheet.strict2Stage.firstStage === 'vertical');
    const usableSpan = flipY ? usableH : usableW;
    const remapRectRef = (r) => {
      if (r && r.id != null && rectsById.has(String(r.id))) return rectsById.get(String(r.id));
      return flipRect(r);
    };
    const nextStrips = sheet.strict2Stage.strips.map(strip => {
      if (!strip || typeof strip !== 'object') return strip;
      const sCopy = { ...strip };
      if (axisIsStrip && Number.isFinite(Number(sCopy.size))) {
        const nextStart = roundDim(Math.max(0, usableSpan - ((Number(sCopy.start) || 0) + (Number(sCopy.size) || 0))));
        sCopy.start = nextStart;
        if (typeof sCopy.startU === 'number') sCopy.startU = Math.round(nextStart * F);
      }
      if (Array.isArray(sCopy.rects)) sCopy.rects = sCopy.rects.map(remapRectRef);
      if (Array.isArray(sCopy.subStrips)) {
        const nextSubs = sCopy.subStrips.map(sub => {
          if (!sub || typeof sub !== 'object') return sub;
          const subCopy = { ...sub };
          if (!axisIsStrip && Number.isFinite(Number(subCopy.size))) {
            const nextStart = roundDim(Math.max(0, usableSpan - ((Number(subCopy.start) || 0) + (Number(subCopy.size) || 0))));
            subCopy.start = nextStart;
            if (typeof subCopy.startU === 'number') subCopy.startU = Math.round(nextStart * F);
          }
          if (Array.isArray(subCopy.rects)) subCopy.rects = subCopy.rects.map(remapRectRef);
          return subCopy;
        });
        if (!axisIsStrip) nextSubs.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
        sCopy.subStrips = nextSubs;
      }
      return sCopy;
    });
    if (axisIsStrip) nextStrips.sort((a, b) => (Number(a.start) || 0) - (Number(b.start) || 0));
    sheet.strict2Stage = { ...sheet.strict2Stage, strips: nextStrips };
  }

  // Odbij kroki cięcia z dokładnym przesunięciem szerokości rzazu (blade band [pos, pos+gap] -> [sum-(pos+gap), sum-pos])
  const inferStepGap = (s, span) => {
    const pSpan = Number(span);
    const cSz = Number(s.cutSizeMm);
    const rSz = Number(s.remnantSizeMm);
    if (Number.isFinite(pSpan) && Number.isFinite(cSz) && Number.isFinite(rSz)) {
      const diff = pSpan - cSz - rSz;
      if (diff >= -0.01 && diff <= kerfFallback + 0.05) return Math.max(0, Math.min(kerfFallback, diff));
    }
    return kerfFallback;
  };

  const nextSteps = sheet.cutPlan.steps.map(s => {
    if (!s || typeof s !== 'object' || s.isTrim || (Number(s.stage) || 0) === 0) return s;
    const copy = { ...s };
    if (flipY) {
      if (copy.direction === 'horizontal') {
        const gap = inferStepGap(copy, copy.panelH);
        copy.position = roundDim(Math.max(innerY0, Math.min(innerY1, reflectSumY - ((Number(copy.position) || 0) + gap))));
        copy.cutSide = copy.cutSide === 'far' ? 'near' : (copy.cutSide === 'near' ? 'far' : copy.cutSide);
      } else if (copy.direction === 'vertical' && copy.startMm != null && copy.endMm != null) {
        const s0 = Number(copy.startMm) || 0;
        const s1 = Number(copy.endMm) || 0;
        copy.startMm = roundDim(Math.max(innerY0, Math.min(innerY1, reflectSumY - Math.max(s0, s1))));
        copy.endMm = roundDim(Math.max(innerY0, Math.min(innerY1, reflectSumY - Math.min(s0, s1))));
      }
    } else {
      if (copy.direction === 'vertical') {
        const gap = inferStepGap(copy, copy.panelW);
        copy.position = roundDim(Math.max(innerX0, Math.min(innerX1, reflectSumX - ((Number(copy.position) || 0) + gap))));
        copy.cutSide = copy.cutSide === 'far' ? 'near' : (copy.cutSide === 'near' ? 'far' : copy.cutSide);
      } else if (copy.direction === 'horizontal' && copy.startMm != null && copy.endMm != null) {
        const s0 = Number(copy.startMm) || 0;
        const s1 = Number(copy.endMm) || 0;
        copy.startMm = roundDim(Math.max(innerX0, Math.min(innerX1, reflectSumX - Math.max(s0, s1))));
        copy.endMm = roundDim(Math.max(innerX0, Math.min(innerX1, reflectSumX - Math.min(s0, s1))));
      }
    }
    return copy;
  });

  const nextWasteRects = Array.isArray(sheet.cutPlan.wasteRects)
    ? sheet.cutPlan.wasteRects.map(flipPlainRect)
    : sheet.cutPlan.wasteRects;
  sheet.cutPlan = nextWasteRects !== undefined
    ? { ...sheet.cutPlan, steps: nextSteps, wasteRects: nextWasteRects }
    : { ...sheet.cutPlan, steps: nextSteps };
  if (typeof storeCutPlanInCache === 'function') storeCutPlanInCache(sheet, sheet.cutPlan);
  return true;
}

// Wieloarkuszowy przebieg rekurencyjnej gilotyny CutList (90 kombinacji sort×fit×split na arkusz)
// obsługujący mieszane wymiary płyt (np. całe płyty + połówki/ćwiartki).
function cutlistGuillotineMultiSheetMixedPack(itemsToPlace, sheetsOrder, kerf, options = {}) {
  const validItems = Array.isArray(itemsToPlace) ? itemsToPlace.slice() : [];
  const validSheets = Array.isArray(sheetsOrder) ? sheetsOrder.filter(s => s && (Number(s.w) || 0) > 0 && (Number(s.h) || 0) > 0) : [];
  if (validItems.length === 0 || validSheets.length === 0) {
    return { sheets: [], skipped: validItems.length, cutlistPass: '' };
  }

  const preferredFirstCut = normalizeFirstCutDirection(options.firstCutDirection != null ? options.firstCutDirection : getFirstCutDirection());
  const packTarget = normalizeOptimizationTarget(options.target != null ? options.target : getOptimizationTarget());
  const consumedIndexes = new Set();
  const placedIds = new Set();
  const packedSheets = [];
  const passDescriptions = [];

  const packSingleSheetCandidate = (remainingItems, sheetDef) => {
    const raw = cutlistGuillotinePack(remainingItems, sheetDef.w, sheetDef.h, kerf, {
      maxSheets: 1,
      firstCutDirection: preferredFirstCut,
      target: packTarget
    });
    const sh = raw && Array.isArray(raw.sheets) ? raw.sheets[0] : null;
    if (!sh || !Array.isArray(sh.rects) || sh.rects.length === 0) return null;
    sh.strategy = 'cutlist-freerect';
    sh.solverFamily = 'cutlist';
    if (sheetDef.id != null) sh.sourceSheetId = sheetDef.id;
    if (sheetDef.name) sh.sourceSheetName = sheetDef.name;
    if (sheetDef.type) sh.sourceSheetType = sheetDef.type;
    sh.sourceSheetDims = `${sheetDef.w}×${sheetDef.h}`;
    calculateWastes(sh, kerf);
    rebuildCutPlanFromLayout(sh);
    if (validateSheetPhysicalFeasibility(sh, kerf, { requireGuillotinePlan: true }).length > 0) return null;
    const summary = summarizeOptimizationResult({
      sheets: [sh],
      skipped: Math.max(0, remainingItems.length - sh.rects.length)
    }, 1);
    return { sheet: sh, summary, description: raw.cutlistPass || 'multi' };
  };

  while (placedIds.size < validItems.length) {
    const remainingItems = validItems.filter(it => !placedIds.has(it.id));
    if (remainingItems.length === 0) break;

    const availableEntries = validSheets
      .map((sheet, index) => ({ sheet, index }))
      .filter(entry => !consumedIndexes.has(entry.index));
    if (availableEntries.length === 0) break;

    const remainingArea = remainingItems.reduce((sum, it) => sum + ((it.w || 0) * (it.h || 0)), 0);
    const largestAvailArea = availableEntries.reduce((mx, entry) => Math.max(mx, (entry.sheet.w || 0) * (entry.sheet.h || 0)), 0);
    const tailLike = remainingItems.length <= 8
      || availableEntries.length <= 3
      || (largestAvailArea > 0 && remainingArea <= largestAvailArea * 0.65);

    let chosen = null;
    if (tailLike) {
      const seenDims = new Set();
      let bestEntry = null;
      for (const entry of availableEntries) {
        const dimKey = `${entry.sheet.w}x${entry.sheet.h}`;
        if (seenDims.has(dimKey)) continue;
        seenDims.add(dimKey);
        const packed = packSingleSheetCandidate(remainingItems, entry.sheet);
        if (!packed) continue;
        if (!bestEntry || compareStrict2StageResults(bestEntry.summary, packed.summary) === packed.summary) {
          bestEntry = { ...packed, index: entry.index };
        }
      }
      chosen = bestEntry;
    }

    if (!chosen) {
      for (const entry of availableEntries) {
        const packed = packSingleSheetCandidate(remainingItems, entry.sheet);
        if (!packed) continue;
        chosen = { ...packed, index: entry.index };
        break;
      }
    }

    if (!chosen) break;
    packedSheets.push(chosen.sheet);
    passDescriptions.push(chosen.description);
    consumedIndexes.add(chosen.index);
    for (const rect of chosen.sheet.rects) placedIds.add(rect.id);
  }

  return {
    sheets: packedSheets,
    skipped: Math.max(0, validItems.length - placedIds.size),
    cutlistPass: passDescriptions.join(' | ')
  };
}

// Komercyjny przebieg ratunkowy dla pominiętych formatek:
// 1) Próba użycia nieużytych płyt z puli,
// 2) Globalny restart "skipped-first" (najpierw nieułożone formatki),
// 3) Bezpośrednie dopakowanie do istniejącej płyty (repack),
// 4) Łańcuch wymiany 1-za-1 (wyrzucenie mniejszego elementu na inną płytę i wstawienie brakującego),
// 5) Przepakowanie pary płyt razem z brakującą formatką.
function tryRescueSkippedItemsAcrossSheets(baseResult, allItems, allSheetTypes, kerf, options = {}) {
  if (!baseResult || (baseResult.skipped || 0) <= 0 || !Array.isArray(allItems) || allItems.length === 0) {
    return baseResult;
  }

  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasDeadline = Number.isFinite(timeBudgetDeadlineMs);
  const isExpired = () => hasDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs);
  const packTarget = normalizeOptimizationTarget(options && options.target != null ? options.target : getOptimizationTarget());
  const originalSheetsCount = baseResult.originalSheetsCount || (Array.isArray(allSheetTypes) ? allSheetTypes.length : 0);
  const idToItem = new Map(allItems.map(item => [item.id, item]));
  const trim = roundDim(Math.max(0, Number(typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0) || 0));

  let working = summarizeOptimizationResult(baseResult, originalSheetsCount);

  const getSkippedFromResult = (res) => {
    const placedIds = new Set();
    for (const sh of (res && Array.isArray(res.sheets) ? res.sheets : [])) {
      for (const r of (sh && Array.isArray(sh.rects) ? sh.rects : [])) placedIds.add(r.id);
    }
    return allItems
      .filter(it => it && !placedIds.has(it.id))
      .sort((a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h));
  };

  const countSkippedFromSheets = (sheetsList) => {
    const placedIds = new Set();
    for (const sh of (sheetsList || [])) {
      for (const r of (sh && Array.isArray(sh.rects) ? sh.rects : [])) placedIds.add(r.id);
    }
    return Math.max(0, allItems.length - placedIds.size);
  };

  const isFeasibleCandidateSheets = (sheetsList) => {
    if (!Array.isArray(sheetsList)) return false;
    if (panelSawStrict2Stage) {
      return validateStrict2StageSheets(sheetsList, kerf).length === 0;
    }
    return sheetsList.every(sh => {
      if (!sh || !Array.isArray(sh.rects) || sh.rects.length === 0) return true;
      return validateSheetPhysicalFeasibility(sh, kerf, { requireGuillotinePlan: true }).length === 0;
    });
  };

  const adoptIfBetter = (sheetsList, searchKey) => {
    if (!isFeasibleCandidateSheets(sheetsList)) return false;
    const skippedCount = countSkippedFromSheets(sheetsList);
    if (skippedCount > (working.skipped || 0)) return false;
    const candidate = summarizeOptimizationResult({
      ...working,
      sheets: sheetsList,
      skipped: skippedCount,
      searchKey: searchKey || working.searchKey || 'rescue'
    }, originalSheetsCount);
    candidate.searchKey = searchKey || candidate.searchKey;
    const winner = compareStrict2StageResults(working, candidate);
    if (winner === candidate && (skippedCount < (working.skipped || 0) || candidate !== working)) {
      const prevSkipped = working.skipped || 0;
      if (skippedCount < prevSkipped || isWorkshopQualityNotWorse(working, candidate)) {
        working = candidate;
        return skippedCount < prevSkipped;
      }
    }
    return false;
  };

  const getUsableSheetArea = (sh) => Math.max(0, (sh.sheetW || 0) - 2 * trim) * Math.max(0, (sh.sheetH || 0) - 2 * trim);
  const getUsedArea = (sh) => (Array.isArray(sh && sh.rects) ? sh.rects : []).reduce((s, r) => s + (r.w || 0) * (r.h || 0), 0);

  // 1) Nieużyte płyty z puli (np. pozostała ćwiartka/płyta)
  if (!isExpired() && Array.isArray(allSheetTypes) && allSheetTypes.length > 0) {
    let skipped = getSkippedFromResult(working);
    const usedIds = new Set((working.sheets || []).map(sh => sh && sh.sourceSheetId).filter(id => id != null));
    const unusedSheets = allSheetTypes.filter(s => s && !usedIds.has(s.id)).sort((a, b) => (a.w * a.h) - (b.w * b.h));
    if (skipped.length > 0 && unusedSheets.length > 0) {
      let currentSheets = working.sheets.slice();
      for (const unused of unusedSheets) {
        if (isExpired() || skipped.length === 0) break;
        const packed = optimizedMultiStrategy(skipped, unused.w, unused.h, kerf);
        const sh = packed && Array.isArray(packed.sheets) ? packed.sheets[0] : null;
        if (!sh || !Array.isArray(sh.rects) || sh.rects.length === 0) continue;
        sh.sourceSheetId = unused.id;
        sh.sourceSheetName = unused.name;
        sh.sourceSheetDims = `${unused.w}×${unused.h}`;
        sh.sourceSheetType = unused.type;
        const nextSheets = currentSheets.concat(sh);
        if (adoptIfBetter(nextSheets, `${working.searchKey || 'rescue'}|unused-sheet`)) {
          currentSheets = working.sheets.slice();
          skipped = getSkippedFromResult(working);
        }
      }
    }
  }

  // 2) Globalny restart "skipped-first": umieść pominięte formatki jako pierwsze na liście
  if (!isExpired() && (working.skipped || 0) > 0 && Array.isArray(allSheetTypes) && allSheetTypes.length > 0) {
    const skipped = getSkippedFromResult(working);
    const skippedIds = new Set(skipped.map(it => it.id));
    const restAreaDesc = allItems.filter(it => !skippedIds.has(it.id)).sort((a, b) => (b.w * b.h) - (a.w * a.h) || Math.max(b.w, b.h) - Math.max(a.w, a.h));
    const restMaxSideDesc = allItems.filter(it => !skippedIds.has(it.id)).sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h) - (a.w * a.h));
    const rescueItemOrders = [
      { name: 'skipped-first-area', items: skipped.concat(restAreaDesc) },
      { name: 'skipped-first-maxside', items: skipped.concat(restMaxSideDesc) }
    ];
    const rescueSheetOrders = buildSheetOrderVariants(allSheetTypes).slice(0, 2);
    for (const itemOrder of rescueItemOrders) {
      if (isExpired() || (working.skipped || 0) === 0) break;
      for (const sheetOrder of rescueSheetOrders) {
        if (isExpired() || (working.skipped || 0) === 0) break;
        const cand = runGreedyMultiSheetPass(itemOrder.items, sheetOrder.sheets, kerf);
        if (cand && Array.isArray(cand.sheets) && cand.sheets.length > 0) {
          adoptIfBetter(cand.sheets, `rescue|${itemOrder.name}|${sheetOrder.name}`);
        }
      }
    }
  }

  // 3) Bezpośrednie dopakowanie brakującej formatki na istniejące płyty (repack)
  let guardIter = 0;
  while (!isExpired() && (working.skipped || 0) > 0 && guardIter < 4) {
    guardIter++;
    let reduced = false;
    const skipped = getSkippedFromResult(working).slice(0, 6);
    for (const sItem of skipped) {
      if (isExpired()) break;
      const sArea = (sItem.w || 0) * (sItem.h || 0);
      const sheetOrder = working.sheets
        .map((sh, idx) => ({ sh, idx, free: getUsableSheetArea(sh) - getUsedArea(sh) }))
        .filter(e => e.free + 1 >= sArea)
        .sort((a, b) => b.free - a.free);

      for (const entry of sheetOrder) {
        if (isExpired()) break;
        const sheetItems = getPlacedSheetItems(entry.sh.rects, idToItem);
        if (sheetItems.length !== (entry.sh.rects || []).length || sheetItems.length > 56) continue;
        const packed = repackItemsOnPlacedSheet([sItem].concat(sheetItems), entry.sh, kerf, options);
        if (!packed) continue;
        const nextSheets = working.sheets.slice();
        nextSheets[entry.idx] = packed;
        if (adoptIfBetter(nextSheets, `${working.searchKey || 'rescue'}|direct-insert`)) {
          reduced = true;
          break;
        }
      }
      if (reduced) break;
    }
    if (!reduced) break;
  }

  // 4) Wymiana 1-za-1 (ejection chain): wypchnij mniejszy element z płyty A na płytę B i wstaw brakujący na A
  if (!isExpired() && (working.skipped || 0) > 0 && working.sheets.length >= 2) {
    const skipped = getSkippedFromResult(working).slice(0, 4);
    for (const sItem of skipped) {
      if (isExpired() || (working.skipped || 0) === 0) break;
      const sArea = (sItem.w || 0) * (sItem.h || 0);
      let rescuedThisItem = false;

      const hostCandidates = working.sheets
        .map((sh, idx) => ({ sh, idx, free: getUsableSheetArea(sh) - getUsedArea(sh) }))
        .sort((a, b) => b.free - a.free)
        .slice(0, Math.min(5, working.sheets.length));

      for (const host of hostCandidates) {
        if (isExpired() || rescuedThisItem) break;
        const hostItems = getPlacedSheetItems(host.sh.rects, idToItem);
        if (hostItems.length !== (host.sh.rects || []).length || hostItems.length === 0 || hostItems.length > 44) continue;

        const kickCandidates = hostItems
          .filter(it => (it.w * it.h) < sArea && host.free + (it.w * it.h) + 1 >= sArea)
          .sort((a, b) => (b.w * b.h) - (a.w * a.h))
          .slice(0, 6);

        const targetCandidates = working.sheets
          .map((sh, idx) => ({ sh, idx, free: getUsableSheetArea(sh) - getUsedArea(sh) }))
          .filter(e => e.idx !== host.idx)
          .sort((a, b) => b.free - a.free)
          .slice(0, 4);

        for (const kick of kickCandidates) {
          if (isExpired() || rescuedThisItem) break;
          const kickArea = (kick.w || 0) * (kick.h || 0);
          const viableTargets = targetCandidates.filter(t => t.free + 1 >= kickArea);
          if (viableTargets.length === 0) continue;

          const newHostItems = [sItem].concat(hostItems.filter(it => it.id !== kick.id));
          const packedHost = repackItemsOnPlacedSheet(newHostItems, host.sh, kerf, options);
          if (!packedHost) continue;

          for (const target of viableTargets) {
            if (isExpired()) break;
            const targetItems = getPlacedSheetItems(target.sh.rects, idToItem);
            if (targetItems.length !== (target.sh.rects || []).length || targetItems.length > 56) continue;
            const packedTarget = repackItemsOnPlacedSheet([kick].concat(targetItems), target.sh, kerf, options);
            if (!packedTarget) continue;

            const nextSheets = working.sheets.slice();
            nextSheets[host.idx] = packedHost;
            nextSheets[target.idx] = packedTarget;
            if (adoptIfBetter(nextSheets, `${working.searchKey || 'rescue'}|eject-swap`)) {
              rescuedThisItem = true;
              break;
            }
          }
        }
      }
    }
  }

  // 5) Przepakowanie pary płyt razem z brakującą formatką
  if (!isExpired() && (working.skipped || 0) > 0 && working.sheets.length >= 2) {
    const skipped = getSkippedFromResult(working).slice(0, 2);
    for (const sItem of skipped) {
      if (isExpired() || (working.skipped || 0) === 0) break;
      const stats = working.sheets
        .map((sh, idx) => ({ sh, idx, free: getUsableSheetArea(sh) - getUsedArea(sh) }))
        .sort((a, b) => b.free - a.free);

      const pairCandidates = [];
      for (let i = 0; i < Math.min(4, stats.length); i++) {
        for (let j = i + 1; j < Math.min(4, stats.length); j++) {
          pairCandidates.push([stats[i], stats[j]]);
        }
      }
      pairCandidates.sort((p1, p2) => (p2[0].free + p2[1].free) - (p1[0].free + p1[1].free));

      for (const [a, b] of pairCandidates.slice(0, 3)) {
        if (isExpired() || (working.skipped || 0) === 0) break;
        const itemsA = getPlacedSheetItems(a.sh.rects, idToItem);
        const itemsB = getPlacedSheetItems(b.sh.rects, idToItem);
        if (itemsA.length !== (a.sh.rects || []).length || itemsB.length !== (b.sh.rects || []).length) continue;
        const totalAreaNeeded = itemsA.concat(itemsB, [sItem]).reduce((s, it) => s + (it.w * it.h), 0);
        if (totalAreaNeeded > getUsableSheetArea(a.sh) + getUsableSheetArea(b.sh) + 1) continue;
        const pairItems = [sItem].concat(itemsA, itemsB);
        if (pairItems.length > 48) continue;

        const tplA = buildLocalSheetTypeFromPlacedSheet(a.sh, a.idx);
        const tplB = buildLocalSheetTypeFromPlacedSheet(b.sh, b.idx);
        const pairItemOrders = [
          pairItems,
          pairItems.slice().sort((x, y) => (y.w * y.h) - (x.w * x.h) || Math.max(y.w, y.h) - Math.max(x.w, x.h))
        ];
        const pairSheetOrders = [[tplA, tplB], [tplB, tplA]];
        let improvedPair = false;

        for (const pItems of pairItemOrders) {
          if (isExpired() || improvedPair) break;
          for (const pSheets of pairSheetOrders) {
            if (isExpired()) break;
            const localGreedy = runGreedyMultiSheetPass(pItems, pSheets, kerf);
            if (localGreedy && (localGreedy.skipped || 0) === 0 && Array.isArray(localGreedy.sheets) && localGreedy.sheets.length > 0) {
              const nextSheets = working.sheets.filter((_, idx) => idx !== a.idx && idx !== b.idx);
              nextSheets.splice(Math.min(a.idx, b.idx), 0, ...localGreedy.sheets);
              if (adoptIfBetter(nextSheets, `${working.searchKey || 'rescue'}|pair-rescue`)) {
                improvedPair = true;
                break;
              }
            }
            if (!panelSawStrict2Stage) {
              const localMixed = cutlistGuillotineMultiSheetMixedPack(pItems, pSheets, kerf, {
                firstCutDirection: getFirstCutDirection(),
                target: packTarget
              });
              if (localMixed && (localMixed.skipped || 0) === 0 && Array.isArray(localMixed.sheets) && localMixed.sheets.length > 0) {
                const nextSheets = working.sheets.filter((_, idx) => idx !== a.idx && idx !== b.idx);
                nextSheets.splice(Math.min(a.idx, b.idx), 0, ...localMixed.sheets);
                if (adoptIfBetter(nextSheets, `${working.searchKey || 'rescue'}|pair-cutlist-rescue`)) {
                  improvedPair = true;
                  break;
                }
              }
            }
          }
        }
        if (improvedPair) break;
      }
    }
  }

  return working;
}

// Prawdziwy Two-Phase Primal Simplex dla problemu pokrycia LP (czysty JS, offline, zero zależności WASM/serwera):
//   min  c^T x
//   s.t. A_dem x >= b_dem   (mDem ograniczeń popytu)
//        A_cap x <= b_cap   (mCap ograniczeń pojemności/liczby arkuszy)
//        x >= 0
// Zwraca dokładne rozwiązanie prymalne x*, dokładne ceny cieniowe dualne (pi >= 0, sigma >= 0) i wartość celu obj.
function solveSimplexLP(c, A_dem, b_dem, A_cap = [], b_cap = [], options = {}) {
  const n = Array.isArray(c) ? c.length : 0;
  const mDem = Array.isArray(b_dem) ? b_dem.length : 0;
  const mCap = Array.isArray(b_cap) ? b_cap.length : 0;
  const m = mDem + mCap;
  if (n === 0 || mDem === 0) return null;

  const EPS = 1e-8;
  const maxPivots = Math.max(200, Math.min(4000, Math.round(Number(options.maxPivots) || 1200)));

  // Kolumny: [0..n-1] zmienne x_j | [n..n+mDem-1] surplus s_i (-e_i) | [n+mDem..n+m-1] slack c_k (+e_k) | [n+m..n+m+mDem-1] artificial a_i (+e_i)
  const colSurplusStart = n;
  const colSlackStart = n + mDem;
  const colArtStart = n + m;
  const totalColsPhase1 = n + m + mDem;
  const rhsCol = totalColsPhase1;

  // Budowa tablicy (wiersze 0..m-1 + wiersz funkcji celu m)
  const tab = Array.from({ length: m + 1 }, () => new Float64Array(totalColsPhase1 + 1));
  const basis = new Int32Array(m);

  for (let i = 0; i < mDem; i++) {
    const rhs = Math.max(0, Number(b_dem[i]) || 0);
    const row = tab[i];
    const src = A_dem[i];
    for (let j = 0; j < n; j++) row[j] = Number(src[j]) || 0;
    row[colSurplusStart + i] = -1;
    row[colArtStart + i] = 1;
    row[rhsCol] = rhs;
    basis[i] = colArtStart + i;
  }
  for (let k = 0; k < mCap; k++) {
    const rIdx = mDem + k;
    const rhs = Math.max(0, Number(b_cap[k]) || 0);
    const row = tab[rIdx];
    const src = A_cap[k];
    for (let j = 0; j < n; j++) row[j] = Number(src[j]) || 0;
    row[colSlackStart + k] = 1;
    row[rhsCol] = rhs;
    basis[rIdx] = colSlackStart + k;
  }

  const pivot = (pRow, pCol, activeCols) => {
    const pivRow = tab[pRow];
    const pivVal = pivRow[pCol];
    if (Math.abs(pivVal) < 1e-12) return false;
    const inv = 1 / pivVal;
    for (let col = 0; col < activeCols; col++) pivRow[col] *= inv;
    pivRow[rhsCol] *= inv;
    pivRow[pCol] = 1;
    for (let r = 0; r <= m; r++) {
      if (r === pRow) continue;
      const curRow = tab[r];
      const factor = curRow[pCol];
      if (Math.abs(factor) < 1e-13) continue;
      for (let col = 0; col < activeCols; col++) curRow[col] -= factor * pivRow[col];
      curRow[rhsCol] -= factor * pivRow[rhsCol];
      curRow[pCol] = 0;
    }
    basis[pRow] = pCol;
    return true;
  };

  // Konwencja tablicy dla minimalizacji:
  //   objRow[j] = c_j - y^T A_j  (optymalność gdy objRow[j] >= -EPS dla wszystkich j)
  //   objRow[rhsCol] = -objValue (więc objValue = -objRow[rhsCol])
  const runSimplexPhase = (activeCols) => {
    let pivots = 0;
    let degenerateStreak = 0;
    while (pivots < maxPivots) {
      const objRow = tab[m];
      const useBland = degenerateStreak >= 12;
      let enterCol = -1;
      let mostNeg = -EPS;
      for (let col = 0; col < activeCols; col++) {
        const rc = objRow[col];
        if (rc < mostNeg) {
          enterCol = col;
          mostNeg = rc;
          if (useBland) break; // Reguła Blanda gwarantuje brak zapętlenia przy degeneracji
        }
      }
      if (enterCol < 0) return true; // Optimum!

      let leaveRow = -1;
      let minRatio = Infinity;
      let leaveVar = Infinity;
      for (let r = 0; r < m; r++) {
        const a = tab[r][enterCol];
        if (a <= EPS) continue;
        const rhs = Math.max(0, tab[r][rhsCol]);
        const ratio = rhs / a;
        if (ratio < minRatio - 1e-10 || (useBland && Math.abs(ratio - minRatio) <= 1e-10 && basis[r] < leaveVar)) {
          minRatio = ratio;
          leaveRow = r;
          leaveVar = basis[r];
        }
      }
      if (leaveRow < 0) return false; // Nieograniczony
      degenerateStreak = minRatio < 1e-9 ? degenerateStreak + 1 : 0;
      if (!pivot(leaveRow, enterCol, activeCols)) return false;
      pivots++;
    }
    return false;
  };

  // === FAZA I: min sum(a_i) ===
  const objRowP1 = tab[m];
  for (let i = 0; i < mDem; i++) objRowP1[colArtStart + i] = 1;
  for (let i = 0; i < mDem; i++) {
    const r = tab[i];
    for (let col = 0; col < totalColsPhase1; col++) objRowP1[col] -= r[col];
    objRowP1[rhsCol] -= r[rhsCol];
  }
  if (!runSimplexPhase(totalColsPhase1)) return null;
  if (-tab[m][rhsCol] > 1e-5) return null; // Problem pierwotny sprzeczny (brak dopuszczalnego pokrycia)

  // Wypchnij zdegenerowane sztuczne zmienne z bazy
  for (let r = 0; r < m; r++) {
    if (basis[r] >= colArtStart) {
      let swapped = false;
      for (let col = 0; col < colArtStart; col++) {
        if (Math.abs(tab[r][col]) > EPS) {
          pivot(r, col, colArtStart);
          swapped = true;
          break;
        }
      }
      void swapped;
    }
  }

  // === FAZA II: min c^T x na zmiennych rzeczywistych + surplus + slack ===
  const objRowP2 = tab[m];
  for (let col = 0; col < totalColsPhase1; col++) objRowP2[col] = 0;
  objRowP2[rhsCol] = 0;
  for (let j = 0; j < n; j++) objRowP2[j] = Number(c[j]) || 0;
  for (let r = 0; r < m; r++) {
    const bv = basis[r];
    if (bv < n) {
      const cb = Number(c[bv]) || 0;
      if (Math.abs(cb) > EPS) {
        const row = tab[r];
        for (let col = 0; col < colArtStart; col++) objRowP2[col] -= cb * row[col];
        objRowP2[rhsCol] -= cb * row[rhsCol];
      }
    }
  }
  if (!runSimplexPhase(colArtStart)) return null;

  const x = new Array(n).fill(0);
  for (let r = 0; r < m; r++) {
    const bv = basis[r];
    if (bv < n) x[bv] = Math.max(0, tab[r][rhsCol]);
  }
  const pi = new Array(mDem).fill(0);
  for (let i = 0; i < mDem; i++) {
    pi[i] = Math.max(0, tab[m][colSurplusStart + i]);
  }
  const sigma = new Array(mCap).fill(0);
  for (let k = 0; k < mCap; k++) {
    sigma[k] = Math.max(0, tab[m][colSlackStart + k]);
  }
  const obj = -tab[m][rhsCol];
  return { x, pi, sigma, obj, feasible: true };
}

// Gilmore–Gomory LP Column Generation z prawdziwym Two-Phase Simplex:
// - Obsługuje JEDNOLITE oraz MIESZANE wymiary płyt (z limitem dostępnych sztuk stock_t)
// - Obsługuje do 64 unikalnych grup formatek (zamiast 16/24)
// - Zwraca rozwiązanie całkowitoliczbowe (LP floor-rounding + domknięcie reszt) oraz ścisłe dolne ograniczenie LP (L_LP)
function runLpColumnGenerationMultiSheetPass(itemsToPlace, sheetTypes, kerf, trimMm, deadlineMs) {
  if (!Array.isArray(itemsToPlace) || itemsToPlace.length < 6) return null;
  if (!Array.isArray(sheetTypes) || sheetTypes.length < 2) return null;
  if (typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) return null;

  const trim = roundDim(Math.max(0, Number(trimMm) || 0));
  const k = roundDim(Math.max(0, Number(kerf) || 0));

  // Grupuj dostępne płyty według wymiaru (obsługuje zarówno jednolite, jak i mieszane pule!)
  const sheetTypeMap = new Map();
  for (const st of sheetTypes) {
    if (!st || !(st.w > 0) || !(st.h > 0)) continue;
    const sw = roundDim(st.w);
    const sh = roundDim(st.h);
    const uw = roundDim(sw - 2 * trim);
    const uh = roundDim(sh - 2 * trim);
    if (uw <= 0 || uh <= 0) continue;
    const tKey = `${sw}x${sh}`;
    if (!sheetTypeMap.has(tKey)) {
      sheetTypeMap.set(tKey, { key: tKey, sw, sh, usableW: uw, usableH: uh, stock: 0, templates: [], cost: 1 + (sw * sh) * 1e-10 });
    }
    const entry = sheetTypeMap.get(tKey);
    entry.stock += 1;
    entry.templates.push(st);
  }
  const distinctSheetTypes = Array.from(sheetTypeMap.values()).sort((a, b) => (b.sw * b.sh) - (a.sw * a.sh));
  if (distinctSheetTypes.length === 0 || distinctSheetTypes.length > 8) return null;

  const canRotateItem = (item) => {
    if (!sheetGrainEnabled) return true;
    return !item.grain || item.grain === 'any' || item.grain === 'none';
  };
  const getPlacedDims = (item, rotate) => {
    const base = getItemPlacementDims(item, sheetGrainDirection);
    if (rotate && canRotateItem(item)) return { w: base.h, h: base.w, rotated: !base.rotated };
    return base;
  };
  const makeGroupKey = (item) => {
    const rot = canRotateItem(item);
    const d1 = rot ? Math.min(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).w);
    const d2 = rot ? Math.max(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).h);
    return `${d1}x${d2}|${rot ? 'rot' : 'fix'}`;
  };

  const groupMap = new Map();
  for (const item of itemsToPlace) {
    const key = makeGroupKey(item);
    if (!groupMap.has(key)) groupMap.set(key, { key, idx: groupMap.size, items: [], demand: 0 });
    const g = groupMap.get(key);
    g.items.push(item);
    g.demand += 1;
  }
  const groups = Array.from(groupMap.values());
  const mDem = groups.length;
  if (mDem < 2 || mDem > 64) return null;

  // Pricing subproblem dla typu arkusza t i wektora cen dualnych pi[] (2-stopniowy dokładny 1D Knapsack DP)
  const pricePatternForSheetType = (stInfo, prices, firstStage) => {
    const isH = firstStage === 'horizontal';
    const stripCapMm = isH ? stInfo.usableW : stInfo.usableH;
    const stackCapMm = isH ? stInfo.usableH : stInfo.usableW;
    const remCounts = groups.map(g => g.demand);
    const stripDefs = [];

    for (let sIter = 0; sIter < 24; sIter++) {
      const bandSizes = new Set();
      for (let gi = 0; gi < mDem; gi++) {
        if (remCounts[gi] <= 0 || prices[gi] <= 1e-6) continue;
        const sample = groups[gi].items[0];
        for (const rot of [false, true]) {
          if (rot && !canRotateItem(sample)) continue;
          const d = getPlacedDims(sample, rot);
          const along = isH ? d.w : d.h;
          const across = isH ? d.h : d.w;
          if (along <= stripCapMm + 0.01 && across <= stackCapMm + 0.01) bandSizes.add(roundDim(across));
        }
      }
      if (bandSizes.size === 0) break;

      let bestStrip = null;
      for (const bandSizeMm of bandSizes) {
        const dpCands = [];
        for (let gi = 0; gi < mDem; gi++) {
          if (remCounts[gi] <= 0 || prices[gi] <= 1e-6) continue;
          const sample = groups[gi].items[0];
          let chosen = null;
          for (const rot of [false, true]) {
            if (rot && !canRotateItem(sample)) continue;
            const d = getPlacedDims(sample, rot);
            const along = isH ? d.w : d.h;
            const across = isH ? d.h : d.w;
            if (across <= bandSizeMm + 0.01 && along <= stripCapMm + 0.01) {
              const effRatio = across / Math.max(1, bandSizeMm);
              if (!chosen || effRatio > chosen.effRatio || (effRatio === chosen.effRatio && along > chosen.sizeAlong)) {
                chosen = { w: d.w, h: d.h, sizeAlong: along, sizeAcross: across, rotated: d.rotated, effRatio };
              }
            }
          }
          if (!chosen) continue;
          dpCands.push({
            gi,
            sizeMm: chosen.sizeAlong,
            count: remCounts[gi],
            value: prices[gi],
            chosen
          });
        }
        if (dpCands.length === 0) continue;
        const solved = solveExact1DStripKnapsack(dpCands, stripCapMm, k, { maxCells: 1800 });
        if (!solved || solved.selected.length === 0) continue;
        const density = solved.totalValue / Math.max(1, bandSizeMm + k);
        if (!bestStrip || density > bestStrip.density + 1e-7) {
          bestStrip = { bandSizeMm, selected: solved.selected, totalValue: solved.totalValue, density };
        }
      }
      if (!bestStrip) break;
      const taken = [];
      for (const sel of bestStrip.selected) {
        const gi = sel.ref.gi;
        const takeCnt = Math.min(sel.count, remCounts[gi]);
        if (takeCnt <= 0) continue;
        remCounts[gi] -= takeCnt;
        taken.push({ gi, count: takeCnt, chosen: sel.ref.chosen });
      }
      if (taken.length === 0) break;
      stripDefs.push({ bandSizeMm: bestStrip.bandSizeMm, totalValue: bestStrip.totalValue, taken });
    }
    if (stripDefs.length === 0) return null;

    const stackSolved = solveExact1DStripKnapsack(
      stripDefs.map(sd => ({ sizeMm: sd.bandSizeMm, count: 1, value: sd.totalValue, sd })),
      stackCapMm,
      k,
      { maxCells: 1600 }
    );
    if (!stackSolved || stackSolved.selected.length === 0) return null;

    const counts = new Int32Array(mDem);
    const chosenStrips = [];
    let dualVal = 0;
    for (const sel of stackSolved.selected) {
      const sd = sel.ref.sd;
      chosenStrips.push(sd);
      dualVal += sd.totalValue;
      for (const tk of sd.taken) counts[tk.gi] += tk.count;
    }
    return {
      sheetTypeIdx: distinctSheetTypes.indexOf(stInfo),
      stInfo,
      firstStage,
      counts,
      strips: chosenStrips,
      dualVal,
      sig: `${stInfo.key}|${firstStage}|${Array.from(counts).join(',')}`
    };
  };

  // Inicjalizacja dopuszczalnych kolumn początkowych (po 1 kolumnie jednostkowej dla każdej grupy + kolumny gęste)
  const columns = [];
  const colSigs = new Set();
  const addColumn = (col) => {
    if (!col || colSigs.has(col.sig)) return false;
    colSigs.add(col.sig);
    columns.push(col);
    return true;
  };

  for (let gi = 0; gi < mDem; gi++) {
    const sample = groups[gi].items[0];
    let added = false;
    for (let ti = 0; ti < distinctSheetTypes.length && !added; ti++) {
      const stInfo = distinctSheetTypes[ti];
      const oneVec = new Array(mDem).fill(0);
      oneVec[gi] = 1000;
      const p = pricePatternForSheetType(stInfo, oneVec, 'horizontal') || pricePatternForSheetType(stInfo, oneVec, 'vertical');
      if (p && p.counts[gi] > 0) { addColumn(p); added = true; }
      else {
        for (const rot of [false, true]) {
          if (rot && !canRotateItem(sample)) continue;
          const d = getPlacedDims(sample, rot);
          if (d.w <= stInfo.usableW + 0.01 && d.h <= stInfo.usableH + 0.01) {
            const counts = new Int32Array(mDem);
            counts[gi] = 1;
            addColumn({
              sheetTypeIdx: ti,
              stInfo,
              firstStage: 'horizontal',
              counts,
              strips: [{ bandSizeMm: roundDim(d.h), totalValue: 1, taken: [{ gi, count: 1, chosen: { w: d.w, h: d.h, sizeAlong: d.w, sizeAcross: d.h, rotated: d.rotated } }] }],
              dualVal: 1,
              sig: `${stInfo.key}|unit|${gi}|${rot ? 1 : 0}`
            });
            added = true;
            break;
          }
        }
      }
    }
    if (!added) return null; // Co najmniej jedna formatka w ogóle nie mieści się na żadnej płycie
  }

  // Początkowa kolumna proporcjonalna do pola dla każdego typu płyty
  const areaPrices = groups.map(g => {
    const s = g.items[0];
    return Math.max(1, ((s.w || 0) + k) * ((s.h || 0) + k));
  });
  for (const stInfo of distinctSheetTypes) {
    addColumn(pricePatternForSheetType(stInfo, areaPrices, 'horizontal'));
    addColumn(pricePatternForSheetType(stInfo, areaPrices, 'vertical'));
  }

  // === PĘTLA GILMORE–GOMORY LP (Two-Phase Simplex + pricing subproblem) ===
  const bDem = groups.map(g => g.demand);
  const bCap = distinctSheetTypes.map(t => t.stock);
  let lastLp = null;
  const maxCgIter = 12;
  const lpStartedAt = getSolverNowMs();

  for (let iter = 0; iter < maxCgIter; iter++) {
    if ((typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) || (getSolverNowMs() - lpStartedAt) > 2200) break;

    const cVec = columns.map(col => col.stInfo.cost);
    const A_dem = Array.from({ length: mDem }, (_, gi) => columns.map(col => col.counts[gi]));
    const A_cap = Array.from({ length: distinctSheetTypes.length }, (_, ti) => columns.map(col => (col.sheetTypeIdx === ti ? 1 : 0)));

    const lpSol = solveSimplexLP(cVec, A_dem, bDem, A_cap, bCap, { maxPivots: 1200 });
    if (!lpSol || !lpSol.feasible) break;
    lastLp = lpSol;

    let addedAny = false;
    for (let ti = 0; ti < distinctSheetTypes.length; ti++) {
      const stInfo = distinctSheetTypes[ti];
      const sigmaT = lpSol.sigma[ti] || 0;
      for (const firstStage of ['horizontal', 'vertical']) {
        const cand = pricePatternForSheetType(stInfo, lpSol.pi, firstStage);
        if (!cand) continue;
        let dotPi = 0;
        for (let gi = 0; gi < mDem; gi++) dotPi += lpSol.pi[gi] * cand.counts[gi];
        const reducedCost = stInfo.cost - dotPi + sigmaT;
        if (reducedCost < -1e-4) {
          if (addColumn(cand)) addedAny = true;
        }
      }
    }
    if (!addedAny) break; // Udowodniona optymalność LP dla rodziny 2-stopniowych wzorców!
  }

  if (!lastLp || !Array.isArray(lastLp.x)) return null;

  // Zbuduj fizyczne arkusze z zaokrąglenia w dół floor(x_p*) + resztkowe domknięcie
  const remGroupItems = groups.map(g => g.items.slice());
  const usedSheetCounts = new Int32Array(distinctSheetTypes.length);
  const builtSheets = [];

  const realizeColumnSheet = (col) => {
    const ti = col.sheetTypeIdx;
    const stInfo = col.stInfo;
    if (usedSheetCounts[ti] >= stInfo.stock) return null;
    const isH = col.firstStage === 'horizontal';
    const rects = [];
    const builtStrips = [];
    let cursorAcross = trim;
    const pulled = [];

    for (const sd of col.strips) {
      let cursorAlong = trim;
      const stripRects = [];
      const subStrips = [];
      for (const tk of sd.taken) {
        const pool = remGroupItems[tk.gi];
        for (let c = 0; c < tk.count; c++) {
          if (pool.length === 0) continue;
          const item = pool.pop();
          pulled.push({ gi: tk.gi, item });
          const x = roundDim(isH ? cursorAlong : cursorAcross);
          const y = roundDim(isH ? cursorAcross : cursorAlong);
          const ch = tk.chosen;
          const placedRect = {
            ...item,
            x,
            y,
            w: roundDim(ch.w),
            h: roundDim(ch.h),
            origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
            origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
            rotated: !!ch.rotated
          };
          rects.push(placedRect);
          stripRects.push(placedRect);
          subStrips.push({ start: roundDim(cursorAlong - trim), size: roundDim(ch.sizeAlong), rects: [placedRect] });
          cursorAlong = roundDim(cursorAlong + ch.sizeAlong + k);
        }
      }
      if (stripRects.length > 0) {
        builtStrips.push({ start: roundDim(cursorAcross - trim), size: roundDim(sd.bandSizeMm), rects: stripRects, subStrips });
        cursorAcross = roundDim(cursorAcross + sd.bandSizeMm + k);
      }
    }

    if (rects.length === 0) return null;

    const sheet = createSheet(stInfo.sw, stInfo.sh);
    sheet.rects = rects;
    sheet.strict2Stage = { firstStage: col.firstStage, strips: builtStrips };
    sheet.strategy = 'lp-colgen-simplex';
    sheet.solverFamily = 'strict2stage';
    sheet.kerfMm = k;
    sheet.trimMm = trim;
    const src = stInfo.templates[usedSheetCounts[ti]] || stInfo.templates[0];
    if (src) {
      if (src.id != null) sheet.sourceSheetId = src.id;
      if (src.name) sheet.sourceSheetName = src.name;
      if (src.type) sheet.sourceSheetType = src.type;
      sheet.sourceSheetDims = `${stInfo.sw}×${stInfo.sh}`;
    }
    const strictWastes = computeStrict2StageWastes(sheet.strict2Stage, trim, trim, stInfo.usableW, stInfo.usableH, stInfo.sw, stInfo.sh, k, trim);
    for (const w of strictWastes) {
      if (w && typeof w.w === 'number' && typeof w.h === 'number') {
        w.type = isUsableWasteDims(w.w, w.h) ? 'usable' : 'scrap';
      }
    }
    sheet.wastes = sortStrict2StageWastesByCutOrder(strictWastes.filter(w => w.w > 5 && w.h > 5), sheet.strict2Stage, trim, trim, stInfo.usableW, stInfo.usableH);
    const F = DIM_ROUND_FACTOR;
    const toU = (mm) => Math.round((mm || 0) * F);
    const fromU = (u) => (u || 0) / F;
    const strictSteps = buildStrict2StageCutPlanSteps(builtStrips, col.firstStage, {
      toU, fromU, originXU: toU(trim), originYU: toU(trim),
      usableSwU: toU(stInfo.usableW), usableShU: toU(stInfo.usableH),
      sw: stInfo.sw, sh: stInfo.sh, swU: toU(stInfo.sw), EPSU: 1, kerfU: toU(k), trim
    });
    sheet.cutPlan = { mode: 'strict-2stage', firstStage: col.firstStage, steps: strictSteps };
    sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
    storeCutPlanInCache(sheet, sheet.cutPlan);
    if (validateSheetPhysicalFeasibility(sheet, k, { requireGuillotinePlan: true }).length > 0) {
      // Przywróć formatki przy niepowodzeniu walidacji
      for (const p of pulled) remGroupItems[p.gi].push(p.item);
      return null;
    }
    usedSheetCounts[ti] += 1;
    return sheet;
  };

  // Wybierz najpierw pełne całkowite kopie floor(x_p*), następnie ułamkowe (malejąco po części ułamkowej)
  const colOrder = columns.map((col, idx) => ({ col, val: lastLp.x[idx] || 0, frac: (lastLp.x[idx] || 0) - Math.floor(lastLp.x[idx] || 0) }))
    .filter(e => e.val > 1e-4)
    .sort((a, b) => Math.floor(b.val) - Math.floor(a.val) || b.frac - a.frac);

  for (const e of colOrder) {
    const whole = Math.floor(e.val + 1e-6);
    for (let c = 0; c < whole; c++) {
      const sh = realizeColumnSheet(e.col);
      if (!sh) break;
      builtSheets.push(sh);
    }
  }

  // Zbierz pozostałe resztkowe formatki i pozostałe wolne płyty
  let residualItems = [];
  for (let gi = 0; gi < mDem; gi++) residualItems = residualItems.concat(remGroupItems[gi]);
  if (residualItems.length > 0) {
    const unusedTemplates = [];
    for (let ti = 0; ti < distinctSheetTypes.length; ti++) {
      const stInfo = distinctSheetTypes[ti];
      for (let u = usedSheetCounts[ti]; u < stInfo.stock; u++) unusedTemplates.push(stInfo.templates[u]);
    }
    if (unusedTemplates.length > 0) {
      const resPack = (!panelSawStrict2Stage && typeof cutlistGuillotineMultiSheetMixedPack === 'function')
        ? cutlistGuillotineMultiSheetMixedPack(residualItems, unusedTemplates, k, { firstCutDirection: getFirstCutDirection(), target: getOptimizationTarget() })
        : runGreedyMultiSheetPass(residualItems, unusedTemplates, k);
      if (resPack && Array.isArray(resPack.sheets) && resPack.sheets.length > 0) {
        const placedIds = new Set();
        for (const rsh of resPack.sheets) {
          if (!rsh || !Array.isArray(rsh.rects) || rsh.rects.length === 0) continue;
          if (validateSheetPhysicalFeasibility(rsh, k, { requireGuillotinePlan: true }).length === 0) {
            builtSheets.push(rsh);
            for (const rc of rsh.rects) placedIds.add(rc.id);
          }
        }
        residualItems = residualItems.filter(it => !placedIds.has(it.id));
      }
    }
  }

  if (builtSheets.length === 0) return null;
  const lpLowerBoundSheets = Math.ceil(Math.max(0, lastLp.obj - 1e-4));
  const normalized = summarizeOptimizationResult({
    sheets: builtSheets,
    skipped: residualItems.length,
    searchKey: `lp-colgen-simplex|cols${columns.length}|types${distinctSheetTypes.length}`
  }, sheetTypes.length);
  normalized.searchKey = `lp-colgen-simplex|cols${columns.length}|types${distinctSheetTypes.length}`;
  normalized.lpLowerBoundSheets = lpLowerBoundSheets;
  normalized.lpObjective = lastLp.obj;
  return normalized;
}

// Deterministyczny generator liczb pseudolosowych (Mulberry32) — gwarantuje powtarzalne wyniki ALNS.
function createSeededPrng(seedInput) {
  let state = (Number(seedInput) >>> 0) || 0x9e3779b9;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Gilmore–Gomory / Dual-Price Column Generation w czystym JS (działa offline i bez zależności zewnętrznych).
// Rozwiązuje ciąg iteracji dualnych (mnożnikowe aktualizowanie cen cieniów π_g dla grup formatek),
// aby wyeliminować "zagłodzenie" końcowych płyt i mieszać trudne duże formatki z małymi wypełniaczami.
function runColumnGenerationMultiSheetPass(itemsToPlace, sheetTypes, kerf, trimMm, deadlineMs) {
  if (!Array.isArray(itemsToPlace) || itemsToPlace.length < 8) return null;
  if (!Array.isArray(sheetTypes) || sheetTypes.length < 2) return null;
  if (typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) return null;

  const firstSheet = sheetTypes[0];
  if (!firstSheet || !(firstSheet.w > 0) || !(firstSheet.h > 0)) return null;
  const allUniform = sheetTypes.every(s =>
    s &&
    Math.abs((Number(s.w) || 0) - (Number(firstSheet.w) || 0)) <= 0.01 &&
    Math.abs((Number(s.h) || 0) - (Number(firstSheet.h) || 0)) <= 0.01
  );
  if (!allUniform) return null;

  const sw = roundDim(firstSheet.w);
  const sh = roundDim(firstSheet.h);
  const trim = roundDim(Math.max(0, Number(trimMm) || 0));
  const usableW = roundDim(sw - 2 * trim);
  const usableH = roundDim(sh - 2 * trim);
  const k = roundDim(Math.max(0, Number(kerf) || 0));
  if (usableW <= 0 || usableH <= 0) return null;

  const canRotateItem = (item) => {
    if (!sheetGrainEnabled) return true;
    return !item.grain || item.grain === 'any' || item.grain === 'none';
  };
  const getPlacedDims = (item, rotate) => {
    const base = getItemPlacementDims(item, sheetGrainDirection);
    if (rotate && canRotateItem(item)) return { w: base.h, h: base.w, rotated: !base.rotated };
    return base;
  };
  const makeGroupKey = (item) => {
    const rot = canRotateItem(item);
    const d1 = rot ? Math.min(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).w);
    const d2 = rot ? Math.max(roundDim(item.w), roundDim(item.h)) : roundDim(getItemPlacementDims(item, sheetGrainDirection).h);
    return `${d1}x${d2}|${rot ? 'rot' : 'fix'}`;
  };

  const groupMap = new Map();
  for (const item of itemsToPlace) {
    const key = makeGroupKey(item);
    if (!groupMap.has(key)) groupMap.set(key, { key, items: [], demand: 0, dualPrice: 1 });
    const g = groupMap.get(key);
    g.items.push(item);
    g.demand += 1;
  }
  if (groupMap.size < 2 || groupMap.size > 24) return null;

  // Inicjalizacja cen cieniów π_g proporcjonalnie do pola z rzazem (+ lekki bonus dla większych elementów)
  for (const g of groupMap.values()) {
    const sample = g.items[0];
    const baseArea = ((sample.w || 0) + k) * ((sample.h || 0) + k);
    const maxDim = Math.max(sample.w || 0, sample.h || 0);
    g.dualPrice = Math.max(1, baseArea * (1 + Math.min(0.25, maxDim / Math.max(usableW, usableH) * 0.25)));
  }

  const solveDualPatternSheet = (remGroups, firstStage) => {
    const isH = firstStage === 'horizontal';
    const stripCapMm = isH ? usableW : usableH;
    const stackCapMm = isH ? usableH : usableW;
    const workCounts = new Map();
    for (const [key, g] of remGroups.entries()) {
      if (g.items.length > 0) workCounts.set(key, g.items.slice());
    }
    const stripDefs = [];
    for (let sIter = 0; sIter < 36; sIter++) {
      const bandSizes = new Set();
      for (const arr of workCounts.values()) {
        if (arr.length === 0) continue;
        const sample = arr[0];
        for (const rot of [false, true]) {
          if (rot && !canRotateItem(sample)) continue;
          const d = getPlacedDims(sample, rot);
          const along = isH ? d.w : d.h;
          const across = isH ? d.h : d.w;
          if (along <= stripCapMm + 0.01 && across <= stackCapMm + 0.01) bandSizes.add(roundDim(across));
        }
      }
      if (bandSizes.size === 0) break;

      let bestStrip = null;
      for (const bandSizeMm of bandSizes) {
        const dpCands = [];
        for (const [key, arr] of workCounts.entries()) {
          if (arr.length === 0) continue;
          const sample = arr[0];
          let chosen = null;
          for (const rot of [false, true]) {
            if (rot && !canRotateItem(sample)) continue;
            const d = getPlacedDims(sample, rot);
            const along = isH ? d.w : d.h;
            const across = isH ? d.h : d.w;
            if (across <= bandSizeMm + 0.01 && along <= stripCapMm + 0.01) {
              const effRatio = across / Math.max(1, bandSizeMm);
              if (!chosen || effRatio > chosen.effRatio || (effRatio === chosen.effRatio && along > chosen.sizeAlong)) {
                chosen = { w: d.w, h: d.h, sizeAlong: along, sizeAcross: across, rotated: d.rotated, effRatio };
              }
            }
          }
          if (!chosen) continue;
          const g = groupMap.get(key);
          dpCands.push({
            key,
            sizeMm: chosen.sizeAlong,
            count: arr.length,
            value: Math.max(1, g ? g.dualPrice : ((chosen.w + k) * (chosen.h + k))),
            chosen
          });
        }
        if (dpCands.length === 0) continue;
        const solved = solveExact1DStripKnapsack(dpCands, stripCapMm, k, { maxCells: 2600 });
        if (!solved || solved.selected.length === 0) continue;
        const density = solved.totalValue / Math.max(1, bandSizeMm + k);
        if (!bestStrip || density > bestStrip.density + 1e-6 || (Math.abs(density - bestStrip.density) <= 1e-6 && solved.totalValue > bestStrip.totalValue)) {
          bestStrip = { bandSizeMm, selected: solved.selected, totalValue: solved.totalValue, density };
        }
      }
      if (!bestStrip) break;
      const takenItems = [];
      for (const sel of bestStrip.selected) {
        const arr = workCounts.get(sel.ref.key);
        if (!arr) continue;
        for (let c = 0; c < sel.count && arr.length > 0; c++) {
          takenItems.push({ item: arr.pop(), chosen: sel.ref.chosen });
        }
      }
      if (takenItems.length === 0) break;
      stripDefs.push({ bandSizeMm: bestStrip.bandSizeMm, totalValue: bestStrip.totalValue, takenItems });
    }
    if (stripDefs.length === 0) return null;

    const stackSolved = solveExact1DStripKnapsack(
      stripDefs.map(sd => ({ sizeMm: sd.bandSizeMm, count: 1, value: sd.totalValue, sd })),
      stackCapMm,
      k,
      { maxCells: 2200 }
    );
    if (!stackSolved || stackSolved.selected.length === 0) return null;

    const rects = [];
    const usedIds = new Set();
    const strips = [];
    let cursorAcross = trim;
    for (const sel of stackSolved.selected) {
      const st = sel.ref.sd;
      let cursorAlong = trim;
      const stripRects = [];
      const subStrips = [];
      for (const { item, chosen } of st.takenItems) {
        const x = roundDim(isH ? cursorAlong : cursorAcross);
        const y = roundDim(isH ? cursorAcross : cursorAlong);
        const placedRect = {
          ...item,
          x,
          y,
          w: roundDim(chosen.w),
          h: roundDim(chosen.h),
          origW: (typeof item.origW === 'number' && item.origW > 0) ? item.origW : item.w,
          origH: (typeof item.origH === 'number' && item.origH > 0) ? item.origH : item.h,
          rotated: !!chosen.rotated
        };
        rects.push(placedRect);
        stripRects.push(placedRect);
        subStrips.push({ start: roundDim(cursorAlong - trim), size: roundDim(chosen.sizeAlong), rects: [placedRect] });
        usedIds.add(item.id);
        cursorAlong = roundDim(cursorAlong + chosen.sizeAlong + k);
      }
      strips.push({ start: roundDim(cursorAcross - trim), size: roundDim(st.bandSizeMm), rects: stripRects, subStrips });
      cursorAcross = roundDim(cursorAcross + st.bandSizeMm + k);
    }
    return rects.length > 0 ? { rects, usedIds, firstStage, strict2Stage: { firstStage, strips } } : null;
  };

  let bestResult = null;
  const maxIterations = 5;
  const stages = ['horizontal', 'vertical'];
  const cgStartedAt = getSolverNowMs();

  for (let iter = 0; iter < maxIterations; iter++) {
    if ((typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) || (getSolverNowMs() - cgStartedAt) > 2500) break;
    const stepRate = 0.45 / (1 + iter * 0.35);

    for (const firstStage of stages) {
      if ((typeof deadlineMs === 'number' && isSolverTimeBudgetExpired(deadlineMs)) || (getSolverNowMs() - cgStartedAt) > 2500) break;
      const remGroups = new Map();
      for (const [key, g] of groupMap.entries()) remGroups.set(key, { key, items: g.items.slice() });

      const builtSheets = [];
      let validRun = true;
      for (let sheetIdx = 0; sheetIdx < sheetTypes.length; sheetIdx++) {
        const remCount = Array.from(remGroups.values()).reduce((s, g) => s + g.items.length, 0);
        if (remCount === 0) break;
        const pattern = solveDualPatternSheet(remGroups, firstStage);
        if (!pattern || !pattern.rects.length) break;

        const sheet = createSheet(sw, sh);
        sheet.rects = pattern.rects;
        sheet.strict2Stage = pattern.strict2Stage;
        sheet.strategy = 'column-gen-dual';
        sheet.solverFamily = 'strict2stage';
        sheet.kerfMm = k;
        sheet.trimMm = trim;
        const src = sheetTypes[sheetIdx] || firstSheet;
        if (src) {
          if (src.id != null) sheet.sourceSheetId = src.id;
          if (src.name) sheet.sourceSheetName = src.name;
          if (src.type) sheet.sourceSheetType = src.type;
          sheet.sourceSheetDims = `${sw}×${sh}`;
        }
        const strictWastes = computeStrict2StageWastes(sheet.strict2Stage, trim, trim, usableW, usableH, sw, sh, k, trim);
        for (const w of strictWastes) {
          if (w && typeof w.w === 'number' && typeof w.h === 'number') {
            w.type = isUsableWasteDims(w.w, w.h) ? 'usable' : 'scrap';
          }
        }
        sheet.wastes = sortStrict2StageWastesByCutOrder(strictWastes.filter(w => w.w > 5 && w.h > 5), sheet.strict2Stage, trim, trim, usableW, usableH);
        const F = DIM_ROUND_FACTOR;
        const toU = (mm) => Math.round((mm || 0) * F);
        const fromU = (u) => (u || 0) / F;
        const strictSteps = buildStrict2StageCutPlanSteps(pattern.strict2Stage.strips, firstStage, {
          toU, fromU, originXU: toU(trim), originYU: toU(trim),
          usableSwU: toU(usableW), usableShU: toU(usableH),
          sw, sh, swU: toU(sw), EPSU: 1, kerfU: toU(k), trim
        });
        sheet.cutPlan = { mode: 'strict-2stage', firstStage, steps: strictSteps };
        sheet.cutMetrics = buildCutPlanMetrics(sheet.cutPlan);
        storeCutPlanInCache(sheet, sheet.cutPlan);
        if (validateSheetPhysicalFeasibility(sheet, k, { requireGuillotinePlan: true }).length > 0) {
          validRun = false;
          break;
        }
        builtSheets.push(sheet);
        for (const g of remGroups.values()) {
          g.items = g.items.filter(it => !pattern.usedIds.has(it.id));
        }
      }

      if (validRun && builtSheets.length > 0) {
        const skipped = Array.from(remGroups.values()).reduce((s, g) => s + g.items.length, 0);
        const normalized = summarizeOptimizationResult({
          sheets: builtSheets,
          skipped,
          searchKey: `column-gen-dual|iter${iter}|${firstStage}`
        }, sheetTypes.length);
        normalized.searchKey = `column-gen-dual|iter${iter}|${firstStage}`;
        bestResult = compareStrict2StageResults(bestResult, normalized);

        // Aktualizacja cen cieniów (multiplicative weights) — wzmacnia grupy pominięte lub odłożone na ostatnie płyty
        const tailIds = new Set();
        if (builtSheets.length >= 2) {
          for (const r of (builtSheets[builtSheets.length - 1].rects || [])) tailIds.add(r.id);
        }
        for (const [key, g] of groupMap.entries()) {
          const remArr = remGroups.get(key) ? remGroups.get(key).items : [];
          const tailCount = g.items.filter(it => tailIds.has(it.id)).length;
          const pressure = (remArr.length * 2.0 + tailCount * 0.6) / Math.max(1, g.demand);
          if (pressure > 0) {
            g.dualPrice = Math.min(g.dualPrice * (1 + stepRate * pressure), 1e12);
          } else {
            g.dualPrice = Math.max(1, g.dualPrice * (1 - stepRate * 0.12));
          }
        }
      }
    }
  }

  return bestResult;
}

// Adaptive Large Neighborhood Search (ALNS) z deterministycznym PRNG i akceptacją Simulated Annealing.
// Rozbiera 2–3 najsłabsze/rozdrobnione płyty i odbudowuje je adaptacyjnie dobranym operatorem,
// aby wydostać się z minimów lokalnych bez utraty powtarzalności i bez naruszania limitu czasu.
function runAlnsMultiSheetImprovement(baseResult, allItems, allSheetTypes, kerf, options = {}) {
  if (!baseResult || !Array.isArray(baseResult.sheets) || baseResult.sheets.length < 2 || !Array.isArray(allItems) || allItems.length === 0) {
    return baseResult;
  }

  const timeBudgetDeadlineMs = Number(options && options.timeBudgetDeadlineMs);
  const hasDeadline = Number.isFinite(timeBudgetDeadlineMs);
  const isExpired = () => hasDeadline && isSolverTimeBudgetExpired(timeBudgetDeadlineMs);
  const maxIterations = Math.max(2, Math.min(24, Math.round(Number(options && options.iterations) || 10)));
  const maxDurationMs = Math.max(100, Math.min(6000, Number(options && options.maxDurationMs) || 1800));
  const startedAt = getSolverNowMs();
  const packTarget = normalizeOptimizationTarget(options && options.target != null ? options.target : getOptimizationTarget());
  const originalSheetsCount = baseResult.originalSheetsCount || (Array.isArray(allSheetTypes) ? allSheetTypes.length : baseResult.sheets.length);
  const idToItem = new Map(allItems.map(it => [it.id, it]));
  const rng = createSeededPrng(allItems.length * 2654435761 + baseResult.sheets.length * 97);

  let best = summarizeOptimizationResult(baseResult, originalSheetsCount);
  let current = best;

  const isFeasible = (sheetsList) => {
    if (!Array.isArray(sheetsList)) return false;
    if (panelSawStrict2Stage) return validateStrict2StageSheets(sheetsList, kerf).length === 0;
    return sheetsList.every(sh => !sh || !Array.isArray(sh.rects) || sh.rects.length === 0 || validateSheetPhysicalFeasibility(sh, kerf, { requireGuillotinePlan: true }).length === 0);
  };

  const countSkipped = (sheetsList) => {
    const placed = new Set();
    for (const sh of (sheetsList || [])) {
      for (const r of (sh && Array.isArray(sh.rects) ? sh.rects : [])) placed.add(r.id);
    }
    return Math.max(0, allItems.length - placed.size);
  };

  const getSkippedItems = (res) => {
    const placed = new Set();
    for (const sh of (res && Array.isArray(res.sheets) ? res.sheets : [])) {
      for (const r of (sh && Array.isArray(sh.rects) ? sh.rects : [])) placed.add(r.id);
    }
    return allItems.filter(it => it && !placed.has(it.id));
  };

  const destroyWeights = [1.0, 1.0, 1.0];
  const repairWeights = [1.0, 1.0, 1.0, 1.0];

  const pickWeightedIndex = (weights) => {
    const total = weights.reduce((s, w) => s + Math.max(0.1, w), 0);
    let r = rng() * total;
    for (let i = 0; i < weights.length; i++) {
      r -= Math.max(0.1, weights[i]);
      if (r <= 0) return i;
    }
    return weights.length - 1;
  };

  const temperatureStart = Math.max(1000, (current.totalWasteArea || 100000) * 0.04);
  const cooling = 0.86;

  for (let iter = 0; iter < maxIterations; iter++) {
    if (isExpired() || (getSolverNowMs() - startedAt) > maxDurationMs) break;
    const sheetsList = current.sheets;
    if (!Array.isArray(sheetsList) || sheetsList.length < 2) break;

    const dIdx = pickWeightedIndex(destroyWeights);
    const rIdx = pickWeightedIndex(repairWeights);

    // Wybierz indeksy płyt do "rozebrania" (destroy)
    const stats = sheetsList.map((sh, idx) => {
      const area = (sh.sheetW || 0) * (sh.sheetH || 0);
      const used = (Array.isArray(sh.rects) ? sh.rects : []).reduce((s, r) => s + (r.w || 0) * (r.h || 0), 0);
      const util = area > 0 ? used / area : 1;
      return { idx, util, waste: Math.max(0, area - used) };
    }).sort((a, b) => a.util - b.util || b.waste - a.waste);

    let removedSet = new Set();
    if (dIdx === 0) {
      // Najgorsze 2 płyty pod względem wykorzystania
      removedSet.add(stats[0].idx);
      removedSet.add(stats[1].idx);
    } else if (dIdx === 1) {
      // Najsłabsza płyta + 1 losowa
      removedSet.add(stats[0].idx);
      const others = stats.slice(1);
      if (others.length > 0) removedSet.add(others[Math.floor(rng() * others.length)].idx);
    } else {
      // Klaster 3 płyt (gdy są co najmniej 4), inaczej 2
      const take = sheetsList.length >= 4 ? 3 : 2;
      for (let t = 0; t < take && t < stats.length; t++) removedSet.add(stats[t].idx);
    }

    const removedIndexes = Array.from(removedSet).sort((a, b) => a - b);
    const destroyedItems = [];
    const poolTemplates = [];
    let intact = true;
    for (const idx of removedIndexes) {
      const sh = sheetsList[idx];
      const localItems = getPlacedSheetItems(sh.rects, idToItem);
      if (localItems.length !== (sh.rects || []).length) { intact = false; break; }
      destroyedItems.push(...localItems);
      poolTemplates.push(buildLocalSheetTypeFromPlacedSheet(sh, idx));
    }
    if (!intact || destroyedItems.length === 0 || destroyedItems.length > 56) continue;

    // Dołóż ewentualne pominięte formatki — ALNS automatycznie próbuje je wchłonąć
    const skippedItems = getSkippedItems(current);
    const repairItemsBase = skippedItems.concat(destroyedItems);

    let orderedItems;
    if (rIdx === 0) {
      orderedItems = repairItemsBase.slice().sort((a, b) => (b.w * b.h) - (a.w * a.h));
    } else if (rIdx === 1) {
      orderedItems = repairItemsBase.slice().sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || (b.w * b.h) - (a.w * a.h));
    } else if (rIdx === 2) {
      // Skipped i trudne (wysoki aspect ratio / zablokowane usłojenie) pierwsze
      const hardness = (it) => {
        const aspect = Math.max(it.w || 1, it.h || 1) / Math.max(1, Math.min(it.w || 1, it.h || 1));
        const grainLock = (it.grain && it.grain !== 'any' && it.grain !== 'none') ? 1.35 : 1;
        return (it.w || 0) * (it.h || 0) * Math.min(2.2, 0.8 + aspect * 0.25) * grainLock;
      };
      orderedItems = skippedItems.concat(destroyedItems.slice().sort((a, b) => hardness(b) - hardness(a)));
    } else {
      orderedItems = repairItemsBase.slice().sort((a, b) => ((b.w || 0) + (b.h || 0)) - ((a.w || 0) + (a.h || 0)) || (b.w * b.h) - (a.w * a.h));
    }

    const poolOrder = (rng() < 0.5) ? poolTemplates.slice() : poolTemplates.slice().reverse();
    let repaired = null;
    if (!panelSawStrict2Stage && rIdx === 1) {
      const mixed = cutlistGuillotineMultiSheetMixedPack(orderedItems, poolOrder, kerf, {
        firstCutDirection: getFirstCutDirection(),
        target: packTarget
      });
      if (mixed && Array.isArray(mixed.sheets) && mixed.sheets.length > 0) repaired = mixed;
    } else if (panelSawStrict2Stage && (rIdx === 1 || rIdx === 3) && typeof strict2StageStripPack === 'function' && poolOrder.every(p => p.w === poolOrder[0].w && p.h === poolOrder[0].h)) {
      const forcedStage = rIdx === 1 ? 'horizontal' : 'vertical';
      const sPacked = strict2StageStripPack(orderedItems, poolOrder[0].w, poolOrder[0].h, kerf, forcedStage, poolOrder.length, { target: packTarget });
      if (sPacked && Array.isArray(sPacked.sheets) && sPacked.sheets.length > 0) {
        sPacked.sheets.forEach((sh, i) => {
          const tpl = poolOrder[i] || poolOrder[0];
          if (tpl && tpl.id != null) sh.sourceSheetId = tpl.id;
          if (tpl && tpl.name) sh.sourceSheetName = tpl.name;
          if (tpl && tpl.type) sh.sourceSheetType = tpl.type;
          sh.sourceSheetDims = `${sh.sheetW}×${sh.sheetH}`;
        });
        repaired = sPacked;
      }
    } else {
      repaired = runGreedyMultiSheetPass(orderedItems, poolOrder, kerf);
    }

    if (!repaired || !Array.isArray(repaired.sheets) || repaired.sheets.length === 0) continue;

    const candidateSheets = sheetsList.filter((_, idx) => !removedSet.has(idx));
    candidateSheets.splice(removedIndexes[0], 0, ...repaired.sheets);
    if (!isFeasible(candidateSheets)) continue;

    const candSkipped = countSkipped(candidateSheets);
    if (candSkipped > (current.skipped || 0)) continue;

    const candidate = summarizeOptimizationResult({
      ...current,
      sheets: candidateSheets,
      skipped: candSkipped,
      searchKey: `${current.searchKey || 'alns'}|alns-d${dIdx}r${rIdx}`
    }, originalSheetsCount);
    candidate.searchKey = `${current.searchKey || 'alns'}|alns-d${dIdx}r${rIdx}`;

    const bestWinner = compareStrict2StageResults(best, candidate);
    if (bestWinner === candidate && (candSkipped < (best.skipped || 0) || isWorkshopQualityNotWorse(best, candidate))) {
      best = candidate;
      current = candidate;
      destroyWeights[dIdx] += 4.0;
      repairWeights[rIdx] += 4.0;
      continue;
    }

    const curWinner = compareStrict2StageResults(current, candidate);
    if (curWinner === candidate) {
      current = candidate;
      destroyWeights[dIdx] += 2.0;
      repairWeights[rIdx] += 2.0;
      continue;
    }

    // Kontrolowana akceptacja Simulated Annealing (tylko przy równej liczbie pominiętych i płyt)
    if (candSkipped === (current.skipped || 0) && candidate.sheets.length === current.sheets.length) {
      const temp = temperatureStart * Math.pow(cooling, iter);
      const deltaWaste = (candidate.totalWasteArea || 0) - (current.totalWasteArea || 0);
      if (deltaWaste > 0 && temp > 1 && rng() < Math.exp(-deltaWaste / temp)) {
        current = candidate;
        destroyWeights[dIdx] += 0.8;
        repairWeights[rIdx] += 0.8;
      }
    }
  }

  return best;
}

// NOWE: Główna funkcja optymalizacji dla wielu płyt o różnych wymiarach
function optimizeForMultipleSheets(itemsToPlace, sheetTypes, kerf, options = {}) {
  const optimizeStartedAt = getSolverNowMs();
  const previousTimingAccumulator = optimizationTimingAccumulator;
  const rootTimingAccumulator = createOptimizationTimingAccumulator();
  optimizationTimingAccumulator = rootTimingAccumulator;

  // Punkt 1: Asymetryczny obrzyn trimPerEdge (L/P/G/D) — dokładne rzutowanie na wnętrze arkusza bez przybliżeń!
  const effectiveTrimObj = getEffectiveTrimPerEdge(typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0);
  const useAsymmetricTrim = !options._innerTrimApplied && isAsymmetricTrimPerEdge(effectiveTrimObj);
  if (useAsymmetricTrim) {
    const tL = roundDim(effectiveTrimObj.l);
    const tR = roundDim(effectiveTrimObj.r);
    const tT = roundDim(effectiveTrimObj.t);
    const tB = roundDim(effectiveTrimObj.b);
    const origSheetById = new Map();
    const innerSheets = (Array.isArray(sheetTypes) ? sheetTypes : []).map((st, idx) => {
      if (!st || !(st.w > tL + tR) || !(st.h > tT + tB)) return null;
      const innerId = st.id != null ? String(st.id) : `asym-${idx}`;
      origSheetById.set(innerId, { sw: roundDim(st.w), sh: roundDim(st.h) });
      return {
        ...st,
        id: innerId,
        w: roundDim(st.w - tL - tR),
        h: roundDim(st.h - tT - tB),
        _origSw: roundDim(st.w),
        _origSh: roundDim(st.h)
      };
    }).filter(Boolean);
    const prevTrimScalar = sheetTrimMm;
    const prevTrimPerEdge = { ...sheetTrimPerEdge };
    try {
      sheetTrimMm = 0;
      sheetTrimPerEdge = { l: 0, r: 0, t: 0, b: 0 };
      const innerRes = optimizeForMultipleSheets(itemsToPlace, innerSheets, kerf, { ...options, _innerTrimApplied: true });
      if (innerRes && Array.isArray(innerRes.sheets)) {
        for (const sh of innerRes.sheets) {
          const origMeta = (sh.sourceSheetId != null && origSheetById.get(String(sh.sourceSheetId)))
            || { sw: roundDim(sh.sheetW + tL + tR), sh: roundDim(sh.sheetH + tT + tB) };
          translatePlacedSheetByTrimOffset(sh, origMeta.sw, origMeta.sh, effectiveTrimObj);
        }
        return summarizeOptimizationResult(innerRes, sheetTypes.length);
      }
      return innerRes;
    } finally {
      sheetTrimMm = prevTrimScalar;
      sheetTrimPerEdge = prevTrimPerEdge;
      optimizationTimingAccumulator = previousTimingAccumulator;
    }
  }

  try {

  const rawItemsInput = options && options.edgeThicknessMm > 0
    ? applyEdgeCompensationToItems(itemsToPlace, options.edgeThicknessMm)
    : itemsToPlace;
  const sortedSheets = [...sheetTypes].sort((a, b) => (b.w * b.h) - (a.w * a.h));
  const sortedItems = [...rawItemsInput].sort((a, b) => (b.w * b.h) - (a.w * a.h));
  const silent = !!(options && options.silent);

  if (sortedItems.length === 0 || sortedSheets.length === 0) {
    const emptyResult = summarizeOptimizationResult({
      sheets: [],
      skipped: sortedItems.length
    }, sheetTypes.length);
    recordOptimizationTiming('optimizeForMultipleSheets', getSolverNowMs() - optimizeStartedAt);
    emptyResult.optimizationTiming = snapshotOptimizationTimingAccumulator(rootTimingAccumulator);
    return emptyResult;
  }

  const problemSize = sortedItems.length * Math.max(1, sortedSheets.length);
  const requestedMode = normalizeOptimizationMode(options && (options.mode ?? options.profile ?? options.optimizationMode ?? optimizationMode));
  const profile = resolveOptimizationProfile(problemSize, sortedItems.length, sortedSheets.length, requestedMode);
  setActiveOptimizationProfile(profile);
  const explicitDeepMode = requestedMode === 'deep';
  const adaptiveMediumProblem = problemSize >= (explicitDeepMode ? 280 : 140)
    || sortedItems.length >= (explicitDeepMode ? 60 : 32)
    || sortedSheets.length >= (explicitDeepMode ? 8 : 5);
  const adaptiveLargeProblem = problemSize >= (explicitDeepMode ? 560 : 220)
    || sortedItems.length >= (explicitDeepMode ? 100 : 48)
    || sortedSheets.length >= (explicitDeepMode ? 12 : 8);
  const adaptiveHugeProblem = problemSize >= (explicitDeepMode ? 1200 : 460)
    || sortedItems.length >= (explicitDeepMode ? 160 : 84)
    || sortedSheets.length >= (explicitDeepMode ? 20 : 14);

  const target = getOptimizationTarget();
  const wasteTarget = target === 'waste';
  const sheetsTarget = target === 'sheets';
  const productionTarget = target === 'production';
  const remnantsTarget = target === 'remnants';
  const wasteSearchProfile = OPTIMIZATION_PROFILE_PRESETS.deep;
  const variantBiasEnabled = explicitDeepMode;
  let maxItemVariants = Math.min(8, profile.maxItemVariants + (variantBiasEnabled ? (wasteTarget ? 2 : ((remnantsTarget || productionTarget) ? 1 : 0)) : 0));
  let maxSheetVariants = Math.min(6, profile.maxSheetVariants + (variantBiasEnabled ? ((wasteTarget || sheetsTarget || productionTarget) ? 1 : 0) : 0));
  if (adaptiveMediumProblem) {
    maxItemVariants = Math.max(1, Math.min(maxItemVariants, adaptiveLargeProblem ? (adaptiveHugeProblem ? 1 : 2) : 3));
    maxSheetVariants = Math.max(1, Math.min(maxSheetVariants, adaptiveLargeProblem ? (adaptiveHugeProblem ? 1 : 2) : 2));
  }
  if (adaptiveLargeProblem) {
    maxItemVariants = Math.max(1, Math.min(maxItemVariants, adaptiveHugeProblem ? 1 : 2));
    maxSheetVariants = Math.max(1, Math.min(maxSheetVariants, adaptiveHugeProblem ? 1 : 2));
  }
  const useDeepImprovementLimits = explicitDeepMode && (wasteTarget || remnantsTarget || productionTarget);
  const strictLocalProblemLimit = useDeepImprovementLimits ? Math.max(profile.localSearchMaxProblemSize, wasteSearchProfile.localSearchMaxProblemSize) : profile.localSearchMaxProblemSize;
  const strictLocalItemLimit = useDeepImprovementLimits ? Math.max(profile.localSearchMaxItems, wasteSearchProfile.localSearchMaxItems) : profile.localSearchMaxItems;
  const strictClusterProblemLimit = useDeepImprovementLimits ? Math.max(profile.clusterRepackMaxProblemSize, wasteSearchProfile.clusterRepackMaxProblemSize) : profile.clusterRepackMaxProblemSize;
  const strictClusterItemLimit = useDeepImprovementLimits ? Math.max(profile.clusterRepackMaxItems, wasteSearchProfile.clusterRepackMaxItems) : profile.clusterRepackMaxItems;
  const allowStrictCompaction = !adaptiveLargeProblem && sortedItems.length <= 120 && sortedSheets.length <= 14;
  // Włącz poprawki międzyarkuszowe (relokacje, pair-repack, cluster-repack) dla WSZYSTKICH trybów (cutlist-multi i strict-2stage),
  // nie tylko dla strict-2stage.
  const enableStrictLocalSearch = !adaptiveHugeProblem && (profile.enableLocalSearch || wasteTarget || remnantsTarget || productionTarget || sheetsTarget) && problemSize <= Math.max(strictLocalProblemLimit, 360) && sortedItems.length <= Math.max(strictLocalItemLimit, 90);
  const enableStrictClusterRepack = !adaptiveHugeProblem && (profile.enableClusterRepack || wasteTarget || remnantsTarget || productionTarget || sheetsTarget) && problemSize <= Math.max(strictClusterProblemLimit, 420) && sortedItems.length <= Math.max(strictClusterItemLimit, 110);
  const itemVariants = buildItemOrderVariants(sortedItems).slice(0, maxItemVariants);
  const sheetVariants = buildSheetOrderVariants(sortedSheets).slice(0, maxSheetVariants);
  let bestResult = null;
  const evaluatedCandidates = [];
  const optimizationBudgetMs = explicitDeepMode ? 150000 : (profile.resolvedMode === 'fast' ? 20000 : 45000);
  const optimizationDeadlineMs = optimizeStartedAt + optimizationBudgetMs;
  let optimizationTimeBudgetReached = false;
  let provenOptimalEarlyStop = false;

  const effectiveTrimMm = roundDim(Math.max(0, Number(typeof sheetTrimMm !== 'undefined' ? sheetTrimMm : 0) || 0));
  const lowerBounds = computeCuttingLowerBounds(sortedItems, sortedSheets, kerf, effectiveTrimMm);

  if (!silent && adaptiveLargeProblem) {
    console.log('Aktywny bezpiecznik wydajności: ograniczam warianty i ciężkie poprawki lokalne dla większego zlecenia.');
  }

  // Addytywny kandydat wieloarkuszowy: dokładny 1D Strip Knapsack DP (dla zleceń powtarzalnych, do 24 grup)
  if (!adaptiveHugeProblem && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
    try {
      const exactPatternCandidate = runExactPatternMultiSheetPass(sortedItems, sortedSheets, kerf, effectiveTrimMm, optimizationDeadlineMs);
      if (exactPatternCandidate) {
        exactPatternCandidate.requestedOptimizationMode = profile.requestedMode;
        exactPatternCandidate.resolvedOptimizationMode = profile.resolvedMode;
        exactPatternCandidate.optimizationProfileName = profile.name;
        evaluatedCandidates.push(exactPatternCandidate);
        bestResult = compareStrict2StageResults(bestResult, exactPatternCandidate);
      }
    } catch (e) {
      recordSolverDiagnostic('exact-1d-pattern-dp', e);
      console.warn('[exact-1d-pattern-dp] błąd:', e && e.message ? e.message : e);
    }
  }

  // Addytywny kandydat Gilmore–Gomory / Dual-Price Column Generation (czysty JS, działa też offline)
  if (!adaptiveHugeProblem && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
    try {
      const cgCandidate = runColumnGenerationMultiSheetPass(sortedItems, sortedSheets, kerf, effectiveTrimMm, optimizationDeadlineMs);
      if (cgCandidate) {
        cgCandidate.requestedOptimizationMode = profile.requestedMode;
        cgCandidate.resolvedOptimizationMode = profile.resolvedMode;
        cgCandidate.optimizationProfileName = profile.name;
        evaluatedCandidates.push(cgCandidate);
        bestResult = compareStrict2StageResults(bestResult, cgCandidate);
      }
    } catch (e) {
      recordSolverDiagnostic('column-gen-dual', e);
      console.warn('[column-gen-dual] błąd:', e && e.message ? e.message : e);
    }
  }

  // Addytywny kandydat LP Two-Phase Simplex Gilmore–Gomory (jednolite I mieszane pule arkuszy, do 64 grup)
  if (!adaptiveHugeProblem && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
    try {
      const lpCandidate = runLpColumnGenerationMultiSheetPass(sortedItems, sortedSheets, kerf, effectiveTrimMm, optimizationDeadlineMs);
      if (lpCandidate) {
        lpCandidate.requestedOptimizationMode = profile.requestedMode;
        lpCandidate.resolvedOptimizationMode = profile.resolvedMode;
        lpCandidate.optimizationProfileName = profile.name;
        evaluatedCandidates.push(lpCandidate);
        if (lpCandidate.lpLowerBoundSheets > (lowerBounds.lowerBoundSheets || 0) && lpCandidate.lpLowerBoundSheets <= sortedSheets.length) {
          lowerBounds.lpLowerBoundSheets = lpCandidate.lpLowerBoundSheets;
        }
        bestResult = compareStrict2StageResults(bestResult, lpCandidate);
      }
    } catch (e) {
      recordSolverDiagnostic('lp-colgen-simplex', e);
      console.warn('[lp-colgen-simplex] błąd:', e && e.message ? e.message : e);
    }
  }

  // Hybrydowy kandydat globalny: pełny wieloarkuszowy cutlistGuillotinePack (90 kombinacji sort×fit×split)
  // dla jednolitych ORAZ mieszanych wymiarów płyt (wyłącznie poza ścisłym trybem strict-2stage).
  if (!panelSawStrict2Stage && !isSolverTimeBudgetExpired(optimizationDeadlineMs) && sortedItems.length <= 450) {
    try {
      const firstSheetDef = sortedSheets[0];
      const allUniformSheets = firstSheetDef && sortedSheets.every(s =>
        Math.abs((Number(s.w) || 0) - (Number(firstSheetDef.w) || 0)) <= 0.01 &&
        Math.abs((Number(s.h) || 0) - (Number(firstSheetDef.h) || 0)) <= 0.01
      );
      if (allUniformSheets && firstSheetDef.w > 0 && firstSheetDef.h > 0) {
        const globalCutlistRaw = cutlistGuillotinePack(sortedItems, firstSheetDef.w, firstSheetDef.h, kerf, {
          maxSheets: sortedSheets.length,
          firstCutDirection: getFirstCutDirection(),
          target
        });
        const globalSheets = (globalCutlistRaw && Array.isArray(globalCutlistRaw.sheets))
          ? globalCutlistRaw.sheets.filter(sh => sh && Array.isArray(sh.rects) && sh.rects.length > 0)
          : [];
        if (globalSheets.length > 0) {
          globalSheets.forEach((sh, idx) => {
            sh.strategy = 'cutlist-freerect';
            sh.solverFamily = 'cutlist';
            const src = sortedSheets[idx] || firstSheetDef;
            if (src) {
              if (src.id != null) sh.sourceSheetId = src.id;
              if (src.name) sh.sourceSheetName = src.name;
              if (src.type) sh.sourceSheetType = src.type;
              sh.sourceSheetDims = `${src.w}×${src.h}`;
            }
            calculateWastes(sh, kerf);
            rebuildCutPlanFromLayout(sh);
          });
          const allGlobalSheetsFeasible = globalSheets.every(
            sh => validateSheetPhysicalFeasibility(sh, kerf, { requireGuillotinePlan: true }).length === 0
          );
          if (allGlobalSheetsFeasible) {
            const globalNormalized = summarizeOptimizationResult({
              sheets: globalSheets,
              skipped: Math.max(0, Number(globalCutlistRaw.skipped) || 0),
              searchKey: `global-cutlist-freerect|${globalCutlistRaw.cutlistPass || 'multi'}`,
              requestedOptimizationMode: profile.requestedMode,
              resolvedOptimizationMode: profile.resolvedMode,
              optimizationProfileName: profile.name
            }, sheetTypes.length);
            globalNormalized.searchKey = globalNormalized.searchKey || 'global-cutlist-freerect';
            evaluatedCandidates.push(globalNormalized);
            bestResult = compareStrict2StageResults(bestResult, globalNormalized);
          }
        }
      } else if (sortedSheets.length >= 1) {
        // Mieszane wymiary płyt (np. całe + połówki/ćwiartki): uruchom gilotynę CutList na kilku kolejnościach arkuszy
        const mixedOrders = sheetVariants.slice(0, Math.min(3, sheetVariants.length));
        for (const sheetVariant of mixedOrders) {
          if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
            optimizationTimeBudgetReached = true;
            break;
          }
          const mixedRaw = cutlistGuillotineMultiSheetMixedPack(sortedItems, sheetVariant.sheets, kerf, {
            firstCutDirection: getFirstCutDirection(),
            target
          });
          if (!mixedRaw || !Array.isArray(mixedRaw.sheets) || mixedRaw.sheets.length === 0) continue;
          const allMixedFeasible = mixedRaw.sheets.every(
            sh => validateSheetPhysicalFeasibility(sh, kerf, { requireGuillotinePlan: true }).length === 0
          );
          if (!allMixedFeasible) continue;
          const mixedNormalized = summarizeOptimizationResult({
            sheets: mixedRaw.sheets,
            skipped: Math.max(0, Number(mixedRaw.skipped) || 0),
            searchKey: `global-cutlist-mixed|${sheetVariant.name}|${mixedRaw.cutlistPass || 'multi'}`,
            requestedOptimizationMode: profile.requestedMode,
            resolvedOptimizationMode: profile.resolvedMode,
            optimizationProfileName: profile.name
          }, sheetTypes.length);
          mixedNormalized.searchKey = mixedNormalized.searchKey || `global-cutlist-mixed|${sheetVariant.name}`;
          evaluatedCandidates.push(mixedNormalized);
          bestResult = compareStrict2StageResults(bestResult, mixedNormalized);
        }
      }
    } catch (e) {
      console.warn('[hybrid-global-cutlist] błąd:', e && e.message ? e.message : e);
    }
  }

  for (const itemVariant of itemVariants) {
    if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
      optimizationTimeBudgetReached = true;
      break;
    }
    for (const sheetVariant of sheetVariants) {
      if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        optimizationTimeBudgetReached = true;
        break;
      }
      const candidate = runGreedyMultiSheetPass(itemVariant.items, sheetVariant.sheets, kerf);
      candidate.searchKey = `${itemVariant.name}|${sheetVariant.name}`;
      candidate.requestedOptimizationMode = profile.requestedMode;
      candidate.resolvedOptimizationMode = profile.resolvedMode;
      candidate.optimizationProfileName = profile.name;

      let normalized = summarizeOptimizationResult(candidate, sheetTypes.length);
      normalized.searchKey = normalized.searchKey || candidate.searchKey;

      evaluatedCandidates.push(normalized);
      bestResult = compareStrict2StageResults(bestResult, normalized);
      // Early stopping: dla celu 'sheets' przerwij nadmiarowe restarty, jeśli osiągnęliśmy
      // udowodnione dolne oszacowanie L0 bez pominiętych formatek.
      if (sheetsTarget && bestResult && bestResult.skipped === 0 && lowerBounds.lowerBoundSheets > 0 && (bestResult.usedSheetsCount || 0) <= lowerBounds.lowerBoundSheets && evaluatedCandidates.length >= 2) {
        provenOptimalEarlyStop = true;
        break;
      }
      if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        optimizationTimeBudgetReached = true;
        break;
      }
    }
    if (optimizationTimeBudgetReached || provenOptimalEarlyStop) break;
  }

  // Jeśli nadal zostały pominięte formatki — uruchom komercyjny przebieg ratunkowy:
  // (skipped-first, wstawienie w wolne płyty, bezpośrednie przepakowanie, wymiana 1-za-1 i pair-repack).
  if (bestResult && (bestResult.skipped || 0) > 0 && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
    try {
      const rescued = tryRescueSkippedItemsAcrossSheets(bestResult, sortedItems, sortedSheets, kerf, {
        timeBudgetDeadlineMs: optimizationDeadlineMs,
        target
      });
      if (rescued && (rescued.skipped || 0) <= (bestResult.skipped || 0)) {
        rescued.requestedOptimizationMode = profile.requestedMode;
        rescued.resolvedOptimizationMode = profile.resolvedMode;
        rescued.optimizationProfileName = profile.name;
        evaluatedCandidates.push(rescued);
        bestResult = compareStrict2StageResults(bestResult, rescued);
      }
    } catch (e) {
      console.warn('[skipped-rescue] błąd:', e && e.message ? e.message : e);
    }
  }

  if (!optimizationTimeBudgetReached && evaluatedCandidates.length > 0 && (allowStrictCompaction || enableStrictLocalSearch || enableStrictClusterRepack)) {
    const rankedCandidates = evaluatedCandidates.slice().sort((a, b) => {
      const preferred = compareStrict2StageResults(a, b);
      return preferred === a ? -1 : (preferred === b ? 1 : 0);
    });
    const improvementCandidateLimit = explicitDeepMode ? 3 : (profile.resolvedMode === 'fast' ? 1 : 2);
    const improvementCandidates = rankedCandidates.slice(0, Math.min(improvementCandidateLimit, rankedCandidates.length));
    for (const baseCandidate of improvementCandidates) {
      if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        optimizationTimeBudgetReached = true;
        break;
      }
      let improved = baseCandidate;
      const baseSearchKey = baseCandidate && baseCandidate.searchKey ? baseCandidate.searchKey : '';

      if (allowStrictCompaction && improved && Array.isArray(improved.sheets) && improved.sheets.length >= 2) {
        improved = compactStrictMultiSheetSolution(improved, sortedItems, kerf);
        improved.searchKey = improved.searchKey || baseSearchKey;
      }

      if (improved && Array.isArray(improved.sheets) && improved.sheets.length >= 2 && (enableStrictLocalSearch || enableStrictClusterRepack)) {
        if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
          optimizationTimeBudgetReached = true;
          break;
        }
        improved = localImproveStrictMultiSheetSolution(improved, sortedItems, sortedSheets, kerf, {
          ...(options || {}),
          enableLocalSearch: enableStrictLocalSearch,
          enableClusterRepack: enableStrictClusterRepack,
          localSearchRounds: (useDeepImprovementLimits && (wasteTarget || productionTarget)) ? (profile.localSearchRounds + 1) : profile.localSearchRounds,
          clusterOnlyRounds: (useDeepImprovementLimits && (wasteTarget || productionTarget)) ? (profile.clusterOnlyRounds + 1) : profile.clusterOnlyRounds,
          timeBudgetDeadlineMs: optimizationDeadlineMs
        });
        improved.searchKey = improved.searchKey || baseSearchKey;
      }

      if (improved && (improved.skipped || 0) > 0 && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        try {
          const rescuedAfter = tryRescueSkippedItemsAcrossSheets(improved, sortedItems, sortedSheets, kerf, {
            timeBudgetDeadlineMs: optimizationDeadlineMs,
            target
          });
          if (rescuedAfter) {
            improved = compareStrict2StageResults(improved, rescuedAfter);
          }
        } catch (e) {
          console.warn('[skipped-rescue-post] błąd:', e && e.message ? e.message : e);
        }
      }

      bestResult = compareStrict2StageResults(bestResult, improved);
      if (bestResult && isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        optimizationTimeBudgetReached = true;
        break;
      }
    }
  }

  // Finalny etap metaheurystyki ALNS (Adaptive Large Neighborhood Search z SA) + pętla ratunkowa po ALNS
  if (bestResult && Array.isArray(bestResult.sheets) && bestResult.sheets.length >= 2 && !adaptiveHugeProblem && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
    const alnsRounds = (explicitDeepMode && (bestResult.skipped || 0) > 0) ? 2 : 1;
    for (let alnsRound = 0; alnsRound < alnsRounds; alnsRound++) {
      if (isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
        optimizationTimeBudgetReached = true;
        break;
      }
      try {
        const alnsIterations = explicitDeepMode ? 18 : (profile.resolvedMode === 'fast' ? 6 : 10);
        const alnsImproved = runAlnsMultiSheetImprovement(bestResult, sortedItems, sortedSheets, kerf, {
          iterations: alnsIterations,
          maxDurationMs: explicitDeepMode ? 3000 : (profile.resolvedMode === 'fast' ? 700 : 1500),
          timeBudgetDeadlineMs: optimizationDeadlineMs,
          target
        });
        if (alnsImproved) {
          bestResult = compareStrict2StageResults(bestResult, alnsImproved);
        }
        // Jeśli po ALNS nadal są pominięte formatki, ponów przebieg ratunkowy na odblokowanej przestrzeni!
        if (bestResult && (bestResult.skipped || 0) > 0 && !isSolverTimeBudgetExpired(optimizationDeadlineMs)) {
          const prevSkipped = bestResult.skipped || 0;
          const rescuedPostAlns = tryRescueSkippedItemsAcrossSheets(bestResult, sortedItems, sortedSheets, kerf, {
            timeBudgetDeadlineMs: optimizationDeadlineMs,
            target
          });
          if (rescuedPostAlns) {
            bestResult = compareStrict2StageResults(bestResult, rescuedPostAlns);
          }
          if ((bestResult.skipped || 0) === 0 || (bestResult.skipped || 0) >= prevSkipped) break;
        } else {
          break;
        }
      } catch (e) {
        recordSolverDiagnostic('alns', e);
        console.warn('[alns] błąd:', e && e.message ? e.message : e);
        break;
      }
    }
  }

  // Gwarancja awaryjna: jeśli wszystkie wcześniejsze etapy przekroczyły budżet albo zwróciły null,
  // uruchom pojedynczy szybki przebieg bazowy, żeby duże zlecenie nigdy nie wróciło puste.
  if (!bestResult && sortedItems.length > 0 && sortedSheets.length > 0) {
    try {
      const emergencyCandidate = runGreedyMultiSheetPass(sortedItems, sortedSheets, kerf);
      emergencyCandidate.searchKey = 'emergency-greedy-fallback';
      emergencyCandidate.requestedOptimizationMode = profile.requestedMode;
      emergencyCandidate.resolvedOptimizationMode = profile.resolvedMode;
      emergencyCandidate.optimizationProfileName = profile.name;
      bestResult = summarizeOptimizationResult(emergencyCandidate, sheetTypes.length);
      optimizationTimeBudgetReached = true;
    } catch (e) {
      recordSolverDiagnostic('emergency-greedy-fallback', e);
    }
  }

  const finalResult = summarizeOptimizationResult(bestResult || {
    sheets: [],
    skipped: sortedItems.length,
    searchKey: 'empty',
    requestedOptimizationMode: profile.requestedMode,
    resolvedOptimizationMode: profile.resolvedMode,
    optimizationProfileName: profile.name
  }, sheetTypes.length);
  finalResult.requestedOptimizationMode = finalResult.requestedOptimizationMode || profile.requestedMode;
  finalResult.resolvedOptimizationMode = finalResult.resolvedOptimizationMode || profile.resolvedMode;
  finalResult.optimizationProfileName = finalResult.optimizationProfileName || profile.name;
  if (optimizationTimeBudgetReached) {
    finalResult.optimizationTimeBudgetReached = true;
    finalResult.optimizationTimeBudgetMs = optimizationBudgetMs;
  }
  finalResult.lowerBoundSheets = lowerBounds.lowerBoundSheets;
  if (lowerBounds.lpLowerBoundSheets > 0) {
    finalResult.lpLowerBoundSheets = lowerBounds.lpLowerBoundSheets;
  }
  finalResult.optimalityGapSheets = (finalResult.skipped === 0 && lowerBounds.lowerBoundSheets > 0)
    ? Math.max(0, (finalResult.usedSheetsCount || 0) - lowerBounds.lowerBoundSheets)
    : null;
  finalResult.isProvenOptimalSheetCount = !!(
    finalResult.skipped === 0 &&
    lowerBounds.lowerBoundSheets > 0 &&
    (finalResult.usedSheetsCount || 0) === lowerBounds.lowerBoundSheets
  );
  finalResult.optimalityStatus = finalResult.isProvenOptimalSheetCount
    ? 'proven-optimal'
    : (optimizationTimeBudgetReached
      ? 'heuristic-budget-limited'
      : ((finalResult.skipped || 0) > 0 ? 'heuristic-incomplete' : 'heuristic'));
  if (finalResult && Array.isArray(finalResult.sheets)) {
    for (const sh of finalResult.sheets) {
      try {
        normalizeSheetOrientationForBaseEdge(sh, kerf);
      } catch (err) {
        recordSolverDiagnostic('normalizeSheetOrientationForBaseEdge', err);
      }
    }
  }
  recordOptimizationTiming('optimizeForMultipleSheets', getSolverNowMs() - optimizeStartedAt);
  finalResult.optimizationTiming = snapshotOptimizationTimingAccumulator(rootTimingAccumulator);

  if (!silent) {
    console.log(`Wynik: ${finalResult.usedSheetsCount} płyt, ${finalResult.skipped} pominiętych, wykorzystanie: ${finalResult.utilization}%`);
    try {
      const profileLabel = finalResult.requestedOptimizationMode !== finalResult.resolvedOptimizationMode
        ? `${finalResult.requestedOptimizationMode}→${finalResult.resolvedOptimizationMode}`
        : `${finalResult.resolvedOptimizationMode}`;
      if (profileLabel) console.log(`Profil optymalizacji: ${profileLabel}`);
      if (finalResult.searchKey) console.log(`Wybrany przebieg optymalizacji: ${finalResult.searchKey}`);
      if (finalResult.optimizationTiming) console.log('Timingi optymalizacji:', finalResult.optimizationTiming);
    } catch (err) {
      recordSolverDiagnostic('optimizeForMultipleSheets.log', err);
    }
  }

  return finalResult;
  } finally {
    optimizationTimingAccumulator = previousTimingAccumulator;
  }
}

// NOWE: Funkcje do sugerowania płyt
function showSuggestedSheet(skippedCount) {
  const suggestion = calculateSuggestedSheet(skippedCount);
  if (suggestion) {
    const suggestedSheetText = el('suggestedSheetText');
    const suggestedSheet = el('suggestedSheet');
    suggestedSheetSize = suggestion;
    if (suggestedSheetText) suggestedSheetText.textContent = `${suggestion.w} × ${suggestion.h} mm (${suggestion.name})`;
    if (suggestedSheet) suggestedSheet.style.display = 'block';
  }
}

function hideSuggestedSheet() {
  const suggestedSheet = el('suggestedSheet');
  if (suggestedSheet) suggestedSheet.style.display = 'none';
  suggestedSheetSize = null;
}

function buildOptimizationDebugSummary(result) {
  const normalized = summarizeOptimizationResult(result, result && result.originalSheetsCount);
  return {
    optimizationTarget: getOptimizationTarget(),
    requestedOptimizationMode: normalized.requestedOptimizationMode || '',
    resolvedOptimizationMode: normalized.resolvedOptimizationMode || '',
    optimizationProfileName: normalized.optimizationProfileName || '',
    usedSheetsCount: normalized.usedSheetsCount || 0,
    skipped: normalized.skipped || 0,
    utilization: normalized.utilization,
    totalScrapArea: roundDim(normalized.totalScrapArea || 0),
    totalUsableArea: roundDim(normalized.totalUsableArea || 0),
    totalUsableRemnantScore: roundDim(normalized.totalUsableRemnantScore || 0),
    totalPanelSawPenalty: roundDim(normalized.totalPanelSawPenalty || 0),
    totalOrientationMixPenalty: roundDim(normalized.totalOrientationMixPenalty || 0),
    totalStripMixPenalty: roundDim(normalized.totalStripMixPenalty || 0),
    totalStripPurityScore: roundDim(normalized.totalStripPurityScore || 0),
    totalOrientationSeriesScore: roundDim(normalized.totalOrientationSeriesScore || 0),
    familyBandSplitPenalty: roundDim(normalized.familyBandSplitPenalty || 0),
    familyBandCohesionScore: roundDim(normalized.familyBandCohesionScore || 0),
    sharedBandFragmentPenalty: roundDim(normalized.sharedBandFragmentPenalty || 0),
    sharedBandMergeScore: roundDim(normalized.sharedBandMergeScore || 0),
    largeRectIsolationPenalty: roundDim(normalized.largeRectIsolationPenalty || 0),
    largeRectBandSharingScore: roundDim(normalized.largeRectBandSharingScore || 0),
    strictSheetCount: normalized.strictSheetCount || 0,
    nonStrictSheetCount: normalized.nonStrictSheetCount || 0,
    totalCutSteps: normalized.totalCutSteps || 0,
    totalSetups: normalized.totalSetups || 0,
    totalDirectionChanges: normalized.totalDirectionChanges || 0,
    totalCutLengthMm: roundDim(normalized.totalCutLengthMm || 0),
    totalWasteFragmentationPenalty: roundDim(normalized.totalWasteFragmentationPenalty || 0),
    totalUnderfilledSheetPenalty: roundDim(normalized.totalUnderfilledSheetPenalty || 0),
    totalVarietyPenalty: roundDim(normalized.totalVarietyPenalty || 0),
    totalSeriesScore: roundDim(normalized.totalSeriesScore || 0),
    firstSheetUsedArea: roundDim(normalized.firstSheetUsedArea || 0),
    firstSheetRectCount: normalized.firstSheetRectCount || 0,
    firstSheetFill: roundDim(normalized.firstSheetFill || 0),
    closedSheetCount: normalized.closedSheetCount || 0,
    tailUsedArea: roundDim(normalized.tailUsedArea || 0),
    tailFillPenalty: roundDim(normalized.tailFillPenalty || 0),
    weakestSheetUsedArea: roundDim(normalized.weakestSheetUsedArea || 0),
    weakestSheetFill: roundDim(normalized.weakestSheetFill || 0),
    fillSpreadPenalty: roundDim(normalized.fillSpreadPenalty || 0),
    concentrationScore: roundDim(normalized.concentrationScore || 0),
    searchKey: normalized.searchKey || '',
    optimizationTiming: normalized.optimizationTiming || null
  };
}

function normalizeBenchmarkModes(modes) {
  const rawModes = Array.isArray(modes) ? modes : [modes];
  const normalized = [];
  const seen = new Set();
  for (const mode of rawModes) {
    const normalizedMode = normalizeOptimizationMode(mode);
    if (seen.has(normalizedMode)) continue;
    seen.add(normalizedMode);
    normalized.push(normalizedMode);
  }
  return normalized.length > 0 ? normalized : OPTIMIZATION_BENCHMARK_DEFAULT_MODES.slice();
}

function describeCurrentOptimizationProfile(mode = null) {
  expandGroupsToItems();
  const requestedMode = mode == null ? optimizationMode : mode;
  const itemCount = Array.isArray(items) ? items.length : 0;
  const sheetCount = Array.isArray(availableSheets) ? availableSheets.length : 0;
  const problemSize = itemCount * Math.max(1, sheetCount);
  return resolveOptimizationProfile(problemSize, itemCount, sheetCount, requestedMode);
}

function benchmarkCurrentOptimization(runs = 3, mode = null) {
  expandGroupsToItems();
  const repeatCount = Math.max(1, Math.min(10, Math.round(Number(runs) || 1)));
  const requestedMode = mode == null ? optimizationMode : mode;
  const kerf = parseDim(el('kerf').value, 0);
  mergePanelSawWorkshopConfig({
    sheetTrimMm: parseDim(el('sheetTrim')?.value, sheetTrimMm)
  });
  const timings = [];
  let lastResult = null;
  const previousActiveProfile = activeOptimizationProfile;

  try {
    for (let i = 0; i < repeatCount; i++) {
      const startedAt = performance.now();
      lastResult = optimizeForMultipleSheets(items, availableSheets, kerf, { mode: requestedMode, silent: true });
      timings.push(performance.now() - startedAt);
    }
  } finally {
    setActiveOptimizationProfile(previousActiveProfile);
  }

  const totalMs = timings.reduce((sum, value) => sum + value, 0);
  const payload = {
    runs: repeatCount,
    requestedMode: normalizeOptimizationMode(requestedMode),
    configuredMode: optimizationMode,
    minMs: roundDim(Math.min(...timings)),
    avgMs: roundDim(totalMs / timings.length),
    maxMs: roundDim(Math.max(...timings)),
    summary: buildOptimizationDebugSummary(lastResult)
  };

  try { console.log('Optimizer benchmark', payload); } catch (_) {}
  return payload;
}

function benchmarkOptimizationProfiles(runs = 2, modes = ['auto', 'fast', 'standard', 'deep']) {
  expandGroupsToItems();
  const repeatCount = Math.max(1, Math.min(10, Math.round(Number(runs) || 1)));
  const modeList = normalizeBenchmarkModes(modes);
  const kerf = parseDim(el('kerf').value, 0);
  mergePanelSawWorkshopConfig({
    sheetTrimMm: parseDim(el('sheetTrim')?.value, sheetTrimMm)
  });
  const entries = [];
  const previousActiveProfile = activeOptimizationProfile;

  try {
    for (const mode of modeList) {
      const timings = [];
      let lastResult = null;

      for (let i = 0; i < repeatCount; i++) {
        const startedAt = performance.now();
        lastResult = optimizeForMultipleSheets(items, availableSheets, kerf, { mode, silent: true });
        timings.push(performance.now() - startedAt);
      }

      const totalMs = timings.reduce((sum, value) => sum + value, 0);
      entries.push({
        requestedMode: mode,
        minMs: roundDim(Math.min(...timings)),
        avgMs: roundDim(totalMs / timings.length),
        maxMs: roundDim(Math.max(...timings)),
        result: lastResult,
        summary: buildOptimizationDebugSummary(lastResult)
      });
    }
  } finally {
    setActiveOptimizationProfile(previousActiveProfile);
  }

  let bestQualityEntry = entries[0] || null;
  let fastestEntry = entries[0] || null;
  setActiveOptimizationProfile(OPTIMIZATION_PROFILE_PRESETS.standard);
  try {
    for (const entry of entries) {
      if (!bestQualityEntry || compareStrict2StageResults(bestQualityEntry.result, entry.result) === entry.result) bestQualityEntry = entry;
      if (!fastestEntry || entry.avgMs < fastestEntry.avgMs) fastestEntry = entry;
    }
  } finally {
    setActiveOptimizationProfile(previousActiveProfile);
  }

  const payload = {
    runs: repeatCount,
    configuredMode: optimizationMode,
    bestQualityMode: bestQualityEntry ? bestQualityEntry.requestedMode : '',
    fastestMode: fastestEntry ? fastestEntry.requestedMode : '',
    profiles: entries.map(entry => ({
      requestedMode: entry.requestedMode,
      resolvedMode: entry.summary.resolvedOptimizationMode || '',
      minMs: entry.minMs,
      avgMs: entry.avgMs,
      maxMs: entry.maxMs,
      isBestQuality: !!(bestQualityEntry && bestQualityEntry.requestedMode === entry.requestedMode),
      isFastest: !!(fastestEntry && fastestEntry.requestedMode === entry.requestedMode),
      summary: entry.summary
    }))
  };

  try { console.log('Optimizer profile benchmark', payload); } catch (_) {}
  return payload;
}

function normalizeOptimizationTargets(targets) {
  const rawTargets = Array.isArray(targets) ? targets : [targets];
  const normalized = [];
  const seen = new Set();
  for (const target of rawTargets) {
    const normalizedTarget = normalizeOptimizationTarget(target);
    if (seen.has(normalizedTarget)) continue;
    seen.add(normalizedTarget);
    normalized.push(normalizedTarget);
  }
  return normalized.length > 0 ? normalized : OPTIMIZATION_TARGETS.slice();
}

function benchmarkOptimizationTargets(runs = 2, targets = OPTIMIZATION_TARGETS, mode = null) {
  expandGroupsToItems();
  const repeatCount = Math.max(1, Math.min(10, Math.round(Number(runs) || 1)));
  const targetList = normalizeOptimizationTargets(targets);
  const requestedMode = mode == null ? optimizationMode : mode;
  const kerf = parseDim(el('kerf').value, 0);
  mergePanelSawWorkshopConfig({
    sheetTrimMm: parseDim(el('sheetTrim')?.value, sheetTrimMm)
  });

  const previousContext = captureOptimizationBenchmarkContext();
  const entries = [];

  try {
    for (const target of targetList) {
      setOptimizationTarget(target);
      const timings = [];
      let lastResult = null;

      for (let i = 0; i < repeatCount; i++) {
        const startedAt = performance.now();
        lastResult = optimizeForMultipleSheets(items, availableSheets, kerf, { mode: requestedMode, silent: true });
        timings.push(performance.now() - startedAt);
      }

      const totalMs = timings.reduce((sum, value) => sum + value, 0);
      entries.push({
        requestedTarget: target,
        minMs: roundDim(Math.min(...timings)),
        avgMs: roundDim(totalMs / timings.length),
        maxMs: roundDim(Math.max(...timings)),
        result: lastResult,
        summary: buildOptimizationDebugSummary(lastResult)
      });
    }
  } finally {
    restoreOptimizationBenchmarkContext(previousContext);
  }

  const payload = {
    runs: repeatCount,
    configuredMode: previousContext.optimizationMode,
    configuredTarget: previousContext.optimizationTarget,
    effectiveTarget: getOptimizationTarget(),
    targetLockedToProduction: false,
    requestedMode: normalizeOptimizationMode(requestedMode),
    targets: entries.map(entry => ({
      requestedTarget: entry.requestedTarget,
      minMs: entry.minMs,
      avgMs: entry.avgMs,
      maxMs: entry.maxMs,
      summary: entry.summary
    }))
  };

  try { console.log('Optimizer target benchmark', payload); } catch (_) {}
  return payload;
}

function cloneOptimizationBenchmarkEdges(edges) {
  const source = edges || {};
  return {
    l: !!source.l,
    r: !!source.r,
    t: !!source.t,
    b: !!source.b
  };
}

function cloneOptimizationBenchmarkItemGroups(groups) {
  const normalized = [];
  for (const group of groups || []) {
    const w = roundDim(group && group.w);
    const h = roundDim(group && group.h);
    if (w <= 0 || h <= 0) continue;
    normalized.push({
      id: group && group.id ? String(group.id) : uid(),
      name: group && group.name ? String(group.name) : '',
      w,
      h,
      qty: Math.max(1, Math.round(Number(group && group.qty) || 1)),
      grain: (group && group.grain === 'vertical') ? 'vertical' : ((group && group.grain === 'any') ? 'any' : 'horizontal'),
      edges: cloneOptimizationBenchmarkEdges(group && group.edges)
    });
  }
  return normalized;
}

function cloneOptimizationBenchmarkSheets(sheetDefs) {
  const normalized = [];
  for (const sheet of sheetDefs || []) {
    const w = roundDim(sheet && sheet.w);
    const h = roundDim(sheet && sheet.h);
    if (w <= 0 || h <= 0) continue;
    normalized.push({
      id: sheet && sheet.id ? String(sheet.id) : '',
      name: sheet && sheet.name ? String(sheet.name) : `Płyta ${w}×${h}`,
      w,
      h,
      qty: Math.max(1, Math.round(Number(sheet && sheet.qty) || 1)),
      type: sheet && sheet.type ? String(sheet.type) : 'benchmark'
    });
  }
  return normalized;
}

 function cloneOptimizationBenchmarkSettings(settings = {}) {
  const source = settings || {};
  const cloned = {};
  if (Object.prototype.hasOwnProperty.call(source, 'kerf')) cloned.kerf = parseDim(source.kerf, 0);
  if (Object.prototype.hasOwnProperty.call(source, 'panelSawWorkshopProfileName')) cloned.panelSawWorkshopProfileName = normalizePanelSawWorkshopProfileName(source.panelSawWorkshopProfileName);
  Object.assign(cloned, extractPanelSawWorkshopOverrides(source));
  if (Object.prototype.hasOwnProperty.call(source, 'sheetGrainEnabled')) cloned.sheetGrainEnabled = !!source.sheetGrainEnabled;
  if (Object.prototype.hasOwnProperty.call(source, 'sheetGrainDirection')) cloned.sheetGrainDirection = source.sheetGrainDirection === 'vertical' ? 'vertical' : 'horizontal';
  if (Object.prototype.hasOwnProperty.call(source, 'cutAlgorithmMode')) cloned.cutAlgorithmMode = normalizeCutAlgorithmMode(source.cutAlgorithmMode);
  if (Object.prototype.hasOwnProperty.call(source, 'firstCutDirection')) cloned.firstCutDirection = normalizeFirstCutDirection(source.firstCutDirection);
  if (Object.prototype.hasOwnProperty.call(source, 'panelSawStrict2Stage')) cloned.panelSawStrict2Stage = !!source.panelSawStrict2Stage;
  if (Object.prototype.hasOwnProperty.call(source, 'expertVerticalFirst')) cloned.expertVerticalFirst = !!source.expertVerticalFirst;
  if (Object.prototype.hasOwnProperty.call(source, 'optimizationMode')) cloned.optimizationMode = normalizeOptimizationMode(source.optimizationMode);
  if (Object.prototype.hasOwnProperty.call(source, 'optimizationTarget')) cloned.optimizationTarget = normalizeOptimizationTarget(source.optimizationTarget);
  return cloned;
}

function cloneOptimizationBenchmarkExpectations(expectations = {}) {
  const cloned = {};
  for (const [key, value] of Object.entries(expectations || {})) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue;
    cloned[key] = { ...value };
  }
  return cloned;
}

function cloneOptimizationBenchmarkRelation(relation) {
  if (!relation || typeof relation !== 'object') return null;
  const cloned = { ...relation };
  if (Object.prototype.hasOwnProperty.call(cloned, 'betterOrEqualMode')) cloned.betterOrEqualMode = normalizeOptimizationMode(cloned.betterOrEqualMode);
  if (Object.prototype.hasOwnProperty.call(cloned, 'thanMode')) cloned.thanMode = normalizeOptimizationMode(cloned.thanMode);
  if (Object.prototype.hasOwnProperty.call(cloned, 'slowerMode')) cloned.slowerMode = normalizeOptimizationMode(cloned.slowerMode);
  if (Object.prototype.hasOwnProperty.call(cloned, 'fasterMode')) cloned.fasterMode = normalizeOptimizationMode(cloned.fasterMode);
  if (Array.isArray(cloned.metrics)) cloned.metrics = cloned.metrics.map(metric => String(metric));
  if (Object.prototype.hasOwnProperty.call(cloned, 'maxRatio')) cloned.maxRatio = Math.max(0, Number(cloned.maxRatio) || 0);
  return cloned;
}

function cloneOptimizationBenchmarkCase(benchmarkCase, index = 0) {
  const safeCase = benchmarkCase || {};
  const hasRelations = Object.prototype.hasOwnProperty.call(safeCase, 'relations');
  return {
    id: safeCase.id ? String(safeCase.id) : `benchmark-case-${index + 1}`,
    name: safeCase.name ? String(safeCase.name) : `Benchmark case ${index + 1}`,
    description: safeCase.description ? String(safeCase.description) : '',
    settings: cloneOptimizationBenchmarkSettings(safeCase.settings),
    sheets: cloneOptimizationBenchmarkSheets(safeCase.sheets),
    itemGroups: cloneOptimizationBenchmarkItemGroups(safeCase.itemGroups),
    expectations: cloneOptimizationBenchmarkExpectations(safeCase.expectations),
    relations: hasRelations
      ? ((Array.isArray(safeCase.relations) ? safeCase.relations.map(cloneOptimizationBenchmarkRelation).filter(Boolean) : []))
      : null
  };
}

function getOptimizationBenchmarkCases() {
  return OPTIMIZATION_BENCHMARK_CASES.map((benchmarkCase, index) => cloneOptimizationBenchmarkCase(benchmarkCase, index));
}

function listOptimizationBenchmarkCases() {
  return getOptimizationBenchmarkCases().map(benchmarkCase => {
    const itemCount = (benchmarkCase.itemGroups || []).reduce((sum, group) => sum + Math.max(1, Math.round(Number(group && group.qty) || 1)), 0);
    const sheetCount = (benchmarkCase.sheets || []).reduce((sum, sheet) => sum + Math.max(1, Math.round(Number(sheet && sheet.qty) || 1)), 0);
    return {
      id: benchmarkCase.id,
      name: benchmarkCase.name,
      description: benchmarkCase.description,
      itemCount,
      sheetCount,
      problemSize: itemCount * Math.max(1, sheetCount)
    };
  });
}

function findOptimizationBenchmarkCase(caseId) {
  const normalizedId = String(caseId == null ? '' : caseId).trim();
  if (!normalizedId) return null;
  const caseIndex = OPTIMIZATION_BENCHMARK_CASES.findIndex(benchmarkCase => benchmarkCase && benchmarkCase.id === normalizedId);
  return caseIndex >= 0 ? cloneOptimizationBenchmarkCase(OPTIMIZATION_BENCHMARK_CASES[caseIndex], caseIndex) : null;
}

function normalizeOptimizationBenchmarkCases(cases) {
  const hasExplicitCases = cases !== undefined && cases !== null;
  const inputs = hasExplicitCases ? (Array.isArray(cases) ? cases : [cases]) : getOptimizationBenchmarkCases();
  const normalized = [];
  const seen = new Set();

  for (let i = 0; i < inputs.length; i++) {
    const entry = inputs[i];
    let resolved = null;
    if (typeof entry === 'string') resolved = findOptimizationBenchmarkCase(entry);
    else if (entry && typeof entry === 'object') resolved = cloneOptimizationBenchmarkCase(entry, i);
    if (!resolved) continue;
    const dedupeKey = resolved.id || `benchmark-case-${i + 1}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    normalized.push(resolved);
  }

  return normalized.length > 0 ? normalized : (hasExplicitCases ? [] : getOptimizationBenchmarkCases());
}

function expandOptimizationBenchmarkItems(itemGroupsToExpand) {
  const expanded = [];
  let colorIndex = 0;
  for (const group of itemGroupsToExpand || []) {
    const qty = Math.max(1, Math.round(Number(group && group.qty) || 1));
    for (let i = 0; i < qty; i++) {
      expanded.push({
        id: uid(),
        groupId: group && group.id ? String(group.id) : uid(),
        w: roundDim(group && group.w),
        h: roundDim(group && group.h),
        edges: cloneOptimizationBenchmarkEdges(group && group.edges),
        grain: (group && group.grain === 'vertical') ? 'vertical' : ((group && group.grain === 'any') ? 'any' : 'horizontal'),
        colorIndex,
        name: group && group.name ? String(group.name) : ''
      });
    }
    colorIndex++;
  }
  return expanded;
}

function expandOptimizationBenchmarkSheets(sheetDefs) {
  const expanded = [];
  for (const sheet of sheetDefs || []) {
    const qty = Math.max(1, Math.round(Number(sheet && sheet.qty) || 1));
    const w = roundDim(sheet && sheet.w);
    const h = roundDim(sheet && sheet.h);
    if (w <= 0 || h <= 0) continue;
    const baseName = sheet && sheet.name ? String(sheet.name) : `Płyta ${w}×${h}`;
    const type = sheet && sheet.type ? String(sheet.type) : 'benchmark';
    for (let i = 0; i < qty; i++) {
      expanded.push({
        id: uid(),
        w,
        h,
        name: qty > 1 ? `${baseName} #${i + 1}` : baseName,
        type
      });
    }
  }
  return expanded;
}

 function captureOptimizationBenchmarkContext() {
  return {
    panelSawWorkshopProfileName,
    panelSawWorkshopConfig: clonePanelSawWorkshopConfig(),
    sheetGrainEnabled,
    sheetGrainDirection,
    cutAlgorithmMode: getCutAlgorithmMode(),
    firstCutDirection: getFirstCutDirection(),
    panelSawStrict2Stage: isStrict2StageMode(),
    expertVerticalFirst,
    optimizationMode,
    optimizationTarget,
    activeOptimizationProfile
  };
}

function applyOptimizationBenchmarkSettings(settings = {}) {
  if (Object.prototype.hasOwnProperty.call(settings, 'panelSawWorkshopProfileName')) {
    resetPanelSawWorkshopConfig(settings.panelSawWorkshopProfileName, extractPanelSawWorkshopOverrides(settings));
  } else if (hasPanelSawWorkshopOverrides(settings)) {
    mergePanelSawWorkshopConfig(extractPanelSawWorkshopOverrides(settings));
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'sheetGrainEnabled')) sheetGrainEnabled = !!settings.sheetGrainEnabled;
  if (Object.prototype.hasOwnProperty.call(settings, 'sheetGrainDirection')) sheetGrainDirection = settings.sheetGrainDirection === 'vertical' ? 'vertical' : 'horizontal';
  if (Object.prototype.hasOwnProperty.call(settings, 'cutAlgorithmMode')) {
    cutAlgorithmMode = normalizeCutAlgorithmMode(settings.cutAlgorithmMode);
    panelSawStrict2Stage = isStrict2StageMode();
  } else if (Object.prototype.hasOwnProperty.call(settings, 'panelSawStrict2Stage')) {
    panelSawStrict2Stage = !!settings.panelSawStrict2Stage;
    cutAlgorithmMode = panelSawStrict2Stage ? 'strict-2stage' : 'cutlist-multi';
  }
  if (Object.prototype.hasOwnProperty.call(settings, 'firstCutDirection')) firstCutDirection = normalizeFirstCutDirection(settings.firstCutDirection);
  if (Object.prototype.hasOwnProperty.call(settings, 'expertVerticalFirst')) expertVerticalFirst = !!settings.expertVerticalFirst;
  if (Object.prototype.hasOwnProperty.call(settings, 'optimizationMode')) setOptimizationMode(settings.optimizationMode);
  if (Object.prototype.hasOwnProperty.call(settings, 'optimizationTarget')) optimizationTarget = normalizeOptimizationTarget(settings.optimizationTarget);
}

function restoreOptimizationBenchmarkContext(context) {
  if (!context) return;
  if (context.panelSawWorkshopConfig) {
    resetPanelSawWorkshopConfig(context.panelSawWorkshopProfileName, context.panelSawWorkshopConfig);
  } else if (hasPanelSawWorkshopOverrides(context)) {
    mergePanelSawWorkshopConfig(extractPanelSawWorkshopOverrides(context));
  }
  sheetGrainEnabled = context.sheetGrainEnabled;
  sheetGrainDirection = context.sheetGrainDirection;
  if (Object.prototype.hasOwnProperty.call(context, 'cutAlgorithmMode')) {
    cutAlgorithmMode = normalizeCutAlgorithmMode(context.cutAlgorithmMode);
    panelSawStrict2Stage = isStrict2StageMode();
  } else {
    panelSawStrict2Stage = !!context.panelSawStrict2Stage;
    cutAlgorithmMode = panelSawStrict2Stage ? 'strict-2stage' : 'cutlist-multi';
  }
  firstCutDirection = normalizeFirstCutDirection(context.firstCutDirection);
  expertVerticalFirst = context.expertVerticalFirst;
  setOptimizationMode(context.optimizationMode);
  optimizationTarget = normalizeOptimizationTarget(context.optimizationTarget);
  setActiveOptimizationProfile(context.activeOptimizationProfile);
}

function withOptimizationBenchmarkContext(settings, callback) {
  const previousContext = captureOptimizationBenchmarkContext();
  try {
    applyOptimizationBenchmarkSettings(settings);
    return callback();
  } finally {
    restoreOptimizationBenchmarkContext(previousContext);
  }
}

function withOptimizationBenchmarkComparisonProfile(compareProfileName, callback) {
  const previousActiveProfile = activeOptimizationProfile;
  const profileName = normalizeOptimizationMode(compareProfileName);
  const profile = OPTIMIZATION_PROFILE_PRESETS[profileName] || OPTIMIZATION_PROFILE_PRESETS.standard;
  setActiveOptimizationProfile(profile);
  try {
    return callback();
  } finally {
    setActiveOptimizationProfile(previousActiveProfile);
  }
}

function buildOptimizationBenchmarkMetrics(result, kerf) {
  const normalized = summarizeOptimizationResult(result || { sheets: [], skipped: 0 }, result && result.originalSheetsCount);
  const summary = buildOptimizationDebugSummary(normalized);
  const validationSheets = (result && result.sheets) || normalized.sheets || [];
  const validationMessages = panelSawStrict2Stage ? validateStrict2StageSheets(validationSheets, kerf) : [];
  return {
    requestedOptimizationMode: summary.requestedOptimizationMode || '',
    resolvedOptimizationMode: summary.resolvedOptimizationMode || '',
    optimizationProfileName: summary.optimizationProfileName || '',
    usedSheetsCount: Number(summary.usedSheetsCount) || 0,
    skipped: Number(summary.skipped) || 0,
    utilization: roundDim(parseFloat(summary.utilization) || 0),
    totalScrapArea: roundDim(summary.totalScrapArea || 0),
    totalUsableArea: roundDim(summary.totalUsableArea || 0),
    totalVarietyPenalty: roundDim(summary.totalVarietyPenalty || 0),
    totalSeriesScore: roundDim(summary.totalSeriesScore || 0),
    totalPanelSawPenalty: roundDim(summary.totalPanelSawPenalty || 0),
    totalOrientationMixPenalty: roundDim(summary.totalOrientationMixPenalty || 0),
    totalStripMixPenalty: roundDim(summary.totalStripMixPenalty || 0),
    totalStripPurityScore: roundDim(summary.totalStripPurityScore || 0),
    familyBandSplitPenalty: roundDim(summary.familyBandSplitPenalty || 0),
    familyBandCohesionScore: roundDim(summary.familyBandCohesionScore || 0),
    sharedBandFragmentPenalty: roundDim(summary.sharedBandFragmentPenalty || 0),
    sharedBandMergeScore: roundDim(summary.sharedBandMergeScore || 0),
    largeRectIsolationPenalty: roundDim(summary.largeRectIsolationPenalty || 0),
    largeRectBandSharingScore: roundDim(summary.largeRectBandSharingScore || 0),
    strictSheetCount: Number(summary.strictSheetCount) || 0,
    nonStrictSheetCount: Number(summary.nonStrictSheetCount) || 0,
    totalCutSteps: Number(summary.totalCutSteps) || 0,
    totalSetups: Number(summary.totalSetups) || 0,
    totalCutLengthMm: roundDim(summary.totalCutLengthMm || 0),
    tailUsedArea: roundDim(summary.tailUsedArea || 0),
    weakestSheetUsedArea: roundDim(summary.weakestSheetUsedArea || 0),
    concentrationScore: roundDim(summary.concentrationScore || 0),
    validationErrors: validationMessages.length,
    validationMessages,
    compositeScore: roundDim(computeOptimizationCompositeScore(normalized)),
    searchKey: summary.searchKey || ''
  };
}

function getOptimizationBenchmarkExpectations(benchmarkCase, mode) {
  const allExpectations = (benchmarkCase && benchmarkCase.expectations) || {};
  const defaultExpectations = allExpectations.default || {};
  const modeExpectations = allExpectations[mode] || {};
  return { ...defaultExpectations, ...modeExpectations };
}

function evaluateOptimizationBenchmarkExpectations(metrics, expectations = {}) {
  const checks = [];
  const ruleDefs = [
    ['minUsedSheets', 'usedSheetsCount', 'min'],
    ['maxUsedSheets', 'usedSheetsCount', 'max'],
    ['minSkipped', 'skipped', 'min'],
    ['maxSkipped', 'skipped', 'max'],
    ['minStrictSheetCount', 'strictSheetCount', 'min'],
    ['maxStrictSheetCount', 'strictSheetCount', 'max'],
    ['minNonStrictSheetCount', 'nonStrictSheetCount', 'min'],
    ['maxNonStrictSheetCount', 'nonStrictSheetCount', 'max'],
    ['minValidationErrors', 'validationErrors', 'min'],
    ['maxValidationErrors', 'validationErrors', 'max'],
    ['minUtilization', 'utilization', 'min'],
    ['maxUtilization', 'utilization', 'max'],
    ['minTotalUsableArea', 'totalUsableArea', 'min'],
    ['maxTotalUsableArea', 'totalUsableArea', 'max'],
    ['minTotalScrapArea', 'totalScrapArea', 'min'],
    ['maxTotalScrapArea', 'totalScrapArea', 'max'],
    ['minTotalVarietyPenalty', 'totalVarietyPenalty', 'min'],
    ['maxTotalVarietyPenalty', 'totalVarietyPenalty', 'max'],
    ['minTotalSeriesScore', 'totalSeriesScore', 'min'],
    ['maxTotalSeriesScore', 'totalSeriesScore', 'max'],
    ['minTotalPanelSawPenalty', 'totalPanelSawPenalty', 'min'],
    ['maxTotalPanelSawPenalty', 'totalPanelSawPenalty', 'max'],
    ['minTotalOrientationMixPenalty', 'totalOrientationMixPenalty', 'min'],
    ['maxTotalOrientationMixPenalty', 'totalOrientationMixPenalty', 'max'],
    ['minTotalStripMixPenalty', 'totalStripMixPenalty', 'min'],
    ['maxTotalStripMixPenalty', 'totalStripMixPenalty', 'max'],
    ['minTotalStripPurityScore', 'totalStripPurityScore', 'min'],
    ['maxTotalStripPurityScore', 'totalStripPurityScore', 'max'],
    ['minTotalCutSteps', 'totalCutSteps', 'min'],
    ['maxTotalCutSteps', 'totalCutSteps', 'max'],
    ['minTotalSetups', 'totalSetups', 'min'],
    ['maxTotalSetups', 'totalSetups', 'max'],
    ['minTotalCutLengthMm', 'totalCutLengthMm', 'min'],
    ['maxTotalCutLengthMm', 'totalCutLengthMm', 'max'],
    ['minTailUsedArea', 'tailUsedArea', 'min'],
    ['maxTailUsedArea', 'tailUsedArea', 'max'],
    ['minWeakestSheetUsedArea', 'weakestSheetUsedArea', 'min'],
    ['maxWeakestSheetUsedArea', 'weakestSheetUsedArea', 'max'],
    ['minConcentrationScore', 'concentrationScore', 'min'],
    ['maxConcentrationScore', 'concentrationScore', 'max'],
    ['minCompositeScore', 'compositeScore', 'min'],
    ['maxCompositeScore', 'compositeScore', 'max']
  ];

  for (const [ruleName, metricName, boundType] of ruleDefs) {
    if (!Object.prototype.hasOwnProperty.call(expectations, ruleName)) continue;
    const expectedValue = Number(expectations[ruleName]);
    if (!Number.isFinite(expectedValue)) continue;
    const actualValue = Number(metrics[metricName]) || 0;
    const tolerance = metricName === 'utilization' ? 0.05 : DIM_EPS;
    const passed = boundType === 'min'
      ? (actualValue + tolerance >= expectedValue)
      : (actualValue <= expectedValue + tolerance);
    checks.push({
      rule: ruleName,
      metric: metricName,
      actual: roundDim(actualValue),
      expected: roundDim(expectedValue),
      passed
    });
  }

  if (Object.prototype.hasOwnProperty.call(expectations, 'expectedResolvedMode')) {
    const expectedMode = normalizeOptimizationMode(expectations.expectedResolvedMode);
    const actualMode = normalizeOptimizationMode(metrics.resolvedOptimizationMode);
    checks.push({
      rule: 'expectedResolvedMode',
      metric: 'resolvedOptimizationMode',
      actual: actualMode,
      expected: expectedMode,
      passed: actualMode === expectedMode
    });
  }

  return {
    passed: checks.every(check => check.passed),
    checks
  };
}

function isOptimizationBenchmarkEntryNotWorse(candidateEntry, baseEntry, compareProfileName = 'standard') {
  if (!candidateEntry || !baseEntry) return true;
  return withOptimizationBenchmarkComparisonProfile(compareProfileName, () => {
    const forward = compareStrict2StageResults(baseEntry.result, candidateEntry.result);
    if (forward === candidateEntry.result) return true;
    const backward = compareStrict2StageResults(candidateEntry.result, baseEntry.result);
    return backward === candidateEntry.result;
  });
}

function evaluateOptimizationBenchmarkRelation(relation, entriesByMode, compareProfileName = 'standard') {
  if (!relation || typeof relation !== 'object') {
    return { type: 'invalid', passed: true, skipped: true };
  }

  const type = String(relation.type || '').trim();
  if (type === 'time-ratio') {
    const slowerMode = normalizeOptimizationMode(relation.slowerMode);
    const fasterMode = normalizeOptimizationMode(relation.fasterMode);
    const slowerEntry = entriesByMode[slowerMode];
    const fasterEntry = entriesByMode[fasterMode];
    if (!slowerEntry || !fasterEntry) {
      return { type, passed: true, skipped: true, slowerMode, fasterMode };
    }
    const maxRatio = Math.max(1, Number(relation.maxRatio) || 1);
    const denominator = Math.max(1, Number(fasterEntry.avgMs) || 0);
    const ratio = roundDim((Number(slowerEntry.avgMs) || 0) / denominator);
    return {
      type,
      slowerMode,
      fasterMode,
      ratio,
      maxRatio,
      passed: ratio <= maxRatio + 0.001,
      skipped: false
    };
  }

  const betterMode = normalizeOptimizationMode(relation.betterOrEqualMode);
  const referenceMode = normalizeOptimizationMode(relation.thanMode);
  const betterEntry = entriesByMode[betterMode];
  const referenceEntry = entriesByMode[referenceMode];
  if (!betterEntry || !referenceEntry) {
    return { type, passed: true, skipped: true, betterOrEqualMode: betterMode, thanMode: referenceMode };
  }

  if (type === 'solver-compare-nondecrease') {
    const relationCompareProfileName = relation.compareProfileName || compareProfileName;
    return {
      type,
      betterOrEqualMode: betterMode,
      thanMode: referenceMode,
      compareProfileName: relationCompareProfileName,
      passed: isOptimizationBenchmarkEntryNotWorse(betterEntry, referenceEntry, relationCompareProfileName),
      skipped: false
    };
  }

  if (type === 'quality-nondecrease') {
    const metrics = Array.isArray(relation.metrics) && relation.metrics.length > 0
      ? relation.metrics
      : ['usedSheetsCount', 'skipped', 'validationErrors'];
    const metricChecks = [];
    let passed = true;

    for (const metric of metrics) {
      const direction = OPTIMIZATION_BENCHMARK_METRIC_DIRECTIONS[metric] || 'lower';
      const betterValue = Number(betterEntry.metrics && betterEntry.metrics[metric]) || 0;
      const referenceValue = Number(referenceEntry.metrics && referenceEntry.metrics[metric]) || 0;
      const tolerance = metric === 'utilization' ? 0.05 : DIM_EPS;
      const metricPassed = direction === 'higher'
        ? (betterValue + tolerance >= referenceValue)
        : (betterValue <= referenceValue + tolerance);
      if (!metricPassed) passed = false;
      metricChecks.push({
        metric,
        direction,
        actual: roundDim(betterValue),
        reference: roundDim(referenceValue),
        passed: metricPassed
      });
    }

    return {
      type,
      betterOrEqualMode: betterMode,
      thanMode: referenceMode,
      metrics: metricChecks,
      passed,
      skipped: false
    };
  }

  return { type, passed: true, skipped: true, betterOrEqualMode: betterMode, thanMode: referenceMode };
}

function selectBestOptimizationBenchmarkEntry(entries, compareProfileName = 'standard') {
  return withOptimizationBenchmarkComparisonProfile(compareProfileName, () => {
    let bestEntry = entries[0] || null;
    for (let i = 1; i < entries.length; i++) {
      const candidate = entries[i];
      if (!bestEntry || compareStrict2StageResults(bestEntry.result, candidate.result) === candidate.result) {
        bestEntry = candidate;
      }
    }
    return bestEntry;
  });
}

function captureCurrentOptimizationBenchmarkCase(name = 'Current project snapshot') {
  const snapshotName = String(name == null ? '' : name).trim() || 'Current project snapshot';
  return {
    id: `current-project-${Date.now().toString(36)}`,
    name: snapshotName,
    description: 'Snapshot bieżących formatek i puli płyt z UI.',
    settings: {
      kerf: parseDim(el('kerf')?.value, 0),
      sheetTrimMm,
      sheetGrainEnabled,
      sheetGrainDirection,
      cutAlgorithmMode: getCutAlgorithmMode(),
      firstCutDirection: getFirstCutDirection(),
      panelSawStrict2Stage: isStrict2StageMode(),
      expertVerticalFirst,
      autoWorkshopThresholds,
      minStripMm,
      minSubStripMm,
      usableWasteMinW,
      usableWasteMinH,
      optimizationMode
    },
    sheets: (availableSheets || []).map(sheet => ({
      name: sheet && sheet.name ? String(sheet.name) : `Płyta ${roundDim(sheet && sheet.w)}×${roundDim(sheet && sheet.h)}`,
      w: roundDim(sheet && sheet.w),
      h: roundDim(sheet && sheet.h),
      qty: 1,
      type: sheet && sheet.type ? String(sheet.type) : 'snapshot'
    })).filter(sheet => sheet.w > 0 && sheet.h > 0),
    itemGroups: (itemGroups || []).map(group => ({
      name: group && group.name ? String(group.name) : '',
      w: roundDim(group && group.w),
      h: roundDim(group && group.h),
      qty: Math.max(1, Math.round(Number(group && group.qty) || 1)),
      grain: (group && group.grain === 'vertical') ? 'vertical' : ((group && group.grain === 'any') ? 'any' : 'horizontal'),
      edges: cloneOptimizationBenchmarkEdges(group && group.edges)
    })).filter(group => group.w > 0 && group.h > 0),
    expectations: {
      default: { maxValidationErrors: 0 }
    }
  };
}

function runOptimizationBenchmarkCase(benchmarkCaseInput, options = {}) {
  const benchmarkCase = typeof benchmarkCaseInput === 'string'
    ? findOptimizationBenchmarkCase(benchmarkCaseInput)
    : cloneOptimizationBenchmarkCase(benchmarkCaseInput, 0);
  if (!benchmarkCase) return null;

  const repeatCount = Math.max(1, Math.min(10, Math.round(Number(options && options.runs) || 1)));
  const modeList = normalizeBenchmarkModes((options && options.modes) || OPTIMIZATION_BENCHMARK_DEFAULT_MODES);
  const requestedCompareProfile = normalizeOptimizationMode(options && options.compareProfileName);
  const compareProfileName = OPTIMIZATION_PROFILE_PRESETS[requestedCompareProfile] ? requestedCompareProfile : 'standard';
  const shouldLog = !(options && options.log === false);
  const includeResults = !!(options && options.includeResults);
  const fallbackKerf = parseDim(el('kerf')?.value, 0);
  const kerf = parseDim(
    Object.prototype.hasOwnProperty.call(options || {}, 'kerf')
      ? options.kerf
      : (Object.prototype.hasOwnProperty.call(benchmarkCase.settings || {}, 'kerf') ? benchmarkCase.settings.kerf : fallbackKerf),
    fallbackKerf
  );

  const itemCount = (benchmarkCase.itemGroups || []).reduce((sum, group) => sum + Math.max(1, Math.round(Number(group && group.qty) || 1)), 0);
  const sheetPoolCount = (benchmarkCase.sheets || []).reduce((sum, sheet) => sum + Math.max(1, Math.round(Number(sheet && sheet.qty) || 1)), 0);
  const problemSize = itemCount * Math.max(1, sheetPoolCount);
  const relationDefs = benchmarkCase.relations == null ? OPTIMIZATION_BENCHMARK_DEFAULT_RELATIONS : benchmarkCase.relations;

  const payload = withOptimizationBenchmarkContext(benchmarkCase.settings, () => {
    const entries = [];

    for (const mode of modeList) {
      const timings = [];
      let lastResult = null;

      for (let i = 0; i < repeatCount; i++) {
        const runItems = expandOptimizationBenchmarkItems(benchmarkCase.itemGroups);
        const runSheets = expandOptimizationBenchmarkSheets(benchmarkCase.sheets);
        const startedAt = performance.now();
        lastResult = optimizeForMultipleSheets(runItems, runSheets, kerf, { mode, silent: true });
        timings.push(performance.now() - startedAt);
      }

      const totalMs = timings.reduce((sum, value) => sum + value, 0);
      const metrics = buildOptimizationBenchmarkMetrics(lastResult, kerf);
      const expectations = getOptimizationBenchmarkExpectations(benchmarkCase, mode);
      const expectationEvaluation = evaluateOptimizationBenchmarkExpectations(metrics, expectations);

      entries.push({
        requestedMode: mode,
        resolvedMode: metrics.resolvedOptimizationMode || '',
        minMs: roundDim(Math.min(...timings)),
        avgMs: roundDim(totalMs / timings.length),
        maxMs: roundDim(Math.max(...timings)),
        metrics,
        expectations,
        checks: expectationEvaluation.checks,
        failedCheckCount: expectationEvaluation.checks.filter(check => !check.passed).length,
        passedExpectations: expectationEvaluation.passed,
        result: lastResult
      });
    }

    const entriesByMode = {};
    entries.forEach(entry => { entriesByMode[entry.requestedMode] = entry; });

    const bestQualityEntry = selectBestOptimizationBenchmarkEntry(entries, compareProfileName);
    let fastestEntry = entries[0] || null;
    for (const entry of entries) {
      if (!fastestEntry || entry.avgMs < fastestEntry.avgMs) fastestEntry = entry;
    }

    const relationChecks = (relationDefs || []).map(relation => evaluateOptimizationBenchmarkRelation(relation, entriesByMode, compareProfileName));
    const failedExpectationCount = entries.reduce((sum, entry) => sum + entry.failedCheckCount, 0);
    const failedRelationCount = relationChecks.filter(check => !check.passed && !check.skipped).length;

    return {
      id: benchmarkCase.id,
      name: benchmarkCase.name,
      description: benchmarkCase.description,
      runs: repeatCount,
      compareProfileName,
      kerf,
      itemCount,
      sheetPoolCount,
      problemSize,
      bestQualityMode: bestQualityEntry ? bestQualityEntry.requestedMode : '',
      fastestMode: fastestEntry ? fastestEntry.requestedMode : '',
      failedExpectationCount,
      failedRelationCount,
      totalFailedChecks: failedExpectationCount + failedRelationCount,
      passed: failedExpectationCount + failedRelationCount === 0,
      relationChecks,
      profiles: entries.map(entry => {
        const profilePayload = {
          requestedMode: entry.requestedMode,
          resolvedMode: entry.resolvedMode,
          minMs: entry.minMs,
          avgMs: entry.avgMs,
          maxMs: entry.maxMs,
          metrics: entry.metrics,
          expectations: entry.expectations,
          checks: entry.checks,
          failedCheckCount: entry.failedCheckCount,
          passedExpectations: entry.passedExpectations,
          isBestQuality: !!(bestQualityEntry && bestQualityEntry.requestedMode === entry.requestedMode),
          isFastest: !!(fastestEntry && fastestEntry.requestedMode === entry.requestedMode)
        };
        if (includeResults) profilePayload.result = entry.result;
        return profilePayload;
      })
    };
  });

  if (shouldLog) {
    try { console.log('Optimizer regression case', payload); } catch (_) {}
  }
  return payload;
}

function runOptimizationRegressionSuite(options = {}) {
  const repeatCount = Math.max(1, Math.min(10, Math.round(Number(options && options.runs) || 1)));
  const modeList = normalizeBenchmarkModes((options && options.modes) || OPTIMIZATION_BENCHMARK_DEFAULT_MODES);
  const requestedCompareProfile = normalizeOptimizationMode(options && options.compareProfileName);
  const compareProfileName = OPTIMIZATION_PROFILE_PRESETS[requestedCompareProfile] ? requestedCompareProfile : 'standard';
  const includeResults = !!(options && options.includeResults);
  const benchmarkCases = normalizeOptimizationBenchmarkCases(options && options.cases);
  const caseReports = benchmarkCases.map(benchmarkCase => runOptimizationBenchmarkCase(benchmarkCase, {
    runs: repeatCount,
    modes: modeList,
    compareProfileName,
    includeResults,
    log: false
  })).filter(Boolean);

  const modeStatsMap = new Map();
  for (const mode of modeList) {
    modeStatsMap.set(mode, {
      requestedMode: mode,
      caseCount: 0,
      totalAvgMs: 0,
      bestQualityWins: 0,
      fastestWins: 0,
      failedCheckCount: 0,
      validationFailureCases: 0
    });
  }

  for (const caseReport of caseReports) {
    for (const profile of caseReport.profiles || []) {
      const bucket = modeStatsMap.get(profile.requestedMode);
      if (!bucket) continue;
      bucket.caseCount += 1;
      bucket.totalAvgMs += Number(profile.avgMs) || 0;
      bucket.failedCheckCount += Number(profile.failedCheckCount) || 0;
      if (profile.isBestQuality) bucket.bestQualityWins += 1;
      if (profile.isFastest) bucket.fastestWins += 1;
      if ((profile.metrics && profile.metrics.validationErrors) > 0) bucket.validationFailureCases += 1;
    }
  }

  const failedCases = caseReports.filter(caseReport => !caseReport.passed);
  const payload = {
    runs: repeatCount,
    modes: modeList,
    compareProfileName,
    caseCount: caseReports.length,
    passedCaseCount: caseReports.length - failedCases.length,
    failedCaseCount: failedCases.length,
    failedCaseIds: failedCases.map(caseReport => caseReport.id),
    totalFailedChecks: caseReports.reduce((sum, caseReport) => sum + (caseReport.totalFailedChecks || 0), 0),
    totalExpectationFailures: caseReports.reduce((sum, caseReport) => sum + (caseReport.failedExpectationCount || 0), 0),
    totalRelationFailures: caseReports.reduce((sum, caseReport) => sum + (caseReport.failedRelationCount || 0), 0),
    modeStats: Array.from(modeStatsMap.values()).map(bucket => ({
      requestedMode: bucket.requestedMode,
      caseCount: bucket.caseCount,
      avgMs: bucket.caseCount > 0 ? roundDim(bucket.totalAvgMs / bucket.caseCount) : 0,
      bestQualityWins: bucket.bestQualityWins,
      fastestWins: bucket.fastestWins,
      failedCheckCount: bucket.failedCheckCount,
      validationFailureCases: bucket.validationFailureCases
    })),
    cases: caseReports
  };

  try { console.log('Optimizer regression suite', payload); } catch (_) {}
  return payload;
}

function runCurrentOptimizationRegressionSuite(runs = 2, modes = OPTIMIZATION_BENCHMARK_DEFAULT_MODES, name = 'Current project snapshot') {
  return runOptimizationRegressionSuite({
    runs,
    modes,
    cases: [captureCurrentOptimizationBenchmarkCase(name)]
  });
}

// NOWE: Funkcje do obsługi informacji o pominiętych formatkach
function showSkippedInfo() {
  const skippedItems = items.filter(item => {
    return !sheets.some(sheet => sheet.rects.some(rect => rect.id === item.id));
  });
  
  console.log(`Debug: Wszystkie items: ${items.length}, Umieszczone: ${items.length - skippedItems.length}, Pominięte: ${skippedItems.length}`);
  
  if(skippedItems.length > 0) {
    console.log('Debug: Pominięte items:', skippedItems);
    
    // Grupuj formatki po wymiarach i nazwach
    const grouped = {};
    for(const item of skippedItems) {
      // Upewnij się że wymiar i ilość są poprawne
      const w = parseDim(item.w, 0);
      const h = parseDim(item.h, 0);
      const qtyVal = Math.max(1, Math.round(parseDim(item.qty, 1)));
      
      console.log(`Debug: Pominięta formatka - w: ${w}, h: ${h}, qty: ${qtyVal}, name: ${item.name}`);
      
      if(w > 0 && h > 0) {
        const key = `${w}x${h}`;
        const nameKey = item.name || '';
        const fullKey = `${key}|${nameKey}`;
        
        if(!grouped[fullKey]) {
          grouped[fullKey] = {
            w: w,
            h: h,
            name: item.name,
            totalQty: 0
          };
        }
        grouped[fullKey].totalQty += qtyVal;
      }
    }
    
    // Twórz listę pogrupowanych formatek
    const skippedList = Object.values(grouped).map(group => {
      const name = group.name ? ` (${group.name})` : '';
      return `${group.totalQty}× ${group.w}×${group.h} mm${name}`;
    }).join(', ');
    
    console.log(`Debug: Skompilowana lista pominiętych: ${skippedList}`);

    const skippedListEl = el('skippedList');
    const skippedInfoEl = el('skippedInfo');
    if (skippedListEl) skippedListEl.textContent = skippedList;
    if (skippedInfoEl) skippedInfoEl.style.display = 'block';
  }
}

function hideSkippedInfo() {
  const skippedInfoEl = el('skippedInfo');
  if (skippedInfoEl) skippedInfoEl.style.display = 'none';
}

function getSkippedCutlistItems() {
  const placedIds = new Set();
  (sheets || []).forEach(sheet => {
    (sheet.rects || []).forEach(rect => {
      if (rect && rect.id) placedIds.add(String(rect.id));
    });
  });
  return (items || []).filter(item => item && item.id && !placedIds.has(String(item.id)));
}

function computeSkippedPoolDiagnostics(skippedItemsList, trim) {
  const sourceSheets = Array.isArray(availableSheets) ? availableSheets : [];
  const usedSheets = Array.isArray(sheets) ? sheets : [];
  const kerf = parseDim(el('kerf') && el('kerf').value, 0);
  const usedCount = usedSheets.length;
  const poolCount = sourceSheets.length;
  const unusedCount = Math.max(0, poolCount - usedCount);
  const activeMode = (typeof getCutAlgorithmMode === 'function') ? getCutAlgorithmMode() : 'cutlist-multi';
  const activeModeLabel = activeMode === 'strict-2stage' ? 'strict-2stage' : 'tryb wieloalgorytmiczny (cutlist-multi)';

  let totalFreeArea = 0;
  let largestWaste = null;
  for (const sh of usedSheets) {
    const usableW = Math.max(0, parseDim(sh && sh.sheetW, 0) - trim * 2);
    const usableH = Math.max(0, parseDim(sh && sh.sheetH, 0) - trim * 2);
    const usedArea = (Array.isArray(sh && sh.rects) ? sh.rects : []).reduce((s, r) => s + (parseDim(r && r.w, 0) * parseDim(r && r.h, 0)), 0);
    totalFreeArea += Math.max(0, usableW * usableH - usedArea);
    for (const w of (Array.isArray(sh && sh.wastes) ? sh.wastes : [])) {
      if (!w || w.type === 'trim') continue;
      const ww = roundDim(Math.max(0, parseDim(w.w, 0)));
      const wh = roundDim(Math.max(0, parseDim(w.h, 0)));
      const area = ww * wh;
      if (area > 0 && (!largestWaste || area > largestWaste.area)) {
        largestWaste = { szerokosc: ww, wysokosc: wh, area };
      }
    }
  }

  const totalSkippedArea = (Array.isArray(skippedItemsList) ? skippedItemsList : []).reduce((s, it) => {
    const iw = parseDim(it && it.w, 0);
    const ih = parseDim(it && it.h, 0);
    return s + (iw * ih);
  }, 0);

  let lowerBoundSheets = 0;
  if (typeof computeCuttingLowerBounds === 'function' && Array.isArray(items) && items.length > 0 && sourceSheets.length > 0) {
    const lb = computeCuttingLowerBounds(items, sourceSheets, kerf, trim);
    lowerBoundSheets = Number(lb && lb.lowerBoundSheets) || 0;
  }

  const allSheetsUsed = poolCount > 0 && unusedCount === 0;
  const poolAreaShortage = allSheetsUsed && (totalFreeArea + 1 < totalSkippedArea || (lowerBoundSheets > poolCount));

  return {
    aktywny_tryb: activeMode,
    aktywny_tryb_etykieta: activeModeLabel,
    pula_plyt_liczba: poolCount,
    uzyte_plyty_liczba: usedCount,
    wolne_plyty_liczba: unusedCount,
    wszystkie_plyty_uzyte: allSheetsUsed,
    brak_powierzchni: poolAreaShortage,
    brak_miejsca_mm2: Math.max(0, Math.round(totalSkippedArea - totalFreeArea)),
    wolna_powierzchnia_mm2: Math.round(totalFreeArea),
    pominiete_powierzchnia_mm2: Math.round(totalSkippedArea),
    najwieksza_wolna_resztka_mm: largestWaste ? { szerokosc: largestWaste.szerokosc, wysokosc: largestWaste.wysokosc } : null,
    dolne_oszacowanie_plyt: lowerBoundSheets
  };
}

function buildSkippedCutlistShortageInfo(item, w, h, poolDiag = null) {
  const trim = parseDim(el('sheetTrim') && el('sheetTrim').value, sheetTrimMm);
  const sourceSheets = Array.isArray(availableSheets) ? availableSheets : [];
  if (sourceSheets.length === 0 || w <= 0 || h <= 0) return null;

  let best = null;
  for (const sheet of sourceSheets) {
    const usableW = Math.max(0, parseDim(sheet && sheet.w, 0) - trim * 2);
    const usableH = Math.max(0, parseDim(sheet && sheet.h, 0) - trim * 2);
    if (usableW <= 0 || usableH <= 0) continue;

    const settings = getSheetGrainSettings(sheet);
    const grain = normalizeItemGrainDirection(item && item.grain);
    const orientations = [];
    if (settings.enabled && grain !== 'any' && grain !== 'none') {
      const prevEnabled = sheetGrainEnabled;
      const prevDirection = sheetGrainDirection;
      sheetGrainEnabled = true;
      sheetGrainDirection = settings.direction;
      try {
        const dims = getItemPlacementDims({ ...item, w, h, grain }, settings.direction);
        orientations.push({ w: dims.w, h: dims.h, rotated: !!dims.rotated });
      } finally {
        sheetGrainEnabled = prevEnabled;
        sheetGrainDirection = prevDirection;
      }
    } else {
      orientations.push({ w, h, rotated: false });
      if (Math.abs(w - h) > DIM_EPS) orientations.push({ w: h, h: w, rotated: true });
    }

    for (const orient of orientations) {
      const missingW = clamp0Dim(orient.w - usableW);
      const missingH = clamp0Dim(orient.h - usableH);
      const missingMax = Math.max(missingW, missingH);
      const missingSum = missingW + missingH;
      const candidate = {
        brak_szerokosc_mm: missingW,
        brak_wysokosc_mm: missingH,
        brak_najwiekszy_mm: missingMax,
        brak_suma_mm: missingSum,
        brak_szerokosc_cm: roundDim(missingW / 10),
        brak_wysokosc_cm: roundDim(missingH / 10),
        brak_najwiekszy_cm: roundDim(missingMax / 10),
        brak_suma_cm: roundDim(missingSum / 10),
        miesci_sie_gabarytowo: missingMax <= DIM_EPS,
        dostepny_obszar_mm: { szerokosc: usableW, wysokosc: usableH },
        porownano_do_plyty: sheet && sheet.name ? String(sheet.name) : `${usableW}×${usableH} mm`,
        orientacja_po_dopasowaniu_mm: { szerokosc: orient.w, wysokosc: orient.h },
        obrocona: !!orient.rotated,
        diagnostyka_puli: poolDiag || null
      };
      if (!best || candidate.brak_najwiekszy_mm < best.brak_najwiekszy_mm || (candidate.brak_najwiekszy_mm === best.brak_najwiekszy_mm && candidate.brak_suma_mm < best.brak_suma_mm)) {
        best = candidate;
      }
    }
  }

  return best;
}

function formatSkippedShortageInfo(shortage) {
  if (!shortage || typeof shortage !== 'object') return '';
  const parts = [];
  if (shortage.brak_szerokosc_mm > DIM_EPS) parts.push(`szerokość ${shortage.brak_szerokosc_mm} mm (${(shortage.brak_szerokosc_mm / 10).toFixed(1)} cm)`);
  if (shortage.brak_wysokosc_mm > DIM_EPS) parts.push(`wysokość ${shortage.brak_wysokosc_mm} mm (${(shortage.brak_wysokosc_mm / 10).toFixed(1)} cm)`);
  if (parts.length > 0) return `brakło: ${parts.join(', ')}`;

  const diag = shortage.diagnostyka_puli;
  if (diag && diag.brak_powierzchni) {
    return `zabrakło łącznego miejsca w puli płyt (${diag.pula_plyt_liczba} szt.) — dodaj kolejną płytę`;
  }
  const modeLabel = (diag && diag.aktywny_tryb_etykieta)
    ? diag.aktywny_tryb_etykieta
    : ((typeof getCutAlgorithmMode === 'function' && getCutAlgorithmMode() === 'strict-2stage') ? 'strict-2stage' : 'tryb wieloalgorytmiczny');
  if (diag && diag.wszystkie_plyty_uzyte) {
    return `gabarytowo mieści się na pustej płycie, ale nie ma ciągłego miejsca na zapełnionych arkuszach (${modeLabel})`;
  }
  return `gabarytowo mieści się na dostępnej płycie; ograniczeniem był układ (${modeLabel}) / kolejność pakowania, nie wymiar płyty`;
}

function getSkippedCutlistReason(item, w, h, shortage = null) {
  const trim = parseDim(el('sheetTrim') && el('sheetTrim').value, sheetTrimMm);
  const sourceSheets = Array.isArray(availableSheets) ? availableSheets : [];
  if (sourceSheets.length === 0) return 'Brak dostępnych płyt w puli wejściowej.';

  if (shortage && typeof shortage === 'object') {
    if (shortage.brak_najwiekszy_mm <= DIM_EPS) {
      const diag = shortage.diagnostyka_puli;
      const modeLabel = (diag && diag.aktywny_tryb_etykieta)
        ? diag.aktywny_tryb_etykieta
        : ((typeof getCutAlgorithmMode === 'function' && getCutAlgorithmMode() === 'strict-2stage') ? 'strict-2stage' : 'tryb wieloalgorytmiczny');
      if (diag && diag.brak_powierzchni) {
        const missingAreaCm2 = Math.max(1, Math.round((diag.brak_miejsca_mm2 || 0) / 100));
        return `Wszystkie dostępne płyty (${diag.pula_plyt_liczba} szt.) są zajęte i łączna wolna powierzchnia jest za mała (brakuje co najmniej ok. ${missingAreaCm2} cm² netto plus rzaz). Dodaj kolejną płytę do puli.`;
      }
      if (diag && diag.wszystkie_plyty_uzyte) {
        const largestText = diag.najwieksza_wolna_resztka_mm
          ? ` Największa ciągła resztka na obecnych arkuszach to ${diag.najwieksza_wolna_resztka_mm.szerokosc}×${diag.najwieksza_wolna_resztka_mm.wysokosc} mm.`
          : '';
        return `Na pustej płycie formatka by się zmieściła, ale po ułożeniu pozostałych elementów na wszystkich ${diag.pula_plyt_liczba} płytach zabrakło ciągłego prostokąta przy obecnym kerfie, marginesie i usłojeniu (${modeLabel}).${largestText} Dodaj kolejną płytę lub sprawdź, czy nie wystarczy mniejszy format.`;
      }
      return `Formatka mieści się gabarytowo na dostępnej płycie, ale nie została ułożona przez aktualny układ (${modeLabel}) przy obecnym kerfie, marginesie, usłojeniu i kolejności pakowania.`;
    }
    return `Formatka jest większa niż najlepszy dostępny obszar po marginesie ${trim} mm dla dozwolonej orientacji.`;
  }

  let maxUsableW = 0;
  let maxUsableH = 0;
  const fitsAnySourceSheet = sourceSheets.some(sheet => {
    const usableW = Math.max(0, parseDim(sheet && sheet.w, 0) - trim * 2);
    const usableH = Math.max(0, parseDim(sheet && sheet.h, 0) - trim * 2);
    maxUsableW = Math.max(maxUsableW, usableW);
    maxUsableH = Math.max(maxUsableH, usableH);
    return (w <= usableW + DIM_EPS && h <= usableH + DIM_EPS) || (h <= usableW + DIM_EPS && w <= usableH + DIM_EPS);
  });

  if (!fitsAnySourceSheet) {
    return `Formatka jest większa niż dostępny obszar każdej płyty po marginesie ${trim} mm. Największy dostępny obszar: ${roundDim(maxUsableW)}×${roundDim(maxUsableH)} mm.`;
  }

  return 'Zabrakło wystarczającego ciągłego miejsca na dostępnych płytach przy aktualnym kerfie, marginesie, usłojeniu i zestawie formatek.';
}

function getSkippedCutlistDetails() {
  const skippedItems = getSkippedCutlistItems();
  if (skippedItems.length === 0) return [];
  const trim = parseDim(el('sheetTrim') && el('sheetTrim').value, sheetTrimMm);
  const poolDiag = computeSkippedPoolDiagnostics(skippedItems, trim);

  const grouped = {};
  for (const item of skippedItems) {
    const w = parseDim(item.w, 0);
    const h = parseDim(item.h, 0);
    const qtyVal = Math.max(1, Math.round(parseDim(item.qty, 1)));
    if (w <= 0 || h <= 0) continue;

    const edges = cloneEdges(item.edges);
    const grain = normalizeItemGrainDirection(item.grain);
    const shortage = buildSkippedCutlistShortageInfo(item, w, h, poolDiag);
    const reason = getSkippedCutlistReason(item, w, h, shortage);
    const key = `${w}x${h}`;
    const nameKey = item.name || '';
    const edgeKey = `${edges.l ? 1 : 0}${edges.r ? 1 : 0}${edges.t ? 1 : 0}${edges.b ? 1 : 0}`;
    const shortageKey = shortage ? `${shortage.brak_szerokosc_mm}|${shortage.brak_wysokosc_mm}|${shortage.porownano_do_plyty}|${shortage.obrocona ? 1 : 0}` : '';
    const fullKey = `${key}|${nameKey}|${grain}|${edgeKey}|${reason}|${shortageKey}`;

    if (!grouped[fullKey]) {
      grouped[fullKey] = {
        nazwa: item.name || '',
        szerokosc_mm: w,
        wysokosc_mm: h,
        ilosc: 0,
        uslojenie: grain,
        okleinowanie: {
          lewy: !!edges.l,
          prawy: !!edges.r,
          gorny: !!edges.t,
          dolny: !!edges.b
        },
        powod: reason,
        brakujacy_wymiar: shortage,
        brakujacy_wymiar_tekst: formatSkippedShortageInfo(shortage)
      };
    }
    grouped[fullKey].ilosc += qtyVal;
  }

  return Object.values(grouped).sort((a, b) => {
    if (a.szerokosc_mm !== b.szerokosc_mm) return a.szerokosc_mm - b.szerokosc_mm;
    if (a.wysokosc_mm !== b.wysokosc_mm) return a.wysokosc_mm - b.wysokosc_mm;
    return String(a.nazwa || '').localeCompare(String(b.nazwa || ''), 'pl');
  });
}

function formatSkippedCutlistDetail(detail) {
  const name = detail.nazwa ? ` (${detail.nazwa})` : '';
  const shortageText = detail.brakujacy_wymiar_tekst ? ` — ${detail.brakujacy_wymiar_tekst}` : '';
  return `${detail.ilosc}× ${detail.szerokosc_mm}×${detail.wysokosc_mm} mm${name}${shortageText} — powód: ${detail.powod}`;
}

function computeSkippedListText() {
  return getSkippedCutlistDetails().map(formatSkippedCutlistDetail).join(', ');
}

function formatSkippedCutlistDetailModalHtml(detail, index) {
  const name = detail.nazwa ? ` (${escapeHtml(detail.nazwa)})` : '';
  const shortageText = detail.brakujacy_wymiar_tekst ? escapeHtml(detail.brakujacy_wymiar_tekst) : 'Brak danych o brakującym wymiarze.';
  const reason = detail.powod ? escapeHtml(detail.powod) : 'Nieznany powód pominięcia.';
  const shortage = detail.brakujacy_wymiar && typeof detail.brakujacy_wymiar === 'object' ? detail.brakujacy_wymiar : null;
  const diag = shortage && shortage.diagnostyka_puli ? shortage.diagnostyka_puli : null;
  const comparedSheet = shortage && shortage.porownano_do_plyty ? escapeHtml(shortage.porownano_do_plyty) : '';
  const comparedArea = shortage && shortage.dostepny_obszar_mm
    ? `${shortage.dostepny_obszar_mm.szerokosc}×${shortage.dostepny_obszar_mm.wysokosc} mm`
    : '';
  const comparedLine = comparedSheet || comparedArea
    ? `<div style="font-size:12px;color:#92400e;margin-top:4px">Porównano do pustej płyty: ${comparedSheet}${comparedSheet && comparedArea ? ' — ' : ''}${escapeHtml(comparedArea)}</div>`
    : '';
  const largestRemnantLine = diag && diag.najwieksza_wolna_resztka_mm
    ? `<div style="font-size:12px;color:#92400e;margin-top:2px">Największa ciągła resztka na ułożonych płytach: ${diag.najwieksza_wolna_resztka_mm.szerokosc}×${diag.najwieksza_wolna_resztka_mm.wysokosc} mm</div>`
    : '';
  return `
    <div style="border:1px solid #f59e0b;background:#fff7ed;border-radius:8px;padding:10px;margin-bottom:8px">
      <div style="font-weight:700;color:#78350f;margin-bottom:5px">${index + 1}. ${detail.ilosc}× ${detail.szerokosc_mm}×${detail.wysokosc_mm} mm${name}</div>
      <div style="font-weight:700;color:#b45309;background:#ffedd5;border-radius:6px;padding:6px 8px;margin-bottom:6px">${shortageText}</div>
      ${comparedLine}
      ${largestRemnantLine}
      <div style="font-size:12px;color:#78350f;margin-top:6px">Powód: ${reason}</div>
    </div>
  `;
}

function showSkippedModal() {
  const skippedDetails = getSkippedCutlistDetails();
  if (!skippedDetails.length) return;
  const skippedListHtml = skippedDetails.map(formatSkippedCutlistDetailModalHtml).join('');

  document.querySelectorAll('.sheet-modal.skipped-modal').forEach(m => m.remove());

  const modal = document.createElement('div');
  modal.className = 'sheet-modal skipped-modal';
  modal.innerHTML = `
    <div class="sheet-modal-content">
      <div class="sheet-modal-header">
        <h3 class="sheet-modal-title">Formatki które się nie zmieściły</h3>
        <button class="sheet-modal-close" onclick="this.closest('.sheet-modal').remove()">×</button>
      </div>
      <div class="sheet-modal-body" style="gap:10px">
        <div style="font-size:13px;color:#92400e;background:#fef3c7;border:1px solid #f59e0b;border-radius:6px;padding:10px;line-height:1.35;max-height:55vh;overflow:auto">
          ${skippedListHtml}
        </div>
      </div>
      <div class="sheet-modal-footer">
        <button class="btn btn-primary" onclick="this.closest('.sheet-modal').remove()">OK</button>
      </div>
    </div>
  `;
  document.body.appendChild(modal);
}

// NOWE: Funkcje do obsługi informacji o efektywności
function showEfficiencyInfo(unusedCount, originalCount, usedCount) {
  const efficiencyText = `Użyto ${usedCount} z ${originalCount} płyt. Oszczędzono ${unusedCount} ${getPolishWord(unusedCount, 'płytę', 'płyty', 'płyt')}!`;
  const efficiencyListEl = el('efficiencyList');
  const efficiencyInfoEl = el('efficiencyInfo');
  if (efficiencyListEl) efficiencyListEl.textContent = efficiencyText;
  if (efficiencyInfoEl) efficiencyInfoEl.style.display = 'block';
}

function hideEfficiencyInfo() {
  const efficiencyInfoEl = el('efficiencyInfo');
  if (efficiencyInfoEl) efficiencyInfoEl.style.display = 'none';
}

function getPolishWord(count, singular, few, many) {
  if(count === 1) return singular;
  if(count > 1 && count < 5) return few;
  return many;
}

function calculateSuggestedSheet(skippedCount) {
  // Znajdź pominięte formatki
  const skippedItems = items.filter(item => {
    return !sheets.some(sheet => sheet.rects.some(rect => rect.id === item.id));
  });
  
  if (skippedItems.length === 0) return null;
  
  // Oblicz wymagane wymiary
  let maxW = 0, maxH = 0, totalArea = 0;
  
  for (const item of skippedItems) {
    maxW = Math.max(maxW, item.w, item.h);
    maxH = Math.max(maxH, item.h, item.w);
    totalArea += item.w * item.h;
  }
  
  // Sugeruj płyty o różnych rozmiarach
  const suggestions = [
    { w: 2800, h: 2070, name: 'Płyta pełna' },
    { w: maxW + 200, h: maxH + 200, name: 'Dopasowana' },
    { w: Math.ceil(Math.sqrt(totalArea * 1.2)), h: Math.ceil(Math.sqrt(totalArea * 1.2)), name: 'Kwadratowa' }
  ];
  
  // Wybierz najlepszą sugestię
  for (const suggestion of suggestions) {
    if (suggestion.w >= maxW && suggestion.h >= maxH) {
      return suggestion;
    }
  }
  
  return suggestions[0]; // Zwróć pełną płytę jako ostatnią opcję
}

function addSuggestedSheet() {
  if (suggestedSheetSize) {
    appendLooseSheetCopies({
      w: suggestedSheetSize.w,
      h: suggestedSheetSize.h,
      name: suggestedSheetSize.name,
      type: 'suggested'
    }, 1);
    
    commitSheetStateChange('sheet-added', { hideSuggestedSheet: true });
  }
}

function calcUtil(sheet){
  const usedArea = sheet.rects.reduce((s, r) => s + r.w * r.h, 0);
  return Math.round(usedArea / (sheet.sheetW * sheet.sheetH) * 100);
}

function updateSelectedSheetSummary(){
  renderCutList();
  
  if(sheets.length > 0){
    selectedSheet = Math.max(0, Math.min(selectedSheet, sheets.length - 1));
    el('utilizationRow').style.display = 'flex';
    el('utilization').textContent = calcUtil(sheets[selectedSheet]) + '%';
  } else {
    el('utilizationRow').style.display = 'none';
  }
}

function updateSummary(options = {}){
  const selectedSheetOnly = !!(options && options.selectedSheetOnly);
  if (!selectedSheetOnly) {
    el('sheetsCount').textContent = sheets.length;
    el('cutsCount').textContent = countCuts();
    
    let totalWastes = 0;
    sheets.forEach(s => totalWastes += s.wastes.length);
    el('wasteCount').textContent = `${totalWastes} szt`;
  }
  updateSelectedSheetSummary();
}

function drawPlaceholder(){
  const svg = el('mainSvg');
  svg.innerHTML = '';
  // Nie pozwalaj na zaznaczanie tekstów w SVG (psuje drag&drop)
  try {
    svg.style.userSelect = 'none';
    svg.style.webkitUserSelect = 'none';
    svg.style.msUserSelect = 'none';
  } catch (err) {
    recordSolverDiagnostic('drawSheet.userSelect', err);
  }
  
  // PROFESJONALNE: Użyj tych samych zasad co drawSheet dla spójności
  const container = svg.parentElement;
  const containerWidth = container.clientWidth - 16;
  const containerHeight = container.clientHeight - 16;
  
  // Dynamiczny viewBox dla placeholdera
  const padding = 40;
  const svgWidth = containerWidth;
  const svgHeight = containerHeight;
  
  svg.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
  svg.style.width = '100%';
  svg.style.height = 'auto';
  
  // Tło na cały dostępny obszar
  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", 0);
  bgRect.setAttribute("y", 0);
  bgRect.setAttribute("width", svgWidth);
  bgRect.setAttribute("height", svgHeight);
  bgRect.setAttribute("fill", "#f1f5f9");
  bgRect.setAttribute("stroke", "#e2e8f0");
  bgRect.setAttribute("stroke-width", 1);
  svg.appendChild(bgRect);
  
  // Tekst na środku
  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("x", svgWidth / 2);
  text.setAttribute("y", svgHeight / 2);
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("dominant-baseline", "middle");
  text.setAttribute("font-family", "Inter, sans-serif");
  text.setAttribute("font-size", "14");
  text.setAttribute("font-weight", "500");
  text.setAttribute("fill", "#94a3b8");
  text.textContent = 'Dodaj formatki i kliknij "Oblicz rozkrój"';
  svg.appendChild(text);
}

// Profesjonalne funkcje pomocnicze do rysowania płyt

const patternCache = new Map();

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function addWasteLabel(wasteG, waste, scale, fontSize) {
  const label = `${Math.round(waste.w)}×${Math.round(waste.h)}`;
  const wPx = waste.w * scale;
  const hPx = waste.h * scale;

  const pad = 4;
  const cx = waste.x * scale + wPx / 2;
  const cy = waste.y * scale + hPx / 2;

  // Nie przechwytuj kliknięć / zaznaczeń (drag&drop ma działać zawsze)
  wasteG.setAttribute("pointer-events", "none");

  const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
  text.setAttribute("x", cx);
  text.setAttribute("y", cy + fontSize * 0.3);
  text.setAttribute("text-anchor", "middle");
  text.setAttribute("dominant-baseline", "middle");
  text.setAttribute("font-family", "Inter, sans-serif");
  text.setAttribute("font-size", fontSize);
  text.setAttribute("font-weight", "500");
  text.setAttribute("fill", "#92400e");
  text.setAttribute("pointer-events", "none");
  text.textContent = label;

  // Szacowanie szerokości tekstu (bez mierzenia DOM)
  const approxTextWidth = label.length * fontSize * 0.62;
  const fitsHorizontally = approxTextWidth <= (wPx - pad * 2);
  const fitsVerticallyIfRotated = approxTextWidth <= (hPx - pad * 2);

  // Jeśli nie mieści się w poziomie, a zmieści się po obrocie - obróć
  if (!fitsHorizontally && fitsVerticallyIfRotated) {
    text.setAttribute("transform", `rotate(-90 ${cx} ${cy})`);
  } else {
    // Jeśli i tak jest na styk, wciśnij do środka odpadu (żeby nie wychodziło poza płytę)
    const minX = waste.x * scale + pad;
    const maxX = waste.x * scale + wPx - pad;
    const minY = waste.y * scale + pad;
    const maxY = waste.y * scale + hPx - pad;
    text.setAttribute("x", clamp(cx, minX, maxX));
    text.setAttribute("y", clamp(cy + fontSize * 0.3, minY, maxY));
  }

  wasteG.appendChild(text);
}

function calculateOptimalScale(sheet, container) {
  const minScale = 0.12;   // Minimalna skala, żeby mniejsze płyty były ciut większe
  const maxScale = 1.65;    // Pozwala lekko powiększyć widok, bez rozpychania ekranu
  
  const containerWidth = container.width || 800;
  const containerHeight = container.height || 600;
  const availableWidth = containerWidth - 12; // Mniejszy margines -> większy rysunek
  const availableHeight = containerHeight - 12;
  
  // Inteligentne skalowanie bazujące na proporcjach
  const sheetRatio = sheet.sheetW / sheet.sheetH;
  const containerRatio = availableWidth / availableHeight;
  
  let scale;
  if (sheetRatio > containerRatio) {
    // Płyta szersza niż kontener - ogranicz szerokość
    scale = availableWidth / sheet.sheetW;
  } else {
    // Płyta wyższa niż kontener - ogranicz wysokość
    scale = availableHeight / sheet.sheetH;
  }
  
  // Ogranicz skale do rozsądnych wartości
  scale = Math.max(minScale, Math.min(maxScale, scale));
  
  return scale;
}

function calculateDynamicPadding(sheet, scale, isThumb = false, isExport = false) {
  if (isThumb) return 8;
  if (isExport) return 120;
  
  // Minimalny padding dla oszczędności miejsca
  const basePadding = 12;  // Trochę mniejszy padding -> większa płyta na ekranie
  const scaledPadding = Math.max(basePadding, Math.min(34, Math.max(sheet.sheetW, sheet.sheetH) * scale * 0.035));
  
  return Math.round(scaledPadding);
}

function calculateFontSize(scale, isExport = false) {
  const baseSize = isExport ? 14 : 12;  // Zwiększona podstawa dla lepszej czytelności
  // Rozmiar czcionki adaptowany do skali
  const scaledSize = baseSize * Math.pow(scale, 0.5); // Pierwiastek dla łagodniejszej skali
  return Math.max(11, Math.min(20, Math.round(scaledSize))); // Zwiększone minimum
}

function getEdgeLabelLayoutMetrics(w, h, fontSize, options = {}) {
  let offset = Math.max(12, fontSize * 0.8);
  if (options && options.fitInside) {
    offset = Math.max(fontSize * 0.62, Math.min(8, Math.min(w, h) * 0.22));
    offset = Math.min(offset, Math.max(fontSize * 0.62, Math.min(w, h) / 2));
  } else {
    offset = Math.min(offset, Math.max(8, Math.min(w, h) * 0.18));
  }
  const canDraw = w >= 8 && h >= 8;
  const canFitTwoHorizontal = h >= (offset * 2 + fontSize * 2.2);
  const canFitTwoVertical = w >= (offset * 2 + fontSize * 2.2);
  return { offset, canDraw, canFitTwoHorizontal, canFitTwoVertical };
}

function getEdgeLabelInnerBox(x, y, w, h, fontSize, metrics) {
  const m = metrics || getEdgeLabelLayoutMetrics(w, h, fontSize);
  const gap = Math.max(2, fontSize * 0.25);
  if (!m.canDraw) {
    return { x: x + gap, y: y + gap, w: w - gap * 2, h: h - gap * 2 };
  }
  const edgeReserve = m.offset + fontSize * 0.55;
  const lightReserve = Math.max(2, fontSize * 0.25);
  const left = edgeReserve + gap;
  const top = edgeReserve + gap;
  const right = (m.canFitTwoVertical ? edgeReserve : lightReserve) + gap;
  const bottom = (m.canFitTwoHorizontal ? edgeReserve : lightReserve) + gap;
  return { x: x + left, y: y + top, w: w - left - right, h: h - top - bottom };
}

function getLongSideNameBox(x, y, w, h, fontSize, metrics) {
  const m = metrics || getEdgeLabelLayoutMetrics(w, h, fontSize);
  const gap = Math.max(2, fontSize * 0.25);
  if (!m.canDraw) {
    return { x: x + gap, y: y + gap, w: w - gap * 2, h: h - gap * 2 };
  }
  if (h <= w) return null;
  const edgeReserve = m.offset + fontSize * 0.55;
  const lightReserve = Math.max(2, fontSize * 0.25);
  const top = edgeReserve + gap;
  const bottom = (m.canFitTwoHorizontal ? edgeReserve : lightReserve) + gap;
  const left = Math.min(Math.max(gap, m.offset + fontSize * 0.4), Math.max(gap, w * 0.46));
  const right = gap;
  return { x: x + left, y: y + top, w: w - left - right, h: h - top - bottom };
}

function fitSingleLineLabel(text, maxWidth, maxHeight, preferredFontSize, minFontSize) {
  const raw = String(text == null ? '' : text).trim();
  const width = Number(maxWidth) || 0;
  const height = Number(maxHeight) || 0;
  const preferred = Number(preferredFontSize) || 0;
  const minSize = Number(minFontSize) || 0;
  const widthFactor = 0.58;
  if (!raw || width <= 0 || height <= 0 || preferred <= 0 || minSize <= 0) return null;
  const maxByHeight = height / 1.35;
  let fontSize = Math.min(preferred, maxByHeight);
  if (!Number.isFinite(fontSize) || fontSize < minSize) return null;
  const fullWidth = raw.length * fontSize * widthFactor;
  if (fullWidth <= width) return { text: raw, fontSize };
  const fullFitSize = Math.min(fontSize, width / Math.max(1, raw.length * widthFactor));
  if (fullFitSize >= minSize) return { text: raw, fontSize: fullFitSize };
  fontSize = Math.min(preferred, maxByHeight);
  if (fontSize < minSize) return null;
  let maxChars = Math.floor(width / Math.max(1, fontSize * widthFactor));
  if (maxChars < 2) {
    fontSize = Math.min(preferred, maxByHeight, width / (2 * widthFactor));
    if (fontSize < minSize) return null;
    maxChars = Math.floor(width / Math.max(1, fontSize * widthFactor));
  }
  if (maxChars < 2) return null;
  const fittedText = raw.length > maxChars ? raw.substring(0, Math.max(1, maxChars - 1)) + '…' : raw;
  if (fittedText.length * fontSize * widthFactor > width + 0.01) return null;
  return { text: fittedText, fontSize };
}

function fitNameLabelInBox(text, box, preferredFontSize, minFontSize, verticalBox = null) {
  const raw = String(text == null ? '' : text).trim();
  if (!raw || !box) return null;
  const horizontalFit = fitSingleLineLabel(raw, box.w, box.h, preferredFontSize, minFontSize);
  const vBox = verticalBox || (box.h > box.w ? box : null);
  const verticalMinFontSize = Math.max(4.5, minFontSize * 0.75);
  const verticalFit = vBox
    ? fitSingleLineLabel(raw, vBox.h, vBox.w, preferredFontSize, verticalMinFontSize)
    : null;
  const horizontal = horizontalFit ? { ...horizontalFit, rotation: 0, box } : null;
  const vertical = verticalFit ? { ...verticalFit, rotation: -90, box: vBox } : null;
  const scoreFit = fit => {
    if (!fit) return -1;
    const visibleChars = fit.text.endsWith('…') ? Math.max(0, fit.text.length - 1) : fit.text.length;
    const rotatedBonus = fit.rotation ? 25 : 0;
    return (fit.text === raw ? 100000 : 0) + visibleChars * 100 + fit.fontSize + rotatedBonus;
  };
  if (vertical && (!horizontal || scoreFit(vertical) > scoreFit(horizontal) + 0.2)) return vertical;
  return horizontal;
}

function getOrCreatePattern(name, config) {
  if (patternCache.has(name)) {
    return patternCache.get(name);
  }
  
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  
  if (name === 'hatchPattern') {
    const pattern = document.createElementNS("http://www.w3.org/2000/svg", "pattern");
    pattern.setAttribute("id", "hatchPattern");
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", 8);
    pattern.setAttribute("height", 8);
    
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", 0);
    line.setAttribute("y1", 8);
    line.setAttribute("x2", 8);
    line.setAttribute("y2", 0);
    line.setAttribute("stroke", "#000");
    line.setAttribute("stroke-width", 1);
    
    pattern.appendChild(line);
    defs.appendChild(pattern);
  } else if (name === 'grainPattern') {
    const pattern = document.createElementNS("http://www.w3.org/2000/svg", "pattern");
    pattern.setAttribute("id", "grainPattern");
    pattern.setAttribute("patternUnits", "userSpaceOnUse");
    pattern.setAttribute("width", 20);
    pattern.setAttribute("height", 20);
    
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    if (config.direction === 'horizontal') {
      line.setAttribute("x1", 0);
      line.setAttribute("y1", 10);
      line.setAttribute("x2", 20);
      line.setAttribute("y2", 10);
    } else {
      line.setAttribute("x1", 10);
      line.setAttribute("y1", 0);
      line.setAttribute("x2", 10);
      line.setAttribute("y2", 20);
    }
    line.setAttribute("stroke", "#059669");
    line.setAttribute("stroke-width", 1);
    
    pattern.appendChild(line);
    defs.appendChild(pattern);
  }
  
  patternCache.set(name, defs);
  return defs;
}

function drawSheet(sheet, targetSvg, isThumb, isExport){
  const svg = targetSvg || el('mainSvg');
  
  if (svg.tagName !== 'svg') {
    console.error('drawSheet expects SVG element');
    return;
  }
  
  svg.innerHTML = '';
  
  // Resetuj wartości offset na początku, aby uniknąć problemów przy zmianie rozmiaru płyty
  if (!isThumb && !isExport) {
    svgOffsetX = undefined;
    svgOffsetY = undefined;
  }
  
  // PROFESJONALNE: Inteligentne skalowanie i padding
  let scale, padding, svgWidth, svgHeight;
  
  if (!isThumb && !isExport) {
    // Pobierz rzeczywiste wymiary kontenera
    const container = svg.parentElement;
    const containerWidth = container.clientWidth - 16;
    const containerHeight = container.clientHeight - 16;
    
    // Użyj profesjonalnej funkcji skalowania
    scale = calculateOptimalScale(sheet, { width: containerWidth, height: containerHeight });
    padding = calculateDynamicPadding(sheet, scale, isThumb, isExport);
    
    // Oblicz rozmiar SVG z dynamicznym paddingiem
    svgWidth = sheet.sheetW * scale + padding * 2;
    svgHeight = sheet.sheetH * scale + padding * 2;
    
    svg.setAttribute('viewBox', `0 0 ${svgWidth} ${svgHeight}`);
    svg.style.width = '100%';
    svg.style.height = '100%';
    
    // Zapisz wartości dla innych funkcji
    svgScale = scale;
    svgPadding = padding;
    svgOffsetX = padding;
    svgOffsetY = padding;
  } else {
    // Dla miniaturek i eksportu - uproszczone obliczenia
    padding = calculateDynamicPadding(sheet, 1, isThumb, isExport);
    const viewWidth = isThumb ? 140 : 1000;  // Przywrócone oryginalne wartości
    const viewHeight = isThumb ? 100 : 780;  // Przywrócone oryginalne wartości
    const availW = viewWidth - padding * 2;
    const availH = viewHeight - padding * 2;
    scale = Math.min(availW / sheet.sheetW, availH / sheet.sheetH);
    
    svgWidth = sheet.sheetW * scale + padding * 2;
    svgHeight = sheet.sheetH * scale + padding * 2;
    
    // Aktualizuj wartości dla głównej wizualizacji
    if (!isThumb && !isExport) {
      svgScale = scale;
      svgPadding = padding;
      svgOffsetX = padding;
      svgOffsetY = padding;
    }
  }
  
  // PROFESJONALNE: Użyj cache dla patternów
  const hatchDefs = getOrCreatePattern('hatchPattern');
  svg.appendChild(hatchDefs.cloneNode(true));
  
  if(sheetGrainEnabled && !isThumb) {
    const grainDefs = getOrCreatePattern('grainPattern', { direction: sheetGrainDirection });
    svg.appendChild(grainDefs.cloneNode(true));
  }
  
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  // NOWE: Użyj wyśrodkowanych wartości offset zamiast stałego padding
  const offsetX = (typeof svgOffsetX !== 'undefined' ? svgOffsetX : padding);
  const offsetY = (typeof svgOffsetY !== 'undefined' ? svgOffsetY : padding);
  g.setAttribute("transform", `translate(${offsetX}, ${offsetY})`);
  
  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", 0);
  bgRect.setAttribute("y", 0);
  bgRect.setAttribute("width", sheet.sheetW * scale);
  bgRect.setAttribute("height", sheet.sheetH * scale);
  bgRect.setAttribute("fill", "#f8fafc");
  bgRect.setAttribute("stroke", "#334155");
  bgRect.setAttribute("stroke-width", 2);
  g.appendChild(bgRect);
  
  if(sheetGrainEnabled && !isThumb) {
    const grainRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    grainRect.setAttribute("x", 0);
    grainRect.setAttribute("y", 0);
    grainRect.setAttribute("width", sheet.sheetW * scale);
    grainRect.setAttribute("height", sheet.sheetH * scale);
    grainRect.setAttribute("fill", "url(#grainPattern)");
    grainRect.setAttribute("opacity", "0.15");
    g.appendChild(grainRect);
  }
  
  for(const waste of sheet.wastes) {
    // MINIATURKI: Nie pokazuj odpadów - tylko czysty rozkrój
    if(!isThumb) {
      const wasteG = document.createElementNS("http://www.w3.org/2000/svg", "g");
      wasteG.setAttribute("pointer-events", "none");
      
      const wasteRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      wasteRect.setAttribute("x", waste.x * scale);
      wasteRect.setAttribute("y", waste.y * scale);
      wasteRect.setAttribute("width", waste.w * scale);
      wasteRect.setAttribute("height", waste.h * scale);
      wasteRect.setAttribute("fill", "rgba(251, 191, 36, 0.25)");
      wasteRect.setAttribute("stroke", "#f59e0b");
      wasteRect.setAttribute("stroke-width", 1);
      wasteRect.setAttribute("stroke-dasharray", "4,3");
      wasteRect.setAttribute("pointer-events", "none");
      wasteG.appendChild(wasteRect);
      
      // PROFESJONALNE: Dynamiczny rozmiar tekstu i inteligentne progi
      const fontSize = calculateFontSize(scale, isExport);
      const minTextWidth = 35;
      const minTextHeight = 20;
      
      if(waste.w * scale > minTextWidth && waste.h * scale > minTextHeight) {
        addWasteLabel(wasteG, waste, scale, fontSize);
      }
      
      g.appendChild(wasteG);
    }
  }
  
  // Poprawka: dodajemy atrybuty do rect dla identyfikacji
  for(const r of sheet.rects){
    const rectG = document.createElementNS("http://www.w3.org/2000/svg", "g");
    rectG.setAttribute("data-rect-id", r.id);
    
    const x = r.x * scale;
    const y = r.y * scale;
    const w = r.w * scale;
    const h = r.h * scale;
    const color = getColor(r.colorIndex || 0);
    
    // MINIATURKI: Uproszczone wyświetlanie formatek
    if(isThumb) {
      // Tylko prosty prostokąt dla miniaturek - bez szczegółów
      const fillRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      fillRect.setAttribute("x", x);
      fillRect.setAttribute("y", y);
      fillRect.setAttribute("width", w);
      fillRect.setAttribute("height", h);
      fillRect.setAttribute("fill", r.rotated ? "#ede9fe" : color + "33");
      fillRect.setAttribute("stroke", r.rotated ? "#7c3aed" : color);
      fillRect.setAttribute("stroke-width", 1);
      rectG.appendChild(fillRect);
    } else {
      // Pełne szczegóły dla głównego widoku
      const fillRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      fillRect.setAttribute("x", x);
      fillRect.setAttribute("y", y);
      fillRect.setAttribute("width", w);
      fillRect.setAttribute("height", h);
      // Gdy włączone jest usłojenie płyty, zbyt przezroczyste formatki przepuszczają
      // wzór usłojenia płyty i wygląda to jak "najebane" linie na formatce.
      // Dlatego podbijamy krycie wypełnienia formatek.
      fillRect.setAttribute("fill", r.rotated ? "#ede9fe" : (sheetGrainEnabled ? (color + "80") : (color + "22")));
      rectG.appendChild(fillRect);
      
      const strokeRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      strokeRect.setAttribute("x", x);
      strokeRect.setAttribute("y", y);
      strokeRect.setAttribute("width", w);
      strokeRect.setAttribute("height", h);
      strokeRect.setAttribute("fill", "none");
      strokeRect.setAttribute("stroke", r.movedManually ? "#0f172a" : (r.rotated ? "#7c3aed" : color));
      strokeRect.setAttribute("stroke-width", r.movedManually ? 3 : (r.rotated ? 2.5 : 1.5));
      if (r.movedManually) {
        strokeRect.setAttribute("stroke-dasharray", "6,4");
      }
      rectG.appendChild(strokeRect);
      
      // Okleinowanie widoczne na wydruku tak samo jak na ekranie
      drawSVGEdgeBanding(rectG, r, x, y, w, h);
      
      // PROFESJONALNE: Dynamiczne progi i rozmiary tekstu
      const fontSize = calculateFontSize(scale, isExport);
      const minDimensionsWidth = Math.max(25, fontSize * 2.5);
      const minDimensionsHeight = Math.max(18, fontSize * 1.5);
      
      // Wymiary i nazwy - inteligentne progowanie
      if(w > minDimensionsWidth || h > minDimensionsHeight) {
        drawSVGDimensionsOnEdges(rectG, r, x, y, w, h, isExport);
      } else if (w > Math.max(18, fontSize * 2.0) && h > Math.max(12, fontSize * 1.2)) {
        const placedDims = getPlacedRectDisplayDims(r);
        const displayW = placedDims.w;
        const displayH = placedDims.h;
        const miniFS = Math.max(8, Math.min(fontSize - 2, 11));
        const lineH = miniFS * 1.35;
        const cx = x + w / 2;
        const cy = y + h / 2;

        const textEl = document.createElementNS("http://www.w3.org/2000/svg", "text");
        textEl.setAttribute("text-anchor", "middle");
        textEl.setAttribute("font-family", "Inter, sans-serif");
        textEl.setAttribute("font-size", miniFS);
        textEl.setAttribute("font-weight", "700");
        textEl.setAttribute("fill", "#111827");
        textEl.setAttribute("stroke", "rgba(255,255,255,0.92)");
        textEl.setAttribute("stroke-width", "2.5");
        textEl.setAttribute("paint-order", "stroke");
        textEl.setAttribute("pointer-events", "none");

        if (h >= miniFS * 2.8) {
          // Dwie linie: ↔ szerokość (pozioma) / ↕ wysokość (pionowa)
          const span1 = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
          span1.setAttribute("x", cx);
          span1.setAttribute("y", cy - lineH * 0.5);
          span1.setAttribute("dominant-baseline", "middle");
          span1.textContent = `↔ ${Math.round(displayW)}`;
          textEl.appendChild(span1);

          const span2 = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
          span2.setAttribute("x", cx);
          span2.setAttribute("y", cy + lineH * 0.5);
          span2.setAttribute("dominant-baseline", "middle");
          span2.textContent = `↕ ${Math.round(displayH)}`;
          textEl.appendChild(span2);
        } else {
          // Za mała formatka — jedna linia ze strzałkami
          textEl.setAttribute("x", cx);
          textEl.setAttribute("y", cy);
          textEl.setAttribute("dominant-baseline", "middle");
          textEl.textContent = `↔${Math.round(displayW)} ↕${Math.round(displayH)}`;
        }

        rectG.appendChild(textEl);
      }

      if(r.name && w > 8 && h > 8) {
        const innerBox = getEdgeLabelInnerBox(x, y, w, h, fontSize);
        const longSideBox = getLongSideNameBox(x, y, w, h, fontSize);
        const nameFit = fitNameLabelInBox(r.name, innerBox, fontSize, Math.max(7, fontSize * 0.58), longSideBox);
        if (nameFit) {
          const nameBox = nameFit.box || innerBox;
          const nameCx = nameBox.x + nameBox.w / 2;
          const nameCy = nameBox.y + nameBox.h / 2;
          const nameText = document.createElementNS("http://www.w3.org/2000/svg", "text");
          nameText.setAttribute("x", nameCx);
          nameText.setAttribute("y", nameCy);
          nameText.setAttribute("text-anchor", "middle");
          nameText.setAttribute("dominant-baseline", "middle");
          nameText.setAttribute("font-family", "Inter, sans-serif");
          nameText.setAttribute("font-size", nameFit.fontSize);
          nameText.setAttribute("font-weight", "600");
          nameText.setAttribute("fill", "#000");
          nameText.setAttribute("stroke", "rgba(255,255,255,0.92)");
          nameText.setAttribute("stroke-width", Math.max(1.6, Math.min(3, nameFit.fontSize * 0.18)));
          nameText.setAttribute("paint-order", "stroke");
          nameText.setAttribute("pointer-events", "none");
          if (nameFit.rotation) {
            nameText.setAttribute("transform", `rotate(${nameFit.rotation}, ${nameCx}, ${nameCy})`);
          }
          nameText.textContent = nameFit.text;
          rectG.appendChild(nameText);
        }
      }
    }
    
    g.appendChild(rectG);
  }

  const cutStepsForDisplay = !isThumb && sheet ? getSheetCutPlanDisplaySteps(sheet) : [];
  const manualCutSelection = isManualCutPlanEditActive(sheet) ? getManualCutPlanSelectedSourceIndexes(sheet) : null;
  if (!isThumb && sheet && cutStepsForDisplay.length > 0) {
    const cutG = document.createElementNS("http://www.w3.org/2000/svg", "g");
    cutG.setAttribute('pointer-events', 'none');

    for (let i = 0; i < cutStepsForDisplay.length; i++) {
      const s = cutStepsForDisplay[i];
      if (!s || (s.direction !== 'horizontal' && s.direction !== 'vertical')) continue;
      const sourceIndex = getCutStepDisplayIndex(s, i);
      const lineDomIndex = String(sourceIndex).replace(/[^0-9A-Za-z_-]/g, '_');
      const pos = typeof s.position === 'number' ? s.position : 0;

      const clampMm = (v, max) => Math.max(0, Math.min(max, v));
      const maxA = (s.direction === 'vertical') ? sheet.sheetH : sheet.sheetW;
      const maxP = (s.direction === 'vertical') ? sheet.sheetW : sheet.sheetH;
      const pClamped = clampMm(pos, maxP);

      const segments = Array.isArray(s.segments) && s.segments.length > 0 ? s.segments : null;
      const segsToDraw = segments ? segments : [{ startMm: s.startMm, endMm: s.endMm, lengthMm: s.lengthMm }];

      for (let j = 0; j < segsToDraw.length; j++) {
        const seg = segsToDraw[j] || {};
        let a = typeof seg.startMm === 'number' ? seg.startMm : (typeof s.startMm === 'number' ? s.startMm : 0);
        let b = typeof seg.endMm === 'number' ? seg.endMm : (typeof s.endMm === 'number' ? s.endMm : 0);
        if (!(typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > 0)) {
          const len = typeof s.lengthMm === 'number' ? s.lengthMm : 0;
          if (s.direction === 'vertical') { a = 0; b = len || sheet.sheetH; }
          else { a = 0; b = len || sheet.sheetW; }
        }

        const aClamped = clampMm(Math.min(a, b), maxA);
        const bClamped = clampMm(Math.max(a, b), maxA);
        if (Math.abs(bClamped - aClamped) <= DIM_EPS) continue;

        const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
        line.setAttribute('id', `cutStepLine_${lineDomIndex}_${j}`);
        if (s.direction === 'vertical') {
          line.setAttribute('x1', pClamped * scale);
          line.setAttribute('x2', pClamped * scale);
          line.setAttribute('y1', aClamped * scale);
          line.setAttribute('y2', bClamped * scale);
        } else {
          line.setAttribute('x1', aClamped * scale);
          line.setAttribute('x2', bClamped * scale);
          line.setAttribute('y1', pClamped * scale);
          line.setAttribute('y2', pClamped * scale);
        }
        // Kolor linii zależny od etapu (S0=szary obrzyn, S1=niebieski, S2=pomarańczowy, S3=zielony, S4+=fioletowy)
        const stgN = typeof s.stage === 'number' ? s.stage : 0;
        const selectedManualLine = manualCutSelection && manualCutSelection.has(sourceIndex);
        const hideIdleManualLine = manualCutSelection && !selectedManualLine;
        const lineColor = selectedManualLine ? '#78be20' : (stgN===0?'#64748b':stgN===1?'#3b82f6':stgN===2?'#f59e0b':stgN===3?'#10b981':'#8b5cf6');

        // Biały cień za linią (kontrast na kolorowych formatkach)
        const shadow = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        shadow.setAttribute('id', `cutStepShadow_${lineDomIndex}_${j}`);
        if (s.direction === 'vertical') {
          shadow.setAttribute('x1', pClamped * scale); shadow.setAttribute('x2', pClamped * scale);
          shadow.setAttribute('y1', aClamped * scale); shadow.setAttribute('y2', bClamped * scale);
        } else {
          shadow.setAttribute('x1', aClamped * scale); shadow.setAttribute('x2', bClamped * scale);
          shadow.setAttribute('y1', pClamped * scale); shadow.setAttribute('y2', pClamped * scale);
        }
        shadow.setAttribute('stroke', 'white');
        shadow.setAttribute('stroke-width', '5');
        shadow.setAttribute('stroke-linecap', 'round');
        shadow.setAttribute('opacity', hideIdleManualLine ? '0' : '0.55');
        cutG.appendChild(shadow);

        // Główna przerywana linia cięcia
        line.setAttribute('data-stage', String(stgN));
        line.setAttribute('stroke', lineColor);
        line.setAttribute('stroke-width', selectedManualLine ? '3' : '2');
        line.setAttribute('stroke-dasharray', selectedManualLine ? 'none' : '9 5');
        line.setAttribute('stroke-linecap', 'round');
        line.setAttribute('opacity', hideIdleManualLine ? '0' : (selectedManualLine ? '1' : '0.82'));
        cutG.appendChild(line);

      }
    }

    g.appendChild(cutG);

    // Niewidoczne szerokie linie do wykrywania hover na podglądzie SVG
    const hitG = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    hitG.setAttribute('pointer-events', 'all');
    for (let hi = 0; hi < cutStepsForDisplay.length; hi++) {
      const hs = cutStepsForDisplay[hi];
      if (!hs || (hs.direction !== 'horizontal' && hs.direction !== 'vertical')) continue;
      const sourceIndex = getCutStepDisplayIndex(hs, hi);
      const hitStrokeWidth = hs.manualCutVariant === 'full' ? '42' : (hs.manualCutVariant === 'edge-group' ? '36' : '18');
      const hpos = typeof hs.position === 'number' ? hs.position : 0;
      const hmaxA = hs.direction === 'vertical' ? sheet.sheetH : sheet.sheetW;
      const hmaxP = hs.direction === 'vertical' ? sheet.sheetW : sheet.sheetH;
      const hpC = Math.max(0, Math.min(hpos, hmaxP));
      const hSegs = (Array.isArray(hs.segments) && hs.segments.length > 0)
        ? hs.segments : [{ startMm: hs.startMm, endMm: hs.endMm, lengthMm: hs.lengthMm }];
      for (const hseg of hSegs) {
        let ha = typeof hseg.startMm === 'number' ? hseg.startMm : (typeof hs.startMm === 'number' ? hs.startMm : 0);
        let hb = typeof hseg.endMm === 'number' ? hseg.endMm : (typeof hs.endMm === 'number' ? hs.endMm : 0);
        if (!(Number.isFinite(ha) && Number.isFinite(hb) && Math.abs(ha - hb) > 0)) {
          const hl = typeof hs.lengthMm === 'number' ? hs.lengthMm : 0;
          if (hs.direction === 'vertical') { ha = 0; hb = hl || sheet.sheetH; }
          else { ha = 0; hb = hl || sheet.sheetW; }
        }
        const haC = Math.max(0, Math.min(Math.min(ha, hb), hmaxA));
        const hbC = Math.max(0, Math.min(Math.max(ha, hb), hmaxA));
        if (Math.abs(hbC - haC) <= 0.5) continue;
        const alongHitPad = hs.manualCutVariant === 'full' ? 18 : (hs.manualCutVariant === 'edge-group' ? 14 : 4);
        const hitStart = Math.max(0, haC - alongHitPad);
        const hitEnd = Math.min(hmaxA, hbC + alongHitPad);
        const hitLine = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        if (hs.direction === 'vertical') {
          hitLine.setAttribute('x1', hpC * scale); hitLine.setAttribute('x2', hpC * scale);
          hitLine.setAttribute('y1', hitStart * scale); hitLine.setAttribute('y2', hitEnd * scale);
        } else {
          hitLine.setAttribute('x1', hitStart * scale); hitLine.setAttribute('x2', hitEnd * scale);
          hitLine.setAttribute('y1', hpC * scale); hitLine.setAttribute('y2', hpC * scale);
        }
        hitLine.setAttribute('stroke', 'transparent');
        hitLine.setAttribute('stroke-width', hitStrokeWidth);
        hitLine.setAttribute('stroke-linecap', 'round');
        hitLine.setAttribute('data-cut-step-hit', '1');
        hitLine.style.cursor = 'pointer';
        (function(idx){
          hitLine.addEventListener('mousedown', event => {
            event.stopPropagation();
          });
          hitLine.addEventListener('mouseover', () => {
            setHoveredCutStep(idx);
          });
          hitLine.addEventListener('mouseout', () => {
            setHoveredCutStep(cutStepClickedIndex);
          });
          hitLine.addEventListener('click', event => {
            event.stopPropagation();
            if (handleManualCutPlanStepClick(idx)) return;
            if (cutStepClickedIndex === idx) {
              setCutStepClickedIndex(null);
              setHoveredCutStep(null);
            } else {
              setCutStepClickedIndex(idx);
              setHoveredCutStep(idx);
              const row = getCutListRowByIndex(idx);
              if (row) row.scrollIntoView({block:'nearest'});
            }
          });
        })(sourceIndex);
        hitG.appendChild(hitLine);
      }
    }
    g.appendChild(hitG);
    if (hoveredCutStepIndex !== null) setHoveredCutStep(hoveredCutStepIndex);
  }
  
  svg.appendChild(g);

  if(!isThumb) {
    // PROFESJONALNE: Dynamiczny rozmiar tekstu wymiarów płyty
    const dimensionFontSize = calculateFontSize(scale, isExport);
    const textPadding = padding * 0.3;
    
    const widthText = document.createElementNS("http://www.w3.org/2000/svg", "text");
    widthText.setAttribute("x", padding + (sheet.sheetW * scale) / 2);
    widthText.setAttribute("y", svgHeight - textPadding);
    widthText.setAttribute("text-anchor", "middle");
    widthText.setAttribute("dominant-baseline", "middle");
    widthText.setAttribute("font-family", "Inter, sans-serif");
    widthText.setAttribute("font-size", dimensionFontSize);
    widthText.setAttribute("font-weight", "500");
    widthText.setAttribute("fill", "#64748b");
    widthText.setAttribute("pointer-events", "none");
    widthText.textContent = `${sheet.sheetW} mm`;
    svg.appendChild(widthText);
    
    const heightText = document.createElementNS("http://www.w3.org/2000/svg", "text");
    heightText.setAttribute("x", textPadding);
    heightText.setAttribute("y", padding + (sheet.sheetH * scale) / 2);
    heightText.setAttribute("text-anchor", "middle");
    heightText.setAttribute("dominant-baseline", "middle");
    heightText.setAttribute("transform", `rotate(-90, ${textPadding}, ${padding + (sheet.sheetH * scale) / 2})`);
    heightText.setAttribute("font-family", "Inter, sans-serif");
    heightText.setAttribute("font-size", dimensionFontSize);
    heightText.setAttribute("font-weight", "500");
    heightText.setAttribute("fill", "#64748b");
    heightText.setAttribute("pointer-events", "none");
    heightText.textContent = `${sheet.sheetH} mm`;
    svg.appendChild(heightText);
  }
}


function drawSVGEdgeBanding(parentG, r, x, y, w, h, bandW = 6) {
  
  let edges = r.edges;
  if(r.rotated) {
    edges = {
      l: r.edges.t,
      r: r.edges.b,
      t: r.edges.l,
      b: r.edges.r
    };
  }
  
  if(edges.l) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", x);
    rect.setAttribute("y", y);
    rect.setAttribute("width", bandW);
    rect.setAttribute("height", h);
    rect.setAttribute("fill", "url(#hatchPattern)");
    parentG.appendChild(rect);
  }
  
  if(edges.r) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", x + w - bandW);
    rect.setAttribute("y", y);
    rect.setAttribute("width", bandW);
    rect.setAttribute("height", h);
    rect.setAttribute("fill", "url(#hatchPattern)");
    parentG.appendChild(rect);
  }
  
  if(edges.t) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", x);
    rect.setAttribute("y", y);
    rect.setAttribute("width", w);
    rect.setAttribute("height", bandW);
    rect.setAttribute("fill", "url(#hatchPattern)");
    parentG.appendChild(rect);
  }
  
  if(edges.b) {
    const rect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    rect.setAttribute("x", x);
    rect.setAttribute("y", y + h - bandW);
    rect.setAttribute("width", w);
    rect.setAttribute("height", bandW);
    rect.setAttribute("fill", "url(#hatchPattern)");
    parentG.appendChild(rect);
  }
}

function getPlacedRectDisplayDims(r) {
  if (!r || typeof r !== 'object') return { w: 0, h: 0 };
  const placedW = Number(r.w);
  const placedH = Number(r.h);
  // Wymiar na krawędziach SVG/PDF musi zawsze odpowiadać faktycznie narysowanemu bokowi (r.w = poziom, r.h = pion),
  // niezależnie od tego, czy formatka miała ustawione origW/origH lub była obrócona.
  if (Number.isFinite(placedW) && placedW > 0 && Number.isFinite(placedH) && placedH > 0) {
    return { w: placedW, h: placedH };
  }
  const fallbackW = r.rotated ? (r.origH || r.h) : (r.origW || r.w);
  const fallbackH = r.rotated ? (r.origW || r.w) : (r.origH || r.h);
  return {
    w: Math.max(0, Number(fallbackW) || 0),
    h: Math.max(0, Number(fallbackH) || 0)
  };
}

function drawSVGDimensionsOnEdges(parentG, r, x, y, w, h, isExport, options = {}) {
  // PROFESJONALNE: Dynamiczny rozmiar czcionki zamiast stałej wartości
  const baseFontSize = isExport ? 24 : 16;  // Większa czcionka
  
  const placedDims = getPlacedRectDisplayDims(r);
  const displayW = placedDims.w;
  const displayH = placedDims.h;
  const displayWText = String(Math.round(displayW));
  const displayHText = String(Math.round(displayH));
  const requestedFontSize = Number(options && options.fontSize);
  let fontSize = Number.isFinite(requestedFontSize) && requestedFontSize > 0
    ? requestedFontSize
    : (isExport ? baseFontSize : calculateFontSize(svgScale || 1, isExport));
  if (options && options.fitInside) {
    const minSide = Math.max(1, Math.min(w, h));
    const maxWidthFont = Math.max(4, (w - 4) / Math.max(1, displayWText.length * 0.58));
    const maxHeightFont = Math.max(4, (h - 4) / Math.max(1, displayHText.length * 0.58));
    const maxThicknessFont = Math.max(4, minSide * 0.3);
    fontSize = Math.max(4, Math.min(fontSize, maxWidthFont, maxHeightFont, maxThicknessFont));
  }
  
  function addLabelWithBg(text, tx, ty, rotation = 0) {
    const labelG = document.createElementNS("http://www.w3.org/2000/svg", "g");
    labelG.setAttribute("pointer-events", "none");
    
    if(rotation !== 0) {
      labelG.setAttribute("transform", `translate(${tx}, ${ty}) rotate(${rotation * 180 / Math.PI})`);
      tx = 0;
      ty = 0;
    }
    
    // PROFESJONALNE: Dokładniejsze obliczanie szerokości tekstu
    const textWidth = text.length * fontSize * 0.55; // Lepszy współczynnik dla Inter
    const padding = Math.max(2, fontSize * 0.2); // Dynamiczny padding
    
    // Na wydruku/eksporcie nie rysuj białego tła pod etykietami
    if(!isExport) {
      const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      bgRect.setAttribute("x", tx - textWidth / 2 - padding);
      bgRect.setAttribute("y", ty - fontSize / 2 - padding);
      bgRect.setAttribute("width", textWidth + padding * 2);
      bgRect.setAttribute("height", fontSize + padding * 2);
      bgRect.setAttribute("fill", "rgba(255,255,255,0.9)");
      bgRect.setAttribute("stroke", "rgba(0,0,0,0.1)");
      bgRect.setAttribute("stroke-width", 0.5);
      bgRect.setAttribute("rx", Math.max(1, fontSize * 0.15));
      bgRect.setAttribute("pointer-events", "none");
      labelG.appendChild(bgRect);
    }
    
    const textEl = document.createElementNS("http://www.w3.org/2000/svg", "text");
    textEl.setAttribute("x", tx);
    textEl.setAttribute("y", ty);
    textEl.setAttribute("text-anchor", "middle");
    textEl.setAttribute("dominant-baseline", "middle");
    textEl.setAttribute("font-family", "Inter, sans-serif");
    textEl.setAttribute("font-size", fontSize);
    textEl.setAttribute("font-weight", "600");
    textEl.setAttribute("fill", isExport ? "#111827" : "#0f172a");
    if (isExport) {
      textEl.setAttribute("stroke", "rgba(255,255,255,0.9)");
      textEl.setAttribute("stroke-width", Math.max(1.1, Math.min(3, fontSize * 0.16)));
      textEl.setAttribute("paint-order", "stroke");
    }
    textEl.setAttribute("pointer-events", "none");
    textEl.textContent = text;
    labelG.appendChild(textEl);
    
    parentG.appendChild(labelG);
  }
  
  const minSizeThreshold = Math.max(30, fontSize * 2.5);
  let offset = Math.max(12, fontSize * 0.8);
  if (options && options.fitInside) {
    offset = Math.max(fontSize * 0.62, Math.min(8, Math.min(w, h) * 0.22));
    offset = Math.min(offset, Math.max(fontSize * 0.62, Math.min(w, h) / 2));
  } else {
    // Dla małych formatek zmniejsz offset, żeby etykiety nie wchodziły w środek
    // i nie nachodziły na nazwę.
    offset = Math.min(offset, Math.max(8, Math.min(w, h) * 0.18));
  }

  // Minimalny próg — tylko naprawdę mikroskopijne formatki pomijamy
  const canDraw = w >= 8 && h >= 8;
  if (!canDraw) return;

  const canFitTwoHorizontal = h >= (offset * 2 + fontSize * 2.2);
  const canFitTwoVertical = w >= (offset * 2 + fontSize * 2.2);

  // Zawsze pokazuj szerokość u góry (duplikat na dole tylko gdy jest miejsce)
  addLabelWithBg(displayWText, x + w / 2, y + offset);
  if (canFitTwoHorizontal) {
    addLabelWithBg(displayWText, x + w / 2, y + h - offset);
  }

  // Zawsze pokazuj wysokość po lewej (duplikat po prawej tylko gdy jest miejsce)
  addLabelWithBg(displayHText, x + offset, y + h / 2, -Math.PI / 2);
  if (canFitTwoVertical) {
    addLabelWithBg(displayHText, x + w - offset, y + h / 2, Math.PI / 2);
  }
}

function drawRectLabels(rectG, r, x, y, w, h, isExport, isPrint, scale, sheet) {
  const placedDims = getPlacedRectDisplayDims(r);
  const displayW = placedDims.w;
  const displayH = placedDims.h;
  const dimStr = Math.round(displayW) + '×' + Math.round(displayH);
  const name = (r.name && r.name.trim()) ? r.name.trim() : '';

  // Font sizes scaled for context
  const dimFS  = isPrint ? 12 : (isExport ? 18 : 11);
  const nameFS = isPrint ? 10 : (isExport ? 14 : 10);
  const sw = isPrint ? 3.5 : (isExport ? 4 : 2.5);

  // Estimated pixel widths (monospace-ish coefficient 0.58)
  const dimPx  = dimStr.length * dimFS * 0.58;
  const namePx = Math.min(name.length, 14) * nameFS * 0.58;

  const cx = x + w / 2;
  const cy = y + h / 2;

  function makeTxt(g, text, tx, ty, fs, bold) {
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', tx);
    t.setAttribute('y', ty);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'middle');
    t.setAttribute('font-family', 'Inter, sans-serif');
    t.setAttribute('font-size', fs);
    t.setAttribute('font-weight', bold ? '700' : '500');
    t.setAttribute('fill', '#111827');
    t.setAttribute('stroke', 'rgba(255,255,255,0.97)');
    t.setAttribute('stroke-width', Math.max(1.1, Math.min(sw, fs * 0.28)));
    t.setAttribute('paint-order', 'stroke');
    t.setAttribute('pointer-events', 'none');
    t.textContent = text;
    g.appendChild(t);
    return t;
  }

  // LARGE rect (enough room for 4-edge dims + name in center)
  // Thresholds in px: at least 80px wide and 55px tall
  const isLarge = (w >= 80 && h >= 55);

  if ((isPrint || isExport) && !isLarge) {
    const edgeLabelFS = Math.min(dimFS, Math.max(4, Math.min(w, h) * 0.3));
    const edgeMetrics = getEdgeLabelLayoutMetrics(w, h, edgeLabelFS, { fitInside: true });
    drawSVGDimensionsOnEdges(rectG, r, x, y, w, h, isExport, { fitInside: true, fontSize: edgeLabelFS });
    if (name) {
      const innerBox = getEdgeLabelInnerBox(x, y, w, h, edgeLabelFS, edgeMetrics);
      const longSideBox = getLongSideNameBox(x, y, w, h, edgeLabelFS, edgeMetrics);
      const nameFit = fitNameLabelInBox(name, innerBox, nameFS, isPrint ? 5.5 : 6, longSideBox);
      if (nameFit) {
        const nameBox = nameFit.box || innerBox;
        const nameCx = nameBox.x + nameBox.w / 2;
        const nameCy = nameBox.y + nameBox.h / 2;
        const nameText = makeTxt(rectG, nameFit.text, nameCx, nameCy, nameFit.fontSize, false);
        if (nameFit.rotation) {
          nameText.setAttribute('transform', `rotate(${nameFit.rotation}, ${nameCx}, ${nameCy})`);
        }
      }
    }
    return;
  }

  if (isLarge) {
    // Professional: dims on 4 edges
    drawSVGDimensionsOnEdges(rectG, r, x, y, w, h, isExport);
    // Name only in center (no redundant dim text)
    if (name) {
      // Only show name if it fits without touching edge labels
      const edgeLabelFS = isExport ? 24 : calculateFontSize(scale || svgScale || 1, isExport);
      const edgeMetrics = getEdgeLabelLayoutMetrics(w, h, edgeLabelFS);
      const innerBox = getEdgeLabelInnerBox(x, y, w, h, edgeLabelFS, edgeMetrics);
      const longSideBox = getLongSideNameBox(x, y, w, h, edgeLabelFS, edgeMetrics);
      const nameFit = fitNameLabelInBox(name, innerBox, nameFS, isPrint ? 5.5 : 6, longSideBox);
      if (nameFit) {
        const nameBox = nameFit.box || innerBox;
        const nameCx = nameBox.x + nameBox.w / 2;
        const nameCy = nameBox.y + nameBox.h / 2;
        const nameText = makeTxt(rectG, nameFit.text, nameCx, nameCy, nameFit.fontSize, false);
        if (nameFit.rotation) {
          nameText.setAttribute('transform', `rotate(${nameFit.rotation}, ${nameCx}, ${nameCy})`);
        }
      }
    }
    return;
  }

  // MEDIUM: fits dim text inside the rect
  const insideOk = (w >= dimPx + 8) && (h >= dimFS * 1.7);

  if (insideOk) {
    const canName = name && (w >= namePx + 8) && (h >= dimFS * 1.7 + nameFS * 1.7 + 4);
    if (canName) {
      const gap = (dimFS + nameFS) * 0.55;
      const trimName = name.length > 16 ? name.substring(0, 15) + '…' : name;
      makeTxt(rectG, trimName, cx, cy - gap * 0.52, nameFS, false);
      makeTxt(rectG, dimStr,   cx, cy + gap * 0.52, dimFS,  true);
    } else {
      makeTxt(rectG, dimStr, cx, cy, dimFS, true);
    }
    return;
  }

  // SMALL: place dim label outside the rect (below, or above if no room below)
  const outerFS = isPrint ? 8 : (isExport ? 12 : 8);
  const osw = isPrint ? 3 : 2;
  const sheetHpx = (sheet ? sheet.sheetH : 99999) * scale;
  const belowY = y + h + outerFS + 2;
  const useBelow = (belowY + outerFS * 0.5) <= sheetHpx;
  const oty = useBelow ? belowY : (y - outerFS * 0.5 - 2);

  const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
  t.setAttribute('x', cx);
  t.setAttribute('y', oty);
  t.setAttribute('text-anchor', 'middle');
  t.setAttribute('dominant-baseline', useBelow ? 'auto' : 'middle');
  t.setAttribute('font-family', 'Inter, sans-serif');
  t.setAttribute('font-size', outerFS);
  t.setAttribute('font-weight', '700');
  t.setAttribute('fill', '#111827');
  t.setAttribute('stroke', 'rgba(255,255,255,0.97)');
  t.setAttribute('stroke-width', osw);
  t.setAttribute('paint-order', 'stroke');
  t.setAttribute('pointer-events', 'none');
  t.textContent = dimStr;
  rectG.appendChild(t);
}

function renderThumbs(){
  const container = el('thumbsContainer'); 
  const wrap = el('sheetTabsWrap');
  if(!container || !wrap) return;
  container.innerHTML = '';
  container.className = 'sheet-tabs';
  if(selectedSheet >= sheets.length) selectedSheet = Math.max(0, sheets.length - 1);
  if(sheets.length === 0){ wrap.style.display = 'none'; return; }
  wrap.style.display = 'flex';
  
  sheets.forEach((sheet, i) => {
    const div = document.createElement('button'); 
    div.type = 'button';
    div.dataset.sheetIndex = String(i);
    div.className = 'thumb-vertical sheet-tab-button' + (i === selectedSheet ? ' selected' : '');
    div.onclick = () => selectSheet(i);
    const sheetWidth = Math.round(sheet.sheetW);
    const sheetHeight = Math.round(sheet.sheetH);
    const sheetUtil = calcUtil(sheet);
    div.title = `Płyta ${i + 1} • ${sheetWidth} × ${sheetHeight} mm • ${sheetUtil}% wykorzystania`;
    
    const label = document.createElement('div'); 
    label.className = 'sheet-tab-title';
    label.textContent = `Płyta ${i + 1}`;

    const sizeLabel = document.createElement('div'); 
    sizeLabel.className = 'sheet-tab-meta';
    sizeLabel.textContent = `${sheetWidth} × ${sheetHeight}`;
    
    const utilLabel = document.createElement('div'); 
    utilLabel.className = 'sheet-tab-util';
    utilLabel.textContent = `${sheetUtil}%`;
    
    div.appendChild(label); 
    div.appendChild(sizeLabel); 
    div.appendChild(utilLabel); 
    container.appendChild(div);
  });
}

function syncThumbSelectionState() {
  const container = el('thumbsContainer');
  const wrap = el('sheetTabsWrap');
  if (!container || !wrap) return;
  if (selectedSheet >= sheets.length) selectedSheet = Math.max(0, sheets.length - 1);
  if (sheets.length === 0) {
    wrap.style.display = 'none';
    return;
  }
  const buttons = container.querySelectorAll('.sheet-tab-button');
  if (buttons.length !== sheets.length) {
    renderThumbs();
    return;
  }
  wrap.style.display = 'flex';
  buttons.forEach((button, index) => {
    button.classList.toggle('selected', index === selectedSheet);
  });
}

function selectSheet(i){ 
  setCutStepClickedIndex(null);
  setHoveredCutStep(null);
  selectedSheet = i; 
  drawSheet(sheets[i]); 
  syncThumbSelectionState(); 
  updateSummary({ selectedSheetOnly: true }); 
}

// ── Dimension overlay on hover ───────────────────────────────────────────────
let _dimOverlayId = null;

function clearDimOverlay() {
  const g = document.getElementById('hoverDimOverlay');
  if (g) g.innerHTML = '';
  _dimOverlayId = null;
}

function showDimOverlay(r) {
  if (!r) { clearDimOverlay(); return; }
  const svg = el('mainSvg');
  let g = document.getElementById('hoverDimOverlay');
  // Skip redraw only if the same rect AND overlay g is still live in the DOM with content
  if (_dimOverlayId === r.id && g && g.parentNode && g.children.length > 0) return;
  _dimOverlayId = r.id;

  if (!g) {
    g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('id', 'hoverDimOverlay');
    g.setAttribute('pointer-events', 'none');
    svg.appendChild(g);
  } else if (!g.parentNode) {
    svg.appendChild(g);
  } else {
    // Move to end so it renders on top of newly drawn rects
    svg.appendChild(g);
  }
  g.innerHTML = '';

  const sc = svgScale || 1;
  const ox = typeof svgOffsetX !== 'undefined' ? svgOffsetX : (svgPadding || 90);
  const oy = typeof svgOffsetY !== 'undefined' ? svgOffsetY : (svgPadding || 90);

  const placedDims = getPlacedRectDisplayDims(r);
  const displayW = placedDims.w;
  const displayH = placedDims.h;

  const px = r.x * sc + ox;
  const py = r.y * sc + oy;
  const pw = r.w * sc;
  const ph = r.h * sc;

  const COL  = '#1d4ed8';
  const SW   = 1.5;
  const FS   = 12;
  const OFF  = Math.max(20, Math.min(36, 28 * Math.min(sc, 1)));
  const EXT  = 6;

  // ── Ensure arrowhead markers exist in SVG defs ──
  if (!document.getElementById('dimArrow')) {
    let defs = svg.querySelector('defs');
    if (!defs) { defs = document.createElementNS('http://www.w3.org/2000/svg','defs'); svg.insertBefore(defs, svg.firstChild); }

    function mkMarker(id, refX, d) {
      const m = document.createElementNS('http://www.w3.org/2000/svg','marker');
      m.setAttribute('id', id);
      m.setAttribute('markerWidth', 8); m.setAttribute('markerHeight', 8);
      m.setAttribute('refX', refX);     m.setAttribute('refY', 3);
      m.setAttribute('orient', 'auto');
      const p = document.createElementNS('http://www.w3.org/2000/svg','path');
      p.setAttribute('d', d); p.setAttribute('fill', COL);
      m.appendChild(p); defs.appendChild(m);
    }
    mkMarker('dimArrow',    6, 'M0,0 L0,6 L6,3 z');
    mkMarker('dimArrowRev', 0, 'M6,0 L6,6 L0,3 z');
  }

  function addLine(x1, y1, x2, y2, dashed) {
    const l = document.createElementNS('http://www.w3.org/2000/svg','line');
    l.setAttribute('x1', x1); l.setAttribute('y1', y1);
    l.setAttribute('x2', x2); l.setAttribute('y2', y2);
    l.setAttribute('stroke', COL); l.setAttribute('stroke-width', SW);
    if (dashed) l.setAttribute('stroke-dasharray', '3,3');
    l.setAttribute('pointer-events', 'none');
    g.appendChild(l);
  }

  function addDimLine(x1, y1, x2, y2) {
    const l = document.createElementNS('http://www.w3.org/2000/svg','line');
    l.setAttribute('x1', x1); l.setAttribute('y1', y1);
    l.setAttribute('x2', x2); l.setAttribute('y2', y2);
    l.setAttribute('stroke', COL); l.setAttribute('stroke-width', SW);
    l.setAttribute('marker-start', 'url(#dimArrowRev)');
    l.setAttribute('marker-end',   'url(#dimArrow)');
    l.setAttribute('pointer-events', 'none');
    g.appendChild(l);
  }

  function addLabel(txt, cx, cy, rotated) {
    const tw = txt.length * FS * 0.62 + 10;
    const th = FS + 8;
    const bg = document.createElementNS('http://www.w3.org/2000/svg','rect');
    bg.setAttribute('x', cx - tw/2); bg.setAttribute('y', cy - th/2);
    bg.setAttribute('width', tw);    bg.setAttribute('height', th);
    bg.setAttribute('fill', '#fff'); bg.setAttribute('rx', 3);
    bg.setAttribute('opacity', '0.93');
    if (rotated) bg.setAttribute('transform', 'rotate(-90 ' + cx + ' ' + cy + ')');
    bg.setAttribute('pointer-events', 'none');
    g.appendChild(bg);

    const t = document.createElementNS('http://www.w3.org/2000/svg','text');
    t.setAttribute('x', cx); t.setAttribute('y', cy);
    t.setAttribute('text-anchor', 'middle');
    t.setAttribute('dominant-baseline', 'middle');
    t.setAttribute('font-family', 'Inter, sans-serif');
    t.setAttribute('font-size', FS);
    t.setAttribute('font-weight', '700');
    t.setAttribute('fill', COL);
    if (rotated) t.setAttribute('transform', 'rotate(-90 ' + cx + ' ' + cy + ')');
    t.setAttribute('pointer-events', 'none');
    t.textContent = txt;
    g.appendChild(t);
  }

  // ── Dim overlay: darken everything except hovered rect ──
  const sh = sheets[selectedSheet];
  const shW = sh ? sh.sheetW * sc : 9999;
  const shH = sh ? sh.sheetH * sc : 9999;

  const dimMaskId = 'hoverDimMask_' + (r.id || 'x').toString().replace(/[^a-zA-Z0-9]/g, '_');
  let defs = svg.querySelector('defs');
  if (!defs) { defs = document.createElementNS('http://www.w3.org/2000/svg','defs'); svg.insertBefore(defs, svg.firstChild); }
  let dimMask = document.getElementById(dimMaskId);
  if (dimMask) dimMask.parentNode.removeChild(dimMask);
  dimMask = document.createElementNS('http://www.w3.org/2000/svg','mask');
  dimMask.setAttribute('id', dimMaskId);
  const maskBg = document.createElementNS('http://www.w3.org/2000/svg','rect');
  maskBg.setAttribute('x', ox); maskBg.setAttribute('y', oy);
  maskBg.setAttribute('width', shW); maskBg.setAttribute('height', shH);
  maskBg.setAttribute('fill', 'white');
  dimMask.appendChild(maskBg);
  const maskHole = document.createElementNS('http://www.w3.org/2000/svg','rect');
  maskHole.setAttribute('x', px - 1); maskHole.setAttribute('y', py - 1);
  maskHole.setAttribute('width', pw + 2); maskHole.setAttribute('height', ph + 2);
  maskHole.setAttribute('fill', 'black');
  dimMask.appendChild(maskHole);
  defs.appendChild(dimMask);

  const dimOverlayRect = document.createElementNS('http://www.w3.org/2000/svg','rect');
  dimOverlayRect.setAttribute('x', ox); dimOverlayRect.setAttribute('y', oy);
  dimOverlayRect.setAttribute('width', shW); dimOverlayRect.setAttribute('height', shH);
  dimOverlayRect.setAttribute('fill', 'rgba(0,0,0,0.42)');
  dimOverlayRect.setAttribute('mask', 'url(#' + dimMaskId + ')');
  dimOverlayRect.setAttribute('pointer-events', 'none');
  g.appendChild(dimOverlayRect);

  // ── Highlight border of hovered rect ──
  const hl = document.createElementNS('http://www.w3.org/2000/svg','rect');
  hl.setAttribute('x', px); hl.setAttribute('y', py);
  hl.setAttribute('width', pw); hl.setAttribute('height', ph);
  hl.setAttribute('fill', 'none');
  hl.setAttribute('stroke', COL); hl.setAttribute('stroke-width', 2);
  hl.setAttribute('stroke-dasharray', '5,3');
  hl.setAttribute('opacity', '0.75');
  hl.setAttribute('pointer-events', 'none');
  g.appendChild(hl);

  // ── Width dimension: above if there’s room, else below ──
  const spaceAbove = py - oy;
  const spaceBelow = (oy + shH) - (py + ph);
  const wAbove = spaceAbove >= OFF + EXT + 2;
  const wBelow = !wAbove && spaceBelow >= OFF + EXT + 2;
  if (pw > 20 && (wAbove || wBelow)) {
    const dimY = wAbove ? py - OFF : py + ph + OFF;
    const extY0 = wAbove ? dimY - EXT : dimY + EXT;
    addLine(px,      wAbove ? py : py + ph, px,      extY0);
    addLine(px + pw, wAbove ? py : py + ph, px + pw, extY0);
    addDimLine(px, dimY, px + pw, dimY);
    addLabel(Math.round(displayW) + ' mm', px + pw / 2, dimY, false);
  }

  // ── Height dimension: left if there's room, else right ──
  const spaceLeft  = px - ox;
  const spaceRight = (ox + shW) - (px + pw);
  const hLeft  = spaceLeft  >= OFF + EXT + 2;
  const hRight = !hLeft && spaceRight >= OFF + EXT + 2;
  if (ph > 20 && (hLeft || hRight)) {
    const dimX = hLeft ? px - OFF : px + pw + OFF;
    const extX0 = hLeft ? dimX - EXT : dimX + EXT;
    addLine(hLeft ? px : px + pw, py,      extX0, py);
    addLine(hLeft ? px : px + pw, py + ph, extX0, py + ph);
    addDimLine(dimX, py, dimX, py + ph);
    addLabel(Math.round(displayH) + ' mm', dimX, py + ph / 2, true);
  }
}

function findRectAtPosStrict(x, y) {
  if (!sheets.length) return null;
  const sheet = sheets[selectedSheet];
  const offsetX = typeof svgOffsetX !== 'undefined' ? svgOffsetX : (svgPadding || 90);
  const offsetY = typeof svgOffsetY !== 'undefined' ? svgOffsetY : (svgPadding || 90);
  const scale   = typeof svgScale   === 'number' && svgScale > 0 ? svgScale : 1;

  const mx = (x - offsetX) / scale;
  const my = (y - offsetY) / scale;

  let best = null, bestArea = Infinity;
  for (const r of (sheet.rects || [])) {
    if (!r) continue;
    if (mx >= r.x && mx <= r.x + r.w && my >= r.y && my <= r.y + r.h) {
      const area = r.w * r.h;
      // Prefer smallest area (top-most visually in case of overlap)
      if (!best || area < bestArea) { best = r; bestArea = area; }
    }
  }
  return best ? { rect: best } : null;
}

function getSvgMousePos(e){
  const svg = el('mainSvg');
  // Używamy getScreenCTM() - jedyny poprawny sposób konwersji
  // współrzędnych ekranu na przestrzeń SVG, uwzględniający letterboxing
  // i wszystkie transformacje. Rozwiązuje błąd wykrywania małych formatek.
  try {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgP = pt.matrixTransform(svg.getScreenCTM().inverse());
    return { x: svgP.x, y: svgP.y };
  } catch(_) {
    // Fallback dla starych przeglądarek
    const rect = svg.getBoundingClientRect();
    const viewBox = svg.viewBox.baseVal;
    const vbW = (viewBox && viewBox.width) ? viewBox.width : 1000;
    const vbH = (viewBox && viewBox.height) ? viewBox.height : 780;
    return { x: (e.clientX - rect.left) * (vbW / rect.width), y: (e.clientY - rect.top) * (vbH / rect.height) };
  }
}

function findRectAtPos(x, y){
  if(sheets.length === 0) return null;
  const sheet = sheets[selectedSheet];
  
  // Stabilny hit-test niezależny od kolejności DOM:
  // - licz w przestrzeni mm (odwrócenie skali + offsetu), a nie w px
  // - preferuj formatkę, w której punkt jest "bardziej wewnątrz" (większy margines do krawędzi)
  // - tie-breaker: mniejsza powierzchnia, potem bliżej środka
  const offsetX = (typeof svgOffsetX !== 'undefined' ? svgOffsetX : svgPadding);
  const offsetY = (typeof svgOffsetY !== 'undefined' ? svgOffsetY : svgPadding);
  const scale = (typeof svgScale === 'number' && svgScale > 0) ? svgScale : 1;

  const mx = (x - offsetX) / scale;
  const my = (y - offsetY) / scale;

  const scoreCandidates = (padPx, onlyStrictInside) => {
    const padMm = padPx / scale;
    const candidates = [];

    for (const r of (sheet.rects || [])) {
      if (!r) continue;

      const inside =
        mx >= (r.x - padMm) &&
        mx <= (r.x + r.w + padMm) &&
        my >= (r.y - padMm) &&
        my <= (r.y + r.h + padMm);

      if (!inside) continue;

      const strictInside =
        mx >= r.x &&
        mx <= (r.x + r.w) &&
        my >= r.y &&
        my <= (r.y + r.h);

      if (onlyStrictInside && !strictInside) continue;

      const margin = Math.min(
        mx - r.x,
        (r.x + r.w) - mx,
        my - r.y,
        (r.y + r.h) - my
      );

      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      const dx = mx - cx;
      const dy = my - cy;
      const dist2 = dx * dx + dy * dy;

      candidates.push({
        r,
        // większy margin = bardziej w środku (lepszy wybór)
        margin,
        area: r.w * r.h,
        dist2
      });
    }

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
      if (a.margin !== b.margin) return b.margin - a.margin; // większy lepszy
      if (a.area !== b.area) return a.area - b.area; // mniejsza lepsza
      if (a.dist2 !== b.dist2) return a.dist2 - b.dist2; // bliżej środka lepsza
      return 0;
    });

    return candidates[0].r;
  };

  // 1) Ścisłe trafienie (bez marginesu)
  let picked = scoreCandidates(0, true);
  // 2) Fallback: mały margines, jeśli klikniesz blisko krawędzi/etykiety
  if (!picked) picked = scoreCandidates(14, false);

  // 3) Ostateczny fallback: wybierz najbliższą formatkę, jeśli klik jest bardzo blisko
  if (!picked) {
    const maxDistPx = 18;
    const maxDistMm2 = (maxDistPx / scale) * (maxDistPx / scale);
    let best = null;
    for (const r of (sheet.rects || [])) {
      if (!r) continue;
      const nx = Math.max(r.x, Math.min(mx, r.x + r.w));
      const ny = Math.max(r.y, Math.min(my, r.y + r.h));
      const dx = mx - nx;
      const dy = my - ny;
      const d2 = dx * dx + dy * dy;
      if (d2 > maxDistMm2) continue;
      if (!best || d2 < best.d2) best = { r, d2 };
    }
    if (best) picked = best.r;
  }

  if (!picked) return null;

  return { rect: picked, element: null };
}

function checkCollisionOnMove(sheet, movedRect){
  if(movedRect.x < -DIM_EPS || movedRect.y < -DIM_EPS) return true;
  if(movedRect.x + movedRect.w > sheet.sheetW + DIM_EPS) return true;
  if(movedRect.y + movedRect.h > sheet.sheetH + DIM_EPS) return true;
  for(const r of sheet.rects){
    if(r.id === movedRect.id) continue;
    if(rectsOverlap(r, movedRect)) return true;
  }
  return false;
}

function rebuildFreeRectsFromRects(sheet, kerf){
  let freeRects = [{x: 0, y: 0, w: sheet.sheetW, h: sheet.sheetH}];
  
  for (const r of sheet.rects) {
    const newFree = [];
    for (const fr of freeRects) {
      const pieces = subtractRectFromFree(fr, r, kerf);
      newFree.push(...pieces);
    }
    freeRects = newFree;
  }
  
  sheet.freeRects = freeRects.map(fr => ({
    x: roundDim(fr.x),
    y: roundDim(fr.y),
    w: roundDim(fr.w),
    h: roundDim(fr.h)
  }));
}

function moveRectBetweenSheets(fromSheetIndex, toSheetIndex, rectId) {
  if(fromSheetIndex === toSheetIndex) return false;
  
  const fromSheet = sheets[fromSheetIndex];
  const toSheet = sheets[toSheetIndex];

  const kerf = parseDim(el('kerf').value, 0);

  const cloneRect = (r) => ({
    ...r,
    edges: r && r.edges ? {...r.edges} : r.edges
  });

  const cloneWaste = (w) => ({...w});
  const cloneFree = (fr) => ({...fr});

  const snapshotFrom = {
    rects: (fromSheet.rects || []).map(cloneRect),
    wastes: Array.isArray(fromSheet.wastes) ? fromSheet.wastes.map(cloneWaste) : [],
    freeRects: Array.isArray(fromSheet.freeRects) ? fromSheet.freeRects.map(cloneFree) : [],
    cutPlan: fromSheet.cutPlan ? deepClonePlainData(fromSheet.cutPlan) : null,
    cutMetrics: fromSheet.cutMetrics ? deepClonePlainData(fromSheet.cutMetrics) : null,
    manualCutPlanEditActive: !!fromSheet.manualCutPlanEditActive,
    manualCutPlanSourceSteps: Array.isArray(fromSheet.manualCutPlanSourceSteps) ? deepClonePlainData(fromSheet.manualCutPlanSourceSteps) : null,
    manualCutPlanSourceMode: fromSheet.manualCutPlanSourceMode
  };

  const snapshotTo = {
    rects: (toSheet.rects || []).map(cloneRect),
    wastes: Array.isArray(toSheet.wastes) ? toSheet.wastes.map(cloneWaste) : [],
    freeRects: Array.isArray(toSheet.freeRects) ? toSheet.freeRects.map(cloneFree) : [],
    cutPlan: toSheet.cutPlan ? deepClonePlainData(toSheet.cutPlan) : null,
    cutMetrics: toSheet.cutMetrics ? deepClonePlainData(toSheet.cutMetrics) : null,
    manualCutPlanEditActive: !!toSheet.manualCutPlanEditActive,
    manualCutPlanSourceSteps: Array.isArray(toSheet.manualCutPlanSourceSteps) ? deepClonePlainData(toSheet.manualCutPlanSourceSteps) : null,
    manualCutPlanSourceMode: toSheet.manualCutPlanSourceMode
  };

  const restoreSnapshots = () => {
    fromSheet.rects = snapshotFrom.rects.map(cloneRect);
    fromSheet.wastes = snapshotFrom.wastes.map(cloneWaste);
    fromSheet.freeRects = snapshotFrom.freeRects.map(cloneFree);
    fromSheet.cutPlan = snapshotFrom.cutPlan ? deepClonePlainData(snapshotFrom.cutPlan) : null;
    fromSheet.cutMetrics = snapshotFrom.cutMetrics ? deepClonePlainData(snapshotFrom.cutMetrics) : null;
    fromSheet.manualCutPlanEditActive = snapshotFrom.manualCutPlanEditActive;
    if (snapshotFrom.manualCutPlanSourceSteps) fromSheet.manualCutPlanSourceSteps = deepClonePlainData(snapshotFrom.manualCutPlanSourceSteps);
    else delete fromSheet.manualCutPlanSourceSteps;
    if (snapshotFrom.manualCutPlanSourceMode) fromSheet.manualCutPlanSourceMode = snapshotFrom.manualCutPlanSourceMode;
    else delete fromSheet.manualCutPlanSourceMode;

    toSheet.rects = snapshotTo.rects.map(cloneRect);
    toSheet.wastes = snapshotTo.wastes.map(cloneWaste);
    toSheet.freeRects = snapshotTo.freeRects.map(cloneFree);
    toSheet.cutPlan = snapshotTo.cutPlan ? deepClonePlainData(snapshotTo.cutPlan) : null;
    toSheet.cutMetrics = snapshotTo.cutMetrics ? deepClonePlainData(snapshotTo.cutMetrics) : null;
    toSheet.manualCutPlanEditActive = snapshotTo.manualCutPlanEditActive;
    if (snapshotTo.manualCutPlanSourceSteps) toSheet.manualCutPlanSourceSteps = deepClonePlainData(snapshotTo.manualCutPlanSourceSteps);
    else delete toSheet.manualCutPlanSourceSteps;
    if (snapshotTo.manualCutPlanSourceMode) toSheet.manualCutPlanSourceMode = snapshotTo.manualCutPlanSourceMode;
    else delete toSheet.manualCutPlanSourceMode;

    try {
      rebuildFreeRectsFromRects(fromSheet, kerf);
      rebuildFreeRectsFromRects(toSheet, kerf);
      calculateWastes(fromSheet, kerf);
      calculateWastes(toSheet, kerf);
    } catch (err) {
      recordSolverDiagnostic('moveItemBetweenSheets.rebuild', err);
    }
  };

  const prevFromMeta = new Map(snapshotFrom.rects.map(r => [r.id, r]));
  const prevToMeta = new Map(snapshotTo.rects.map(r => [r.id, r]));

  const beforeIds = new Set([...snapshotFrom.rects, ...snapshotTo.rects].map(r => r.id));
  if (beforeIds.size !== (snapshotFrom.rects.length + snapshotTo.rects.length)) {
    alert('Błąd wewnętrzny: duplikaty ID formatek między płytami');
    return false;
  }
  
  // Znajdź formatkę do przeniesienia
  const rectIndex = fromSheet.rects.findIndex(r => r.id === rectId);
  if(rectIndex === -1) return false;
  
  if (toSheet.rects.some(r => r.id === rectId)) {
    alert('Błąd wewnętrzny: formatka już istnieje na płycie docelowej');
    return false;
  }

  const rect = cloneRect(fromSheet.rects[rectIndex]);
  const movedOriginalSheetIndex = (typeof rect.movedOriginalSheetIndex === 'number') ? rect.movedOriginalSheetIndex : fromSheetIndex;
  
  // Sprawdź podstawowe warunki
  const validationResult = validateRectPlacement(toSheet, rect);
  if(!validationResult.canPlace) {
    alert(`Nie można przenieść formatki: ${validationResult.reason}`);
    return false;
  }

  if (validationResult.optimalPosition && typeof validationResult.optimalPosition.x === 'number' && typeof validationResult.optimalPosition.y === 'number') {
    rect.x = validationResult.optimalPosition.x;
    rect.y = validationResult.optimalPosition.y;
  }

  if (validationResult.needsRotation) {
    const beforeW = rect.w;
    const beforeH = rect.h;
    if (typeof rect.origW !== 'number') rect.origW = beforeW;
    if (typeof rect.origH !== 'number') rect.origH = beforeH;
    rect.w = beforeH;
    rect.h = beforeW;
    rect.rotated = !rect.rotated;
  }

  try {
    const workingFromRects = snapshotFrom.rects.filter(r => r.id !== rectId).map(cloneRect);
    const workingToRects = snapshotTo.rects.concat([{
      id: rect.id,
      x: rect.x,
      y: rect.y,
      w: rect.w,
      h: rect.h,
      rotated: rect.rotated,
      origW: rect.origW,
      origH: rect.origH,
      grain: rect.grain,
      edges: rect.edges,
      colorIndex: rect.colorIndex,
      name: rect.name,
      movedManually: true,
      movedFromSheetIndex: fromSheetIndex,
      movedOriginalSheetIndex: movedOriginalSheetIndex
    }]).map(cloneRect);

    for (const r of workingToRects) {
      if (r.id !== rectId) continue;
      if (toSheetIndex === movedOriginalSheetIndex) {
        r.movedManually = false;
        delete r.movedFromSheetIndex;
        delete r.movedOriginalSheetIndex;
      } else {
        r.movedManually = true;
        r.movedFromSheetIndex = fromSheetIndex;
        r.movedOriginalSheetIndex = movedOriginalSheetIndex;
      }
    }

    fromSheet.rects = workingFromRects;
    if (!shouldPreserveManualCutPlan(fromSheet)) {
      clearManualCutPlanState(fromSheet);
      fromSheet.cutPlan = null;
      fromSheet.cutMetrics = null;
    }

    toSheet.rects = workingToRects;
    if (!shouldPreserveManualCutPlan(toSheet)) {
      clearManualCutPlanState(toSheet);
      toSheet.cutPlan = null;
      toSheet.cutMetrics = null;
    }

    rebuildFreeRectsFromRects(fromSheet, kerf);
    rebuildFreeRectsFromRects(toSheet, kerf);
    calculateWastes(fromSheet, kerf);
    calculateWastes(toSheet, kerf);
    if (!shouldPreserveManualCutPlan(fromSheet)) {
      rebuildCutPlanFromLayout(fromSheet);
    }
    if (!shouldPreserveManualCutPlan(toSheet)) {
      rebuildCutPlanFromLayout(toSheet);
    }

    const afterIds = new Set([...fromSheet.rects, ...toSheet.rects].map(r => r.id));
    if (afterIds.size !== beforeIds.size) {
      restoreSnapshots();
      alert('Błąd wewnętrzny: formatki zniknęły po przeniesieniu');
      return false;
    }
    for (const id of beforeIds) {
      if (!afterIds.has(id)) {
        restoreSnapshots();
        alert('Błąd wewnętrzny: formatki zniknęły po przeniesieniu');
        return false;
      }
    }
  } catch (err) {
    restoreSnapshots();
    alert('Błąd wewnętrzny podczas przenoszenia formatki');
    return false;
  }
  
  // Aktualizuj interfejs
  drawSheet(sheets[selectedSheet]);
  renderThumbs();
  updateSummary();
  
  return true;
}

function groupIdenticalRects(rects, options = {}) {
  // Grupuj identyczne formatki dla optymalnego pakowania
  const preserveOrder = !!(options && options.preserveOrder);
  const groups = {};
  const groupOrder = [];
  
  rects.forEach(rect => {
    // Klucz grupujący: wymiary, usłojenie, krawędzie
    const w = roundDim(rect.w);
    const h = roundDim(rect.h);
    const key = `${w}x${h}_${rect.grain || 'any'}_${rect.edges ? `${rect.edges.l}${rect.edges.r}${rect.edges.t}${rect.edges.b}` : '0000'}`;
    
    if(!groups[key]) {
      groups[key] = {
        w: w,
        h: h,
        grain: rect.grain || 'any',
        edges: rect.edges || {l: false, r: false, t: false, b: false},
        colorIndex: rect.colorIndex || 0,
        name: rect.name || '',
        items: []
      };
      groupOrder.push(key);
    }
    
    groups[key].items.push({
      id: rect.id,
      rotated: rect.rotated || false,
      originalData: {...rect}
    });
  });
  
  // Konwertuj grupy z powrotem na formatki
  const result = [];
  const groupedValues = preserveOrder ? groupOrder.map(key => groups[key]).filter(Boolean) : Object.values(groups);
  groupedValues.forEach(group => {
    group.items.forEach(item => {
      result.push({
        id: item.id,
        w: group.w,
        h: group.h,
        grain: group.grain,
        edges: group.edges,
        colorIndex: group.colorIndex,
        name: group.name,
        rotated: item.rotated,
        ...item.originalData
      });
    });
  });
  
  // Sortuj dla optymalnego pakowania (największe pierwsze)
  if (!preserveOrder) result.sort((a, b) => (b.w * b.h) - (a.w * a.h));
  
  return result;
}

function validateRectPlacement(sheet, rect) {
  // Sprawdź wymiary płyty
  const baseW = (typeof rect.origW === 'number') ? rect.origW : rect.w;
  const baseH = (typeof rect.origH === 'number') ? rect.origH : rect.h;
  
  // Sprawdź zgodność usłojenia
  let forcedRotated = null;
  if(sheetGrainEnabled && sheetGrainDirection && rect.grain && rect.grain !== 'any' && rect.grain !== 'none') {
    forcedRotated = (sheetGrainDirection === 'horizontal') ? (rect.grain === 'vertical') : (rect.grain === 'horizontal');
  }
  
  // Sprawdź czy jest wolne miejsce - użyj prostszej logiki
  const kerf = parseDim(el('kerf').value, 0);
  const halfKerf = kerf / 2;

  const currentRotated = !!rect.rotated;
  const orientations = [
    { w: baseW, h: baseH, rotated: false },
    { w: baseH, h: baseW, rotated: true }
  ].filter(o => forcedRotated === null ? true : o.rotated === forcedRotated);

  let anyFitsBoard = false;
  for (const o of orientations) {
    if (o.w <= sheet.sheetW + DIM_EPS && o.h <= sheet.sheetH + DIM_EPS) {
      anyFitsBoard = true;
      break;
    }
  }
  if(!anyFitsBoard) {
    return {canPlace: false, reason: "Formatka jest większa niż płyta"};
  }
  
  // Jeśli płyta jest pusta, zawsze można umieścić
  if(sheet.rects.length === 0) {
    let best = null;
    for (const o of orientations) {
      if (o.w > sheet.sheetW + DIM_EPS || o.h > sheet.sheetH + DIM_EPS) continue;
      const candidate = { x: 0, y: 0, needsRotation: currentRotated !== o.rotated };
      if (!best) best = candidate;
      else if (candidate.y < best.y || (candidate.y === best.y && candidate.x < best.x) || (candidate.y === best.y && candidate.x === best.x && best.needsRotation && !candidate.needsRotation)) best = candidate;
    }
    if (!best) return {canPlace: false, reason: "Brak wystarczającego miejsca na płycie"};
    return { canPlace: true, optimalPosition: { x: best.x, y: best.y }, needsRotation: best.needsRotation };
  }
  
  // Sprawdź czy formatka zmieści się w ogóle na płycie
  const totalArea = sheet.sheetW * sheet.sheetH;
  const usedArea = sheet.rects.reduce((sum, r) => sum + (r.w * r.h), 0);
  const rectArea = baseW * baseH;
  
  // Dynamiczny margines: 95% dla dużych płyt, 98% dla małych
  const utilizationThreshold = 1.0;
  
  if(usedArea + rectArea > totalArea * utilizationThreshold) {
    return {canPlace: false, reason: "Brak wystarczającego miejsca na płycie"};
  }
  
  // Spróbuj znaleźć miejsce prostą metodą
  const testPositions = [];
  
  // Dodaj pozycje obok istniejących formatek
  const subtractNoMin = (fr, occ) => {
    const result = [];
    const occX = occ.x, occY = occ.y, occW = occ.w, occH = occ.h;
    if (occX >= fr.x + fr.w || occX + occW <= fr.x || occY >= fr.y + fr.h || occY + occH <= fr.y) return [fr];
    if (occY > fr.y + DIM_EPS) result.push({x: fr.x, y: fr.y, w: fr.w, h: occY - fr.y});
    if (occY + occH < fr.y + fr.h - DIM_EPS) result.push({x: fr.x, y: occY + occH, w: fr.w, h: fr.y + fr.h - (occY + occH)});
    const overlapTop = Math.max(fr.y, occY), overlapBottom = Math.min(fr.y + fr.h, occY + occH);
    if (overlapBottom - overlapTop > DIM_EPS) {
      if (occX > fr.x + DIM_EPS) result.push({x: fr.x, y: overlapTop, w: occX - fr.x, h: overlapBottom - overlapTop});
      if (occX + occW < fr.x + fr.w - DIM_EPS) result.push({x: occX + occW, y: overlapTop, w: fr.x + fr.w - (occX + occW), h: overlapBottom - overlapTop});
    }
    return result.filter(r => r.w > DIM_EPS && r.h > DIM_EPS);
  };

  let freeRects = [{x: 0, y: 0, w: sheet.sheetW, h: sheet.sheetH}];
  for (const r of sheet.rects) {
    const occX = Math.max(0, r.x - halfKerf);
    const occY = Math.max(0, r.y - halfKerf);
    const occR = Math.min(sheet.sheetW, r.x + r.w + halfKerf);
    const occB = Math.min(sheet.sheetH, r.y + r.h + halfKerf);
    const occW = occR - occX;
    const occH = occB - occY;
    if (occW <= 0 || occH <= 0) continue;
    const occ = { x: occX, y: occY, w: occW, h: occH };

    const next = [];
    for (const fr of freeRects) {
      next.push(...subtractNoMin(fr, occ));
    }
    freeRects = next;
  }

  freeRects.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  for (const fr of freeRects) testPositions.push({ x: fr.x, y: fr.y });
  
  // Dodaj pozycje w rogach
  testPositions.push({x: 0, y: 0});
  
  // Sprawdź każdą pozycję
  for(let pos of testPositions) {
    for (const o of orientations) {
      if(pos.x + o.w <= sheet.sheetW + DIM_EPS && pos.y + o.h <= sheet.sheetH + DIM_EPS) {
        let hasCollision = false;
        const candidate = { x: pos.x, y: pos.y, w: o.w, h: o.h };

        for(let existingRect of sheet.rects) {
          const exX = Math.max(0, existingRect.x - halfKerf);
          const exY = Math.max(0, existingRect.y - halfKerf);
          const exR = Math.min(sheet.sheetW, existingRect.x + existingRect.w + halfKerf);
          const exB = Math.min(sheet.sheetH, existingRect.y + existingRect.h + halfKerf);
          if(!(candidate.x + candidate.w <= exX + DIM_EPS || candidate.x >= exR - DIM_EPS || candidate.y + candidate.h <= exY + DIM_EPS || candidate.y >= exB - DIM_EPS)) {
            hasCollision = true;
            break;
          }
        }

        if(!hasCollision) {
          return { canPlace: true, optimalPosition: { x: pos.x, y: pos.y }, needsRotation: (currentRotated !== o.rotated) };
        }
      }
    }
  }
  
  return {canPlace: false, reason: "Brak wystarczającego miejsca na płycie"};
}

function commitManualMove(sheet){
  const kerf = parseDim(el('kerf').value, 0);
  // Po ręcznym przesunięciu strict cutPlan przestaje być prawdziwy —
  // dzięki temu odpady będą liczone geometrycznie i aktualizowane na żywo.
  if (sheet && sheet.cutPlan && sheet.cutPlan.mode === 'strict-2stage') {
    sheet.cutPlan = null;
    sheet.cutMetrics = null;
  }
  rebuildFreeRectsFromRects(sheet, kerf);
  calculateWastes(sheet, kerf);
}

function bindMainSvgEvent(type, handler) {
  const mainSvg = el('mainSvg');
  if (!mainSvg || typeof mainSvg.addEventListener !== 'function') return;
  mainSvg.addEventListener(type, handler);
}

bindMainSvgEvent('mousedown', function(e){
  const target = e && e.target;
  if (target && target.closest && target.closest('[data-cut-step-hit]')) return;
  const pos = getSvgMousePos(e);
  let found = null;
  try {
    const g = target && target.closest ? target.closest('[data-rect-id]') : null;
    if (g) {
      const rectId = g.getAttribute('data-rect-id');
      const sheet = sheets[selectedSheet];
      const r = sheet && sheet.rects ? sheet.rects.find(rr => rr.id === rectId) : null;
      if (r) found = { rect: r, element: g };
    }
  } catch (_) {
    found = null;
  }
  if (!found) found = findRectAtPos(pos.x, pos.y);
  if(found){
    const now = Date.now();
    if(now - lastClickTime < 300 && lastClickRect === found.rect.id){
      attemptRotate(found.rect.id);
      lastClickTime = 0; 
      lastClickRect = null;
      return;
    }
    lastClickTime = now; 
    lastClickRect = found.rect.id;
    
    // Rozpocznij drag & drop
    clearDimOverlay();
    draggedRect = found;
    const rect = found.rect;
    draggedRectData = {
      rect: {...rect},
      fromSheetIndex: selectedSheet,
      originalX: rect.x,
      originalY: rect.y,
      lastValidX: rect.x,
      lastValidY: rect.y
    };
    dragOffset = {x: pos.x - (rect.x * svgScale + (svgOffsetX || svgPadding)), y: pos.y - (rect.y * svgScale + (svgOffsetY || svgPadding))};
    isDraggingBetweenSheets = false;
    el('mainSvg').style.cursor = 'grabbing';
    
    // Rozpocznij drag & drop między płytami
    e.preventDefault();
    
    const handleMouseMove = (e) => {
      if(!draggedRectData) return;
      
      // Sprawdź czy kursor jest nad miniaturami
      const thumbs = document.querySelectorAll('.thumb-vertical');
      let overThumb = false;
      
      thumbs.forEach((thumb, index) => {
        const rect = thumb.getBoundingClientRect();
        if(e.clientX >= rect.left && e.clientX <= rect.right && 
           e.clientY >= rect.top && e.clientY <= rect.bottom) {
          if(index !== draggedRectData.fromSheetIndex) {
            overThumb = true;
            thumb.style.backgroundColor = 'rgba(34, 197, 94, 0.1)';
            thumb.style.border = '2px dashed #22c55e';
          }
        } else {
          thumb.style.backgroundColor = '';
          thumb.style.border = '';
        }
      });
      
      if(overThumb) {
        document.body.style.cursor = 'copy';
      } else {
        document.body.style.cursor = 'grabbing';
      }
    };
    
    const handleMouseUp = (e) => {
      if(!draggedRectData) {
        document.removeEventListener('mousemove', handleMouseMove);
        document.removeEventListener('mouseup', handleMouseUp);
        return;
      }
      
      // Sprawdź czy upuszczono na miniaturze
      const thumbs = document.querySelectorAll('.thumb-vertical');
      let moved = false;
      thumbs.forEach((thumb, index) => {
        const rect = thumb.getBoundingClientRect();
        if(e.clientX >= rect.left && e.clientX <= rect.right && 
           e.clientY >= rect.top && e.clientY <= rect.bottom) {
          if(index !== draggedRectData.fromSheetIndex) {
            const success = moveRectBetweenSheets(draggedRectData.fromSheetIndex, index, draggedRectData.rect.id);
            if(success) moved = true;
          }
        }
        thumb.style.backgroundColor = '';
        thumb.style.border = '';
      });

      // Zawsze resetuj stan drag&drop między płytami (nie zostawiaj "zawieszonego" drag'a)
      draggedRect = null;
      draggedRectData = null;
      isDraggingBetweenSheets = false;
      
      document.body.style.cursor = 'default';
      el('mainSvg').style.cursor = 'default';
      
      document.removeEventListener('mousemove', handleMouseMove);
      document.removeEventListener('mouseup', handleMouseUp);
    };
    
    document.addEventListener('mousemove', handleMouseMove);
    document.addEventListener('mouseup', handleMouseUp);
  }
});

bindMainSvgEvent('mouseleave', function(){
  clearDimOverlay();
  clearSnapGuides();
});

bindMainSvgEvent('mousemove', function(e){
  if(!draggedRect){
    const pos = getSvgMousePos(e);
    const found = findRectAtPos(pos.x, pos.y);
    el('mainSvg').style.cursor = found ? 'grab' : 'default';
    clearSnapGuides();
    if (hoveredCutStepIndex !== null) {
      clearDimOverlay();
      return;
    }
    const foundStrict = findRectAtPosStrict(pos.x, pos.y);
    if (foundStrict) { showDimOverlay(foundStrict.rect); }
    else             { clearDimOverlay(); }
    return;
  }
  const pos = getSvgMousePos(e);
  const sheet = sheets[selectedSheet];
  const rect = draggedRect.rect;
  let newX = (pos.x - dragOffset.x - (svgOffsetX || svgPadding)) / svgScale;
  let newY = (pos.y - dragOffset.y - (svgOffsetY || svgPadding)) / svgScale;

  const snapMM = Math.max(18, 28 / (svgScale || 1));
  const snapData = collectSnapLines(sheet, draggedRect);
  const rawX = newX;
  const rawY = newY;

  function collectAxisCandidates(rawPos, size, startTargets, endTargets, maxLimit) {
    const cands = [];
    for (const t of startTargets) {
      const dist = Math.abs(rawPos - t);
      if (dist <= snapMM) {
        const clamped = roundDim(Math.max(0, Math.min(t, maxLimit - size)));
        if (Math.abs(clamped - t) <= DIM_EPS) {
          cands.push({ pos: clamped, guide: t, dist });
        }
      }
    }
    for (const t of endTargets) {
      const candidatePos = t - size;
      const dist = Math.abs(rawPos - candidatePos);
      if (dist <= snapMM) {
        const clamped = roundDim(Math.max(0, Math.min(candidatePos, maxLimit - size)));
        if (Math.abs((clamped + size) - t) <= DIM_EPS) {
          cands.push({ pos: clamped, guide: t, dist });
        }
      }
    }
    cands.sort((a, b) => a.dist - b.dist);
    return cands;
  }

  const xCands = collectAxisCandidates(rawX, rect.w, snapData.leftXs, snapData.rightXs, sheet.sheetW);
  const yCands = collectAxisCandidates(rawY, rect.h, snapData.topYs, snapData.bottomYs, sheet.sheetH);

  const clampedRawX = roundDim(Math.max(0, Math.min(rawX, sheet.sheetW - rect.w)));
  const clampedRawY = roundDim(Math.max(0, Math.min(rawY, sheet.sheetH - rect.h)));
  const canPlaceAt = (tx, ty) => !checkCollisionOnMove(sheet, { id: rect.id, x: tx, y: ty, w: rect.w, h: rect.h });
  const hasKerfClearanceAt = (tx, ty) => {
    if (!canPlaceAt(tx, ty)) return false;
    const k = snapData.kerf;
    if (k <= DIM_EPS) return true;
    for (const r of (sheet.rects || [])) {
      if (r.id === rect.id) continue;
      const overlapY = !(ty + rect.h <= r.y + DIM_EPS || r.y + r.h <= ty + DIM_EPS);
      const overlapX = !(tx + rect.w <= r.x + DIM_EPS || r.x + r.w <= tx + DIM_EPS);
      if (overlapY) {
        if (tx >= r.x + r.w - DIM_EPS && tx < r.x + r.w + k - DIM_EPS) return false;
        if (tx + rect.w <= r.x + DIM_EPS && tx + rect.w > r.x - k + DIM_EPS) return false;
      }
      if (overlapX) {
        if (ty >= r.y + r.h - DIM_EPS && ty < r.y + r.h + k - DIM_EPS) return false;
        if (ty + rect.h <= r.y + DIM_EPS && ty + rect.h > r.y - k + DIM_EPS) return false;
      }
    }
    return true;
  };

  let chosenX = xCands.length > 0 ? xCands[0].pos : clampedRawX;
  let chosenY = yCands.length > 0 ? yCands[0].pos : clampedRawY;
  let snappedToX = xCands.length > 0 ? xCands[0].guide : null;
  let snappedToY = yCands.length > 0 ? yCands[0].guide : null;

  // Preferuj bezkolizyjne przyciągnięcie z pełnym odstępem na rzaz piły (kerf),
  // aby po wycięciu zgadzał się wymiar i nie zostawały niewidoczne odstępy.
  if (!hasKerfClearanceAt(chosenX, chosenY)) {
    const xTries = xCands.slice(0, 8).concat([{ pos: clampedRawX, guide: null, dist: Infinity }]);
    const yTries = yCands.slice(0, 8).concat([{ pos: clampedRawY, guide: null, dist: Infinity }]);
    let bestScore = Infinity;
    let resolved = false;
    for (const xc of xTries) {
      for (const yc of yTries) {
        if (!hasKerfClearanceAt(xc.pos, yc.pos)) continue;
        const score = (xc.guide !== null ? xc.dist : snapMM * 1.5) + (yc.guide !== null ? yc.dist : snapMM * 1.5);
        if (score < bestScore) {
          bestScore = score;
          chosenX = xc.pos;
          chosenY = yc.pos;
          snappedToX = xc.guide;
          snappedToY = yc.guide;
          resolved = true;
        }
      }
    }
    if (!resolved && !canPlaceAt(chosenX, chosenY)) {
      bestScore = Infinity;
      for (const xc of xTries) {
        for (const yc of yTries) {
          if (!canPlaceAt(xc.pos, yc.pos)) continue;
          const score = (xc.guide !== null ? xc.dist : snapMM * 1.5) + (yc.guide !== null ? yc.dist : snapMM * 1.5);
          if (score < bestScore) {
            bestScore = score;
            chosenX = xc.pos;
            chosenY = yc.pos;
            snappedToX = xc.guide;
            snappedToY = yc.guide;
          }
        }
      }
    }
  }

  newX = chosenX;
  newY = chosenY;

  const didSnapX = snappedToX !== null && Math.abs(newX - clampedRawX) <= snapMM + DIM_EPS;
  const didSnapY = snappedToY !== null && Math.abs(newY - clampedRawY) <= snapMM + DIM_EPS;
  showSnapGuides(didSnapX ? snappedToX : null, didSnapY ? snappedToY : null, sheet);

  const attemptedX = roundDim(newX);
  const attemptedY = roundDim(newY);

  const prevX = rect.x;
  const prevY = rect.y;

  rect.x = attemptedX;
  rect.y = attemptedY;

  const collision = checkCollisionOnMove(sheet, rect);

  if (collision) {
    // Rollback do ostatniej poprawnej pozycji
    if (draggedRectData && typeof draggedRectData.lastValidX === 'number' && typeof draggedRectData.lastValidY === 'number') {
      rect.x = draggedRectData.lastValidX;
      rect.y = draggedRectData.lastValidY;
    } else if (draggedRectData && typeof draggedRectData.originalX === 'number' && typeof draggedRectData.originalY === 'number') {
      rect.x = draggedRectData.originalX;
      rect.y = draggedRectData.originalY;
    } else {
      rect.x = prevX;
      rect.y = prevY;
    }
  } else {
    // Zapamiętaj ostatnią poprawną pozycję i commituj
    if (draggedRectData) {
      draggedRectData.lastValidX = rect.x;
      draggedRectData.lastValidY = rect.y;
    }
    commitManualMove(sheet);
  }

  drawSheet(sheet);
  updateSummary();

  const oldCollisionRect = document.getElementById("collisionRect");
  if(oldCollisionRect) oldCollisionRect.remove();

  if (collision) {
    const svg = el('mainSvg');
    const collisionRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    collisionRect.setAttribute("x", attemptedX * svgScale + (svgOffsetX || svgPadding));
    collisionRect.setAttribute("y", attemptedY * svgScale + (svgOffsetY || svgPadding));
    collisionRect.setAttribute("width", rect.w * svgScale);
    collisionRect.setAttribute("height", rect.h * svgScale);
    collisionRect.setAttribute("fill", "none");
    collisionRect.setAttribute("stroke", "rgba(255,0,0,0.6)");
    collisionRect.setAttribute("stroke-width", 3);
    collisionRect.setAttribute("id", "collisionRect");
    svg.appendChild(collisionRect);
  }
});

bindMainSvgEvent('mouseup', function(e){
  if(!draggedRect) return;
  clearSnapGuides();
  const sheet = sheets[selectedSheet];
  const rect = draggedRect.rect;

  // Na puszczeniu myszy zawsze wróć do ostatniej poprawnej pozycji
  if (draggedRectData) {
    rect.x = draggedRectData.lastValidX;
    rect.y = draggedRectData.lastValidY;
  }
  const positionChanged = draggedRectData && (Math.abs(rect.x - draggedRectData.originalX) > DIM_EPS || Math.abs(rect.y - draggedRectData.originalY) > DIM_EPS);
  if (positionChanged && !shouldPreserveManualCutPlan(sheet)) {
    clearManualCutPlanState(sheet);
  }
  commitManualMove(sheet);
  if (!shouldPreserveManualCutPlan(sheet)) {
    rebuildCutPlanFromLayout(sheet);
  }
  drawSheet(sheet);
  renderThumbs();
  updateSummary();
  
  draggedRect = null;
  el('mainSvg').style.cursor = 'grab';
  
  const oldCollisionRect = document.getElementById("collisionRect");
  if(oldCollisionRect) oldCollisionRect.remove();

  draggedRectData = null;
});

/* Usunięty zduplikowany listener mouseleave — obsługiwany wyżej */

function attemptRotate(rectId){
  if(!sheets.length) return;
  const sheet = sheets[selectedSheet];
  const rect = sheet.rects.find(r => r.id === rectId);
  if(!rect) return;
  
 if(sheetGrainEnabled && rect.grain !== 'any' && rect.grain !== 'none'){
    alert('Nie można obrócić formatki gdy włączone jest usłojenie (chyba że "Obojętnie")');
    return;
  }
  
  const kerf = parseDim(el('kerf').value, 0);
  const halfKerf = kerf / 2;

  const rotatedW = rect.h;
  const rotatedH = rect.w;

  if(rotatedW > sheet.sheetW + DIM_EPS || rotatedH > sheet.sheetH + DIM_EPS){ 
    alert('Brak miejsca na obrót formatki'); 
    return; 
  }

  const otherRects = sheet.rects.filter(r => r.id !== rectId);

  const subtractNoMin = (fr, occ) => {
    const result = [];
    const occX = occ.x, occY = occ.y, occW = occ.w, occH = occ.h;
    if (occX >= fr.x + fr.w || occX + occW <= fr.x || occY >= fr.y + fr.h || occY + occH <= fr.y) return [fr];
    if (occY > fr.y + DIM_EPS) result.push({x: fr.x, y: fr.y, w: fr.w, h: occY - fr.y});
    if (occY + occH < fr.y + fr.h - DIM_EPS) result.push({x: fr.x, y: occY + occH, w: fr.w, h: fr.y + fr.h - (occY + occH)});
    const overlapTop = Math.max(fr.y, occY), overlapBottom = Math.min(fr.y + fr.h, occY + occH);
    if (overlapBottom - overlapTop > DIM_EPS) {
      if (occX > fr.x + DIM_EPS) result.push({x: fr.x, y: overlapTop, w: occX - fr.x, h: overlapBottom - overlapTop});
      if (occX + occW < fr.x + fr.w - DIM_EPS) result.push({x: occX + occW, y: overlapTop, w: fr.x + fr.w - (occX + occW), h: overlapBottom - overlapTop});
    }
    return result.filter(r => r.w > DIM_EPS && r.h > DIM_EPS);
  };

  let freeRects = [{x: 0, y: 0, w: sheet.sheetW, h: sheet.sheetH}];
  for (const r of otherRects) {
    const occX = Math.max(0, r.x - halfKerf);
    const occY = Math.max(0, r.y - halfKerf);
    const occR = Math.min(sheet.sheetW, r.x + r.w + halfKerf);
    const occB = Math.min(sheet.sheetH, r.y + r.h + halfKerf);
    const occW = occR - occX;
    const occH = occB - occY;
    if (occW <= 0 || occH <= 0) continue;
    const occ = { x: occX, y: occY, w: occW, h: occH };

    const next = [];
    for (const fr of freeRects) {
      next.push(...subtractNoMin(fr, occ));
    }
    freeRects = next;
  }

  const fitsAt = (x, y) => {
    if(x < -DIM_EPS || y < -DIM_EPS) return false;
    if(x + rotatedW > sheet.sheetW + DIM_EPS) return false;
    if(y + rotatedH > sheet.sheetH + DIM_EPS) return false;

    for (const r of otherRects) {
      const exX = Math.max(0, r.x - halfKerf);
      const exY = Math.max(0, r.y - halfKerf);
      const exR = Math.min(sheet.sheetW, r.x + r.w + halfKerf);
      const exB = Math.min(sheet.sheetH, r.y + r.h + halfKerf);
      if(!(x + rotatedW <= exX + DIM_EPS || x >= exR - DIM_EPS || y + rotatedH <= exY + DIM_EPS || y >= exB - DIM_EPS)) {
        return false;
      }
    }
    return true;
  };

  const candidates = [];
  candidates.push({ x: rect.x, y: rect.y });
  freeRects.sort((a, b) => (a.y - b.y) || (a.x - b.x));
  for (const fr of freeRects) candidates.push({ x: fr.x, y: fr.y });
  candidates.push({ x: 0, y: 0 });

  let placed = false;
  for (const c of candidates) {
    const x = Math.round(c.x);
    const y = Math.round(c.y);
    if (fitsAt(x, y)) {
      rect.x = x;
      rect.y = y;
      rect.w = rotatedW;
      rect.h = rotatedH;
      rect.rotated = !rect.rotated;
      placed = true;
      break;
    }
  }

  if (!placed) {
    alert('Brak miejsca na obrót formatki');
    return;
  }
  // NIE ZMIENIAJ origW i origH - to są oryginalne wymiary formatki!
  
  if (!shouldPreserveManualCutPlan(sheet)) {
    clearManualCutPlanState(sheet);
  }
  commitManualMove(sheet);
  if (!shouldPreserveManualCutPlan(sheet)) {
    rebuildCutPlanFromLayout(sheet);
  }
  drawSheet(sheet);
  renderThumbs();
  updateSummary();
}

function setAutoSaveStatus(message, tone = 'muted') {
  const statusEl = el('autoSaveStatus');
  if (!statusEl) return;
  const toneColors = {
    muted: 'var(--muted)',
    working: '#1d4ed8',
    success: '#166534',
    error: 'var(--destructive)'
  };
  statusEl.textContent = message || AUTO_SAVE_DEFAULT_STATUS;
  statusEl.style.color = toneColors[tone] || toneColors.muted;
}

function padNumber(value) {
  return String(value).padStart(2, '0');
}

function formatCutlistTimestamp(date = new Date()) {
  return `${date.getFullYear()}-${padNumber(date.getMonth() + 1)}-${padNumber(date.getDate())} ${padNumber(date.getHours())}:${padNumber(date.getMinutes())}:${padNumber(date.getSeconds())}`;
}

function buildClientCutlistFileName(date = new Date()) {
  return `rozkroj-${date.getFullYear()}${padNumber(date.getMonth() + 1)}${padNumber(date.getDate())}-${padNumber(date.getHours())}${padNumber(date.getMinutes())}${padNumber(date.getSeconds())}.pdf`;
}

function formatCutlistGrainLabel(grain) {
  if (grain === 'horizontal') return 'poziome';
  if (grain === 'vertical') return 'pionowe';
  return 'obojętnie';
}

function formatCutlistEdges(edges) {
  const labels = [];
  if (edges && edges.l) labels.push('L');
  if (edges && edges.r) labels.push('P');
  if (edges && edges.t) labels.push('G');
  if (edges && edges.b) labels.push('D');
  return labels.length ? labels.join(', ') : 'brak';
}

function formatOptimizationTargetLabel(target) {
  if (target === 'sheets') return 'Minimalna liczba płyt';
  if (target === 'production') return 'Produkcja';
  if (target === 'remnants') return 'Użyteczne odpady';
  return 'Minimalny odpad';
}

function getTotalItemQty() {
  return itemGroups.reduce((sum, group) => sum + Math.max(1, Math.round(parseDim(group && group.qty, 1))), 0);
}

function buildCutlistPdfSummaryLines() {
  const kerf = parseDim(el('kerf') && el('kerf').value, 0);
  const trim = parseDim(el('sheetTrim') && el('sheetTrim').value, 0);
  const edgeMmTotal = getTotalEdgeMm();
  const profileName = activeOptimizationProfile && activeOptimizationProfile.name ? activeOptimizationProfile.name : 'standard';
  const skippedDetails = getSkippedCutlistDetails();
  const lines = [
    `Data zapisu: ${formatCutlistTimestamp()}`,
    `Tryb optymalizacji: ${optimizationMode} | Profil: ${profileName}`,
    `Kerf: ${kerf} mm | Trim płyty: ${trim} mm | Usłojenie płyt: ${sheetGrainEnabled ? formatCutlistGrainLabel(sheetGrainDirection) : 'wyłączone'}`,
    `Użyte płyty: ${sheets.length} | Grupy formatek: ${itemGroups.length} | Łączna liczba sztuk: ${getTotalItemQty()} | Pominięte: ${skipped || 0}`,
    `Cięcia: ${countCuts()} | Okleina: ${edgeMmTotal} mm (${(edgeMmTotal / 1000).toFixed(2)} m)`
  ];

  lines.push('');
  lines.push('Lista formatek (wszystkie wymiary):');

  itemGroups.forEach((group, index) => {
    const displayName = group && group.name ? group.name : `Formatka ${index + 1}`;
    const edgeThick = Math.max(0, Number(window.__edgeThicknessMm || 0));
    const ge = group && group.edges ? group.edges : {};
    const cutW = Math.max(1, Math.round((Number(group.w) - (ge.l ? edgeThick : 0) - (ge.r ? edgeThick : 0)) * 10) / 10);
    const cutH = Math.max(1, Math.round((Number(group.h) - (ge.t ? edgeThick : 0) - (ge.b ? edgeThick : 0)) * 10) / 10);
    const dimText = edgeThick > 0 && (cutW !== Number(group.w) || cutH !== Number(group.h))
      ? `netto: ${group.w} × ${group.h} mm (cięcie: ${cutW} × ${cutH} mm, okleina ${edgeThick} mm)`
      : `${group.w} × ${group.h} mm`;
    lines.push(`${index + 1}. ${displayName} | ${dimText} | ilość: ${group.qty} | usłojenie: ${formatCutlistGrainLabel(group.grain)} | okleina: ${formatCutlistEdges(group.edges)}`);
  });

  if (skippedDetails.length > 0) {
    lines.push('');
    lines.push('Pominięte formatki:');
    skippedDetails.forEach((detail, index) => {
      lines.push(`${index + 1}. ${formatSkippedCutlistDetail(detail)}`);
    });
  }

  lines.push('');
  lines.push('Wykorzystane płyty:');

  sheets.forEach((sheet, index) => {
    const displayName = sheet.sourceSheetName || `Płyta ${index + 1}`;
    lines.push(`${index + 1}. ${displayName} | ${sheet.sheetW} x ${sheet.sheetH} mm | wykorzystanie: ${calcUtil(sheet)}% | formatki: ${Array.isArray(sheet.rects) ? sheet.rects.length : 0}`);
  });

  return lines;
}

// jsPDF z czcionką helvetica obsługuje tylko Latin-1/Windows-1252.
// Polskie znaki spoza tego kodowania (ł ś ź ż ć ń) psują całe wiersze.
// Poniższa funkcja transkrybuje znaki diakrytyczne do ASCII przed wysłaniem do PDF.
function normalizePdfText(s) {
  return String(s == null ? '' : s)
    .replace(/×/g,'x')
    .replace(/—/g,'-')
    .replace(/ą/g,'a').replace(/Ą/g,'A')
    .replace(/ć/g,'c').replace(/Ć/g,'C')
    .replace(/ę/g,'e').replace(/Ę/g,'E')
    .replace(/ł/g,'l').replace(/Ł/g,'L')
    .replace(/ń/g,'n').replace(/Ń/g,'N')
    .replace(/ó/g,'o').replace(/Ó/g,'O')
    .replace(/ś/g,'s').replace(/Ś/g,'S')
    .replace(/ź/g,'z').replace(/Ź/g,'Z')
    .replace(/ż/g,'z').replace(/Ż/g,'Z');
}

let __pdfFontBase64Cache = { regular: null, bold: null, promise: null };

function arrayBufferToBase64_(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

async function ensurePdfUnicodeFont(pdf) {
  try {
    if (!__pdfFontBase64Cache.regular || !__pdfFontBase64Cache.bold) {
      if (!__pdfFontBase64Cache.promise) {
        __pdfFontBase64Cache.promise = Promise.all([
          fetch('fonts/DejaVuSans.ttf').then(r => { if (!r.ok) throw new Error('Brak fontu regular'); return r.arrayBuffer(); }),
          fetch('fonts/DejaVuSans-Bold.ttf').then(r => { if (!r.ok) throw new Error('Brak fontu bold'); return r.arrayBuffer(); })
        ]).then(([regBuf, boldBuf]) => {
          __pdfFontBase64Cache.regular = arrayBufferToBase64_(regBuf);
          __pdfFontBase64Cache.bold = arrayBufferToBase64_(boldBuf);
        }).catch(err => {
          __pdfFontBase64Cache.promise = null;
          throw err;
        });
      }
      await __pdfFontBase64Cache.promise;
    }
    pdf.addFileToVFS('DejaVuSans.ttf', __pdfFontBase64Cache.regular);
    pdf.addFont('DejaVuSans.ttf', 'DejaVuSans', 'normal');
    pdf.addFileToVFS('DejaVuSans-Bold.ttf', __pdfFontBase64Cache.bold);
    pdf.addFont('DejaVuSans-Bold.ttf', 'DejaVuSans', 'bold');
    pdf.__hasUnicodeFont = true;
    pdf.setFont('DejaVuSans', 'normal');
    return true;
  } catch (err) {
    console.warn('[pdf] Nie udało się załadować czcionki UTF-8 DejaVuSans, używam fallbacku ASCII:', err);
    pdf.__hasUnicodeFont = false;
    return false;
  }
}

function addPdfTextLines(pdf, state, text, fontSize = 10, fontStyle = 'normal', gap = 1.5) {
  const hasUtf8 = Boolean(pdf && pdf.__hasUnicodeFont);
  const safe = hasUtf8
    ? (Array.isArray(text) ? text.map(String) : String(text))
    : (Array.isArray(text) ? text.map(normalizePdfText) : normalizePdfText(String(text)));
  pdf.setFont(hasUtf8 ? 'DejaVuSans' : 'helvetica', fontStyle);
  pdf.setFontSize(fontSize);
  const lines = Array.isArray(safe) ? safe : pdf.splitTextToSize(safe, 275);
  const lineHeight = Math.max(4.5, fontSize * 0.45 + 1.2);
  const blockHeight = Math.max(1, lines.length) * lineHeight;
  if (state.y + blockHeight > 195) {
    pdf.addPage();
    state.y = 15;
  }
  pdf.text(lines, 10, state.y);
  state.y += blockHeight + gap;
}

function appendCutlistSummaryPages(pdf) {
  const state = { y: 14 };
  addPdfTextLines(pdf, state, 'Raport rozkroju płyt', 18, 'bold', 2.5);
  buildCutlistPdfSummaryLines().forEach(line => {
    if (line === '') {
      state.y += 2;
      return;
    }
    const isSection = line === 'Lista formatek:' || line === 'Lista formatek (wszystkie wymiary):' || line === 'Pominięte formatki:' || line === 'Wykorzystane płyty:';
    addPdfTextLines(pdf, state, line, isSection ? 12 : 9, isSection ? 'bold' : 'normal', isSection ? 2 : 1);
  });
}

async function renderSheetToImageData(sheet, renderOptions = PDF_RENDER_PRESETS.download) {
  const canvasWidth = Math.max(320, Number(renderOptions && renderOptions.canvasWidth) || 1600);
  const canvasHeight = Math.max(240, Number(renderOptions && renderOptions.canvasHeight) || 1200);
  const imageMimeType = renderOptions && renderOptions.imageMimeType ? renderOptions.imageMimeType : 'image/png';
  const imageFormat = renderOptions && renderOptions.imageFormat ? renderOptions.imageFormat : 'PNG';
  const imageQuality = typeof (renderOptions && renderOptions.imageQuality) === 'number' ? renderOptions.imageQuality : 1;
  const svg = drawSheetSVG(sheet, canvasWidth, canvasHeight, true);
  const svgData = new XMLSerializer().serializeToString(svg);
  const canvas = document.createElement('canvas');
  canvas.width = canvasWidth;
  canvas.height = canvasHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Brak kontekstu canvas do budowy PDF.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const img = new Image();
  await new Promise((resolve, reject) => {
    img.onload = resolve;
    img.onerror = () => reject(new Error('Nie udało się wyrenderować płyty do PDF.'));
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  });

  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return {
    dataUrl: canvas.toDataURL(imageMimeType, imageQuality),
    imageFormat,
    width: canvas.width,
    height: canvas.height
  };
}

function buildCutlistPdfSheetFooterLine(sheet, index, cutsTotal, edgeMmTotal) {
  return `${sheet.sourceSheetName || `Płyta ${index + 1}`} | ${index + 1}/${sheets.length} | ${sheet.sheetW} x ${sheet.sheetH} mm | Wykorzystanie: ${calcUtil(sheet)}% | Odpady: ${Array.isArray(sheet.wastes) ? sheet.wastes.length : 0} szt | Cięć: ${cutsTotal} | Okleina: ${edgeMmTotal} mm (${(edgeMmTotal/1000).toFixed(2)} m)`;
}

async function appendCutlistPdfSheetPage(pdf, sheet, index, renderPreset, cutsTotal, edgeMmTotal) {
  pdf.addPage();
  const renderedSheet = await renderSheetToImageData(sheet, renderPreset);
  const imgW = 277;
  const imgH = (renderedSheet.height / renderedSheet.width) * imgW;
  pdf.addImage(renderedSheet.dataUrl, renderedSheet.imageFormat, 10, 10, imgW, Math.min(imgH, 185), undefined, 'FAST');
  const hasUtf8 = Boolean(pdf && pdf.__hasUnicodeFont);
  pdf.setFontSize(9);
  pdf.setFont(hasUtf8 ? 'DejaVuSans' : 'helvetica', 'normal');
  const footerLine = buildCutlistPdfSheetFooterLine(sheet, index, cutsTotal, edgeMmTotal);
  pdf.text(hasUtf8 ? footerLine : normalizePdfText(footerLine), 10, 200);
}

async function buildCutlistPdfDocument(options = {}) {
  if(!sheets.length) throw new Error('Najpierw oblicz rozkrój!');
  const jsPDF = getJsPdfConstructor();
  const renderPreset = options && options.renderPreset ? options.renderPreset : PDF_RENDER_PRESETS.download;
  const pdf = new jsPDF({orientation: 'landscape', unit: 'mm', format: 'a4', compress: true});
  await ensurePdfUnicodeFont(pdf);
  appendCutlistSummaryPages(pdf);

  const cutsTotal = countCuts();
  const edgeMmTotal = getTotalEdgeMm();

  for(let i = 0; i < sheets.length; i++){
    await appendCutlistPdfSheetPage(pdf, sheets[i], i, renderPreset, cutsTotal, edgeMmTotal);
  }

  return pdf;
}

function buildCutlistSaveMetadata(extra = {}) {
  return {
    createdAt: new Date().toISOString(),
    storage: 'google_drive',
    usedSheets: sheets.length,
    skipped: skipped || 0,
    itemGroups: itemGroups.length,
    totalItems: getTotalItemQty(),
    optimizationTarget: getOptimizationTarget(),
    optimizationMode,
    optimizationProfileName: activeOptimizationProfile && activeOptimizationProfile.name ? activeOptimizationProfile.name : 'standard',
    ...extra
  };
}

function getPdfBase64Data(pdf, options = {}) {
  const dataUri = pdf.output('datauristring');
  const parts = String(dataUri || '').split(',');
  if (parts.length < 2 || !parts[1]) {
    throw new Error('Nie udało się przygotować PDF do zapisu.');
  }
  const base64Data = parts[1];
  const maxBase64Chars = Math.max(0, Number(options && options.maxBase64Chars) || 0);
  if (maxBase64Chars > 0 && base64Data.length > maxBase64Chars) {
    throw new Error('PDF jest zbyt duży do automatycznego zapisu w Google Apps Script. Zmniejsz liczbę płyt w jednym raporcie albo zapisz ręcznie przyciskiem PDF.');
  }
  return base64Data;
}

function getBillingSessionTokenForDrive_() {
  try { return localStorage.getItem('billingSessionToken') || ''; } catch (e) { return ''; }
}

function callBillingServerForDrive_(fnName, args) {
  return new Promise(function (resolve, reject) {
    const run = typeof google !== 'undefined' && google.script && google.script.run
      ? google.script.run
      : null;
    if (!run) {
      reject(new Error('Ta funkcja działa tylko jako aplikacja Google Apps Script.'));
      return;
    }
    run.withSuccessHandler(resolve).withFailureHandler(function (err) {
      reject(new Error(err && err.message ? err.message : String(err || 'Błąd połączenia z serwerem')));
    })[fnName].apply(run, args || []);
  });
}

function savePdfToGoogleDrive(payload) {
  const sessionToken = getBillingSessionTokenForDrive_();
  if (!sessionToken) return Promise.reject(new Error('Sesja wygasła. Zaloguj się ponownie.'));
  return callBillingServerForDrive_('saveFileToGoogleDrive', [
    sessionToken,
    payload && payload.clientFileName ? payload.clientFileName : buildClientCutlistFileName(),
    'application/pdf',
    payload && payload.base64Pdf ? payload.base64Pdf : '',
    JSON.stringify((payload && payload.metadata) || {})
  ]);
}

function queueAutoSaveCurrentCutlistToDrive(extra = {}, options = {}) {
  const run = () => {
    autoSaveCurrentCutlistToDrive(extra, options);
  };
  scheduleClientTask(run, { timeout: 1200 });
}

async function buildDrivePdfSavePayload(extra = {}) {
  const driveRenderPreset = PDF_RENDER_PRESETS.drive;
  const pdf = await buildCutlistPdfDocument({ renderPreset: driveRenderPreset });
  return {
    base64Pdf: getPdfBase64Data(pdf, { maxBase64Chars: driveRenderPreset.maxBase64Chars }),
    clientFileName: buildClientCutlistFileName(),
    metadata: buildCutlistSaveMetadata(extra)
  };
}

async function autoSaveCurrentCutlistToDrive(extra = {}, options = {}) {
  const silent = !options || options.silent !== false;
  const shouldSaveJson = !options || options.saveJson !== false;
  if (autoSaveInProgress) {
    pendingAutoSaveRequest = { extra: { ...(extra || {}) }, options: { ...(options || {}) } };
    return null;
  }

  autoSaveInProgress = true;
  pendingAutoSaveRequest = null;

  try {
    let pdfPayload = null;
    let pdfError = null;
    try {
      pdfPayload = await savePdfToGoogleDrive(await buildDrivePdfSavePayload(extra));
    } catch (error) {
      pdfError = error;
      console.error('Auto save PDF failed:', error);
    }

    const jsonPayload = shouldSaveJson
      ? await saveCurrentCutlistJsonToDrive({ silent: true, context: 'calculate' })
      : null;
    const jsonOk = !shouldSaveJson || (jsonPayload && jsonPayload.ok === true);
    const savedFileNames = [
      pdfPayload && pdfPayload.fileName ? `PDF: ${pdfPayload.fileName}` : '',
      jsonPayload && jsonPayload.ok && jsonPayload.fileName ? `JSON: ${jsonPayload.fileName}` : ''
    ].filter(Boolean).join(', ');
    try { console.log(`Auto save Drive result: ${savedFileNames || 'brak zapisanych plików'}`); } catch (_) {}
    if (!silent) {
      if (pdfPayload && jsonOk) {
        setAutoSaveStatus(`Zapisano na Google Drive: ${savedFileNames || pdfPayload.fileName}`, 'success');
      } else if (pdfPayload && !jsonOk) {
        setAutoSaveStatus(`PDF zapisany na Google Drive: ${pdfPayload.fileName}. JSON nie został zapisany.`, 'error');
      } else if (!pdfPayload && jsonOk && jsonPayload && jsonPayload.fileName) {
        setAutoSaveStatus(`JSON zapisany na Google Drive: ${jsonPayload.fileName}. PDF nie został zapisany: ${pdfError && pdfError.message ? pdfError.message : 'nieznany błąd'}`, 'error');
      } else {
        setAutoSaveStatus(`Błąd zapisu PDF/JSON na Google Drive: ${pdfError && pdfError.message ? pdfError.message : 'nie udało się zapisać plików'}`, 'error');
      }
    }
    return { pdf: pdfPayload, json: jsonPayload };
  } catch (error) {
    console.error('Auto save failed:', error);
    if (!silent) setAutoSaveStatus(`Błąd zapisu PDF/JSON na Google Drive: ${error && error.message ? error.message : error}`, 'error');
    return null;
  } finally {
    autoSaveInProgress = false;
    if (pendingAutoSaveRequest) {
      const nextRequest = pendingAutoSaveRequest;
      pendingAutoSaveRequest = null;
      queueAutoSaveCurrentCutlistToDrive(nextRequest.extra, nextRequest.options);
    }
  }
}

async function exportPDF(){
  if (!ensureCutlistExportAllowed()) return;
  try {
    const pdf = await buildCutlistPdfDocument({ renderPreset: PDF_RENDER_PRESETS.download });
    pdf.save(buildClientCutlistFileName());
  } catch (error) {
    alert(error && error.message ? error.message : 'Nie udało się wygenerować PDF');
  }
}

function exportPNG(){
  if(!sheets.length){ alert('Najpierw oblicz rozkrój!'); return; }
  if (!ensureCutlistExportAllowed()) return;
  
  // Tworzymy SVG do eksportu
  const svg = drawSheetSVG(sheets[selectedSheet], 1600, 1200, true);
  const svgData = new XMLSerializer().serializeToString(svg);
  
  // Konwertujemy SVG na PNG za pomocą canvas
  const canvas = document.createElement('canvas');
  canvas.width = 1600;
  canvas.height = 1200;
  const ctx = canvas.getContext('2d');
  
  const img = new Image();
  img.onload = function() {
    ctx.drawImage(img, 0, 0);
    const link = document.createElement('a'); 
    link.download = `rozkroj-plyta-${selectedSheet + 1}.png`;
    link.href = canvas.toDataURL('image/png'); 
    link.click();
  };
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
}

function getOrCreatePrintArea() {
  let printArea = document.getElementById('printArea');
  if (!printArea) {
    printArea = document.createElement('div');
    printArea.id = 'printArea';
    document.body.appendChild(printArea);
  }
  return printArea;
}

function getSheetEdgeMm(sheet) {
  let mm = 0;
  for (const r of (sheet && Array.isArray(sheet.rects) ? sheet.rects : [])) {
    const e = r && r.edges ? r.edges : null;
    if (!e) continue;
    if (e.l) mm += Number(r.h) || 0;
    if (e.r) mm += Number(r.h) || 0;
    if (e.t) mm += Number(r.w) || 0;
    if (e.b) mm += Number(r.w) || 0;
  }
  return Math.round(mm);
}

function getSheetCutsCount(sheet) {
  const steps = getSheetCutPlanSteps(sheet);
  return Array.isArray(steps) ? steps.length : 0;
}

function buildPrintSheetFooterText(sheet, i, cutsCount, edgeMm) {
  return `Płyta ${i + 1} z ${sheets.length} | ${sheet.sheetW} × ${sheet.sheetH} mm | Cięcia: ${cutsCount} | Okleina: ${edgeMm} mm (${(edgeMm / 1000).toFixed(2)} m) | Wykorzystanie: ${calcUtil(sheet)}%`;
}

function createPrintSheetPage(sheet, i) {
  const parser = arguments[2] || new DOMParser();
  const sheetCuts = getSheetCutsCount(sheet);
  const sheetEdgeMm = getSheetEdgeMm(sheet);
  const sheetUtil = calcUtil(sheet);

  const page = document.createElement('section');
  page.className = 'print-page';

  const header = document.createElement('div');
  header.className = 'print-header';
  const headerTitle = document.createElement('span');
  headerTitle.textContent = 'Konfigurator Rozkroju Płyt';
  const headerSub = document.createElement('span');
  headerSub.className = 'print-header-sub';
  headerSub.textContent = `Płyta ${i + 1} z ${sheets.length}`;
  header.appendChild(headerTitle);
  header.appendChild(headerSub);

  const footer = document.createElement('div');
  footer.className = 'print-footer';

  const footerTitle = document.createElement('div');
  footerTitle.className = 'print-footer-title';
  const plateStrong = document.createElement('strong');
  plateStrong.textContent = `Płyta ${i + 1} z ${sheets.length}`;
  const plateDims = document.createElement('span');
  plateDims.className = 'print-footer-dims';
  plateDims.textContent = `${sheet.sheetW} × ${sheet.sheetH} mm`;
  footerTitle.appendChild(plateStrong);
  footerTitle.appendChild(plateDims);

  const footerMetrics = document.createElement('div');
  footerMetrics.className = 'print-footer-metrics';
  const appendMetric = (label, value, extraClass = '') => {
    const item = document.createElement('span');
    item.className = `print-metric${extraClass ? ' ' + extraClass : ''}`;
    const lbl = document.createElement('span');
    lbl.className = 'print-metric-label';
    lbl.textContent = label;
    const val = document.createElement('span');
    val.className = 'print-metric-value';
    val.textContent = value;
    item.appendChild(lbl);
    item.appendChild(val);
    footerMetrics.appendChild(item);
  };
  appendMetric('Ilość cięć:', String(sheetCuts));
  appendMetric('Okleina:', `${sheetEdgeMm} mm (${(sheetEdgeMm / 1000).toFixed(2)} m)`);
  appendMetric('Wykorzystanie:', `${sheetUtil}%`, 'print-metric-util');

  footer.appendChild(footerTitle);
  footer.appendChild(footerMetrics);

  const sheetWrap = document.createElement('div');
  sheetWrap.className = 'print-sheet';

  // Dopasuj proporcje viewBox do rzeczywistych wymiarów płyty, aby maksymalnie wypełniła stronę A4 poziomo
  const sw = Math.max(1, Number(sheet.sheetW) || 1);
  const sh = Math.max(1, Number(sheet.sheetH) || 1);
  const pad = 40;
  const maxBoxW = 2000;
  const maxBoxH = 1240;
  const fitScale = Math.min((maxBoxW - pad * 2) / sw, (maxBoxH - pad * 2) / sh);
  const viewW = Math.max(400, Math.round(sw * fitScale + pad * 2));
  const viewH = Math.max(300, Math.round(sh * fitScale + pad * 2));

  const svg = drawSheetSVG(sheet, viewW, viewH, true, false, true);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  let svgData = new XMLSerializer().serializeToString(svg);

  // Uniknij kolizji ID patternów między wieloma SVG w jednym dokumencie
  const suffix = `_${i}`;
  svgData = svgData
    .replaceAll('id="hatchPattern"', `id="hatchPattern${suffix}"`)
    .replaceAll('url(#hatchPattern)', `url(#hatchPattern${suffix})`)
    .replaceAll('id="grainPattern"', `id="grainPattern${suffix}"`)
    .replaceAll('url(#grainPattern)', `url(#grainPattern${suffix})`);

  const svgDoc = parser.parseFromString(svgData, 'image/svg+xml');
  const svgEl = svgDoc.documentElement;
  sheetWrap.appendChild(document.importNode(svgEl, true));

  const inner = document.createElement('div');
  inner.className = 'print-page-inner';
  inner.appendChild(header);
  inner.appendChild(sheetWrap);
  inner.appendChild(footer);
  page.appendChild(inner);

  return page;
}

async function printSheet(){ 
  if(!sheets.length){ alert('Najpierw oblicz rozkrój!'); return; } 
  if (!ensureCutlistExportAllowed()) return;

  // Druk z DOM: bez nowej karty/okna i bez PDF. Budujemy tymczasowy obszar druku w DOM
  // i wywołujemy window.print(). Jakość jest idealna (SVG wektorowe).
  let printArea = getOrCreatePrintArea();
  printArea.innerHTML = '';

  const parser = new DOMParser();
  const cutsTotal = countCuts();
  const edgeMmTotal = getTotalEdgeMm();

  sheets.forEach((sheet, i) => {
    printArea.appendChild(createPrintSheetPage(sheet, i, parser, cutsTotal, edgeMmTotal));
  });

  document.body.classList.add('printing');

  const cleanup = () => {
    document.body.classList.remove('printing');
    if (printArea) printArea.innerHTML = '';
    window.removeEventListener('afterprint', cleanup);
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  // Zapis do Dysku właściciela został wyłączony ze względów prywatności (projekty zapisują się lokalnie u użytkownika).

  setTimeout(() => window.print(), 0);
}



// ─── Budowanie danych rozkroju do JSON dla AI ────────────────────────────────

function buildCutlistJsonInputSheet(s) {
  return {
    szerokosc_mm: s.w,
    wysokosc_mm: s.h,
    ilosc: s.qty || 1,
    nazwa: s.name || ''
  };
}

function buildCutlistJsonInputItem(g) {
  return {
    id: g.id,
    nazwa: g.name || '',
    szerokosc_mm: g.w,
    wysokosc_mm: g.h,
    ilosc: g.qty,
    uslojenie: g.grain || 'any',
    okleinowanie: {
      lewy:  !!(g.edges && g.edges.l),
      prawy: !!(g.edges && g.edges.r),
      gorny: !!(g.edges && g.edges.t),
      dolny: !!(g.edges && g.edges.b)
    }
  };
}

function buildCutlistJsonPlacedItem(r) {
  return {
    pozycja_x_mm: r.x,
    pozycja_y_mm: r.y,
    szerokosc_mm: r.w,
    wysokosc_mm: r.h,
    obrocona: !!r.rotated,
    nazwa: r.name || '',
    okleinowanie: {
      lewy:  !!(r.edges && r.edges.l),
      prawy: !!(r.edges && r.edges.r),
      gorny: !!(r.edges && r.edges.t),
      dolny: !!(r.edges && r.edges.b)
    }
  };
}

function buildCutlistJsonWaste(w) {
  return {
    pozycja_x_mm: w.x,
    pozycja_y_mm: w.y,
    szerokosc_mm: w.w,
    wysokosc_mm: w.h,
    pole_mm2: w.w * w.h
  };
}

function buildCutlistJsonCutStep(s, si) {
  return {
    numer: si + 1,
    etap: s.stage || null,
    kierunek: s.direction === 'vertical' ? 'pionowe' : 'poziome',
    pozycja_mm: typeof s.position === 'number' ? Math.round(s.position) : null,
    dlugosc_mm: typeof s.lengthMm === 'number' ? Math.round(s.lengthMm) : null
  };
}

function calculateCutlistJsonSheetUtilization(sheet) {
  var uzytePoleMm2 = (sheet.rects || []).reduce(function(sum, r) { return sum + r.w * r.h; }, 0);
  var calkowitePole = sheet.sheetW * sheet.sheetH;
  return calkowitePole > 0 ? Math.round(uzytePoleMm2 / calkowitePole * 1000) / 10 : 0;
}

function buildCutlistJsonSheet(sheet, i) {
  var sekwencja_ciec = (sheet.cutPlan && Array.isArray(sheet.cutPlan.steps))
    ? sheet.cutPlan.steps.map(buildCutlistJsonCutStep)
    : [];
  var calkowitePole = sheet.sheetW * sheet.sheetH;

  return {
    numer: i + 1,
    nazwa: sheet.sourceSheetName || ('Plyta ' + (i + 1)),
    szerokosc_mm: sheet.sheetW,
    wysokosc_mm: sheet.sheetH,
    pole_mm2: calkowitePole,
    wykorzystanie_procent: calculateCutlistJsonSheetUtilization(sheet),
    liczba_formatek: (sheet.rects || []).length,
    liczba_odpadow: (sheet.wastes || []).length,
    liczba_ciec: sekwencja_ciec.length,
    formatki: (sheet.rects || []).map(buildCutlistJsonPlacedItem),
    odpady: (sheet.wastes || []).map(buildCutlistJsonWaste),
    sekwencja_ciec: sekwencja_ciec
  };
}

function buildCutlistJsonPayload() {
  var kerf = parseFloat((el('kerf') && el('kerf').value) || 3) || 3;
  var trim = parseFloat((el('sheetTrim') && el('sheetTrim').value) || 0) || 0;
  var edgeMmTotal = getTotalEdgeMm();
  var cutsTotal = countCuts();
  var arkusze_wejsciowe = (availableSheets || []).map(buildCutlistJsonInputSheet);
  var formatki_wejsciowe = (itemGroups || []).map(buildCutlistJsonInputItem);
  var plyty = (sheets || []).map(buildCutlistJsonSheet);
  var pominieteFormatkiSzczegoly = getSkippedCutlistDetails();

  var sredniaUtil = plyty.length > 0
    ? Math.round(plyty.reduce(function(s, p) { return s + p.wykorzystanie_procent; }, 0) / plyty.length * 10) / 10
    : 0;

  return {
    ustawienia: {
      kerf_mm: kerf,
      trim_mm: trim,
      optymalizacja_tryb: optimizationMode,
      optymalizacja_cel: getOptimizationTarget(),
      profil_optymalizacji: activeOptimizationProfile && activeOptimizationProfile.name ? activeOptimizationProfile.name : 'standard',
      uslojenie_aktywne: !!sheetGrainEnabled,
      uslojenie_kierunek: sheetGrainDirection || 'horizontal'
    },
    arkusze_wejsciowe: arkusze_wejsciowe,
    formatki_wejsciowe: formatki_wejsciowe,
    plyty: plyty,
    podsumowanie: {
      plyt_uzytych: (sheets || []).length,
      grup_formatek: (itemGroups || []).length,
      laczna_liczba_formatek: getTotalItemQty(),
      pominiete_formatki: skipped || 0,
      pominiete_formatki_tekst: pominieteFormatkiSzczegoly.map(formatSkippedCutlistDetail).join('; '),
      pominiete_formatki_szczegoly: pominieteFormatkiSzczegoly,
      srednie_wykorzystanie_procent: sredniaUtil,
      laczna_okleina_mm: edgeMmTotal,
      laczna_okleina_m: Math.round(edgeMmTotal / 100) / 10,
      laczna_liczba_ciec: cutsTotal
    }
  };
}

function saveCurrentCutlistJsonToDrive(options = {}) {
  const sessionToken = getBillingSessionTokenForDrive_();
  if (!sessionToken) {
    const error = new Error('Sesja wygasła. Zaloguj się ponownie.');
    if (options && options.silent) return Promise.resolve({ ok: false, error: error.message });
    return Promise.reject(error);
  }
  try {
    const json = JSON.stringify(buildCutlistJsonPayload(), null, 2);
    const bytes = typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(json)
      : Array.from(unescape(encodeURIComponent(json))).map(function (c) { return c.charCodeAt(0); });
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    const base64Json = btoa(binary);
    const fileName = 'rozkroj-' + formatCutlistTimestamp().replace(/[^0-9]/g, '') + '.json';
    return callBillingServerForDrive_('saveFileToGoogleDrive', [
      sessionToken,
      fileName,
      'application/json',
      base64Json,
      JSON.stringify(buildCutlistSaveMetadata({ context: options.context || 'manual' }))
    ]);
  } catch (error) {
    if (options && options.silent) return Promise.resolve({ ok: false, error: error.message || String(error) });
    return Promise.reject(error);
  }
}

function drawSheetSVG(sheet, viewWidth, viewHeight, isExport, isThumb = false, isPrint = false) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${viewWidth} ${viewHeight}`);
  svg.setAttribute("xmlns", "http://www.w3.org/2000/svg");

  if (isPrint) {
    svg.setAttribute("shape-rendering", "geometricPrecision");
    svg.setAttribute("text-rendering", "geometricPrecision");
  }
  
  // Dynamiczny padding - specjalny dla drukowania
  const padding = isThumb ? 5 : (isPrint ? 40 : (isExport ? 30 : (viewWidth < 200 ? 10 : 90)));
  const availW = viewWidth - padding * 2;
  const availH = viewHeight - padding * 2;
  const scale = Math.min(availW / sheet.sheetW, availH / sheet.sheetH);
  
  const defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  
  // MINIATURKI: Brak patternów - uproszczone wyświetlanie
  if(!isThumb) {
    const hatchPattern = document.createElementNS("http://www.w3.org/2000/svg", "pattern");
    hatchPattern.setAttribute("id", "hatchPattern");
    hatchPattern.setAttribute("patternUnits", "userSpaceOnUse");
    const hatchStep = isPrint ? 14 : 8;
    hatchPattern.setAttribute("width", hatchStep);
    hatchPattern.setAttribute("height", hatchStep);
    const hatchLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
    hatchLine.setAttribute("x1", 0);
    hatchLine.setAttribute("y1", hatchStep);
    hatchLine.setAttribute("x2", hatchStep);
    hatchLine.setAttribute("y2", 0);
    hatchLine.setAttribute("stroke", "#000");
    hatchLine.setAttribute("stroke-width", isPrint ? 1.6 : 1);
    hatchPattern.appendChild(hatchLine);
    defs.appendChild(hatchPattern);
    
    if(sheetGrainEnabled) {
      const grainPattern = document.createElementNS("http://www.w3.org/2000/svg", "pattern");
      grainPattern.setAttribute("id", "grainPattern");
      grainPattern.setAttribute("patternUnits", "userSpaceOnUse");
      grainPattern.setAttribute("width", 20);
      grainPattern.setAttribute("height", 20);
      
      const grainLine = document.createElementNS("http://www.w3.org/2000/svg", "line");
      if(sheetGrainDirection === 'horizontal') {
        grainLine.setAttribute("x1", 0);
        grainLine.setAttribute("y1", 10);
        grainLine.setAttribute("x2", 20);
        grainLine.setAttribute("y2", 10);
      } else {
        grainLine.setAttribute("x1", 10);
        grainLine.setAttribute("y1", 0);
        grainLine.setAttribute("x2", 10);
        grainLine.setAttribute("y2", 20);
      }
      grainLine.setAttribute("stroke", "#059669");
      grainLine.setAttribute("stroke-width", 1);
      grainPattern.appendChild(grainLine);
      defs.appendChild(grainPattern);
    }
  }
  
  svg.appendChild(defs);
  
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  g.setAttribute("transform", `translate(${padding}, ${padding})`);
  
  const bgRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
  bgRect.setAttribute("x", 0);
  bgRect.setAttribute("y", 0);
  bgRect.setAttribute("width", sheet.sheetW * scale);
  bgRect.setAttribute("height", sheet.sheetH * scale);
  bgRect.setAttribute("fill", "#f8fafc");
  bgRect.setAttribute("stroke", isThumb ? "#94a3b8" : "#334155");
  bgRect.setAttribute("stroke-width", isThumb ? 1 : 2);
  g.appendChild(bgRect);
  
  // MINIATURKI: Brak usłojenia dla uproszczenia
  if(sheetGrainEnabled && !isThumb) {
    const grainRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
    grainRect.setAttribute("x", 0);
    grainRect.setAttribute("y", 0);
    grainRect.setAttribute("width", sheet.sheetW * scale);
    grainRect.setAttribute("height", sheet.sheetH * scale);
    grainRect.setAttribute("fill", "url(#grainPattern)");
    grainRect.setAttribute("opacity", "0.15");
    g.appendChild(grainRect);
  }
  
  // MINIATURKI: Brak odpadów - tylko czysty rozkrój
  if(!isThumb) {
    sheet.wastes.forEach(waste => {
      const wasteG = document.createElementNS("http://www.w3.org/2000/svg", "g");
      
      const wasteRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      wasteRect.setAttribute("x", waste.x * scale);
      wasteRect.setAttribute("y", waste.y * scale);
      wasteRect.setAttribute("width", waste.w * scale);
      wasteRect.setAttribute("height", waste.h * scale);
      wasteRect.setAttribute("fill", "rgba(251, 191, 36, 0.25)");
      wasteRect.setAttribute("stroke", "#f59e0b");
      wasteRect.setAttribute("stroke-width", 1);
      wasteRect.setAttribute("stroke-dasharray", "4,3");
      wasteG.appendChild(wasteRect);
      
      if(waste.w * scale > 40 && waste.h * scale > 25) {
        const fontSize = calculateFontSize(scale, isExport);
        addWasteLabel(wasteG, waste, scale, fontSize);
      }
      
      g.appendChild(wasteG);
    });
  }
  
  sheet.rects.forEach(r => {
    const rectG = document.createElementNS("http://www.w3.org/2000/svg", "g");
    
    const x = r.x * scale;
    const y = r.y * scale;
    const w = r.w * scale;
    const h = r.h * scale;
    const color = getColor(r.colorIndex || 0);
    
    // MINIATURKI: Uproszczone formatki - tylko prostokąty
    if(isThumb) {
      const fillRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      fillRect.setAttribute("x", x);
      fillRect.setAttribute("y", y);
      fillRect.setAttribute("width", w);
      fillRect.setAttribute("height", h);
      fillRect.setAttribute("fill", r.rotated ? "#ede9fe" : color + "33");
      fillRect.setAttribute("stroke", r.rotated ? "#7c3aed" : color);
      fillRect.setAttribute("stroke-width", 1);
      rectG.appendChild(fillRect);
    } else {
      // Pełne szczegóły dla eksportu
      const fillRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      fillRect.setAttribute("x", x);
      fillRect.setAttribute("y", y);
      fillRect.setAttribute("width", w);
      fillRect.setAttribute("height", h);
      // Jak w widoku głównym: przy włączonym usłojeniu płyty zwiększ krycie wypełnienia,
      // żeby wzór usłojenia płyty nie "przebijał" przez formatkę.
      fillRect.setAttribute("fill", r.rotated ? "#ede9fe" : (sheetGrainEnabled ? (color + "80") : (color + "22")));
      rectG.appendChild(fillRect);
      
      const strokeRect = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      strokeRect.setAttribute("x", x);
      strokeRect.setAttribute("y", y);
      strokeRect.setAttribute("width", w);
      strokeRect.setAttribute("height", h);
      strokeRect.setAttribute("fill", "none");
      strokeRect.setAttribute("stroke", r.rotated ? "#7c3aed" : color);
      strokeRect.setAttribute("stroke-width", r.rotated ? 2.5 : 1.5);
      rectG.appendChild(strokeRect);
      
      // Okleinowanie - na wydruku zwiększ szerokość paska dla czytelności
      drawSVGEdgeBanding(rectG, r, x, y, w, h, isPrint ? 10 : 6);
      // --- Smart label rendering: always show dims, name only when it fits without overlap ---
      drawRectLabels(rectG, r, x, y, w, h, isExport, isPrint, scale, sheet);
    }
    
    g.appendChild(rectG);
  });
  
  svg.appendChild(g);
  
  // MINIATURKI: Brak wymiarów płyty
  if(!isThumb) {
    // Wymiary płyty (szerokość)
    const sheetWidthText = document.createElementNS("http://www.w3.org/2000/svg", "text");
    sheetWidthText.setAttribute("x", padding + (sheet.sheetW * scale) / 2);
    sheetWidthText.setAttribute("y", viewHeight - padding / 3);
    sheetWidthText.setAttribute("text-anchor", "middle");
    sheetWidthText.setAttribute("font-family", "Inter, sans-serif");
    sheetWidthText.setAttribute("font-size", isExport ? 16 : 12);
    sheetWidthText.setAttribute("fill", "#64748b");
    sheetWidthText.textContent = `${sheet.sheetW} mm`;
    svg.appendChild(sheetWidthText);
    
    // Wymiary płyty (wysokość)
    const sheetHeightText = document.createElementNS("http://www.w3.org/2000/svg", "text");
    sheetHeightText.setAttribute("x", padding / 3);
    sheetHeightText.setAttribute("y", padding + (sheet.sheetH * scale) / 2);
    sheetHeightText.setAttribute("text-anchor", "middle");
    sheetHeightText.setAttribute("transform", `rotate(-90, ${padding / 3}, ${padding + (sheet.sheetH * scale) / 2})`);
    sheetHeightText.setAttribute("font-family", "Inter, sans-serif");
    sheetHeightText.setAttribute("font-size", isExport ? 16 : 12);
    sheetHeightText.setAttribute("fill", "#64748b");
    sheetHeightText.textContent = `${sheet.sheetH} mm`;
    svg.appendChild(sheetHeightText);
  }
  
  return svg;
}

function bindElementEventByIds(ids, eventName, handler) {
  ids.forEach(id => {
    const input = el(id);
    if (!input) return;
    input.addEventListener(eventName, handler);
  });
}

function redrawSelectedSheetOrPlaceholder(logMessage = '') {
  syncCutListHeightWithPreview();
  if (sheets.length > 0 && selectedSheet >= 0) {
    if (logMessage) console.log(logMessage);
    drawSheet(sheets[selectedSheet]);
  } else {
    drawPlaceholder();
  }
}

function bindViewportRefreshHandlers() {
  let resizeTimeout;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimeout);
    resizeTimeout = setTimeout(() => {
      redrawSelectedSheetOrPlaceholder('Przerysowuję płytę po zmianie rozmiaru/zoomu');
    }, 100);
  });
  
  window.addEventListener('zoom', () => {
    redrawSelectedSheetOrPlaceholder('Przerysowuję płytę po zmianie zoomu');
  });
}

function initializeApplicationDefaults() {
  drawPlaceholder();
  refreshList();
  updateNewEdgeLabels();
  setNewGrain('horizontal');
  setOptimizationMode('auto');
  setOptimizationTarget('waste');
  setSheetGrain('horizontal');
  setSheetGrainEnabled(false, false);
  setAutoSaveStatus(AUTO_SAVE_DEFAULT_STATUS, 'muted');
  scheduleSolverWorkerBootstrapWarmup();
}

function initializeApplicationDataTables() {
  try {
    initializeDraftRows();
  } catch (error) {
    console.error('Błąd inicjalizacji wierszy tabeli:', error);
  }

  try {
    initializeDefaultSheets();
  } catch (error) {
    console.error('Błąd inicjalizacji listy płyt:', error);
    renderSheetsList();
    updateSheetDimsLabel();
  }
}

function bindLegacyEntryHandlers() {
  bindElementEventByIds(['newW', 'newH', 'newQty'], 'keydown', e => { if(e.key === 'Enter') addItem(); });
  bindElementEventByIds(['newW', 'newH'], 'input', updateNewEdgeLabels);
  
  // NOWE: Obsługa Enter w polach dodawania płyty
  bindElementEventByIds(['quickSheetW', 'quickSheetH', 'quickSheetQty'], 'keydown', e => { 
    if(e.key === 'Enter') addCustomSheet(); 
  });
}

function initializeApplication() {
  initializeApplicationDefaults();
  initializeApplicationDataTables();
  bindLegacyEntryHandlers();

  // NOWE: Obsługa zmiany rozmiaru okna i zoomu przeglądarki
  bindViewportRefreshHandlers();
  
  // NOWE: Obsługa zmiany zoomu (dla niektórych przeglądarek)

  syncCutListHeightWithPreview();
}

document.addEventListener('DOMContentLoaded', initializeApplication);

window._debug = {
  get itemGroups() { return itemGroups; },
  get items() { return items; },
  get sheets() { return sheets; },
  get availableSheets() { return availableSheets; },
  get optimizationMode() { return getOptimizationMode(); },
  get optimizationBenchmarkCases() { return getOptimizationBenchmarkCases(); },
  optimizationProfiles: OPTIMIZATION_PROFILE_PRESETS,
  optimizedMultiStrategy,
  optimizeForMultipleSheets,
  summarizeOptimizationResult,
  buildOptimizationDebugSummary,
  getOptimizationMode,
  setOptimizationMode,
  resolveOptimizationProfile,
  describeCurrentOptimizationProfile,
  benchmarkCurrentOptimization,
  benchmarkOptimizationProfiles,
  listBenchmarkCases: listOptimizationBenchmarkCases,
  getBenchmarkCase: findOptimizationBenchmarkCase,
  cloneBenchmarkCase: cloneOptimizationBenchmarkCase,
  captureCurrentBenchmarkCase: captureCurrentOptimizationBenchmarkCase,
  runBenchmarkCase: runOptimizationBenchmarkCase,
  runBenchmarkSuite: runOptimizationRegressionSuite,
  runCurrentBenchmarkSuite: runCurrentOptimizationRegressionSuite
};


// Zamknij panel opcji formatki po kliknięciu poza nim
function closeItemOptionsAndRenderRows() {
  closeAllItemOptionEditors();
  renderItemEntryRows();
}

function handleDocumentMouseDownForItemOptions(e) {
  const wrap = el('itemOptionsWrap');
  if (!wrap || !wrap.classList.contains('visible')) return;
  if (wrap.contains(e.target)) return;
  if (e.target.closest && e.target.closest('.draft-options-toggle')) return;
  closeItemOptionsAndRenderRows();
}

function handleDocumentKeyDownForItemOptions(e) {
  if (e.key !== 'Escape') return;
  const wrap = el('itemOptionsWrap');
  if (!wrap || !wrap.classList.contains('visible')) return;
  closeItemOptionsAndRenderRows();
}

document.addEventListener('mousedown', handleDocumentMouseDownForItemOptions, false);

document.addEventListener('keydown', handleDocumentKeyDownForItemOptions, false);


// ─── Mostek dla funkcji Pro i walidacji bramki rozkroju ─────────────────────
(function initCutlistProBridge_() {
  if (typeof window === 'undefined') return;

  // Wstępne pobranie kodu silnika do Web Workera (niezależnie od <script src>)
  try {
    fetch('js/optimizer-engine.js', { cache: 'force-cache' })
      .then(function (r) { return r.ok ? r.text() : ''; })
      .then(function (src) { if (src) window.__optimizerEngineSource = src; })
      .catch(function () {});
  } catch (err) {
    recordSolverDiagnostic('prefetchWorkerSource', err);
  }

  window.hasValidCalculationInputsForGate = function () {
    try {
      commitPendingCalculationDraftRows();
      return hasValidCalculationInputs();
    } catch (_) {
      return true;
    }
  };

  function toShortEdges_(e) {
    if (!e) return { l: false, r: false, t: false, b: false };
    return {
      l: Boolean(e.l != null ? e.l : e.left),
      r: Boolean(e.r != null ? e.r : e.right),
      t: Boolean(e.t != null ? e.t : e.top),
      b: Boolean(e.b != null ? e.b : e.bottom)
    };
  }

  window.CutlistProBridge = {
    getStateSnapshot: function () {
      return {
        kerf: parseDim(el('kerf') && el('kerf').value, 3),
        sheetTrim: parseDim(el('sheetTrim') && el('sheetTrim').value, 0),
        sheetGrainEnabled: Boolean(sheetGrainEnabled),
        sheetGrainDirection: sheetGrainDirection || 'horizontal',
        optimizationMode: optimizationMode || 'auto',
        optimizationTarget: getOptimizationTarget(),
        cutAlgorithmMode: getCutAlgorithmMode(),
        firstCutDirection: getFirstCutDirection(),
        availableSheets: JSON.parse(JSON.stringify(availableSheets || [])),
        itemGroups: JSON.parse(JSON.stringify(itemGroups || [])),
        items: JSON.parse(JSON.stringify(items || [])),
        sheets: JSON.parse(JSON.stringify(sheets || [])),
        skipped: Number(skipped) || 0,
        edgeThicknessMm: Number(window.__edgeThicknessMm || 0),
        trimPerEdge: Object.assign({ l: 0, r: 0, t: 0, b: 0 }, window.__trimPerEdge || {})
      };
    },
    applyStateSnapshot: function (snap) {
      if (!snap || typeof snap !== 'object') return;
      if (el('kerf')) el('kerf').value = snap.kerf != null ? snap.kerf : 3;
      if (el('sheetTrim')) el('sheetTrim').value = snap.sheetTrim != null ? snap.sheetTrim : 0;
      const trimVal = parseDim(snap.sheetTrim, 0);
      sheetTrimMm = trimVal;
      mergePanelSawWorkshopConfig({ sheetTrimMm: trimVal });

      sheetGrainEnabled = Boolean(snap.sheetGrainEnabled);
      sheetGrainDirection = snap.sheetGrainDirection === 'vertical' ? 'vertical' : 'horizontal';
      if (typeof syncSheetGrainUI === 'function') syncSheetGrainUI();

      optimizationMode = 'auto';
      const mSel = el('optimizationModeSelect');
      if (mSel) mSel.value = optimizationMode;
      if (snap.optimizationTarget) {
        optimizationTarget = normalizeOptimizationTarget(snap.optimizationTarget);
        const tSel = el('optimizationTargetSelect');
        if (tSel) tSel.value = optimizationTarget;
      }
      setCutAlgorithmMode('cutlist-multi');
      setFirstCutDirection('auto');
      window.__edgeThicknessMm = Math.max(0, Number(snap.edgeThicknessMm || 0));
      window.__trimPerEdge = Object.assign({ l: 0, r: 0, t: 0, b: 0 }, snap.trimPerEdge || {});

      availableSheets = Array.isArray(snap.availableSheets) ? JSON.parse(JSON.stringify(snap.availableSheets)) : [];
      itemGroups = Array.isArray(snap.itemGroups)
        ? snap.itemGroups.map(function (g) {
            return buildItemGroupRecord({
              w: parseDim(g.w, 0),
              h: parseDim(g.h, 0),
              qty: Math.max(1, Math.round(parseDim(g.qty, 1))),
              edges: toShortEdges_(g.edges),
              grain: normalizeItemGrainDirection(g.grain || 'any'),
              name: String(g.name || '').trim()
            });
          }).filter(Boolean)
        : [];
      sheets = Array.isArray(snap.sheets) ? JSON.parse(JSON.stringify(snap.sheets)) : [];
      skipped = Number(snap.skipped) || 0;
      selectedSheet = 0;

      syncSheetManagementUi();
      commitItemStateChange('snapshot-loaded');
      renderCalculationSheetsPreview();
      if (sheets.length === 0 && typeof renderEmptySvg === 'function') renderEmptySvg();
      updateSummary();
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'snapshot' } })); } catch (_) {}
    },
    setOptimizationTarget: function (target) {
      optimizationTarget = normalizeOptimizationTarget(target);
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'target' } })); } catch (_) {}
      return optimizationTarget;
    },
    setCutAlgorithmMode: function (mode) {
      const next = setCutAlgorithmMode(mode);
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'cut-algorithm' } })); } catch (_) {}
      return next;
    },
    setFirstCutDirection: function (dir) {
      const next = setFirstCutDirection(dir);
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'first-cut-direction' } })); } catch (_) {}
      return next;
    },
    addImportedItems: function (rows, replaceExisting) {
      if (!Array.isArray(rows) || rows.length === 0) return 0;
      if (replaceExisting) {
        itemGroups = [];
        items = [];
      }
      let added = 0;
      rows.forEach(function (r) {
        const w = parseDim(r.w, 0);
        const h = parseDim(r.h, 0);
        const qty = Math.max(1, Math.round(parseDim(r.qty, 1)));
        if (w <= 0 || h <= 0) return;
        const edges = toShortEdges_(r.edges);
        const grain = normalizeItemGrainDirection(r.grain || 'any');
        const name = String(r.name || '').trim().slice(0, 80);
        const rec = buildItemGroupRecord({ w: w, h: h, qty: qty, edges: edges, grain: grain, name: name });
        if (rec) {
          itemGroups.push(rec);
          added += qty;
        }
      });
      commitItemStateChange('csv-imported');
      try { window.dispatchEvent(new CustomEvent('cutlist:updated', { detail: { source: 'import' } })); } catch (_) {}
      return added;
    },
    setAvailableSheetsList: function (sheetRows) {
      if (!Array.isArray(sheetRows) || sheetRows.length === 0) return;
      availableSheets = [];
      sheetRows.forEach(function (s) {
        const w = parseDim(s.w, 0);
        const h = parseDim(s.h, 0);
        const qty = Math.max(1, Math.round(parseDim(s.qty, 1)));
        if (w >= 50 && h >= 50) {
          appendLooseSheetCopies({ w: w, h: h, name: String(s.name || 'Płyta').trim(), type: 'import' }, qty);
        }
      });
      syncSheetManagementUi();
    },
    ensurePdfUnicodeFont: ensurePdfUnicodeFont,
    getJsPdfConstructor: getJsPdfConstructor,
    getSummaryStats: function () {
      const sheetAreaM2 = (sheets || []).reduce(function (sum, s) {
        return sum + ((Number(s.sheetW) || 0) * (Number(s.sheetH) || 0)) / 1000000;
      }, 0);
      const usedAreaM2 = (sheets || []).reduce(function (sum, s) {
        const rects = Array.isArray(s.rects) ? s.rects : [];
        return sum + rects.reduce(function (rs, r) { return rs + ((Number(r.w) || 0) * (Number(r.h) || 0)) / 1000000; }, 0);
      }, 0);
      const totalCutLenM = (sheets || []).reduce(function (sum, s) {
        const steps = typeof getSheetCutPlanSteps === 'function' ? getSheetCutPlanSteps(s) : [];
        return sum + steps.reduce(function (cs, st) { return cs + (Number(st.len || st.length) || 0) / 1000; }, 0);
      }, 0);
      const totalEdgeMm = typeof getTotalEdgeMm === 'function' ? getTotalEdgeMm() : 0;
      const totalCuts = typeof countCuts === 'function' ? countCuts() : 0;
      return {
        sheetsCount: (sheets || []).length,
        sheetAreaM2: sheetAreaM2,
        usedAreaM2: usedAreaM2,
        wasteAreaM2: Math.max(0, sheetAreaM2 - usedAreaM2),
        utilizationPct: sheetAreaM2 > 0 ? Math.round((usedAreaM2 / sheetAreaM2) * 1000) / 10 : 0,
        cutsCount: totalCuts,
        cutLengthM: totalCutLenM,
        edgeMm: totalEdgeMm,
        edgeM: totalEdgeMm / 1000,
        totalQty: typeof getTotalItemQty === 'function' ? getTotalItemQty() : 0,
        skipped: Number(skipped) || 0
      };
    },
    getCutDims: function (groupOrRect) {
      const t = Math.max(0, Number(window.__edgeThicknessMm || 0));
      const e = toShortEdges_(groupOrRect && groupOrRect.edges);
      const alreadyComp = !!(groupOrRect && groupOrRect.edgeCompApplied);
      const finW = (alreadyComp && typeof groupOrRect.finW === 'number' && groupOrRect.finW > 0)
        ? parseDim(groupOrRect.finW, 0)
        : parseDim(groupOrRect && groupOrRect.w, 0);
      const finH = (alreadyComp && typeof groupOrRect.finH === 'number' && groupOrRect.finH > 0)
        ? parseDim(groupOrRect.finH, 0)
        : parseDim(groupOrRect && groupOrRect.h, 0);
      const cutW = alreadyComp
        ? Math.max(1, Math.round(parseDim(groupOrRect && groupOrRect.w, finW) * 10) / 10)
        : Math.max(1, Math.round((finW - (e.l ? t : 0) - (e.r ? t : 0)) * 10) / 10);
      const cutH = alreadyComp
        ? Math.max(1, Math.round(parseDim(groupOrRect && groupOrRect.h, finH) * 10) / 10)
        : Math.max(1, Math.round((finH - (e.t ? t : 0) - (e.b ? t : 0)) * 10) / 10);
      return { finW: finW, finH: finH, cutW: cutW, cutH: cutH, edges: e, edgeThicknessMm: t };
    },
    getSheets: function () { return sheets || []; },
    getItemGroups: function () { return itemGroups || []; },
    getAvailableSheets: function () { return availableSheets || []; },
    formatCutlistEdges: function (e) { return typeof formatCutlistEdges === 'function' ? formatCutlistEdges(toShortEdges_(e)) : ''; },
    formatCutlistGrainLabel: function (g) { return typeof formatCutlistGrainLabel === 'function' ? formatCutlistGrainLabel(g) : ''; },
    clearAll: clearAll,
    calculate: calculate
  };
})();
