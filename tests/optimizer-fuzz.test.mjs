import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ENGINE_PATH = path.resolve(import.meta.dirname, '../public/js/optimizer-engine.js');
const ENGINE_SOURCE = fs.readFileSync(ENGINE_PATH, 'utf8');

function createSeededPrng(seed) {
  let s = (Number(seed) || 1) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createFullEngineContext() {
  const noop = () => {};
  const makeStubEl = () => ({
    value: '',
    checked: false,
    textContent: '',
    innerHTML: '',
    className: '',
    style: {},
    dataset: {},
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    addEventListener: noop,
    removeEventListener: noop,
    appendChild: noop,
    removeChild: noop,
    querySelector: () => null,
    querySelectorAll: () => [],
    closest: () => null,
    setAttribute: noop,
    getAttribute: () => null,
    focus: noop,
    select: noop,
    setSelectionRange: noop,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 1000, height: 600, top: 0, left: 0, right: 1000, bottom: 600 }),
    clientWidth: 1000,
    clientHeight: 600,
  });

  const doc = {
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: makeStubEl,
    createElementNS: makeStubEl,
    addEventListener: noop,
    removeEventListener: noop,
    body: makeStubEl(),
    documentElement: makeStubEl(),
    activeElement: null,
  };

  const sandbox = {
    console: { log: noop, warn: noop, error: noop, info: noop },
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    Set,
    Map,
    WeakMap,
    WeakSet,
    JSON,
    Date,
    RegExp,
    Error,
    TypeError,
    RangeError,
    Float64Array,
    Int32Array,
    Uint8Array,
    Promise,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    performance: { now: () => Date.now() },
    setTimeout: () => 0,
    clearTimeout: noop,
    setInterval: () => 0,
    clearInterval: noop,
    requestAnimationFrame: noop,
    cancelAnimationFrame: noop,
    structuredClone,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node-test' },
    location: { href: 'http://localhost/', protocol: 'http:', origin: 'http://localhost' },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Event: class Event { constructor(type) { this.type = type; } },
    Blob: class Blob {},
    URL: { createObjectURL: () => '', revokeObjectURL: noop },
    document: doc,
    window: null,
    globalThis: null,
    self: null,
    fetch: () => Promise.resolve({ ok: false, text: () => Promise.resolve('') }),
    addEventListener: noop,
    removeEventListener: noop,
    dispatchEvent: noop,
    devicePixelRatio: 1,
    innerWidth: 1280,
    innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;

  const ctx = vm.createContext(sandbox);
  vm.runInContext(ENGINE_SOURCE, ctx, { filename: 'optimizer-engine.js' });
  return ctx;
}

test('diagnostyka błędów silnika: recordSolverDiagnostic przechwytuje wyjątki bez przerywania pracy i ogranicza bufor do 50 wpisów', () => {
  const ctx = createFullEngineContext();
  vm.runInContext('clearSolverDiagnostics();', ctx);
  for (let i = 0; i < 65; i++) {
    vm.runInContext(`recordSolverDiagnostic('scope_${i}', new Error('err_${i}'));`, ctx);
  }
  const logs = Array.from(vm.runInContext('getSolverDiagnostics()', ctx));
  assert.equal(logs.length, 50);
  assert.equal(logs[0].scope, 'scope_15');
  assert.equal(logs[49].scope, 'scope_64');
  assert.equal(logs[49].message, 'err_64');
  // Odporny na null / obiekt bez message
  vm.runInContext('recordSolverDiagnostic(null, null);', ctx);
  assert.equal(vm.runInContext('getSolverDiagnostics().length', ctx), 50);
});

test('bezpieczeństwo odbicia arkusza: normalizeSheetOrientationForBaseEdge zachowuje marginesy dla równego i asymetrycznego obrzynu', () => {
  const ctx = createFullEngineContext();

  // 1. Asymetryczny obrzyn L=15, P=5, G=10, D=20 z pierwszym cięciem cutSide='far' (flipY)
  const asymSheetY = {
    sheetW: 1000,
    sheetH: 600,
    kerfMm: 3,
    trimMm: 0,
    trimPerEdge: { l: 15, r: 5, t: 10, b: 20 },
    rects: [
      { id: 'a1', x: 15, y: 10, w: 980, h: 400, edges: { l: false, r: false, t: true, b: false } },
    ],
    wastes: [{ x: 15, y: 413, w: 980, h: 167, type: 'usable' }],
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        { stage: 0, direction: 'vertical', isTrim: true, position: 15, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'vertical', isTrim: true, position: 995, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 10, startMm: 15, endMm: 995 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 580, startMm: 15, endMm: 995 },
        { stage: 1, direction: 'horizontal', cutSide: 'far', isWasteCut: true, position: 410, startMm: 15, endMm: 995, panelW: 980, panelH: 570, cutSizeMm: 167, remnantSizeMm: 400 },
      ],
    },
  };
  ctx.__testSheetY = asymSheetY;
  const flippedY = vm.runInContext('normalizeSheetOrientationForBaseEdge(__testSheetY, 3)', ctx);
  assert.equal(flippedY, true);
  // Formatka musi pozostać wewnątrz [t=10, sh-b=580]: 10 + 580 - (10 + 400) = 180 -> [180, 580]
  assert.equal(asymSheetY.rects[0].y, 180);
  assert.equal(asymSheetY.rects[0].y + asymSheetY.rects[0].h, 580);
  assert.equal(asymSheetY.rects[0].edges.t, false);
  assert.equal(asymSheetY.rects[0].edges.b, true);
  // Krok cięcia po odbiciu pozostaje w [10, 580]
  const s1Y = asymSheetY.cutPlan.steps.find((s) => !s.isTrim);
  assert.ok(s1Y.position >= 10 && s1Y.position <= 580);
  const errsY = Array.from(vm.runInContext('validateSheetPhysicalFeasibility(__testSheetY, 3, { requireGuillotinePlan: true })', ctx));
  assert.deepEqual(errsY, []);

  // 2. Asymetryczny obrzyn L=15, P=5, G=10, D=20 z pierwszym cięciem pionowym cutSide='far' (flipX)
  const asymSheetX = {
    sheetW: 1000,
    sheetH: 600,
    kerfMm: 3,
    trimMm: 0,
    trimPerEdge: { l: 15, r: 5, t: 10, b: 20 },
    rects: [
      { id: 'x1', x: 15, y: 10, w: 600, h: 570, edges: { l: true, r: false, t: false, b: false } },
    ],
    wastes: [{ x: 618, y: 10, w: 377, h: 570, type: 'usable' }],
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        { stage: 0, direction: 'vertical', isTrim: true, position: 15, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'vertical', isTrim: true, position: 995, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 10, startMm: 15, endMm: 995 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 580, startMm: 15, endMm: 995 },
        { stage: 1, direction: 'vertical', cutSide: 'far', isWasteCut: true, position: 615, startMm: 10, endMm: 580, panelW: 980, panelH: 570, cutSizeMm: 377, remnantSizeMm: 600 },
      ],
    },
  };
  ctx.__testSheetX = asymSheetX;
  const flippedX = vm.runInContext('normalizeSheetOrientationForBaseEdge(__testSheetX, 3)', ctx);
  assert.equal(flippedX, true);
  // 15 + 995 - (15 + 600) = 395 -> [395, 995]
  assert.equal(asymSheetX.rects[0].x, 395);
  assert.equal(asymSheetX.rects[0].x + asymSheetX.rects[0].w, 995);
  assert.equal(asymSheetX.rects[0].edges.l, false);
  assert.equal(asymSheetX.rects[0].edges.r, true);
  const errsX = Array.from(vm.runInContext('validateSheetPhysicalFeasibility(__testSheetX, 3, { requireGuillotinePlan: true })', ctx));
  assert.deepEqual(errsX, []);

  // 3. Równy obrzyn 10/10/10/10 nadal działa identycznie jak wcześniej
  const symSheet = {
    sheetW: 1000,
    sheetH: 600,
    kerfMm: 3,
    trimMm: 10,
    rects: [{ id: 's1', x: 10, y: 10, w: 980, h: 400 }],
    wastes: [{ x: 10, y: 413, w: 980, h: 177, type: 'usable' }],
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        { stage: 0, direction: 'vertical', isTrim: true, position: 10, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'vertical', isTrim: true, position: 990, startMm: 0, endMm: 600 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 10, startMm: 10, endMm: 990 },
        { stage: 0, direction: 'horizontal', isTrim: true, position: 590, startMm: 10, endMm: 990 },
        { stage: 1, direction: 'horizontal', cutSide: 'far', isWasteCut: true, position: 410, startMm: 10, endMm: 990, panelW: 980, panelH: 580, cutSizeMm: 177, remnantSizeMm: 400 },
      ],
    },
  };
  ctx.__testSheetS = symSheet;
  vm.runInContext('normalizeSheetOrientationForBaseEdge(__testSheetS, 3)', ctx);
  assert.equal(symSheet.rects[0].y, 190);
  assert.deepEqual(Array.from(vm.runInContext('validateSheetPhysicalFeasibility(__testSheetS, 3, { requireGuillotinePlan: true })', ctx)), []);
});

test('fuzzing (100 losowych zleceń): brak kolizji, brak naruszeń rzazu/obrzynu/usłojenia i zachowanie wszystkich ID', () => {
  const ctx = createFullEngineContext();
  const rng = createSeededPrng(20270101);
  const kerfChoices = [0, 2, 3, 4, 5];
  const trimChoices = [0, 5, 10, 15];
  const firstStages = ['horizontal', 'vertical'];
  const sheetSizes = [
    [1400, 1035],
    [2070, 1400],
    [2440, 1220],
    [2800, 2070],
  ];

  for (let tc = 0; tc < 100; tc++) {
    const [sw, sh] = sheetSizes[Math.floor(rng() * sheetSizes.length)];
    const kerf = kerfChoices[Math.floor(rng() * kerfChoices.length)];
    const trim = trimChoices[Math.floor(rng() * trimChoices.length)];
    const grainOn = rng() < 0.45;
    const grainDir = rng() < 0.5 ? 'horizontal' : 'vertical';
    const firstStage = firstStages[Math.floor(rng() * firstStages.length)];
    const count = 4 + Math.floor(rng() * 18);

    const fuzzItems = [];
    for (let i = 0; i < count; i++) {
      // Mieszaj powtarzalne serie i unikalne rozmiary
      const repeat = i > 0 && rng() < 0.35 ? fuzzItems[Math.floor(rng() * fuzzItems.length)] : null;
      const w = repeat ? repeat.w : (120 + Math.floor(rng() * Math.min(820, sw - 2 * trim - 140)));
      const h = repeat ? repeat.h : (100 + Math.floor(rng() * Math.min(540, sh - 2 * trim - 120)));
      const grain = repeat ? repeat.grain : (grainOn ? (rng() < 0.25 ? 'any' : (rng() < 0.5 ? 'horizontal' : 'vertical')) : 'any');
      fuzzItems.push({
        id: `fz_${tc}_${i}`,
        name: `P${i}`,
        w,
        h,
        origW: w,
        origH: h,
        grain,
        edges: { l: rng() < 0.5, r: rng() < 0.5, t: rng() < 0.5, b: rng() < 0.5 },
      });
    }

    ctx.__fuzzCfg = { sw, sh, kerf, trim, grainOn, grainDir, firstStage, items: fuzzItems };
    const outcome = vm.runInContext(`
      (function () {
        sheetTrimMm = __fuzzCfg.trim;
        sheetTrimPerEdge = { l: __fuzzCfg.trim, r: __fuzzCfg.trim, t: __fuzzCfg.trim, b: __fuzzCfg.trim };
        sheetGrainEnabled = __fuzzCfg.grainOn;
        sheetGrainDirection = __fuzzCfg.grainDir;
        const res = strict2StageStripPack(__fuzzCfg.items, __fuzzCfg.sw, __fuzzCfg.sh, __fuzzCfg.kerf, __fuzzCfg.firstStage, 20, { target: __fuzzCfg.firstStage === 'horizontal' ? 'waste' : 'production' });
        const errors = [];
        for (let si = 0; si < (res.sheets || []).length; si++) {
          const shObj = res.sheets[si];
          normalizeSheetOrientationForBaseEdge(shObj, __fuzzCfg.kerf);
          const errs = validateSheetPhysicalFeasibility(shObj, __fuzzCfg.kerf, { requireGuillotinePlan: true });
          if (errs.length > 0) errors.push({ sheetIndex: si, errs });
        }
        return { sheets: res.sheets || [], skipped: res.skipped || 0, errors };
      })()
    `, ctx);

    assert.equal(outcome.errors.length, 0, `Fuzz #${tc} (${sw}x${sh}, kerf=${kerf}, trim=${trim}, grain=${grainOn}/${grainDir}, ${firstStage}): ${JSON.stringify(outcome.errors)}`);

    const seenIds = new Set();
    const byId = new Map(fuzzItems.map((it) => [it.id, it]));
    for (const shObj of outcome.sheets) {
      for (const r of shObj.rects) {
        assert.ok(byId.has(r.id), `Fuzz #${tc}: nieznane ID ${r.id}`);
        assert.equal(seenIds.has(r.id), false, `Fuzz #${tc}: zduplikowane ID ${r.id}`);
        seenIds.add(r.id);

        if (grainOn) {
          const orig = byId.get(r.id);
          if (orig.grain !== 'any') {
            const mustRotate = orig.grain !== grainDir;
            const expW = mustRotate ? orig.h : orig.w;
            const expH = mustRotate ? orig.w : orig.h;
            assert.equal(r.w, expW, `Fuzz #${tc}: naruszenie usłojenia (w) dla ${r.id}`);
            assert.equal(r.h, expH, `Fuzz #${tc}: naruszenie usłojenia (h) dla ${r.id}`);
          }
        }
      }
    }
    assert.equal(seenIds.size + outcome.skipped, fuzzItems.length, `Fuzz #${tc}: niezgodność liczby formatek (${seenIds.size} + ${outcome.skipped} !== ${fuzzItems.length})`);
  }
});

test('test obciążeniowy (300 formatek / 20 płyt): szybkie zakończenie bez awarii, z metadanymi optimalityStatus i pełną walidacją fizyczną', () => {
  const ctx = createFullEngineContext();
  const rng = createSeededPrng(998877);
  const stressItems = [];
  for (let i = 0; i < 300; i++) {
    const w = 180 + Math.floor(rng() * 620);
    const h = 140 + Math.floor(rng() * 460);
    stressItems.push({
      id: `st_${i}`,
      name: `Element ${i}`,
      w,
      h,
      origW: w,
      origH: h,
      grain: 'any',
      edges: { l: i % 2 === 0, r: i % 3 === 0, t: false, b: i % 5 === 0 },
    });
  }
  const stressSheets = Array.from({ length: 20 }, (_, idx) => ({
    id: `sh_${idx}`,
    name: `Płyta ${idx + 1}`,
    w: 2800,
    h: 2070,
    type: 'full',
  }));

  ctx.__stress = { items: stressItems, sheets: stressSheets };
  const started = Date.now();
  const res = vm.runInContext(`
    (function () {
      sheetTrimMm = 10;
      sheetTrimPerEdge = { l: 10, r: 10, t: 10, b: 10 };
      sheetGrainEnabled = false;
      panelSawStrict2Stage = false;
      const out = optimizeForMultipleSheets(__stress.items, __stress.sheets, 3, {
        silent: true,
        optimizationMode: 'fast',
        target: 'waste',
      });
      const sheetErrors = [];
      for (let i = 0; i < (out.sheets || []).length; i++) {
        const errs = validateSheetPhysicalFeasibility(out.sheets[i], 3, { requireGuillotinePlan: true });
        if (errs.length > 0) sheetErrors.push({ sheetIndex: i, errs });
      }
      return {
        sheetsCount: (out.sheets || []).length,
        placedCount: (out.sheets || []).reduce((sum, s) => sum + ((s.rects || []).length), 0),
        skipped: out.skipped || 0,
        optimalityStatus: out.optimalityStatus,
        sheetErrors,
      };
    })()
  `, ctx);
  const elapsedMs = Date.now() - started;

  assert.ok(elapsedMs < 25000, `Test obciążeniowy trwał za długo: ${elapsedMs} ms`);
  assert.ok(res.sheetsCount >= 1 && res.sheetsCount <= 20);
  assert.equal(res.placedCount + res.skipped, 300);
  assert.ok(['proven-optimal', 'heuristic', 'heuristic-budget-limited', 'heuristic-incomplete'].includes(res.optimalityStatus));
  assert.deepEqual(Array.from(res.sheetErrors), []);
});
