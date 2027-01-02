import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

const ENGINE_PATH = path.resolve(import.meta.dirname, '../public/js/optimizer-engine.js');
const ENGINE_SOURCE = fs.readFileSync(ENGINE_PATH, 'utf8');

function extractFunction(source, fnName) {
  const marker = `function ${fnName}(`;
  const start = source.indexOf(marker);
  if (start === -1) throw new Error(`Nie znaleziono funkcji ${fnName} w optimizer-engine.js`);
  let parenDepth = 0;
  let sigEnd = -1;
  for (let i = start + marker.length - 1; i < source.length; i++) {
    const ch = source[i];
    if (ch === '(') parenDepth += 1;
    else if (ch === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) { sigEnd = i; break; }
    }
  }
  if (sigEnd === -1) throw new Error(`Nie znaleziono końca sygnatury funkcji ${fnName}`);
  const braceStart = source.indexOf('{', sigEnd);
  let depth = 0;
  for (let i = braceStart; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`Nie znaleziono domknięcia funkcji ${fnName}`);
}

function loadEngineSandbox(overrides = {}) {
  const sandbox = {
    Math,
    Number,
    Array,
    Object,
    Set,
    Map,
    JSON,
    DIM_ROUND_FACTOR: 100,
    DIM_EPS: 0.001,
    sheetTrimMm: 0,
    el: () => null,
    roundDim: (v) => Math.round((Number(v) || 0) * 100) / 100,
    buildSheetTrimSteps: () => [],
    createSheet: (sw, sh) => ({ sheetW: sw, sheetH: sh, rects: [], levels: [], wastes: [] }),
    computeCarpenterPreferenceSnapshot: (r) => ({ ...r }),
    getCutStepDisplayIndex: (c, idx) => (c && Number.isFinite(c.displayIndex) ? c.displayIndex : idx),
    getSheetCutPlanDisplaySteps: (sheet) => sheet._steps || [],
    getCutStepSegments: (step, sheet) => [
      {
        startMm: 0,
        endMm: step.direction === 'horizontal' ? sheet.sheetW : sheet.sheetH,
      },
    ],
    cutStepRangesOverlap: (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0) > 0.5,
    ...overrides,
  };
  vm.createContext(sandbox);
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'escapeHtml'),
      extractFunction(ENGINE_SOURCE, 'getCutStepHighlightRects'),
      extractFunction(ENGINE_SOURCE, 'chooseBetterResult'),
      extractFunction(ENGINE_SOURCE, 'guillotinePack'),
      extractFunction(ENGINE_SOURCE, 'tryBuildSlicingCutPlanFromRects'),
      extractFunction(ENGINE_SOURCE, 'compareCarpenterPreference'),
      extractFunction(ENGINE_SOURCE, 'computeCuttingLowerBounds'),
      extractFunction(ENGINE_SOURCE, 'solveExact1DStripKnapsack'),
      extractFunction(ENGINE_SOURCE, 'normalizeSheetOrientationForBaseEdge'),
    ].join('\n\n'),
    sandbox,
  );
  return sandbox;
}

test('escapeHtml neutralizuje znaki specjalne HTML i atrybutów', () => {
  const { escapeHtml } = loadEngineSandbox();
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('xss')">&`),
    '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;',
  );
  assert.equal(escapeHtml(null), '');
});

test('getCutStepHighlightRects podświetla cały pas S1 bez przycinania przez późniejsze cięcia S3', () => {
  const { getCutStepHighlightRects } = loadEngineSandbox({
    getCutStepSegments: (step, sheet) => {
      if (step.stage === 1) return [{ startMm: 0, endMm: sheet.sheetW }];
      return [{ startMm: 2370, endMm: 2701 }];
    },
  });
  const sheet = {
    sheetW: 2800,
    sheetH: 2070,
    _steps: [
      { stage: 1, direction: 'horizontal', position: 760, cutSide: 'near' },
      { stage: 1, direction: 'horizontal', position: 1063, cutSide: 'near' },
      { stage: 3, direction: 'horizontal', position: 556, cutSide: 'far' },
    ],
  };

  const rects = getCutStepHighlightRects(sheet, 0);
  assert.equal(rects.length, 1);
  assert.deepEqual(
    JSON.parse(JSON.stringify(rects[0])),
    { x: 0, y: 0, w: 2800, h: 760 },
  );
});

test('tryBuildSlicingCutPlanFromRects zachowuje duży odpad 2800x724 w całości i porządek pasów od góry', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  const sheet = {
    sheetW: 2800,
    sheetH: 2070,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      // Pas 1 (0..760)
      { id: 'f1', x: 0, y: 0, w: 390, h: 760 },
      { id: 'f2', x: 393, y: 0, w: 390, h: 760 },
      { id: 'f3', x: 786, y: 0, w: 390, h: 760 },
      { id: 'd1', x: 1179, y: 0, w: 320, h: 730 },
      { id: 'd2', x: 1502, y: 0, w: 320, h: 730 },
      { id: 'd3', x: 1825, y: 0, w: 320, h: 730 },
      { id: 'd4', x: 2148, y: 0, w: 320, h: 730 },
      { id: 'fr1', x: 2471, y: 0, w: 230, h: 120 },
      { id: 'fr2', x: 2471, y: 123, w: 230, h: 120 },
      { id: 'b1', x: 2471, y: 246, w: 220, h: 280 },
      // Pas 2 (763..1063)
      { id: 'w1', x: 0, y: 763, w: 1340, h: 300 },
      { id: 'w2', x: 1343, y: 763, w: 1340, h: 300 },
      // Pas 3 (1066..1346)
      { id: 's1', x: 0, y: 1066, w: 220, h: 280 },
      { id: 's2', x: 223, y: 1066, w: 220, h: 280 },
      { id: 's3', x: 446, y: 1066, w: 220, h: 280 },
      { id: 's4', x: 669, y: 1066, w: 220, h: 280 },
      { id: 's5', x: 892, y: 1066, w: 220, h: 280 },
      { id: 's6', x: 1115, y: 1066, w: 220, h: 280 },
      { id: 's7', x: 1338, y: 1066, w: 220, h: 280 },
      { id: 's8', x: 1561, y: 1066, w: 220, h: 280 },
    ],
  };

  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  assert.ok(plan && Array.isArray(plan.steps) && plan.steps.length > 0, 'Plan cięcia powinien zostać wygenerowany');

  const stage1 = plan.steps.filter((s) => s.stage === 1 && s.direction === 'horizontal');
  assert.deepEqual(
    JSON.parse(JSON.stringify(stage1.map((s) => s.position))),
    [760, 1063, 1346],
    'Cięcia etapu 1 powinny iść kolejno od góry: 760 -> 1063 -> 1346',
  );

  // Żadne cięcie nie może przecinać dużego odpadu 2800x724 poniżej y=1346
  const cuttingBottomWaste = plan.steps.some(
    (s) => s.direction === 'vertical' && s.endMm > 1349,
  );
  assert.equal(cuttingBottomWaste, false, 'Duży odpad 2800x724 powinien pozostać w jednym kawałku');
});

test('tryBuildSlicingCutPlanFromRects nie rozcina szerszego odpadu 332x204 przed wąską ścinką 99x760', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  const sheet = {
    sheetW: 2800,
    sheetH: 760,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      { id: 'd4', x: 2148, y: 0, w: 320, h: 730 },
      { id: 'fr1', x: 2471, y: 0, w: 230, h: 120 },
      { id: 'fr2', x: 2471, y: 123, w: 230, h: 120 },
      { id: 'b1', x: 2471, y: 246, w: 220, h: 280 },
    ],
  };

  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  assert.ok(plan && Array.isArray(plan.steps));
  // Sprawdź, że nie ma pionowego cięcia przechodzącego przez środek prostokąta odpadu 332x204 (x: 2471..2800, y: 529..760)
  const splitsBottomRightRemnant = plan.steps.some(
    (s) =>
      s.direction === 'vertical' &&
      s.position > 2471 &&
      s.position < 2800 &&
      Math.max(s.startMm ?? 0, 529) < Math.min(s.endMm ?? sheet.sheetH, 760) - 1,
  );
  assert.equal(splitsBottomRightRemnant, false, 'Szerszy odpad u dołu po prawej nie powinien być rozcięty');
});

test('chooseBetterResult zawsze przedkłada kompletny rozkrój (skipped=0) nad mniej płyt z pominiętymi', () => {
  const { chooseBetterResult } = loadEngineSandbox();
  const complete = { sheets: [{}, {}, {}], skipped: 0, label: 'complete' };
  const incomplete = { sheets: [{}, {}], skipped: 1, label: 'incomplete' };
  assert.equal(chooseBetterResult(complete, incomplete).label, 'complete');
  assert.equal(chooseBetterResult(incomplete, complete).label, 'complete');
  const twoSheets = { sheets: [{}, {}], skipped: 0, label: 'two' };
  assert.equal(chooseBetterResult(complete, twoSheets).label, 'two');
});

test('compareCarpenterPreference ignoruje szum submilimetrowy poniżej tolerancji fizycznych', () => {
  const { compareCarpenterPreference } = loadEngineSandbox();
  const base = {
    panelSawPenalty: 1.0,
    nonStrictSheetCount: 0,
    strictSheetCount: 2,
    workshopNegative: 0,
    workshopPositive: 1,
    stripMixPenalty: 0.5,
    stripPurityScore: 0.8,
    orientationMixPenalty: 0.2,
    setups: 4,
    directionChanges: 2,
    cutSteps: 10,
    cutLengthMm: 5000,
    concentrationScore: 0.7,
    seriesScore: 0.6,
    remnantScore: 0.5,
    wasteArea: 200000,
    scrapArea: 50000,
  };
  const noisy = {
    ...base,
    cutLengthMm: 5000.4, // < 1 mm
    wasteArea: 200050,   // < 1 cm²
    panelSawPenalty: 1.005, // < 0.01
  };
  assert.equal(compareCarpenterPreference(base, noisy), 0);

  const materiallyBetter = { ...base, cutLengthMm: 4990 };
  assert.equal(compareCarpenterPreference(base, materiallyBetter), 1);
});

test('computeCuttingLowerBounds wylicza ścisłe L0 z dokładnym uwzględnieniem kerf i trimu', () => {
  const { computeCuttingLowerBounds } = loadEngineSandbox();
  // Dwie formatki 1000x2000 z rzazem 3 mm mieszczą się idealnie na płycie 2003x2000 (bez rzazu na prawej krawędzi)
  const exactFit = computeCuttingLowerBounds(
    [{ w: 1000, h: 2000 }, { w: 1000, h: 2000 }],
    [{ w: 2003, h: 2000 }],
    3,
    0,
  );
  assert.equal(exactFit.areaLowerBoundL0, 1);

  // Na płycie o 1 mm za wąskiej (2002x2000) L0 musi dać 2 płyty
  const tooTight = computeCuttingLowerBounds(
    [{ w: 1000, h: 2000 }, { w: 1000, h: 2000 }],
    [{ w: 2002, h: 2000 }],
    3,
    0,
  );
  assert.equal(tooTight.areaLowerBoundL0, 2);

  // Trim 10 mm po każdej stronie zmniejsza użyteczny arkusz 2023x2020 do 2003x2000
  const withTrim = computeCuttingLowerBounds(
    [{ w: 1000, h: 2000 }, { w: 1000, h: 2000 }],
    [{ w: 2023, h: 2020 }],
    3,
    10,
  );
  assert.equal(withTrim.areaLowerBoundL0, 1);
});

test('solveExact1DStripKnapsack znajduje optimum tam, gdzie zachłanny wybór zawodzi', () => {
  const { solveExact1DStripKnapsack } = loadEngineSandbox();
  // Pojemność 100 mm, kerf 0: zachłanny weźmie 60 (reszta 40), DP weźmie 50 + 50 = 100
  const zeroKerf = solveExact1DStripKnapsack(
    [
      { id: 'big', sizeMm: 60, count: 1, value: 60 },
      { id: 'half', sizeMm: 50, count: 2, value: 50 },
    ],
    100,
    0,
  );
  assert.equal(zeroKerf.exact, true);
  assert.equal(zeroKerf.usedMm, 100);
  assert.equal(zeroKerf.leftoverMm, 0);

  // Z rzazem 3 mm na płycie 2800 mm: 4 × 697 + 3 × 3 = 2797 mm <= 2800 mm
  const withKerf = solveExact1DStripKnapsack(
    [
      { id: 'p', sizeMm: 697, count: 10, value: 697 },
      { id: 'x', sizeMm: 1200, count: 2, value: 1200 },
    ],
    2800,
    3,
  );
  assert.equal(withKerf.exact, true);
  assert.ok(withKerf.usedMm <= 2800.001, 'Użyta długość nie może przekroczyć pojemności pasa');
  assert.equal(withKerf.usedMm, 2797);
});

test('wariant compact-fill jest osiągalny dla małych zleceń', () => {
  const match = ENGINE_SOURCE.match(/const baseStrictVariantLimit = itemCount > 48 \? (\d+) : \(itemCount > 24 \? (\d+) : (\d+)\);/);
  assert.ok(match, 'Brak baseStrictVariantLimit w optimizer-engine.js');
  assert.ok(Number(match[3]) >= 5, 'Dla małych zleceń limit musi pozwalać na 5. wariant compact-fill');
});

test('tryBuildSlicingCutPlanFromRects preferuje zwarty odpad 400x300 ponad długą listwę 2800x120', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  // Formatka zostawia u dołu wąski pas 2800x120 i po prawej zwarty prostokąt 400x300
  const sheet = {
    sheetW: 2800,
    sheetH: 423,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      { id: 'a', x: 0, y: 0, w: 1200, h: 300 },
      { id: 'b', x: 1203, y: 0, w: 1194, h: 300 },
    ],
  };
  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  assert.ok(plan && Array.isArray(plan.steps) && plan.steps.length >= 2);
  // Pierwsze cięcie musi być pionowe (x=2397) aby ocalić zwarty odpad 400x300 przed rozcięciem poziomym
  const firstStep = plan.steps.find((s) => s.stage === 1);
  assert.ok(firstStep, 'Brak kroku S1');
  assert.equal(firstStep.direction, 'vertical', 'Zwarty odpad 400x300 powinien być odcięty przed paskiem 2800x120');
});

test('regresja ze zrzutu ekranu: 3x Front 11 u dołu dostają poziome cięcie i zachowują 1621x1054 oraz 1176x291 bez zbędnego cięcia odpadów', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  const sheet = {
    sheetW: 2800,
    sheetH: 2070,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      // Pas 1: 9x Blat 58 (220x280)
      ...Array.from({ length: 9 }, (_, i) => ({ id: `bl${i}`, x: i * 223, y: 0, w: 220, h: 280 })),
      // Pas 2: 4x Drzwi 26 (320x730)
      ...Array.from({ length: 4 }, (_, i) => ({ id: `d${i}`, x: i * 323, y: 283, w: 320, h: 730 })),
      // Pas 2 prawa kolumna: 2x Wypełnienie 52 (1340x300) + 2x Front (230x120)
      { id: 'w1', x: 1292, y: 283, w: 1340, h: 300 },
      { id: 'w2', x: 1292, y: 586, w: 1340, h: 300 },
      { id: 'fr1', x: 1292, y: 889, w: 230, h: 120 },
      { id: 'fr2', x: 1525, y: 889, w: 230, h: 120 },
      // Pas 3: 3x Front 11 (390x760)
      { id: 'f1', x: 0, y: 1016, w: 390, h: 760 },
      { id: 'f2', x: 393, y: 1016, w: 390, h: 760 },
      { id: 'f3', x: 786, y: 1016, w: 390, h: 760 },
    ],
  };

  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  assert.ok(plan && Array.isArray(plan.steps) && plan.steps.length > 0);

  // 1. Musi istnieć poziome cięcie na dole 3x Front 11 (y = 1776)
  const hasBottomHorizontalCut = plan.steps.some(
    (s) => s.direction === 'horizontal' && Math.abs(s.position - 1776) < 0.5 && s.startMm <= 1 && s.endMm >= 1175,
  );
  assert.equal(hasBottomHorizontalCut, true, 'Brakuje poziomego cięcia oddzielającego dół 3x Front 11 (y=1776)');

  // 2. Pionowe cięcia między Front 11 (x=390 i x=783) NIE MOGĄ przecinać dolnego odpadu poniżej y=1776
  const slashesBottomWaste = plan.steps.some(
    (s) => s.direction === 'vertical' && (Math.abs(s.position - 390) < 0.5 || Math.abs(s.position - 783) < 0.5) && s.endMm > 1777,
  );
  assert.equal(slashesBottomWaste, false, 'Cięcia pionowe między Front 11 nie mogą przecinać dolnego odpadu poniżej y=1776');

  // 3. Żadne poziome cięcie na y=1776 nie może przecinać wielkiej prawej resztki 1621x1054 (x > 1179)
  const slashesRightRemnant = plan.steps.some(
    (s) => s.direction === 'horizontal' && Math.abs(s.position - 1776) < 0.5 && s.endMm > 1180,
  );
  assert.equal(slashesRightRemnant, false, 'Duża prawa resztka 1621x1054 powinna pozostać nienaruszona');

  // 4. wasteRects z planu cięcia musi zawierać obie faktyczne resztki z pasa 3
  assert.ok(Array.isArray(plan.wasteRects));
  assert.ok(
    plan.wasteRects.some((w) => w.w >= 1620 && w.h >= 1050),
    `Oczekiwano dużej resztki ~1621x1054 w wasteRects, otrzymano: ${JSON.stringify(plan.wasteRects)}`,
  );
  assert.ok(
    plan.wasteRects.some((w) => w.w >= 1170 && w.w <= 1180 && w.h >= 290 && w.h <= 295),
    `Oczekiwano dolnej resztki ~1176x291 w wasteRects, otrzymano: ${JSON.stringify(plan.wasteRects)}`,
  );
});

test('normalizeSheetOrientationForBaseEdge przenosi pierwsze cięcie Odpad 28 mm z dołu na górę płyty', () => {
  const { normalizeSheetOrientationForBaseEdge } = loadEngineSandbox();
  const sheet = {
    sheetW: 2440,
    sheetH: 1220,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      { id: 'r1', x: 0, y: 0, w: 970, h: 280, edges: { t: true, b: false, l: true, r: false } },
      { id: 'r2', x: 973, y: 0, w: 510, h: 280, edges: { t: false, b: true, l: false, r: false } },
    ],
    wastes: [{ x: 0, y: 1192, w: 2440, h: 28, type: 'scrap' }],
    strict2Stage: {
      firstStage: 'vertical',
      strips: [
        {
          start: 0,
          size: 970,
          rects: [{ id: 'r1', x: 0, y: 0, w: 970, h: 280 }],
          subStrips: [{ start: 0, size: 280, rects: [{ id: 'r1', x: 0, y: 0, w: 970, h: 280 }] }],
        },
      ],
    },
    cutPlan: {
      mode: 'strict-2stage',
      steps: [
        {
          stage: 1, direction: 'horizontal', cutSide: 'far', isWasteCut: true,
          position: 1189, lengthMm: 2440, startMm: 0, endMm: 2440,
          panelW: 2440, panelH: 1220, cutSizeMm: 28, remnantSizeMm: 1189,
        },
        {
          stage: 2, direction: 'vertical', cutSide: 'near', isWasteCut: false,
          position: 970, lengthMm: 1189, startMm: 0, endMm: 1189,
          panelW: 2440, panelH: 1189, cutSizeMm: 970, remnantSizeMm: 1467,
        },
      ],
    },
  };

  const flipped = normalizeSheetOrientationForBaseEdge(sheet, 3);
  assert.equal(flipped, true);
  // Odpad 28 mm wylądował na samej górze (y = 0)
  assert.equal(sheet.wastes[0].y, 0);
  assert.equal(sheet.wastes[0].h, 28);
  // Pierwsze cięcie poziome: position = 28 mm, cutSide = 'near' (od góry!)
  assert.equal(sheet.cutPlan.steps[0].position, 28);
  assert.equal(sheet.cutPlan.steps[0].cutSide, 'near');
  // Drugie cięcie pionowe biegnie dokładnie od y = 31 do y = 1220
  assert.equal(sheet.cutPlan.steps[1].startMm, 31);
  assert.equal(sheet.cutPlan.steps[1].endMm, 1220);
  // Formatki zostały odbite w pionie (y = 1220 - 280 = 940), okleina t<->b zamieniona
  assert.equal(sheet.rects[0].y, 940);
  assert.equal(sheet.rects[0].edges.t, false);
  assert.equal(sheet.rects[0].edges.b, true);
  assert.equal(sheet.rects[1].edges.t, true);
  assert.equal(sheet.rects[1].edges.b, false);
  // strict2Stage zaktualizowane spójnie
  assert.equal(sheet.strict2Stage.strips[0].subStrips[0].start, 940);
  assert.equal(sheet.strict2Stage.strips[0].rects[0].y, 940);

  // Ponowne wywołanie nie powinno już obracać arkusza
  assert.equal(normalizeSheetOrientationForBaseEdge(sheet, 3), false);
});

test('wszystkie profile szybkości dzielą identyczne wagi funkcji celu (DEFAULT_OPTIMIZATION_SCORE_WEIGHTS)', () => {
  assert.match(ENGINE_SOURCE, /const DEFAULT_OPTIMIZATION_SCORE_WEIGHTS = Object\.freeze\(/);
  const weightRefs = ENGINE_SOURCE.match(/scoreWeights:\s*DEFAULT_OPTIMIZATION_SCORE_WEIGHTS/g) || [];
  assert.equal(weightRefs.length, 3, 'fast, standard i deep powinny używać DEFAULT_OPTIMIZATION_SCORE_WEIGHTS');
  assert.match(
    ENGINE_SOURCE,
    /function getActiveOptimizationScoreWeights\(\)\s*\{\s*return DEFAULT_OPTIMIZATION_SCORE_WEIGHTS;\s*\}/,
  );
});

test('compareStrict2StageResults stosuje tolerancje fizyczne i stawia scrap/waste przed drobnymi metrykami w production', () => {
  const ctx = loadEngineSandbox({
    getOptimizationTarget: () => 'production',
    isCarpenterFirstOptimizationTarget: () => false,
    computeOptimizationCompositeScore: () => 0,
    getSolverFamilyPriority: () => 0,
    OPTIMIZATION_TARGETS: ['waste', 'sheets', 'production', 'remnants'],
    normalizeOptimizationTarget: (t) => (['waste', 'sheets', 'production', 'remnants'].includes(t) ? t : 'waste'),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'compareStrict2StageResults'),
      extractFunction(ENGINE_SOURCE, 'normalizeOptimizationTargets'),
    ].join('\n\n'),
    ctx,
  );

  // Szum < 1 mm i < 1 cm² nie może przeważyć wyniku nad wyraźnie mniejszym scrapArea
  const candA = {
    sheets: [{}], skipped: 0, utilization: '80.0',
    totalPanelSawPenalty: 1.0, strictSheetCount: 1, nonStrictSheetCount: 0,
    totalSetups: 4, totalDirectionChanges: 2, totalCutSteps: 10, totalCutLengthMm: 5000,
    totalScrapArea: 120000, totalWasteArea: 250000,
    fillSpreadPenalty: 0.1, totalWasteFragmentationPenalty: 0.1,
  };
  const candB = {
    ...candA,
    totalPanelSawPenalty: 1.005, // szum <= 0.01
    totalCutLengthMm: 5000.4,    // szum <= 1 mm
    totalScrapArea: 80000,       // realnie mniej ścinków o 400 cm²
    totalWasteArea: 210000,
    fillSpreadPenalty: 0.9,      // gorsza metryka pomocnicza — nie może zablokować mniejszego odpadu!
  };
  assert.equal(ctx.compareStrict2StageResults(candA, candB), candB);

  // normalizeOptimizationTargets nie jest już zablokowane na ['production']
  assert.deepEqual(
    JSON.parse(JSON.stringify(ctx.normalizeOptimizationTargets(['waste', 'sheets', 'production', 'remnants']))),
    ['waste', 'sheets', 'production', 'remnants'],
  );
  assert.match(ENGINE_SOURCE, /targetLockedToProduction:\s*false/);
});

test('cutlistGuillotinePack liczy metryki cięcia dla production i ma poprawiony komentarz dla waste', () => {
  assert.match(ENGINE_SOURCE, /let setups = packTarget === 'production' \? Infinity : 0;/);
  assert.match(ENGINE_SOURCE, /totalCutSteps:\s*sheets\.reduce\(\(sum, s\) => sum \+ \(s\.cutMetrics \? \(s\.cutMetrics\.steps \|\| 0\) : 0\), 0\)/);
  assert.match(ENGINE_SOURCE, /'waste':\s+min skipped -> min scrapArea -> max usedArea -> max largestRemnant/);
});

test('regresja ze zrzutu ekranu (2440x1220): pionowe cięcie 91 mm nie przecina dużych resztek 346x400 i 381x260', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  // Układ po lewej krawędzi (przed ewentualnym odbiciem):
  // Pas 1 (y=0..460): 11x Półka 19 (190x460) + 2x Bok 79 (110x440) -> 94 mm luzu po prawej
  // Pas 2 (y=463..903): 3x Bok 79 (110x440) + 5x Drzwi 47 (210x420) + Plecy 42 (690x400) -> 346 mm luzu po prawej
  // Pas 3 (y=906..1216): 3x Wypełnienie 49 (530x310) + Plecy 64 (460x260) -> 381 mm luzu po prawej
  const rects = [];
  let x = 0;
  for (let i = 0; i < 11; i++) { rects.push({ id: `p${i}`, x, y: 0, w: 190, h: 460 }); x += 193; }
  for (let i = 0; i < 2; i++) { rects.push({ id: `bt${i}`, x, y: 0, w: 110, h: 440 }); x += 113; }

  x = 0;
  for (let i = 0; i < 3; i++) { rects.push({ id: `bm${i}`, x, y: 463, w: 110, h: 440 }); x += 113; }
  for (let i = 0; i < 5; i++) { rects.push({ id: `dr${i}`, x, y: 463, w: 210, h: 420 }); x += 213; }
  rects.push({ id: 'pl42', x, y: 463, w: 690, h: 400 });

  x = 0;
  for (let i = 0; i < 3; i++) { rects.push({ id: `wy${i}`, x, y: 906, w: 530, h: 310 }); x += 533; }
  rects.push({ id: 'pl64', x, y: 906, w: 460, h: 260 });

  const sheet = { sheetW: 2440, sheetH: 1220, kerfMm: 3, trimMm: 0, rects };
  const plan = tryBuildSlicingCutPlanFromRects(sheet);
  assert.ok(plan && Array.isArray(plan.steps) && plan.steps.length > 0);

  // Żadne pionowe cięcie S1 nie może lecieć przez całą wysokość płyty przy x≈2346 (ani po odbiciu przy x≈91)
  const fullHeightSidePeel = plan.steps.some(
    (s) => s.stage === 1 && s.direction === 'vertical' && (s.endMm - s.startMm) >= 1219,
  );
  assert.equal(fullHeightSidePeel, false, 'Pionowe cięcie S1 nie może przecinać dużych resztek 346x400 i 381x260');

  // Duże resztki ~346x400 i ~381x260 muszą pozostać w całości w plan.wasteRects
  assert.ok(
    plan.wasteRects.some((w) => w.w >= 340 && w.w <= 350 && w.h >= 398),
    `Brak całej resztki ~346x400 w wasteRects: ${JSON.stringify(plan.wasteRects)}`,
  );
  assert.ok(
    plan.wasteRects.some((w) => w.w >= 375 && w.w <= 385 && w.h >= 258),
    `Brak całej resztki ~381x260 w wasteRects: ${JSON.stringify(plan.wasteRects)}`,
  );

  // Cache hit w rebuildCutPlanFromLayout musi zawsze synchronizować sheet.wastes
  assert.match(ENGINE_SOURCE, /syncSheetWastesFromPlan\(cached\);/);
});

test('buildCutPlanCacheKey rozróżnia różne grubości rzazu (kerfMm)', () => {
  const ctx = loadEngineSandbox();
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'buildCutPlanCacheKey'), ctx);
  const baseSheet = {
    sheetW: 2800,
    sheetH: 2070,
    trimMm: 10,
    rects: [{ x: 10, y: 10, w: 500, h: 400, rotated: false }],
  };
  const keyK3 = ctx.buildCutPlanCacheKey({ ...baseSheet, kerfMm: 3 });
  const keyK4 = ctx.buildCutPlanCacheKey({ ...baseSheet, kerfMm: 4 });
  assert.notEqual(keyK3, keyK4, 'Zmiana kerfMm musi unieważnić cache planu cięć');
});

test('buildCutPlanMetrics liczy setups po unikalnych wymiarach przykładnicy (cutSizeMm)', () => {
  const ctx = loadEngineSandbox();
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'buildCutPlanMetrics'), ctx);
  const plan = {
    steps: [
      { stage: 0, isTrim: true, direction: 'horizontal', position: 10, cutSizeMm: 10, lengthMm: 2800 },
      { stage: 1, direction: 'horizontal', position: 410, cutSizeMm: 400, lengthMm: 2800 },
      { stage: 1, direction: 'horizontal', position: 813, cutSizeMm: 400, lengthMm: 2800 },
      { stage: 1, direction: 'horizontal', position: 1216, cutSizeMm: 400, lengthMm: 2800 },
      { stage: 1, direction: 'horizontal', position: 1619, cutSizeMm: 400, lengthMm: 2800 },
      { stage: 2, direction: 'vertical', position: 500, cutSizeMm: 500, lengthMm: 400 },
    ],
  };
  const metrics = ctx.buildCutPlanMetrics(plan);
  assert.equal(metrics.setups, 2, 'Cztery identyczne pasy 400 mm + jedno cięcie 500 mm powinny dać 2 ustawienia przykładnicy');
  assert.equal(metrics.uniqueCutSizes, 2);
  assert.equal(metrics.uniqueY, 5);
});

test('tryBuildSlicingCutPlanFromRects odrzuca układ bez wymaganego luzu kerf między formatkami', () => {
  const { tryBuildSlicingCutPlanFromRects } = loadEngineSandbox();
  const uncuttable = {
    sheetW: 1000,
    sheetH: 1000,
    kerfMm: 3,
    trimMm: 0,
    rects: [
      { id: 'a', x: 0, y: 0, w: 400, h: 400 },
      { id: 'b', x: 401, y: 0, w: 400, h: 400 }, // tylko 1 mm luzu przy kerf=3 mm
    ],
  };
  assert.equal(tryBuildSlicingCutPlanFromRects(uncuttable), null);
});

test('validateSheetPhysicalFeasibility wykrywa naruszenie trim, kolizję, brak kerf oraz layout-edges', () => {
  const ctx = loadEngineSandbox({
    GEOM_TOL: 0.1,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    rectsOverlap: (a, b) => (
      a.x < b.x + b.w - 0.1 && a.x + a.w > b.x + 0.1 &&
      a.y < b.y + b.h - 0.1 && a.y + a.h > b.y + 0.1
    ),
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'validateSheetPhysicalFeasibility'), ctx);

  const badTrim = {
    sheetW: 1000, sheetH: 1000, trimMm: 10, kerfMm: 3,
    rects: [{ id: 'a', x: 5, y: 10, w: 300, h: 300 }],
    cutPlan: { mode: 'layout-edges', steps: [{ stage: 1 }] },
  };
  const trimErrs = ctx.validateSheetPhysicalFeasibility(badTrim, 3, { requireGuillotinePlan: true });
  assert.ok(trimErrs.some((e) => e.includes('trim=10mm')));
  assert.ok(trimErrs.some((e) => e.includes('layout-edges')));

  const badKerf = {
    sheetW: 1000, sheetH: 1000, trimMm: 0, kerfMm: 3,
    rects: [
      { id: 'a', x: 0, y: 0, w: 300, h: 300 },
      { id: 'b', x: 301, y: 0, w: 300, h: 300 },
    ],
    cutPlan: { mode: 'layout-slicing', steps: [{ stage: 1 }] },
  };
  const kerfErrs = ctx.validateSheetPhysicalFeasibility(badKerf, 3, { requireGuillotinePlan: true });
  assert.ok(kerfErrs.some((e) => e.includes('odstęp kerf')));
});

test('maxRectsPack respektuje trimMm, a mergeAdjacentFreeRects zachowuje pełną rozpiętość', () => {
  const ctx = loadEngineSandbox({
    sheetTrimMm: 10,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    getItemPlacementDims: (item) => ({ w: item.w, h: item.h, rotated: false }),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'subtractRectFromFree'),
      extractFunction(ENGINE_SOURCE, 'mergeAdjacentFreeRects'),
      extractFunction(ENGINE_SOURCE, 'maxRectsPack'),
    ].join('\n\n'),
    ctx,
  );

  const packed = ctx.maxRectsPack([{ id: 'r1', w: 500, h: 400 }], 1000, 1000, 3);
  assert.equal(packed.sheet.trimMm, 10);
  assert.equal(packed.sheet.rects[0].x, 10);
  assert.equal(packed.sheet.rects[0].y, 10);

  const merged = ctx.mergeAdjacentFreeRects(
    [
      { x: 0, y: 0, w: 200, h: 100 },
      { x: 0, y: 103, w: 200, h: 100 },
    ],
    3,
    [],
  );
  assert.equal(merged.length, 1);
  assert.equal(merged[0].y, 0);
  assert.equal(merged[0].h, 203);
});

test('normalizeSheetOrientationForBaseEdge odbija również sheet.freeRects oraz countCuts obsługuje kerf=0', () => {
  const { normalizeSheetOrientationForBaseEdge } = loadEngineSandbox();
  const sheet = {
    sheetW: 1000,
    sheetH: 500,
    kerfMm: 3,
    trimMm: 0,
    rects: [{ id: 'r1', x: 0, y: 0, w: 400, h: 200 }],
    wastes: [{ x: 0, y: 450, w: 1000, h: 50, type: 'scrap' }],
    freeRects: [{ x: 0, y: 450, w: 1000, h: 50 }],
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        {
          stage: 1, direction: 'horizontal', cutSide: 'far', isWasteCut: true,
          position: 447, lengthMm: 1000, startMm: 0, endMm: 1000,
          panelW: 1000, panelH: 500, cutSizeMm: 50, remnantSizeMm: 447,
        },
      ],
    },
  };
  assert.equal(normalizeSheetOrientationForBaseEdge(sheet, 3), true);
  assert.equal(sheet.freeRects[0].y, 0);
  assert.equal(sheet.freeRects[0].h, 50);

  // countCuts nie może zamieniać jawnego kerf="0" na 3 mm
  assert.match(ENGINE_SOURCE, /const rawKerfVal = rawKerfStr !== '' \? parseFloat\(rawKerfStr\) : NaN;/);
  assert.match(ENGINE_SOURCE, /if \(planMode !== 'layout-slicing' && planMode !== 'strict-2stage'\) continue;/);
});

test('regresja Płyta 5 (2440x1220, Blat 80 1240x450): normalizeSheetOrientationForBaseEdge odbija cutPlan.wasteRects i zapisuje je w cache', () => {
  const ctx = loadEngineSandbox({
    cutPlanCache: new Map(),
    deepClonePlainData: (v) => JSON.parse(JSON.stringify(v)),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'buildCutPlanCacheKey'),
      extractFunction(ENGINE_SOURCE, 'storeCutPlanInCache'),
      extractFunction(ENGINE_SOURCE, 'getCutPlanFromCache'),
      extractFunction(ENGINE_SOURCE, 'normalizeSheetOrientationForBaseEdge'),
    ].join('\n\n'),
    ctx,
  );

  const sheet = {
    sheetW: 2440,
    sheetH: 1220,
    kerfMm: 3,
    trimMm: 0,
    rects: [{ id: 'blat80', name: 'Blat 80', x: 0, y: 0, w: 1240, h: 450 }],
    wastes: [
      { x: 1243, y: 0, w: 1197, h: 1220, type: 'usable' },
      { x: 0, y: 453, w: 1240, h: 767, type: 'usable' },
    ],
    freeRects: [
      { x: 1243, y: 0, w: 1197, h: 1220 },
      { x: 0, y: 453, w: 1240, h: 767 },
    ],
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        {
          stage: 1, direction: 'vertical', cutSide: 'far', isWasteCut: true,
          position: 1240, lengthMm: 1220, startMm: 0, endMm: 1220,
          panelW: 2440, panelH: 1220, cutSizeMm: 1197, remnantSizeMm: 1240,
        },
        {
          stage: 2, direction: 'horizontal', cutSide: 'near', isWasteCut: false,
          position: 450, lengthMm: 1240, startMm: 0, endMm: 1240,
          panelW: 1240, panelH: 1220, cutSizeMm: 450, remnantSizeMm: 767,
        },
      ],
      wasteRects: [
        { x: 1243, y: 0, w: 1197, h: 1220 },
        { x: 0, y: 453, w: 1240, h: 767 },
      ],
    },
  };

  assert.equal(ctx.normalizeSheetOrientationForBaseEdge(sheet, 3), true);

  // Formatka odbita na prawą stronę
  assert.equal(sheet.rects[0].x, 1200);
  assert.equal(sheet.rects[0].y, 0);

  // Kroki cięcia odbite zgodnie z kierunkiem stolarskim
  assert.equal(sheet.cutPlan.steps[0].position, 1197);
  assert.equal(sheet.cutPlan.steps[0].cutSide, 'near');
  assert.equal(sheet.cutPlan.steps[1].startMm, 1200);
  assert.equal(sheet.cutPlan.steps[1].endMm, 2440);

  // Zarówno wastes, freeRects jak i cutPlan.wasteRects muszą być odbite i zgodne 1:1
  const expectedWastes = [
    { x: 0, y: 0, w: 1197, h: 1220 },
    { x: 1200, y: 453, w: 1240, h: 767 },
  ];
  assert.deepEqual(
    sheet.wastes.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
    expectedWastes,
  );
  assert.deepEqual(
    sheet.freeRects.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
    expectedWastes,
  );
  assert.deepEqual(
    sheet.cutPlan.wasteRects.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
    expectedWastes,
  );

  // Żaden odpad nie może nachodzić na Blat 80 (x=1200..2440, y=0..450)
  const part = sheet.rects[0];
  for (const w of sheet.cutPlan.wasteRects) {
    const overlaps = w.x < part.x + part.w && w.x + w.w > part.x && w.y < part.y + part.h && w.y + w.h > part.y;
    assert.equal(overlaps, false, `Odpad ${JSON.stringify(w)} nachodzi na formatkę Blat 80`);
  }

  // Wpis w cutPlanCache również musi zawierać odbite wasteRects (symulacja cache-hit w rebuildCutPlanFromLayout)
  const cached = ctx.getCutPlanFromCache(sheet);
  assert.ok(cached, 'Plan po odbiciu powinien być zapisany w cutPlanCache');
  assert.deepEqual(
    cached.wasteRects.map((w) => ({ x: w.x, y: w.y, w: w.w, h: w.h })),
    expectedWastes,
  );
});

test('regresja ze zrzutu ekranu (83x409): computeStrict2StageWastes dzieli odpad na 4× 83x100 zgodnie z cięciami S2/S3', () => {
  const ctx = loadEngineSandbox({
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    subtractRectFromFree: () => [],
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'computeStrict2StageWastes'), ctx);

  // Kolumna pionowa o szerokości 436 mm (Listwa 17 u dołu + 4x Poziom 1 350x100 na górze po prawej)
  const strictV = {
    firstStage: 'vertical',
    strips: [
      {
        start: 0,
        size: 436,
        subStrips: [
          { start: 0, size: 100, rects: [{ id: 'p1', x: 86, y: 0, w: 350, h: 100 }] },
          { start: 103, size: 100, rects: [{ id: 'p2', x: 86, y: 103, w: 350, h: 100 }] },
          { start: 206, size: 100, rects: [{ id: 'p3', x: 86, y: 206, w: 350, h: 100 }] },
          { start: 309, size: 100, rects: [{ id: 'p4', x: 86, y: 309, w: 350, h: 100 }] },
          { start: 412, size: 310, rects: [{ id: 'l17', x: 0, y: 412, w: 430, h: 310 }] },
        ],
      },
    ],
  };

  const wastesV = ctx.computeStrict2StageWastes(strictV, 0, 0, 436, 722, 436, 722, 3, 0);
  const strip83 = wastesV.filter((w) => w.w === 83);
  assert.equal(strip83.length, 4, `Oczekiwano 4 osobnych odpadów 83x100, otrzymano: ${JSON.stringify(wastesV)}`);
  for (const w of strip83) {
    assert.equal(w.h, 100, `Odpad nie może być scalony przez cięcia S2: ${JSON.stringify(w)}`);
  }
  assert.equal(
    wastesV.some((w) => w.w === 83 && w.h === 409),
    false,
    'Nie wolno scalać odpadu 83x409 przez poziome linie cięcia S2',
  );

  // Wariant poziomy: 2 subStripy obok siebie z odpadem 50 mm na górze każdego subStripa nie mogą się scalić
  const strictH = {
    firstStage: 'horizontal',
    strips: [
      {
        start: 0,
        size: 300,
        subStrips: [
          { start: 0, size: 200, rects: [{ id: 'h1', x: 0, y: 53, w: 200, h: 247 }] },
          { start: 203, size: 200, rects: [{ id: 'h2', x: 203, y: 53, w: 200, h: 247 }] },
        ],
      },
    ],
  };
  const wastesH = ctx.computeStrict2StageWastes(strictH, 0, 0, 403, 300, 403, 300, 3, 0);
  const top50 = wastesH.filter((w) => w.h === 50);
  assert.equal(top50.length, 2, `Oczekiwano 2 osobnych odpadów 200x50, otrzymano: ${JSON.stringify(wastesH)}`);
  assert.equal(top50[0].w, 200);
  assert.equal(top50[1].w, 200);
});

test('cache i przeklasyfikowanie po flipY: calculate() czyści cutPlanCache, klucz rozróżnia tryb i kierunek, a flipY przelicza usable/scrap', () => {
  // calculate() musi czyścić cutPlanCache
  assert.match(ENGINE_SOURCE, /resetSolverOrderVariantsCache\(\);\s*clearCutPlanCache\(\);/);
  // calculateWastes musi respektować strict-2stage niezależnie od flagi globalnej panelSawStrict2Stage
  assert.match(ENGINE_SOURCE, /if \(sheet && sheet\.cutPlan && sheet\.cutPlan\.mode === 'strict-2stage' && Array\.isArray\(sheet\.cutPlan\.steps\)\)/);

  // Klucz cache rozróżnia tryb (mode) oraz kierunek pierwszego cięcia (firstCutDirection)
  let currentFirstCut = 'horizontal';
  const ctx = loadEngineSandbox({
    getFirstCutDirection: () => currentFirstCut,
    getCutAlgorithmMode: () => 'guillotine',
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'buildCutPlanCacheKey'), ctx);
  const baseSheet = {
    sheetW: 2440, sheetH: 1220, trimMm: 0, kerfMm: 3,
    rects: [{ x: 0, y: 0, w: 500, h: 400, rotated: false }],
  };
  const keyH = ctx.buildCutPlanCacheKey({ ...baseSheet, cutPlan: { mode: 'layout-slicing' } });
  const keyStrict = ctx.buildCutPlanCacheKey({ ...baseSheet, cutPlan: { mode: 'strict-2stage' } });
  assert.notEqual(keyH, keyStrict);
  currentFirstCut = 'vertical';
  const keyV = ctx.buildCutPlanCacheKey({ ...baseSheet, cutPlan: { mode: 'layout-slicing' } });
  assert.notEqual(keyH, keyV);

  // flipY przelicza klasyfikację usable/scrap dla odpadu przeniesionego z dołu na górę
  const flipCtx = loadEngineSandbox({
    autoWorkshopThresholds: false,
    usableWasteMinW: 0,
    usableWasteMinH: 0,
    isUsableWasteDims: () => false,
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'normalizeSheetOrientationForBaseEdge'), flipCtx);
  const sheet = {
    sheetW: 2000,
    sheetH: 1000,
    kerfMm: 3,
    trimMm: 0,
    rects: [{ id: 'r1', x: 0, y: 0, w: 1200, h: 800 }],
    wastes: [{ x: 0, y: 803, w: 2000, h: 197, type: 'scrap' }], // na dole -> scrap
    cutPlan: {
      mode: 'layout-slicing',
      steps: [
        {
          stage: 1, direction: 'horizontal', cutSide: 'far', isWasteCut: true,
          position: 800, lengthMm: 2000, startMm: 0, endMm: 2000,
          panelW: 2000, panelH: 1000, cutSizeMm: 197, remnantSizeMm: 800,
        },
      ],
      wasteRects: [{ x: 0, y: 803, w: 2000, h: 197 }],
    },
  };
  assert.equal(flipCtx.normalizeSheetOrientationForBaseEdge(sheet, 3), true);
  assert.equal(sheet.wastes[0].y, 0);
  assert.equal(sheet.wastes[0].type, 'usable', 'Duży pas przeniesiony z dołu na górę powinien mieć typ usable');
});

test('wszystkie tryby: preferStrictResultWithWorkshopGuard przedkłada mniejsze skipped, a production działa jako carpenter-first w cutlist-multi', () => {
  const ctx = loadEngineSandbox({
    panelSawStrict2Stage: false,
    getOptimizationTarget: () => 'production',
    normalizeOptimizationTarget: (v) => String(v || 'waste').toLowerCase(),
    compareCarpenterPreference: () => -1,
    compareStrict2StageResults: (a) => a,
    isWorkshopQualityNotWorse: () => false,
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'isCarpenterFirstOptimizationTarget'), ctx);
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'preferStrictResultWithWorkshopGuard'), ctx);

  assert.equal(ctx.isCarpenterFirstOptimizationTarget('production'), true);
  assert.equal(ctx.isCarpenterFirstOptimizationTarget('waste'), false);

  const worseSkipped = { skipped: 1, sheets: [{ rects: [] }] };
  const betterSkipped = { skipped: 0, sheets: [{ rects: [] }] };
  assert.equal(ctx.preferStrictResultWithWorkshopGuard(worseSkipped, betterSkipped), betterSkipped);
  assert.equal(ctx.preferStrictResultWithWorkshopGuard(betterSkipped, worseSkipped), betterSkipped);
});

test('wszystkie tryby: cutlist-multi ma odblokowane poprawki międzyarkuszowe, mixed-sheet gilotynę i przebieg ratunkowy', () => {
  assert.match(ENGINE_SOURCE, /function cutlistGuillotineMultiSheetMixedPack\(/);
  assert.match(ENGINE_SOURCE, /function tryRescueSkippedItemsAcrossSheets\(/);
  assert.match(ENGINE_SOURCE, /cutlistGuillotineMultiSheetMixedPack\(sortedItems,\s*sheetVariant\.sheets,\s*kerf/);
  assert.match(ENGINE_SOURCE, /const rescued = tryRescueSkippedItemsAcrossSheets\(bestResult,\s*sortedItems,\s*sortedSheets,\s*kerf/);
  // enableStrictLocalSearch nie może być już blokowane przez panelSawStrict2Stage &&
  assert.doesNotMatch(ENGINE_SOURCE, /const enableStrictLocalSearch = panelSawStrict2Stage &&/);
  assert.doesNotMatch(ENGINE_SOURCE, /const enableStrictClusterRepack = panelSawStrict2Stage &&/);

  // Test behawioralny mixed-sheet guillotine: mieszana pula (1000x800 + 600x400) mieści wszystkie formatki
  const ctx = loadEngineSandbox({
    getFirstCutDirection: () => 'auto',
    getOptimizationTarget: () => 'waste',
    normalizeFirstCutDirection: (v) => v || 'auto',
    normalizeOptimizationTarget: (v) => v || 'waste',
    validateSheetPhysicalFeasibility: () => [],
    calculateWastes: () => {},
    rebuildCutPlanFromLayout: () => {},
    summarizeOptimizationResult: (r) => ({
      ...r,
      usedSheetsCount: (r.sheets || []).length,
    }),
    compareStrict2StageResults: (a, b) => {
      if (!a) return b;
      if (!b) return a;
      if ((b.skipped || 0) !== (a.skipped || 0)) return (b.skipped || 0) < (a.skipped || 0) ? b : a;
      return (b.sheets || []).length < (a.sheets || []).length ? b : a;
    },
    cutlistGuillotinePack: (remaining, sw, sh) => {
      const areaCap = sw * sh;
      const placed = [];
      let used = 0;
      for (const it of remaining) {
        if (it.w <= sw && it.h <= sh && used + it.w * it.h <= areaCap) {
          placed.push({ id: it.id, x: 0, y: 0, w: it.w, h: it.h });
          used += it.w * it.h;
          break;
        }
      }
      return { sheets: placed.length ? [{ sheetW: sw, sheetH: sh, rects: placed }] : [], cutlistPass: 'mock-pass' };
    },
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'cutlistGuillotineMultiSheetMixedPack'), ctx);

  const mixedRes = ctx.cutlistGuillotineMultiSheetMixedPack(
    [
      { id: 'big', w: 900, h: 700 },
      { id: 'small', w: 500, h: 350 },
    ],
    [
      { id: 's1', name: 'Duża', w: 1000, h: 800, type: 'full' },
      { id: 's2', name: 'Ćwiartka', w: 600, h: 400, type: 'quarter' },
    ],
    3,
    { target: 'waste' },
  );
  assert.equal(mixedRes.skipped, 0);
  assert.equal(mixedRes.sheets.length, 2);
  assert.equal(mixedRes.sheets[0].sourceSheetDims, '1000×800');
  assert.equal(mixedRes.sheets[1].sourceSheetDims, '600×400');
});

test('diagnostyka pominiętych formatek: nie wpisuje strict-2stage na sztywno i rozróżnia brak miejsca w puli od rozdrobnionej resztki', () => {
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    sheetTrimMm: 0,
    availableSheets: [{ name: 'Płyta ćwiartka', w: 1400, h: 1035 }],
    sheets: [{
      sheetW: 1400,
      sheetH: 1035,
      rects: [{ id: 'r1', x: 0, y: 0, w: 1300, h: 900 }],
      wastes: [{ x: 1303, y: 0, w: 97, h: 1035, type: 'usable' }],
    }],
    items: [
      { id: 'r1', w: 1300, h: 900, qty: 1 },
      { id: 'miss1', w: 670, h: 610, qty: 1 },
    ],
    el: (id) => (id === 'kerf' ? { value: '3' } : { value: '0' }),
    parseDim: (v, fallback = 0) => {
      const n = Number(v);
      return Number.isFinite(n) ? n : fallback;
    },
    roundDim: (v) => Math.round(Number(v) || 0),
    getCutAlgorithmMode: () => 'cutlist-multi',
    computeCuttingLowerBounds: () => ({ lowerBoundSheets: 2 }),
  });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'computeSkippedPoolDiagnostics'), ctx);
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'formatSkippedShortageInfo'), ctx);
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'getSkippedCutlistReason'), ctx);

  // Scenariusz 1: brak powierzchni w puli płyt
  const diagShort = ctx.computeSkippedPoolDiagnostics([{ id: 'miss1', w: 670, h: 610 }], 0);
  assert.equal(diagShort.brak_powierzchni, true);
  assert.deepEqual(
    { w: diagShort.najwieksza_wolna_resztka_mm.szerokosc, h: diagShort.najwieksza_wolna_resztka_mm.wysokosc },
    { w: 97, h: 1035 },
  );
  const shortMsg = ctx.formatSkippedShortageInfo({ brak_szerokosc_mm: 0, brak_wysokosc_mm: 0, brak_najwiekszy_mm: 0, diagnostyka_puli: diagShort });
  assert.match(shortMsg, /dodaj kolejną płytę/i);
  assert.doesNotMatch(shortMsg, /strict-2stage/i);

  // Scenariusz 2: teoretycznie miejsce jest, ale brak ciągłego prostokąta w cutlist-multi
  const diagFrag = { ...diagShort, brak_powierzchni: false, wszystkie_plyty_uzyte: true };
  const fragReason = ctx.getSkippedCutlistReason({ id: 'miss1' }, 670, 610, { brak_najwiekszy_mm: 0, diagnostyka_puli: diagFrag });
  assert.match(fragReason, /cutlist-multi/i);
  assert.match(fragReason, /97×1035 mm/);
  assert.doesNotMatch(fragReason, /strict-2stage/i);
});

test('regresja ze zrzutu ekranu (410x730 i 460x450): etykiety boków zawsze odpowiadają faktycznym wymiarom r.w/r.h niezależnie od rotated i origW/origH', () => {
  const ctx = loadEngineSandbox();
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'getPlacedRectDisplayDims'), ctx);

  // Obrócona formatka z cutlistGuillotineSinglePass bez origW/origH nie może zamieniać boków
  const rotNoOrig = ctx.getPlacedRectDisplayDims({ w: 460, h: 450, rotated: true });
  assert.equal(rotNoOrig.w, 460);
  assert.equal(rotNoOrig.h, 450);

  // Formatka z niezsynchronizowanym origW/origH przy rotated=false również pokazuje rzeczywiste boki
  const mismatchedOrig = ctx.getPlacedRectDisplayDims({ w: 410, h: 730, rotated: false, origW: 730, origH: 410 });
  assert.equal(mismatchedOrig.w, 410);
  assert.equal(mismatchedOrig.h, 730);

  // Obrócona formatka z poprawnym origW/origH
  const rotWithOrig = ctx.getPlacedRectDisplayDims({ w: 410, h: 730, rotated: true, origW: 730, origH: 410 });
  assert.equal(rotWithOrig.w, 410);
  assert.equal(rotWithOrig.h, 730);

  // Wszystkie 4 miejsca rysowania muszą używać getPlacedRectDisplayDims zamiast odwróconego fallbacku
  const matches = ENGINE_SOURCE.match(/const displayW = r\.rotated \? \(r\.origH \|\| r\.h\) : \(r\.origW \|\| r\.w\);/g) || [];
  assert.equal(matches.length, 0, 'Znaleziono pozostałości błędnego wzoru displayW w renderowaniu');
  const helperCalls = ENGINE_SOURCE.match(/getPlacedRectDisplayDims\(r\)/g) || [];
  assert.ok(helperCalls.length >= 4, `Oczekiwano >= 4 wywołań getPlacedRectDisplayDims(r), znaleziono ${helperCalls.length}`);
});

test('exactGuillotineTailPack znajduje dokładne gilotynowe ułożenie dla <=12 formatek i odrzuca przekroczenia limitu lub pola', () => {
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    GEOM_TOL: 0.1,
    sheetTrimMm: 0,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    roundDim: (v) => Math.round(Number(v) || 0),
    getSolverNowMs: () => Date.now(),
    getItemPlacementDims: (item) => ({ w: item.w, h: item.h, rotated: false }),
    createSheet: (w, h) => ({ sheetW: w, sheetH: h, rects: [], wastes: [] }),
    calculateWastes: () => {},
    rebuildCutPlanFromLayout: (sheet) => {
      sheet.cutPlan = { mode: 'layout-slicing', steps: [{ stage: 1 }, { stage: 2 }] };
    },
    rectsOverlap: (a, b) => (
      a.x < b.x + b.w - 0.1 && a.x + a.w > b.x + 0.1 &&
      a.y < b.y + b.h - 0.1 && a.y + a.h > b.y + 0.1
    ),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'validateSheetPhysicalFeasibility'),
      extractFunction(ENGINE_SOURCE, 'exactGuillotineTailPack'),
    ].join('\n\n'),
    ctx,
  );

  // Wymaga obrotu jednej z formatek i dokładnego rzazu kerf=3
  const items = [
    { id: 'a', w: 600, h: 400 },
    { id: 'b', w: 400, h: 397 }, // po obrocie 397x400 idealnie mieści się obok 600x400 (600+3+397 = 1000)
    { id: 'c', w: 1000, h: 197 }, // pod spodem (400+3+197 = 600)
  ];
  const sheet = ctx.exactGuillotineTailPack(items, 1000, 600, 3, { maxNodes: 10000, maxMs: 120 });
  assert.ok(sheet, 'exactGuillotineTailPack powinien znaleźć idealne dopasowanie 1000x600 z kerf=3');
  assert.equal(sheet.strategy, 'exact-guillotine-bb');
  assert.equal(sheet.rects.length, 3);
  const placedB = sheet.rects.find((r) => r.id === 'b');
  assert.ok(placedB && placedB.rotated === true && placedB.w === 397 && placedB.h === 400);
  assert.equal(placedB.origW, 400);
  assert.equal(placedB.origH, 397);
  assert.equal(ctx.validateSheetPhysicalFeasibility(sheet, 3, { requireGuillotinePlan: true }).length, 0);

  // Powyżej 12 formatek zwraca null (bezpieczny guard)
  const thirteen = Array.from({ length: 13 }, (_, i) => ({ id: `i${i}`, w: 100, h: 100 }));
  assert.equal(ctx.exactGuillotineTailPack(thirteen, 1000, 1000, 3), null);

  // Suma pól z kerfem większa niż arkusz -> natychmiastowy null
  const tooBig = [
    { id: 'x1', w: 600, h: 600 },
    { id: 'x2', w: 600, h: 600 },
  ];
  assert.equal(ctx.exactGuillotineTailPack(tooBig, 1000, 1000, 3), null);
});

test('DP do 24 grup oraz pure-JS dual-price Column Generation działają poprawnie i są podpięte do optimizeForMultipleSheets', () => {
  assert.match(ENGINE_SOURCE, /if \(groupMap\.size > 24\) return null;/);
  assert.doesNotMatch(ENGINE_SOURCE, /if \(groupMap\.size > 16\) return null;/);
  assert.match(ENGINE_SOURCE, /runColumnGenerationMultiSheetPass\(sortedItems,\s*sortedSheets,\s*kerf,\s*effectiveTrimMm,\s*optimizationDeadlineMs(?:,\s*solverContextForPasses)?\)/);

  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: 10,
    GEOM_TOL: 0.1,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    roundDim: (v) => Math.round(Number(v) || 0),
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    getSolverNowMs: () => Date.now(),
    isSolverTimeBudgetExpired: () => false,
    getItemPlacementDims: (item) => ({ w: item.w, h: item.h, rotated: false }),
    createSheet: (w, h) => ({ sheetW: w, sheetH: h, rects: [], wastes: [] }),
    isUsableWasteDims: (w, h) => w >= 250 && h >= 250,
    sortStrict2StageWastesByCutOrder: (w) => w,
    subtractRectFromFree: () => [],
    buildStrict2StageCutPlanSteps: () => [{ stage: 1, direction: 'horizontal' }],
    buildCutPlanMetrics: () => ({ totalCuts: 1, setups: 1 }),
    storeCutPlanInCache: () => {},
    validateSheetPhysicalFeasibility: () => [],
    summarizeOptimizationResult: (r, origCount) => ({
      ...r,
      originalSheetsCount: origCount,
      usedSheetsCount: (r.sheets || []).length,
    }),
    compareStrict2StageResults: (a, b) => {
      if (!a) return b;
      if (!b) return a;
      if ((b.skipped || 0) !== (a.skipped || 0)) return (b.skipped || 0) < (a.skipped || 0) ? b : a;
      return (b.sheets || []).length < (a.sheets || []).length ? b : a;
    },
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'solveExact1DStripKnapsack'),
      extractFunction(ENGINE_SOURCE, 'computeStrict2StageWastes'),
      extractFunction(ENGINE_SOURCE, 'runColumnGenerationMultiSheetPass'),
    ].join('\n\n'),
    ctx,
  );

  const items = [
    ...Array.from({ length: 4 }, (_, i) => ({ id: `A${i}`, w: 600, h: 400 })),
    ...Array.from({ length: 4 }, (_, i) => ({ id: `B${i}`, w: 500, h: 350 })),
  ];
  const sheetTypes = [
    { id: 's1', name: 'Płyta 1', w: 1200, h: 900, type: 'full' },
    { id: 's2', name: 'Płyta 2', w: 1200, h: 900, type: 'full' },
  ];

  const res = ctx.runColumnGenerationMultiSheetPass(items, sheetTypes, 3, 0, Date.now() + 5000);
  assert.ok(res, 'runColumnGenerationMultiSheetPass powinien zwrócić wynik dla jednolitych arkuszy i 8 formatek');
  assert.equal(res.skipped, 0);
  assert.ok(res.sheets.length >= 1 && res.sheets.length <= 2);
  assert.equal(res.sheets[0].strategy, 'column-gen-dual');
  assert.equal(res.sheets[0].cutPlan.mode, 'strict-2stage');
});

test('ALNS z deterministycznym PRNG jest powtarzalny i nigdy nie pogarsza wyniku bazowego', () => {
  assert.match(ENGINE_SOURCE, /const alnsImproved = runAlnsMultiSheetImprovement\(bestResult,\s*sortedItems,\s*sortedSheets,\s*kerf,/);

  const ctx = loadEngineSandbox({
    panelSawStrict2Stage: false,
    getSolverNowMs: () => Date.now(),
    isSolverTimeBudgetExpired: () => false,
    getOptimizationTarget: () => 'waste',
    normalizeOptimizationTarget: (v) => v || 'waste',
    getFirstCutDirection: () => 'auto',
    getPlacedSheetItems: (rects, idToItem) => rects.map((r) => idToItem.get(r.id)).filter(Boolean),
    buildLocalSheetTypeFromPlacedSheet: (sh, idx) => ({ id: `ls-${idx}`, w: sh.sheetW, h: sh.sheetH }),
    validateSheetPhysicalFeasibility: () => [],
    validateStrict2StageSheets: () => [],
    isWorkshopQualityNotWorse: () => true,
    summarizeOptimizationResult: (r, origCount) => {
      const sheets = Array.isArray(r.sheets) ? r.sheets : [];
      const totalWasteArea = sheets.reduce((s, sh) => {
        const area = (sh.sheetW || 0) * (sh.sheetH || 0);
        const used = (sh.rects || []).reduce((a, rc) => a + (rc.w || 0) * (rc.h || 0), 0);
        return s + Math.max(0, area - used);
      }, 0);
      return { ...r, originalSheetsCount: origCount, totalWasteArea };
    },
    compareStrict2StageResults: (a, b) => {
      if (!a) return b;
      if (!b) return a;
      if ((b.skipped || 0) !== (a.skipped || 0)) return (b.skipped || 0) < (a.skipped || 0) ? b : a;
      if (b.sheets.length !== a.sheets.length) return b.sheets.length < a.sheets.length ? b : a;
      return (b.totalWasteArea || 0) < (a.totalWasteArea || 0) ? b : a;
    },
    cutlistGuillotineMultiSheetMixedPack: (items, pool) => ({
      sheets: [{ sheetW: pool[0].w, sheetH: pool[0].h, rects: items.map((it) => ({ id: it.id, x: 0, y: 0, w: it.w, h: it.h })) }],
      skipped: 0,
    }),
    runGreedyMultiSheetPass: (items, pool) => ({
      sheets: [
        { sheetW: pool[0].w, sheetH: pool[0].h, rects: items.slice(0, 1).map((it) => ({ id: it.id, x: 0, y: 0, w: it.w, h: it.h })) },
        { sheetW: pool[0].w, sheetH: pool[0].h, rects: items.slice(1).map((it) => ({ id: it.id, x: 0, y: 0, w: it.w, h: it.h })) },
      ],
      skipped: 0,
    }),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'createSeededPrng'),
      extractFunction(ENGINE_SOURCE, 'runAlnsMultiSheetImprovement'),
    ].join('\n\n'),
    ctx,
  );

  // Determinizm PRNG
  const rng1 = ctx.createSeededPrng(12345);
  const rng2 = ctx.createSeededPrng(12345);
  const seq1 = [rng1(), rng1(), rng1(), rng1()];
  const seq2 = [rng2(), rng2(), rng2(), rng2()];
  assert.deepEqual(seq1, seq2);

  // ALNS może zredukować 2 słabe płyty do 1 i zwraca identyczny wynik między przebiegami
  const allItems = [
    { id: 'p1', w: 400, h: 400 },
    { id: 'p2', w: 400, h: 400 },
  ];
  const baseResult = {
    sheets: [
      { sheetW: 1000, sheetH: 1000, rects: [{ id: 'p1', x: 0, y: 0, w: 400, h: 400 }] },
      { sheetW: 1000, sheetH: 1000, rects: [{ id: 'p2', x: 0, y: 0, w: 400, h: 400 }] },
    ],
    skipped: 0,
    originalSheetsCount: 2,
  };
  const out1 = ctx.runAlnsMultiSheetImprovement(baseResult, allItems, [{ w: 1000, h: 1000 }, { w: 1000, h: 1000 }], 3, { iterations: 8, maxDurationMs: 500 });
  const out2 = ctx.runAlnsMultiSheetImprovement(baseResult, allItems, [{ w: 1000, h: 1000 }, { w: 1000, h: 1000 }], 3, { iterations: 8, maxDurationMs: 500 });
  assert.equal(out1.skipped, 0);
  assert.ok(out1.sheets.length <= baseResult.sheets.length);
  assert.equal(out1.sheets.length, out2.sheets.length);
  assert.equal(out1.totalWasteArea, out2.totalWasteArea);
  assert.equal(out1.searchKey, out2.searchKey);
});

test('punkt 1: kompensacja okleiny wchodzi do wejścia packera bez podwójnego odejmowania, a asymetryczny trimPerEdge jest dokładnie wymuszany i walidowany', () => {
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    GEOM_TOL: 0.1,
    sheetTrimMm: 0,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    roundDim: (v) => Math.round(Number(v) || 0),
    rectsOverlap: (a, b) => (
      a.x < b.x + b.w - 0.1 && a.x + a.w > b.x + 0.1 &&
      a.y < b.y + b.h - 0.1 && a.y + a.h > b.y + 0.1
    ),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'normalizeTrimPerEdge'),
      extractFunction(ENGINE_SOURCE, 'isAsymmetricTrimPerEdge'),
      extractFunction(ENGINE_SOURCE, 'applyEdgeCompensationToItems'),
      extractFunction(ENGINE_SOURCE, 'buildSheetTrimSteps'),
      extractFunction(ENGINE_SOURCE, 'translatePlacedSheetByTrimOffset'),
      extractFunction(ENGINE_SOURCE, 'validateSheetPhysicalFeasibility'),
    ].join('\n\n'),
    ctx,
  );

  // Kompensacja okleiny 2 mm: formatka 600×400 z okleiną L+P+G staje się 596×398 dla packera, ale źródło pozostaje 600×400
  const srcItems = [{ id: 'f1', w: 600, h: 400, edges: { l: true, r: true, t: true, b: false } }];
  const compItems = ctx.applyEdgeCompensationToItems(srcItems, 2);
  assert.equal(srcItems[0].w, 600);
  assert.equal(srcItems[0].h, 400);
  assert.equal(compItems[0].w, 596);
  assert.equal(compItems[0].h, 398);
  assert.equal(compItems[0].finW, 600);
  assert.equal(compItems[0].finH, 400);
  assert.equal(compItems[0].edgeCompApplied, true);
  // Idempotentność: ponowne wywołanie nie odejmuje drugi raz
  const compTwice = ctx.applyEdgeCompensationToItems(compItems, 2);
  assert.equal(compTwice[0].w, 596);
  assert.equal(compTwice[0].h, 398);

  // Worker payload i getCutDims muszą zachować i nie odejmować podwójnie
  assert.match(ENGINE_SOURCE, /if \(item\.edgeCompApplied\) out\.edgeCompApplied = true;/);
  assert.match(ENGINE_SOURCE, /const alreadyComp = !!\(groupOrRect && groupOrRect\.edgeCompApplied\);/);
  assert.match(ENGINE_SOURCE, /const solverItems = applyEdgeCompensationToItems\(items,\s*activeEdgeThick\);/);

  // Asymetryczny obrzyn L=15, P=5, G=10, D=20
  const trimObj = ctx.normalizeTrimPerEdge({ l: 15, r: 5, t: 10, b: 20 }, 0);
  assert.equal(ctx.isAsymmetricTrimPerEdge(trimObj), true);
  const innerSheet = {
    sheetW: 980,
    sheetH: 570,
    kerfMm: 3,
    rects: [{ id: 'r1', x: 0, y: 0, w: 500, h: 300 }],
    wastes: [{ x: 503, y: 0, w: 477, h: 570 }],
    cutPlan: { mode: 'layout-slicing', steps: [{ stage: 1, direction: 'vertical', position: 500, startMm: 0, endMm: 570 }] },
  };
  ctx.translatePlacedSheetByTrimOffset(innerSheet, 1000, 600, trimObj);
  assert.equal(innerSheet.sheetW, 1000);
  assert.equal(innerSheet.sheetH, 600);
  assert.equal(innerSheet.rects[0].x, 15);
  assert.equal(innerSheet.rects[0].y, 10);
  assert.equal(innerSheet.cutPlan.steps.filter((s) => s.isTrim).length, 4);
  assert.equal(ctx.validateSheetPhysicalFeasibility(innerSheet, 3, { requireGuillotinePlan: true }).length, 0);

  // Naruszenie asymetrycznego prawego marginesu P=5 musi być wykryte
  innerSheet.rects[0].x = 498; // 498 + 500 = 998 > 1000 - 5 = 995
  const errs = ctx.validateSheetPhysicalFeasibility(innerSheet, 3);
  assert.ok(errs.some((e) => e.includes('L15/P5/G10/D20mm')));
});

test('punkt 2: exactGuillotineTailPack ma kanoniczną deduplikację symetrii i wspiera tryb strict-2stage oraz pętlę ratunkową po ALNS', () => {
  assert.match(ENGINE_SOURCE, /const failedStateKeys = new Set\(\);/);
  assert.match(ENGINE_SOURCE, /if \(failedStateKeys\.has\(stateKey\)\) return;/);
  assert.match(ENGINE_SOURCE, /exactGuillotineTailPack\(baseItems,\s*sw,\s*sh,\s*kerf,\s*\{\s*strict2Stage:\s*true/);
  assert.match(ENGINE_SOURCE, /const rescuedPostAlns = tryRescueSkippedItemsAcrossSheets\(/);
  assert.match(ENGINE_SOURCE, /else if \(panelSawStrict2Stage && \(rIdx === 1 \|\| rIdx === 3\) && typeof strict2StageStripPack === 'function'/);

  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: 10,
    GEOM_TOL: 0.1,
    sheetTrimMm: 0,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    roundDim: (v) => Math.round(Number(v) || 0),
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    getSolverNowMs: () => Date.now(),
    getItemPlacementDims: (item) => ({ w: item.w, h: item.h, rotated: false }),
    createSheet: (w, h) => ({ sheetW: w, sheetH: h, rects: [], wastes: [] }),
    isUsableWasteDims: () => true,
    sortStrict2StageWastesByCutOrder: (w) => w,
    subtractRectFromFree: () => [],
    buildStrict2StageCutPlanSteps: () => [{ stage: 1, direction: 'horizontal' }, { stage: 2, direction: 'vertical' }],
    buildCutPlanMetrics: () => ({ totalCuts: 2, setups: 2 }),
    storeCutPlanInCache: () => {},
    rectsOverlap: (a, b) => (
      a.x < b.x + b.w - 0.1 && a.x + a.w > b.x + 0.1 &&
      a.y < b.y + b.h - 0.1 && a.y + a.h > b.y + 0.1
    ),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'validateSheetPhysicalFeasibility'),
      extractFunction(ENGINE_SOURCE, 'computeStrict2StageWastes'),
      extractFunction(ENGINE_SOURCE, 'exactGuillotineTailPack'),
    ].join('\n\n'),
    ctx,
  );

  // Idealny układ strict-2stage: 2 pasy poziome (400 + 3 + 197 = 600)
  const items = [
    { id: 's1', w: 500, h: 400 },
    { id: 's2', w: 497, h: 400 },
    { id: 's3', w: 1000, h: 197 },
  ];
  const strictSheet = ctx.exactGuillotineTailPack(items, 1000, 600, 3, { strict2Stage: true, maxNodes: 10000, maxMs: 150 });
  assert.ok(strictSheet, 'exactGuillotineTailPack(strict2Stage: true) powinien znaleźć dokładny układ 2-etapowy');
  assert.equal(strictSheet.strategy, 'exact-strict2stage-bb');
  assert.equal(strictSheet.cutPlan.mode, 'strict-2stage');
  assert.equal(strictSheet.rects.length, 3);
  assert.equal(ctx.validateSheetPhysicalFeasibility(strictSheet, 3, { requireGuillotinePlan: true }).length, 0);
});

test('punkt 4: Two-Phase Simplex LP spełnia silną dualność, a LP Column Generation obsługuje mieszane pule płyt i >24 grupy formatek', () => {
  assert.match(ENGINE_SOURCE, /runLpColumnGenerationMultiSheetPass\(sortedItems,\s*sortedSheets,\s*kerf,\s*effectiveTrimMm,\s*optimizationDeadlineMs(?:,\s*solverContextForPasses)?\)/);

  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: 10,
    GEOM_TOL: 0.1,
    panelSawStrict2Stage: false,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    roundDim: (v) => Math.round(Number(v) || 0),
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    getSolverNowMs: () => Date.now(),
    isSolverTimeBudgetExpired: () => false,
    getFirstCutDirection: () => 'auto',
    getOptimizationTarget: () => 'waste',
    getItemPlacementDims: (item) => ({ w: item.w, h: item.h, rotated: false }),
    createSheet: (w, h) => ({ sheetW: w, sheetH: h, rects: [], wastes: [] }),
    isUsableWasteDims: (w, h) => w >= 200 && h >= 200,
    sortStrict2StageWastesByCutOrder: (w) => w,
    subtractRectFromFree: () => [],
    buildStrict2StageCutPlanSteps: () => [{ stage: 1, direction: 'horizontal' }, { stage: 2, direction: 'vertical' }],
    buildCutPlanMetrics: () => ({ totalCuts: 2, setups: 2 }),
    storeCutPlanInCache: () => {},
    validateSheetPhysicalFeasibility: () => [],
    runGreedyMultiSheetPass: () => ({ sheets: [], skipped: 0 }),
    cutlistGuillotineMultiSheetMixedPack: (items, sheetsPool) => ({
      sheets: [{ sheetW: sheetsPool[0].w, sheetH: sheetsPool[0].h, rects: items.map((it) => ({ id: it.id, x: 0, y: 0, w: it.w, h: it.h })) }],
      skipped: 0,
    }),
    summarizeOptimizationResult: (r, origCount) => ({
      ...r,
      originalSheetsCount: origCount,
      usedSheetsCount: (r.sheets || []).length,
    }),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'solveExact1DStripKnapsack'),
      extractFunction(ENGINE_SOURCE, 'computeStrict2StageWastes'),
      extractFunction(ENGINE_SOURCE, 'solveSimplexLP'),
      extractFunction(ENGINE_SOURCE, 'runLpColumnGenerationMultiSheetPass'),
    ].join('\n\n'),
    ctx,
  );

  // Test silnej dualności Simplex: min (2*x0 + 3*x1) s.t. x0 + 2*x1 >= 4, 3*x0 + x1 >= 3, x0 <= 10, x1 <= 10
  // Optimum: x0 = 0.4, x1 = 1.8 -> obj = 0.8 + 5.4 = 6.2
  const lp = ctx.solveSimplexLP(
    [2, 3],
    [[1, 2], [3, 1]],
    [4, 3],
    [[1, 0], [0, 1]],
    [10, 10],
  );
  assert.ok(lp && lp.feasible, 'solveSimplexLP powinien znaleźć dopuszczalne optimum');
  assert.ok(Math.abs(lp.obj - 6.2) < 1e-4, `Oczekiwano obj=6.2, otrzymano ${lp.obj}`);
  const dualObj = 4 * lp.pi[0] + 3 * lp.pi[1] - 10 * lp.sigma[0] - 10 * lp.sigma[1];
  assert.ok(Math.abs(lp.obj - dualObj) < 1e-4, `Naruszenie silnej dualności: primal=${lp.obj}, dual=${dualObj}`);

  // Mieszana pula płyt (1400×900 + 800×600) i 26 unikalnych grup formatek (> dawnego limitu 24!)
  const mixedItems = Array.from({ length: 26 }, (_, i) => ({
    id: `g${i}`,
    w: 180 + (i % 7) * 20,
    h: 120 + Math.floor(i / 7) * 18,
  }));
  const mixedSheets = [
    { id: 'ms1', name: 'Duża 1', w: 1400, h: 900, type: 'full' },
    { id: 'ms2', name: 'Duża 2', w: 1400, h: 900, type: 'full' },
    { id: 'ms3', name: 'Mała 1', w: 800, h: 600, type: 'quarter' },
  ];
  const cgRes = ctx.runLpColumnGenerationMultiSheetPass(mixedItems, mixedSheets, 3, 0, Date.now() + 5000);
  assert.ok(cgRes, 'runLpColumnGenerationMultiSheetPass powinien obsłużyć mieszaną pulę i 26 grup (> 24)');
  assert.equal(cgRes.skipped, 0);
  assert.ok(cgRes.sheets.length >= 1 && cgRes.sheets.length <= 3);
  assert.ok(cgRes.lpLowerBoundSheets >= 1);
});

test('regresja usłojenia: findVerticalFirstCandidate pozwala na obrót gdy sheetGrainEnabled=false mimo etykiety grain=horizontal', () => {
  const ctxOff = loadEngineSandbox({
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'shouldRotateForGrain'),
      extractFunction(ENGINE_SOURCE, 'getItemPlacementDims'),
      extractFunction(ENGINE_SOURCE, 'findVerticalFirstCandidate'),
    ].join('\n\n'),
    ctxOff,
  );
  // Formatka 1739x285 z domyślną etykietą grain='horizontal' przy wyłączonym usłojeniu płyty
  // powinna zostać dopuszczona po obrocie (altH=1739 <= 2070 && > 2070*0.45)
  const item = { id: 'long1', w: 1739, h: 285, grain: 'horizontal' };
  assert.equal(ctxOff.findVerticalFirstCandidate([item], 2070, 'horizontal'), item);

  // Przy WŁĄCZONYM usłojeniu poziomym płyty ta sama formatka nie może być obrócona pionowo
  const ctxOn = loadEngineSandbox({
    sheetGrainEnabled: true,
    sheetGrainDirection: 'horizontal',
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'shouldRotateForGrain'),
      extractFunction(ENGINE_SOURCE, 'getItemPlacementDims'),
      extractFunction(ENGINE_SOURCE, 'findVerticalFirstCandidate'),
    ].join('\n\n'),
    ctxOn,
  );
  assert.equal(ctxOn.findVerticalFirstCandidate([item], 2070, 'horizontal'), null);
});

test('regresja usłojenia: getPlacedRectWasteOrientations i canFitInWaste nie obracają drugi raz już ułożonej formatki', () => {
  const ctx = loadEngineSandbox({
    sheetGrainEnabled: true,
    sheetGrainDirection: 'horizontal',
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'shouldRotateForGrain'),
      extractFunction(ENGINE_SOURCE, 'getItemPlacementDims'),
      extractFunction(ENGINE_SOURCE, 'getPlacedRectWasteOrientations'),
      extractFunction(ENGINE_SOURCE, 'canFitInWaste'),
    ].join('\n\n'),
    ctx,
  );

  // Formatka pierwotnie 700x300 (vertical) została już jednokrotnie obrócona do 300x700 na płycie horizontal
  const placedWithOrig = { id: 'v1', w: 300, h: 700, origW: 700, origH: 300, grain: 'vertical', rotated: true };
  const orientsOrig = ctx.getPlacedRectWasteOrientations(placedWithOrig);
  assert.equal(orientsOrig.length, 1);
  assert.equal(orientsOrig[0].w, 300);
  assert.equal(orientsOrig[0].h, 700);
  assert.equal(orientsOrig[0].rotated, true);
  assert.equal(ctx.canFitInWaste(placedWithOrig, { w: 320, h: 750 }, 3), true);
  assert.equal(ctx.canFitInWaste(placedWithOrig, { w: 750, h: 320 }, 3), false);

  // Przypadek bez origW/origH, ale z rotated=true — również nie może się obrócić z powrotem do 700x300
  const placedNoOrig = { id: 'v2', w: 300, h: 700, grain: 'vertical', rotated: true };
  const orientsNoOrig = ctx.getPlacedRectWasteOrientations(placedNoOrig);
  assert.equal(orientsNoOrig.length, 1);
  assert.equal(orientsNoOrig[0].w, 300);
  assert.equal(orientsNoOrig[0].h, 700);
  assert.equal(orientsNoOrig[0].rotated, true);
  assert.equal(ctx.canFitInWaste(placedNoOrig, { w: 320, h: 750 }, 3), true);
  assert.equal(ctx.canFitInWaste(placedNoOrig, { w: 750, h: 320 }, 3), false);

  // Gdy usłojenie płyty wyłączone, druga orientacja poprawnie odwraca flagę rotated
  const ctxOff = loadEngineSandbox({
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'shouldRotateForGrain'),
      extractFunction(ENGINE_SOURCE, 'getItemPlacementDims'),
      extractFunction(ENGINE_SOURCE, 'getPlacedRectWasteOrientations'),
    ].join('\n\n'),
    ctxOff,
  );
  const freeOrients = ctxOff.getPlacedRectWasteOrientations({ id: 'f1', w: 300, h: 700, grain: 'horizontal', rotated: true });
  assert.equal(freeOrients.length, 2);
  assert.equal(freeOrients[0].rotated, true);
  assert.equal(freeOrients[1].rotated, false);
});

test('komercyjne scalanie bloków: 3×(280×170) i 4×2×(280×170) scalają się w jeden blok 516 mm z odpadem 268×516', () => {
  const F = 10;
  const toU = (mm) => Math.round((Number(mm) || 0) * F);
  const fromU = (u) => (Number(u) || 0) / F;
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: F,
    GEOM_TOL: 0.1,
    sheetTrimMm: 0,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    roundDim: (v) => Math.round((Number(v) || 0) * 10) / 10,
    clamp0Dim: (v) => Math.max(0, Number(v) || 0),
    isUsableWasteDims: (w, h) => Math.min(w, h) >= 150,
    buildSheetTrimSteps: () => [],
    subtractRectFromFree: () => [],
    rectsOverlap: (a, b) => (
      a.x < b.x + b.w - 0.1 && a.x + a.w > b.x + 0.1 &&
      a.y < b.y + b.h - 0.1 && a.y + a.h > b.y + 0.1
    ),
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'mergeCompatibleStrict2StageStrips'),
      extractFunction(ENGINE_SOURCE, 'optimizeStrict2StageStripCrossOrientations'),
      extractFunction(ENGINE_SOURCE, 'buildStrict2StageCutPlanSteps'),
      extractFunction(ENGINE_SOURCE, 'computeStrict2StageWastes'),
      extractFunction(ENGINE_SOURCE, 'validateSheetPhysicalFeasibility'),
    ].join('\n\n'),
    ctx,
  );

  const kerf = 3;
  const makeBok = (id, x, y, edges) => ({ id, x, y, w: 280, h: 170, edges: edges ? { ...edges } : { l: false, r: true, t: false, b: true } });

  const plecy = { id: 'plecy', x: 0, y: 136, w: 1360, h: 380, edges: { l: true, r: false, t: false, b: true } };
  const stripPlecy = {
    startU: toU(136), start: 136, sizeU: toU(380), size: 380,
    rects: [plecy],
    subStrips: [{ startU: 0, start: 0, sizeU: toU(1360), size: 1360, rects: [plecy] }],
  };

  const row3Rects = [0, 1, 2].map((c) => makeBok(`b3_${c}`, c * 283, 519));
  const stripRow3 = {
    startU: toU(519), start: 519, sizeU: toU(170), size: 170,
    rects: row3Rects,
    subStrips: row3Rects.map((r, c) => ({ startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280, rects: [r] })),
  };

  const row45Cols = [0, 1, 2, 3].map((c) => ({
    startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280,
    rects: [makeBok(`b4_${c}`, c * 283, 692), makeBok(`b5_${c}`, c * 283, 865)],
  }));
  const stripRow45 = {
    startU: toU(692), start: 692, sizeU: toU(343), size: 343,
    rects: row45Cols.flatMap((s) => s.rects),
    subStrips: row45Cols,
  };

  const merged = ctx.mergeCompatibleStrict2StageStrips([stripPlecy, stripRow3, stripRow45], 'horizontal', {
    toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), kerfU: toU(kerf), EPSU: 1,
    isUsableWasteDims: (w, h) => Math.min(w, h) >= 150,
  });

  // 3 pasy -> 2 pasy: Plecy 51 + jeden scalony blok Bok 69 (h=516, 4 kolumny po 280)
  assert.equal(merged.length, 2);
  assert.equal(merged[1].size, 516);
  assert.equal(merged[1].subStrips.length, 4);
  assert.deepEqual(Array.from(merged[1].subStrips.map((s) => s.rects.length)), [3, 3, 3, 2]);
  assert.equal(merged[1].rects.length, 11);

  // Globalne DP ustawia oba pasy od prawej (268×516 i 37×380 po lewej, idealne wyrównanie)
  const flips = ctx.optimizeStrict2StageStripCrossOrientations(merged, 'horizontal', {
    toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), EPSU: 1,
  });
  assert.deepEqual(Array.from(flips), [1, 1]);
  // Okleina l/r zostaje poprawnie zamieniona po odbiciu poziomym
  assert.equal(plecy.edges.l, false);
  assert.equal(plecy.edges.r, true);
  assert.equal(plecy.x, 40);
  // Wszystkie 4 kolumny Bok 69 startują od x = 271 (odpad 268 + rzaz 3)
  assert.deepEqual(Array.from(merged[1].subStrips.map((s) => s.start)), [271, 554, 837, 1120]);
  assert.equal(merged[1].subStrips[0].rects[0].edges.l, true);
  assert.equal(merged[1].subStrips[0].rects[0].edges.r, false);

  const steps = ctx.buildStrict2StageCutPlanSteps(merged, 'horizontal', {
    toU, fromU, originXU: 0, originYU: 0, usableSwU: toU(1400), usableShU: toU(1035),
    sw: 1400, sh: 1035, swU: toU(1400), EPSU: 1, kerfU: toU(kerf), trim: 0,
  });
  const wastes = ctx.computeStrict2StageWastes(
    { firstStage: 'horizontal', strips: merged },
    0, 0, 1400, 1035, 1400, 1035, kerf, 0,
  );
  // Jeden spójny odpad 268×516 po lewej zamiast dwóch rozbitych (268×343 + 551×170)
  assert.ok(wastes.some((w) => w.x === 0 && w.y === 519 && w.w === 268 && w.h === 516));
  // Resztka 280×170 w 4. kolumnie
  assert.ok(wastes.some((w) => w.w === 280 && w.h === 170));

  const sheet = {
    sheetW: 1400, sheetH: 1035, kerfMm: kerf,
    rects: merged.flatMap((s) => s.rects),
    wastes,
    cutPlan: { mode: 'strict-2stage', firstStage: 'horizontal', steps },
  };
  assert.equal(ctx.validateSheetPhysicalFeasibility(sheet, kerf, { requireGuillotinePlan: true }).length, 0);
});

test('globalne DP orientacji eliminuje przesunięcie o 12 mm także bez scalania i działa symetrycznie dla firstStage=vertical', () => {
  const F = 10;
  const toU = (mm) => Math.round((Number(mm) || 0) * F);
  const fromU = (u) => (Number(u) || 0) / F;
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: F,
    roundDim: (v) => Math.round((Number(v) || 0) * 10) / 10,
  });
  vm.runInContext(
    extractFunction(ENGINE_SOURCE, 'optimizeStrict2StageStripCrossOrientations'),
    ctx,
  );

  // Poziomo: 3×280 (odpad 551) obok 4×280 (odpad 268) — obie muszą dostać tę samą orientację (1,1)
  const s1Rects = [0, 1, 2].map((c) => ({ id: `a${c}`, x: c * 283, y: 0, w: 280, h: 170, edges: { l: true, r: false, t: false, b: false } }));
  const s2Rects = [0, 1, 2, 3].map((c) => ({ id: `b${c}`, x: c * 283, y: 173, w: 280, h: 170, edges: { l: true, r: false, t: false, b: false } }));
  const s1 = { startU: 0, start: 0, sizeU: toU(170), size: 170, rects: s1Rects, subStrips: s1Rects.map((r, c) => ({ startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280, rects: [r] })) };
  const s2 = { startU: toU(173), start: 173, sizeU: toU(170), size: 170, rects: s2Rects, subStrips: s2Rects.map((r, c) => ({ startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280, rects: [r] })) };

  const flipsH = ctx.optimizeStrict2StageStripCrossOrientations([s1, s2], 'horizontal', {
    toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), EPSU: 1,
  });
  assert.deepEqual(flipsH, [1, 1]);
  // Idealne wyrównanie ostatnich trzech kolumn — zero przesunięcia o 12 mm!
  assert.deepEqual(s1.subStrips.map((s) => s.start), [554, 837, 1120]);
  assert.deepEqual(s2.subStrips.map((s) => s.start), [271, 554, 837, 1120]);
  assert.equal(s1.subStrips[0].rects[0].edges.l, false);
  assert.equal(s1.subStrips[0].rects[0].edges.r, true);

  // Pionowo (firstStage='vertical'): identyczne wyrównanie i zamiana okleiny t/b
  const v1Rects = [0, 1, 2].map((c) => ({ id: `va${c}`, x: 0, y: c * 283, w: 170, h: 280, edges: { l: false, r: false, t: true, b: false } }));
  const v2Rects = [0, 1, 2, 3].map((c) => ({ id: `vb${c}`, x: 173, y: c * 283, w: 170, h: 280, edges: { l: false, r: false, t: true, b: false } }));
  const v1 = { startU: 0, start: 0, sizeU: toU(170), size: 170, rects: v1Rects, subStrips: v1Rects.map((r, c) => ({ startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280, rects: [r] })) };
  const v2 = { startU: toU(173), start: 173, sizeU: toU(170), size: 170, rects: v2Rects, subStrips: v2Rects.map((r, c) => ({ startU: toU(c * 283), start: c * 283, sizeU: toU(280), size: 280, rects: [r] })) };

  const flipsV = ctx.optimizeStrict2StageStripCrossOrientations([v1, v2], 'vertical', {
    toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), EPSU: 1,
  });
  assert.deepEqual(flipsV, [1, 1]);
  assert.deepEqual(v1.subStrips.map((s) => s.start), [554, 837, 1120]);
  assert.deepEqual(v2.subStrips.map((s) => s.start), [271, 554, 837, 1120]);
  assert.equal(v1.subStrips[0].rects[0].edges.t, false);
  assert.equal(v1.subStrips[0].rects[0].edges.b, true);
});

test('bezpieczeństwo scalania bloków: brak scalania przez pas odpadu i obsługa przestawionych identycznych kolumn', () => {
  const F = 10;
  const toU = (mm) => Math.round((Number(mm) || 0) * F);
  const fromU = (u) => (Number(u) || 0) / F;
  const ctx = loadEngineSandbox({
    DIM_EPS: 0.01,
    DIM_ROUND_FACTOR: F,
    roundDim: (v) => Math.round((Number(v) || 0) * 10) / 10,
    isUsableWasteDims: (w, h) => Math.min(w, h) >= 150,
  });
  vm.runInContext(
    extractFunction(ENGINE_SOURCE, 'mergeCompatibleStrict2StageStrips'),
    ctx,
  );

  // 1. Przerwa 50 mm (> kerf 3 mm) między pasami — NIE wolno scalić
  const a1 = { id: 'a1', x: 0, y: 0, w: 280, h: 170 };
  const b1 = { id: 'b1', x: 0, y: 220, w: 280, h: 170 };
  const gapRes = ctx.mergeCompatibleStrict2StageStrips([
    { startU: 0, start: 0, sizeU: toU(170), size: 170, rects: [a1], subStrips: [{ startU: 0, start: 0, sizeU: toU(280), size: 280, rects: [a1] }] },
    { startU: toU(220), start: 220, sizeU: toU(170), size: 170, rects: [b1], subStrips: [{ startU: 0, start: 0, sizeU: toU(280), size: 280, rects: [b1] }] },
  ], 'horizontal', { toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), kerfU: toU(3), EPSU: 1 });
  assert.equal(gapRes.length, 2);

  // 2. Zabezpieczenie odpadu użytkowego: nie wolno rozbić dużego odpadu 1000×400 na 797×400 + 200×803
  const wA = { id: 'wa', x: 0, y: 0, w: 397, h: 400 };
  const wB1 = { id: 'wb1', x: 0, y: 403, w: 397, h: 400 };
  const wB2 = { id: 'wb2', x: 400, y: 403, w: 797, h: 400 };
  const guardRes = ctx.mergeCompatibleStrict2StageStrips([
    { startU: 0, start: 0, sizeU: toU(400), size: 400, rects: [wA], subStrips: [{ startU: 0, start: 0, sizeU: toU(397), size: 397, rects: [wA] }] },
    { startU: toU(403), start: 403, sizeU: toU(400), size: 400, rects: [wB1, wB2], subStrips: [
      { startU: 0, start: 0, sizeU: toU(397), size: 397, rects: [wB1] },
      { startU: toU(400), start: 400, sizeU: toU(797), size: 797, rects: [wB2] },
    ] },
  ], 'horizontal', { toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), kerfU: toU(3), EPSU: 1 });
  assert.equal(guardRes.length, 2);

  // 3. Przestawione kolumny [400, 280, 280] i [280, 280, 400] — powinny się wyrównać i scalić 1-do-1
  const rA = [
    { id: 'ra0', x: 0, y: 0, w: 400, h: 200 },
    { id: 'ra1', x: 403, y: 0, w: 280, h: 200 },
    { id: 'ra2', x: 686, y: 0, w: 280, h: 200 },
  ];
  const rB = [
    { id: 'rb0', x: 0, y: 203, w: 280, h: 200 },
    { id: 'rb1', x: 283, y: 203, w: 280, h: 200 },
    { id: 'rb2', x: 566, y: 203, w: 400, h: 200 },
  ];
  const reorderRes = ctx.mergeCompatibleStrict2StageStrips([
    { startU: 0, start: 0, sizeU: toU(200), size: 200, rects: rA, subStrips: rA.map((r) => ({ startU: toU(r.x), start: r.x, sizeU: toU(r.w), size: r.w, rects: [r] })) },
    { startU: toU(203), start: 203, sizeU: toU(200), size: 200, rects: rB, subStrips: rB.map((r) => ({ startU: toU(r.x), start: r.x, sizeU: toU(r.w), size: r.w, rects: [r] })) },
  ], 'horizontal', { toU, fromU, originXU: 0, originYU: 0, crossLimitU: toU(1400), kerfU: toU(3), EPSU: 1 });
  assert.equal(reorderRes.length, 1);
  assert.equal(reorderRes[0].rects.length, 6);
  assert.deepEqual(Array.from(reorderRes[0].subStrips.map((s) => s.size)), [400, 280, 280]);
  assert.equal(reorderRes[0].subStrips[0].rects[1].x, 0);
  assert.equal(reorderRes[0].subStrips[0].rects[1].w, 400);
});

function loadFullEngineForAlgoTests() {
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
    Math, Number, String, Boolean, Array, Object, Set, Map, WeakMap, WeakSet,
    JSON, Date, RegExp, Error, TypeError, RangeError, Float64Array, Int32Array, Uint8Array,
    Promise, parseInt, parseFloat, isNaN, isFinite,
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

test('dokładne skalowanie GCD w solveExact1DStripKnapsack zachowuje precyzję 1 mm na płycie 2800×2070', () => {
  const ctx = loadEngineSandbox({ DIM_ROUND_FACTOR: 10 });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'solveExact1DStripKnapsack'), ctx);

  // Płyta 2800 z obrzynem 10 -> użyteczne 2780 mm; rzaz 4 mm -> capPadded = 2784 mm
  // 4 × 692 + 3 × 4 = 2780 mm (padded: 4 × 696 = 2784 mm). Przy maxCells=1800 dawniej krok skakał na 2 mm i gubił wynik!
  const res = ctx.solveExact1DStripKnapsack(
    [
      { id: 'tight', sizeMm: 692, count: 4, value: 100 },
      { id: 'small', sizeMm: 500, count: 4, value: 60 },
    ],
    2780,
    4,
    { maxCells: 1800 },
  );
  assert.equal(res.exact, true);
  assert.equal(res.usedMm, 2780);
  assert.equal(res.leftoverMm, 0);
  assert.equal(res.selected.reduce((s, x) => s + x.count, 0), 4);
  assert.equal(res.selected[0].ref.id, 'tight');
  assert.ok(res.stepMm >= 1);
});

test('LP Column Generation: uczciwe metadane optymalności, dwustrategiowy pricing i Residual Fractional Diving', () => {
  const ctx = loadFullEngineForAlgoTests();
  const items = [];
  const specs = [
    [600, 400, 3],
    [450, 350, 3],
    [800, 300, 2],
    [350, 280, 4],
    [520, 420, 2],
  ];
  let idx = 0;
  for (const [w, h, qty] of specs) {
    for (let c = 0; c < qty; c++) {
      items.push({ id: `lp_${idx++}`, name: `F${idx}`, w, h, origW: w, origH: h, grain: 'any', edges: { l: false, r: false, t: false, b: false } });
    }
  }
  const sheets = Array.from({ length: 6 }, (_, i) => ({ id: `ls_${i}`, name: `P${i + 1}`, w: 2800, h: 2070, type: 'full' }));
  ctx.__lpData = { items, sheets };
  const res = vm.runInContext(`(() => {
    sheetTrimMm = 10; sheetTrimPerEdge = { l: 10, r: 10, t: 10, b: 10 };
    sheetGrainEnabled = false; panelSawStrict2Stage = false;
    return runLpColumnGenerationMultiSheetPass(__lpData.items, __lpData.sheets, 3, 10, Date.now() + 8000);
  })()`, ctx);
  assert.ok(res && Array.isArray(res.sheets) && res.sheets.length >= 1);
  assert.equal(res.skipped, 0);
  assert.equal(res.lpOptimalityProven, false);
  assert.ok(['no-negative-reduced-cost-heuristic', 'iteration-limit', 'time-budget'].includes(res.lpTerminationReason));
  assert.equal(typeof res.pricingExact, 'boolean');
  assert.ok(res.fractionalDiveSheets >= 0);
});

test('headCutGuillotinePack (Z-cut 3-stage) układa arkusz z poprawną gilotyną i wszystkimi ID', () => {
  const ctx = loadFullEngineForAlgoTests();
  const items = [
    { id: 'h1', name: 'Wysoki', w: 500, h: 900, origW: 500, origH: 900, grain: 'any', edges: { l: false, r: false, t: false, b: false } },
    { id: 'h2', name: 'Wysoki2', w: 500, h: 900, origW: 500, origH: 900, grain: 'any', edges: { l: false, r: false, t: false, b: false } },
    { id: 'w1', name: 'Szeroki', w: 1200, h: 400, origW: 1200, origH: 400, grain: 'any', edges: { l: false, r: false, t: false, b: false } },
    { id: 'w2', name: 'Szeroki2', w: 1200, h: 400, origW: 1200, origH: 400, grain: 'any', edges: { l: false, r: false, t: false, b: false } },
    { id: 's1', name: 'Mały', w: 400, h: 300, origW: 400, origH: 300, grain: 'any', edges: { l: false, r: false, t: false, b: false } },
  ];
  ctx.__hcItems = items;
  const out = vm.runInContext(`(() => {
    sheetTrimMm = 10; sheetTrimPerEdge = { l: 10, r: 10, t: 10, b: 10 };
    sheetGrainEnabled = false;
    const r = headCutGuillotinePack(__hcItems, 2800, 2070, 3, { target: 'waste' });
    const errs = r && r.sheets[0] ? validateSheetPhysicalFeasibility(r.sheets[0], 3, { requireGuillotinePlan: true }) : ['brak'];
    return { r, errs };
  })()`, ctx);
  assert.ok(out.r && out.r.sheets.length === 1);
  assert.equal(out.r.skipped, 0);
  assert.deepEqual(Array.from(out.errs), []);
  const ids = new Set(Array.from(out.r.sheets[0].rects).map((r) => r.id));
  assert.equal(ids.size, items.length);
});

test('computeSolutionEconomicCost i analyzeStackCuttingPlan poprawnie liczą koszty oraz pakiety płyt', () => {
  const ctx = loadFullEngineForAlgoTests();
  const rectA = { id: 'r1', x: 10, y: 10, w: 600, h: 400 };
  const sheetBase = {
    sheetW: 2000,
    sheetH: 1000,
    rects: [rectA],
    wastes: [{ x: 613, y: 10, w: 1377, h: 980, type: 'usable' }],
    cutPlan: { firstStage: 'horizontal', steps: [{ lengthMm: 2000 }, { lengthMm: 1000 }] },
  };
  const fakeSheets = [
    structuredClone(sheetBase),
    structuredClone(sheetBase),
    structuredClone(sheetBase),
    structuredClone(sheetBase),
    structuredClone(sheetBase),
  ];
  ctx.__eco = { sheets: fakeSheets };
  const eco = vm.runInContext(`computeSolutionEconomicCost({ sheets: __eco.sheets, skipped: 0 }, {
    sheetPriceMode: 'sheet',
    sheetPrice: 100,
    cutPriceMode: 'cut_m',
    cutPrice: 2,
    remnantCreditPerM2: 10,
  })`, ctx);
  // 5 płyt × 100 = 500; 5 × 3 m cięcia × 2 = 30; resztka ≈ 5 × (1.377×0.98) × 10 ≈ 67.47
  assert.equal(eco.materialCost, 500);
  assert.equal(eco.cutCost, 30);
  assert.ok(eco.remnantCredit > 67 && eco.remnantCredit < 68);
  assert.equal(eco.totalCost, Math.round((eco.materialCost + eco.cutCost - eco.remnantCredit) * 100) / 100);
  assert.equal(eco.isConfigured, true);

  const stack = vm.runInContext(`analyzeStackCuttingPlan(__eco.sheets, { maxSheetsPerStack: 4 })`, ctx);
  assert.equal(stack.totalSheets, 5);
  assert.equal(stack.uniquePatterns, 1);
  assert.equal(stack.totalStacks, 2); // ceil(5 / 4) = 2 pakiety
  assert.equal(stack.rawCutCount, 10);
  assert.equal(stack.stackedCutCount, 4);
  assert.equal(stack.estimatedCutSavingsPct, 60);
});

test('regresja 31 szt. (2800×2070, trim=10, kerf=3): wszystkie 4 cele dają spójny układ bez mieszania orientacji i rozbijania rodzin', () => {
  const ctx = loadFullEngineForAlgoTests();
  const buildJob = () => {
    const defs = [
      { w: 510, h: 60, q: 10, name: '510x60' },
      { w: 350, h: 80, q: 9, name: '350x80' },
      { w: 550, h: 550, q: 1, name: 'Listwa 58' },
      { w: 240, h: 230, q: 4, name: '240x230' },
      { w: 780, h: 460, q: 4, name: 'Front 93' },
      { w: 990, h: 460, q: 3, name: 'Wypelnienie 1' },
    ];
    const items = [];
    let id = 1;
    for (const d of defs) {
      for (let i = 0; i < d.q; i++) {
        items.push({ id: `it_${id++}`, w: d.w, h: d.h, origW: d.w, origH: d.h, name: d.name, grain: 'any', edges: {} });
      }
    }
    return items;
  };
  const sheets = [
    { id: 's1', w: 2800, h: 2070, qty: 1, name: 'Plyta 1', type: 'main' },
    { id: 's2', w: 2800, h: 2070, qty: 1, name: 'Plyta 2', type: 'main' },
  ];

  for (const target of ['waste', 'sheets', 'remnants', 'production']) {
    for (const strict of [true, false]) {
      vm.runInContext(`
        sheetTrimMm = 10;
        sheetTrimPerEdge = { l: 10, r: 10, t: 10, b: 10 };
        sheetGrainEnabled = false;
        sheetGrainDirection = 'horizontal';
        panelSawStrict2Stage = ${strict};
        optimizationTarget = '${target}';
      `, ctx);
      const res = ctx.optimizeForMultipleSheets(buildJob(), sheets, 3, { silent: true });
      const coh = ctx.computeResultFamilyCohesionMetrics(res);
      assert.equal(res.sheets.length, 1, `${target} strict=${strict}: powinno zmieścić się na 1 płycie`);
      assert.equal(res.skipped, 0, `${target} strict=${strict}: brak pominiętych formatek`);
      assert.equal(coh.orientationSplits, 0, `${target} strict=${strict}: zero mieszania orientacji rodzin`);
      assert.equal(coh.familyBandSplits, 0, `${target} strict=${strict}: zero rozbijania rodzin między strefy`);
      assert.ok(coh.wasteCount <= 9, `${target} strict=${strict}: spodziewane <= 9 odpadów, otrzymano ${coh.wasteCount}`);
      const feasErrs = res.sheets.reduce(
        (sum, sh) => sum + ctx.validateSheetPhysicalFeasibility(sh, 3, { requireGuillotinePlan: true }).length,
        0,
      );
      assert.equal(feasErrs, 0, `${target} strict=${strict}: brak błędów fizycznych/gilotyny`);
    }
  }
});

test('familyGroupedStripPack respektuje włączone usłojenie płyt i nie obraca formatek wbrew słojowi', () => {
  const ctx = loadFullEngineForAlgoTests();
  vm.runInContext(`
    sheetTrimMm = 10;
    sheetTrimPerEdge = { l: 10, r: 10, t: 10, b: 10 };
    sheetGrainEnabled = true;
    sheetGrainDirection = 'horizontal';
  `, ctx);
  const items = [
    { id: 'g1', w: 990, h: 460, origW: 990, origH: 460, name: 'Front A', grain: 'horizontal', edges: {} },
    { id: 'g2', w: 990, h: 460, origW: 990, origH: 460, name: 'Front A', grain: 'horizontal', edges: {} },
    { id: 'g3', w: 780, h: 460, origW: 780, origH: 460, name: 'Front B', grain: 'horizontal', edges: {} },
    { id: 'g4', w: 510, h: 60, origW: 510, origH: 60, name: 'Listwa', grain: 'vertical', edges: {} },
    { id: 'g5', w: 510, h: 60, origW: 510, origH: 60, name: 'Listwa', grain: 'vertical', edges: {} },
  ];
  const res = ctx.familyGroupedStripPack(items, 2800, 2070, 3, 'both', 2, { target: 'waste' });
  assert.equal(res.skipped, 0);
  assert.equal(res.sheets.length, 1);
  const sh = res.sheets[0];
  assert.equal(ctx.validateSheetPhysicalFeasibility(sh, 3, { requireGuillotinePlan: true }).length, 0);
  for (const r of sh.rects) {
    if (r.grain === 'horizontal') {
      assert.equal(r.rotated, false, `Formatka ${r.id} z usłojeniem horizontal nie może być obrócona`);
    } else if (r.grain === 'vertical') {
      assert.equal(r.rotated, true, `Formatka ${r.id} z usłojeniem vertical musi być obrócona do słojów horizontal`);
    }
  }
});

test('addWasteLabel zmniejsza czcionkę lub ukrywa etykietę, aby nigdy nie wychodziła poza wąski odpad', () => {
  const ctx = loadEngineSandbox({ clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)) });
  vm.runInContext(extractFunction(ENGINE_SOURCE, 'addWasteLabel'), ctx);

  const makeMockG = () => {
    const children = [];
    return {
      children,
      setAttribute() {},
      appendChild(child) { children.push(child); },
    };
  };
  ctx.document = {
    createElementNS() {
      const attrs = {};
      return {
        attrs,
        textContent: '',
        setAttribute(k, v) { attrs[k] = v; },
      };
    },
  };

  // Bardzo mały odpad: etykieta musi zostać pominięta (nie nachodzi na sąsiadów)
  const tinyG = makeMockG();
  ctx.addWasteLabel(tinyG, { x: 0, y: 0, w: 30, h: 30 }, 0.15, 11);
  assert.equal(tinyG.children.length, 0);

  // Wąski, ale wysoki odpad: etykieta mieści się po obrocie -90° z dopasowaną czcionką
  const tallG = makeMockG();
  ctx.addWasteLabel(tallG, { x: 0, y: 0, w: 200, h: 900 }, 0.15, 11);
  assert.equal(tallG.children.length, 1);
  assert.ok(String(tallG.children[0].attrs.transform || '').includes('rotate(-90'));
  assert.ok(Number(tallG.children[0].attrs['font-size']) >= 6.5);
  assert.ok(Number(tallG.children[0].attrs['font-size']) <= 11);

  // Duży odpad: pełna czytelna etykieta poziomo
  const bigG = makeMockG();
  ctx.addWasteLabel(bigG, { x: 0, y: 0, w: 1200, h: 400 }, 0.15, 11);
  assert.equal(bigG.children.length, 1);
  assert.equal(bigG.children[0].attrs.transform, undefined);
  assert.equal(bigG.children[0].attrs['font-size'], 11);
});

function createMockSvgDom() {
  const makeEl = (tag) => {
    const attrs = {};
    const children = [];
    return {
      tagName: tag,
      attrs,
      children,
      textContent: '',
      setAttribute(k, v) { attrs[k] = String(v); },
      getAttribute(k) { return attrs[k]; },
      appendChild(child) { children.push(child); return child; },
    };
  };
  const collect = (node, pred, out = []) => {
    if (!node) return out;
    if (pred(node)) out.push(node);
    for (const c of node.children || []) collect(c, pred, out);
    return out;
  };
  return {
    document: { createElementNS(_ns, tag) { return makeEl(tag); } },
    collect,
    texts(node) { return collect(node, (n) => n.tagName === 'text'); },
  };
}

test('getPlacedRectEdges i getEdgeLabelLayoutMetrics uwzględniają obrót i szerokość okleiny', () => {
  const ctx = loadEngineSandbox({
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    getPlacedRectDisplayDims: (r) => ({
      w: r.rotated ? (r.origH || r.h) : (r.origW || r.w),
      h: r.rotated ? (r.origW || r.w) : (r.origH || r.h),
    }),
  });
  for (const fn of [
    'getPlacedRectEdges',
    'getEdgeLabelLayoutMetrics',
    'getEdgeLabelInnerBox',
  ]) {
    vm.runInContext(extractFunction(ENGINE_SOURCE, fn), ctx);
  }

  assert.deepEqual(
    { ...ctx.getPlacedRectEdges({ rotated: false, edges: { l: true, r: false, t: true, b: false } }) },
    { l: true, r: false, t: true, b: false },
  );
  // Obrót 90° mapuje krawędzie tak samo jak drawSVGEdgeBanding
  assert.deepEqual(
    { ...ctx.getPlacedRectEdges({ rotated: true, edges: { l: true, r: false, t: true, b: false } }) },
    { l: true, r: false, t: true, b: false },
  );
  assert.deepEqual(
    { ...ctx.getPlacedRectEdges({ rotated: true, edges: { l: true, r: false, t: false, b: true } }) },
    { l: false, r: true, t: true, b: false },
  );

  // Krawędź okleinowana (bandW = 10) odsuwa tekst wyraźnie poza pasek kreskowania
  const fs = 16;
  const banded = ctx.getEdgeLabelLayoutMetrics(300, 260, fs, {
    bandW: 10,
    edges: { l: true, r: false, t: true, b: false },
  });
  assert.ok(banded.offL - fs * 0.5 > 10, `offL=${banded.offL} nie zostawia odstępu od okleiny 10px`);
  assert.ok(banded.offT - fs * 0.5 > 10, `offT=${banded.offT} nie zostawia odstępu od okleiny 10px`);
  assert.ok(banded.offR < banded.offL, 'krawędź bez okleiny ma mniejszy offset niż z okleiną');

  // Ciasna wysokość lub preferSinglePerAxis wyłącza duplikat na przeciwległej krawędzi
  const tight = ctx.getEdgeLabelLayoutMetrics(220, 62, 16, {
    bandW: 6,
    edges: { l: false, r: false, t: true, b: true },
  });
  assert.equal(tight.canFitTwoHorizontal, false);
  const singleAxis = ctx.getEdgeLabelLayoutMetrics(400, 400, 16, {
    bandW: 6,
    preferSinglePerAxis: true,
  });
  assert.equal(singleAxis.canFitTwoHorizontal, false);
  assert.equal(singleAxis.canFitTwoVertical, false);
});

test('resolvePartLabelLayout, drawCompactPartLabel i drawRectLabels realizują hierarchię 2+2 -> 2+1/1+2 -> 1+1 -> środek (1L / 2L)', () => {
  const dom = createMockSvgDom();
  const ctx = loadEngineSandbox({
    document: dom.document,
    svgScale: 0.62,
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    calculateFontSize: () => 14,
    getPlacedRectDisplayDims: (r) => ({
      w: r.rotated ? (r.origH || r.h) : (r.origW || r.w),
      h: r.rotated ? (r.origW || r.w) : (r.origH || r.h),
    }),
  });
  for (const fn of [
    'getPlacedRectEdges',
    'getEffectiveEdgeBandWidth',
    'resolvePartLabelLayout',
    'getEdgeLabelLayoutMetrics',
    'getEdgeLabelInnerBox',
    'getLongSideNameBox',
    'fitSingleLineLabel',
    'fitNameLabelInBox',
    'drawCompactPartLabel',
    'drawSVGDimensionsOnEdges',
    'drawRectLabels',
  ]) {
    vm.runInContext(extractFunction(ENGINE_SOURCE, fn), ctx);
  }

  // Proporcjonalna szerokość okleiny na małych formatkach
  assert.equal(ctx.getEffectiveEdgeBandWidth(200, 160, 6), 6);
  assert.ok(ctx.getEffectiveEdgeBandWidth(18, 14, 6) < 2.2);

  // Skrajnie mała formatka bez allowMicro -> false (brak nakładania)
  const microG = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const drewMicro = ctx.drawCompactPartLabel(microG, { w: 40, h: 20, origW: 40, origH: 20 }, 0, 0, 8, 5, {});
  assert.equal(drewMicro, false);
  assert.equal(dom.texts(microG).length, 0);

  // Wąska i wysoka formatka -> etykieta jednowierszowa obrócona -90°
  const tallG = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const drewTall = ctx.drawCompactPartLabel(tallG, { w: 80, h: 310, origW: 80, origH: 310 }, 0, 0, 32, 140, {});
  assert.equal(drewTall, true);
  assert.ok(tallG.children[0].attrs.transform?.includes('rotate(-90)'));

  // Formatka 100×80 na telefonie (scale ~0.145 -> 14.5×11.6 px) -> NIE może być pusta; rysuje 2 linie: 100 / 80
  const tiny100G = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const drew100 = ctx.drawCompactPartLabel(
    tiny100G,
    { w: 100, h: 80, origW: 100, origH: 80, name: 'Mała', edges: {} },
    0, 0, 14.5, 11.6,
    { isExport: false, bandW: 6, preferredFontSize: 11, minFontSize: 5.5, minMicroFontSize: 3.0, allowMicro: true },
  );
  assert.equal(drew100, true);
  assert.deepEqual(dom.texts(tiny100G).map((t) => t.textContent), ['100', '80']);

  // Pionowa 80×100 na telefonie -> również 2 linie w pionie bez obrotu (80 / 100)
  const tiny80G = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const drew80 = ctx.drawCompactPartLabel(
    tiny80G,
    { w: 80, h: 100, origW: 80, origH: 100, name: 'Mała', edges: {} },
    0, 0, 11.6, 14.5,
    { isExport: false, bandW: 6, preferredFontSize: 11, minFontSize: 5.5, minMicroFontSize: 3.0, allowMicro: true },
  );
  assert.equal(drew80, true);
  assert.deepEqual(dom.texts(tiny80G).map((t) => t.textContent), ['80', '100']);

  // Hierarchia na telefonie (scale=0.142): 340×260 i 310×300 dostają wymiary na bokach (nie na środku!)
  const phone340 = ctx.resolvePartLabelLayout(340 * 0.142, 260 * 0.142, 340, 260, {
    bandW: 6, edges: { l: true, r: true, t: true, b: true }, maxEdgeFS: 11, minDoubleFS: 8.0, minSingleFS: 6.2,
  });
  assert.equal(phone340.mode, 'edges');
  const phone310 = ctx.resolvePartLabelLayout(310 * 0.142, 300 * 0.142, 310, 300, {
    bandW: 6, edges: { l: true, r: true, t: true, b: true }, maxEdgeFS: 11, minDoubleFS: 8.0, minSingleFS: 6.2,
  });
  assert.equal(phone310.mode, 'edges');

  // PDF scale (~0.618) dla 330×120 (204×74 px) -> spokojnie mieszczą się 2 wymiary na obu bokach (2+2)
  const pdf330G = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  ctx.drawRectLabels(
    pdf330G,
    { w: 330, h: 120, origW: 330, origH: 120, name: 'Listwa', edges: { l: true, r: true, t: true, b: true } },
    0, 0, 204, 74,
    true, false, 0.618, { sheetW: 2440, sheetH: 1220 },
  );
  const t330 = dom.texts(pdf330G).map((t) => t.textContent);
  assert.equal(t330.filter((s) => s === '330').length, 2, '330×120 na PDF powinno mieć wymiar 330 na obu poziomych bokach');
  assert.equal(t330.filter((s) => s === '120').length, 2, '330×120 na PDF powinno mieć wymiar 120 na obu pionowych bokach');

  // PDF scale (~0.618) dla 160×80 (99×49 px) i 310×90 (192×56 px) -> czyste dopasowane etykiety krawędzi bez kolizji z okleiną
  const pdf160G = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  ctx.drawRectLabels(
    pdf160G,
    { w: 160, h: 80, origW: 160, origH: 80, name: 'Wypełnienie 41', edges: { l: true } },
    0, 0, 99, 49,
    true, false, 0.618, { sheetW: 2440, sheetH: 1220 },
  );
  const t160 = dom.texts(pdf160G);
  assert.ok(t160.some((t) => t.textContent === '160'));
  assert.ok(t160.some((t) => t.textContent === '80'));
  const left80Group = pdf160G.children.find((ch) => String(ch.attrs.transform || '').includes('rotate(-90)'));
  const left80X = Number(left80Group.attrs.transform.match(/translate\(([^,]+),/)[1]);
  const left80FS = Number(dom.texts(left80Group)[0].attrs['font-size']);
  assert.ok(left80X - left80FS * 0.5 > 6, 'lewa etykieta 80 na PDF musi być odsunięta poza okleinę 6px');

  // PDF scale (~0.618) dla 460×590 (285×366 px) z okleiną -> 2+2 i nazwa
  const bigG = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  ctx.drawRectLabels(
    bigG,
    { w: 460, h: 590, origW: 460, origH: 590, name: 'Wypełnienie 49', edges: { l: true, r: true, t: true, b: true } },
    0, 0, 285, 366,
    true, false, 0.618, { sheetW: 2440, sheetH: 1220 },
  );
  const bigTexts = dom.texts(bigG);
  assert.equal(bigTexts.filter((t) => t.textContent === '460').length, 2);
  assert.equal(bigTexts.filter((t) => t.textContent === '590').length, 2);
  assert.ok(bigTexts.some((t) => t.textContent === 'Wypełnienie 49'));

  // Explicit bandW: 0 jest respektowane w drawSVGDimensionsOnEdges
  const noBandG = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  ctx.drawSVGDimensionsOnEdges(
    noBandG,
    { w: 460, h: 590, origW: 460, origH: 590, edges: { l: true } },
    0, 0, 285, 366,
    true, { bandW: 0, edges: { l: true }, fontSize: 18 },
  );
  const withBandG = dom.document.createElementNS('http://www.w3.org/2000/svg', 'g');
  ctx.drawSVGDimensionsOnEdges(
    withBandG,
    { w: 460, h: 590, origW: 460, origH: 590, edges: { l: true } },
    0, 0, 285, 366,
    true, { bandW: 10, edges: { l: true }, fontSize: 18 },
  );
  const getTopY = (g) => Number(dom.texts(g).find((t) => t.textContent === '460').attrs.y);
  const getLeftX = (g) => {
    const grp = g.children.find((ch) => String(ch.attrs.transform || '').includes('rotate(-90)'));
    const m = grp.attrs.transform.match(/translate\(([^,]+),/);
    return Number(m[1]);
  };
  assert.ok(getLeftX(withBandG) > getLeftX(noBandG) + 5, 'bandW: 10 musi odsunąć etykietę bardziej niż bandW: 0');
  assert.equal(getTopY(withBandG), getTopY(noBandG));
});

test('drawSheetSVG w trybie PDF/druku zapewnia margines dla wymiarów zewnętrznych płyty 2440×1220 i rysuje 330×120 na bokach', () => {
  const dom = createMockSvgDom();
  const ctx = loadEngineSandbox({
    document: dom.document,
    svgScale: 1,
    sheetGrainEnabled: false,
    sheetGrainDirection: 'horizontal',
    clamp: (v, lo, hi) => Math.max(lo, Math.min(hi, v)),
    getColor: () => '#3b82f6',
    calculateFontSize: () => 14,
    getPlacedRectDisplayDims: (r) => ({
      w: r.rotated ? (r.origH || r.h) : (r.origW || r.w),
      h: r.rotated ? (r.origW || r.w) : (r.origH || r.h),
    }),
  });
  for (const fn of [
    'getPlacedRectEdges',
    'getEffectiveEdgeBandWidth',
    'resolvePartLabelLayout',
    'getEdgeLabelLayoutMetrics',
    'getEdgeLabelInnerBox',
    'getLongSideNameBox',
    'fitSingleLineLabel',
    'fitNameLabelInBox',
    'drawSVGEdgeBanding',
    'drawCompactPartLabel',
    'drawSVGDimensionsOnEdges',
    'drawRectLabels',
    'addWasteLabel',
    'drawSheetSVG',
  ]) {
    vm.runInContext(extractFunction(ENGINE_SOURCE, fn), ctx);
  }

  const sheet = {
    sheetW: 2440,
    sheetH: 1220,
    rects: [
      { id: 'r0', x: 0, y: 0, w: 330, h: 120, origW: 330, origH: 120, name: 'Listwa 1', edges: { l: true, r: true, t: true, b: true }, colorIndex: 0 },
      { id: 'r1', x: 340, y: 0, w: 100, h: 80, origW: 100, origH: 80, name: 'Mala', edges: {}, colorIndex: 1 },
      { id: 'r2', x: 0, y: 140, w: 460, h: 590, origW: 460, origH: 590, name: 'Wypełnienie 49', edges: { l: true, r: true, t: true, b: true }, colorIndex: 2 },
    ],
    wastes: [{ x: 470, y: 140, w: 600, h: 500 }],
  };

  for (const isPrint of [false, true]) {
    const svg = ctx.drawSheetSVG(sheet, 1600, 900, true, false, isPrint);
    const texts = dom.texts(svg);
    const hLabel = texts.find((t) => t.textContent === '1220 mm');
    const wLabel = texts.find((t) => t.textContent === '2440 mm');
    assert.ok(hLabel && wLabel, 'brakuje wymiarów zewnętrznych płyty');

    const hx = Number(hLabel.attrs.x);
    const hfs = Number(hLabel.attrs['font-size']);
    assert.equal(hLabel.attrs['dominant-baseline'], 'middle');
    assert.ok(hx - hfs * 0.5 >= 10, `isPrint=${isPrint}: etykieta 1220 mm za blisko lewej krawędzi (x=${hx}, fs=${hfs})`);

    const wy = Number(wLabel.attrs.y);
    const wfs = Number(wLabel.attrs['font-size']);
    assert.equal(wLabel.attrs['dominant-baseline'], 'middle');
    assert.ok(wy + wfs * 0.5 <= 900 - 8, `isPrint=${isPrint}: etykieta 2440 mm za blisko dolnej krawędzi (y=${wy}, fs=${wfs})`);

    const all = texts.map((t) => t.textContent);
    assert.ok(all.includes('330') && all.includes('120'), `isPrint=${isPrint}: formatka 330×120 powinna mieć wymiary na bokach`);
    assert.ok(all.includes('100') && all.includes('80'), `isPrint=${isPrint}: formatka 100×80 powinna mieć widoczne wymiary`);
    assert.ok(all.includes('460') && all.includes('590'), `isPrint=${isPrint}: duża formatka 460×590 powinna mieć wymiary na krawędziach`);
  }
});

test('estimateSawCycleTimeSeconds i computeSolutionCycleTimeSec liczą czas cyklu oraz rabat cięcia pakietowego', () => {
  const ctx = loadEngineSandbox();
  vm.runInContext(
    [
      'const DEFAULT_SAW_MACHINE_MODEL = Object.freeze({ cutSpeedMmPerSec: 180, returnOverheadSec: 2.5, setupSec: 4.0, rotationSec: 6.0, sheetLoadSec: 15.0 });',
      extractFunction(ENGINE_SOURCE, 'resolveSawMachineModel'),
      extractFunction(ENGINE_SOURCE, 'estimateSawCycleTimeSeconds'),
      extractFunction(ENGINE_SOURCE, 'computeSolutionCycleTimeSec'),
    ].join('\n\n'),
    ctx,
  );
  const single = ctx.estimateSawCycleTimeSeconds({ cutLengthMm: 18000, steps: 10, setups: 4, directionChanges: 2, sheetCount: 4, stackDivisor: 1 });
  const stacked = ctx.estimateSawCycleTimeSeconds({ cutLengthMm: 18000, steps: 10, setups: 4, directionChanges: 2, sheetCount: 4, stackDivisor: 2 });
  assert.ok(single > 150, `oczekiwano realistycznego czasu cyklu, otrzymano ${single}`);
  assert.ok(stacked < single, 'cięcie pakietowe (stackDivisor > 1) musi skracać czas załadunku');
});

test('computeSolutionEconomicCost obsługuje remnantValuePct oraz sawHourlyRate', () => {
  const ctx = loadEngineSandbox();
  vm.runInContext(
    [
      'const DEFAULT_SAW_MACHINE_MODEL = Object.freeze({ cutSpeedMmPerSec: 180, returnOverheadSec: 2.5, setupSec: 4.0, rotationSec: 6.0, sheetLoadSec: 15.0 });',
      extractFunction(ENGINE_SOURCE, 'resolveSawMachineModel'),
      extractFunction(ENGINE_SOURCE, 'estimateSawCycleTimeSeconds'),
      extractFunction(ENGINE_SOURCE, 'computeSolutionCycleTimeSec'),
      extractFunction(ENGINE_SOURCE, 'computeSolutionEconomicCost'),
    ].join('\n\n'),
    ctx,
  );
  const result = {
    sheets: [
      {
        sheetW: 2000,
        sheetH: 1000,
        cutPlan: { steps: [{ lengthMm: 2000, direction: 'horizontal' }] },
        wastes: [
          { w: 1000, h: 1000, type: 'usable' }, // 1 m² usable
          { w: 1000, h: 200, type: 'scrap' },   // scrap — brak kredytu
        ],
      },
    ],
    totalCutSteps: 1,
    totalSetups: 1,
    totalDirectionChanges: 0,
    totalCutLengthMm: 2000,
    skipped: 0,
  };
  const eco = ctx.computeSolutionEconomicCost(result, {
    sheetPriceMode: 'm2',
    sheetPrice: 100,
    remnantValuePct: 50,
    sawHourlyRate: 120,
    currency: 'PLN',
  });
  assert.equal(eco.materialCost, 200);
  assert.equal(eco.remnantCredit, 50); // 1 m² * (100 * 50%)
  assert.ok(eco.machineTimeCost > 0, 'machineTimeCost powinien być dodatni przy sawHourlyRate > 0');
  assert.equal(eco.totalCost, Math.round((eco.materialCost + eco.cutCost - eco.remnantCredit) * 100) / 100);
});

test('compareCarpenterPreference stawia metryki maszyny (kierunki/ustawienia/kroki) przed heurystyką stripMix', () => {
  const { compareCarpenterPreference } = loadEngineSandbox();
  const slowerTidy = {
    sheets: [{ sheetW: 2800, sheetH: 2070 }],
    panelSawPenalty: 0,
    nonStrictSheetCount: 0,
    strictSheetCount: 1,
    stripMixPenalty: 0,
    directionChanges: 5,
    setups: 8,
    cutSteps: 16,
    cutLengthMm: 14000,
    wasteArea: 500000,
  };
  const fasterSlightMix = {
    ...slowerTidy,
    stripMixPenalty: 0.4,
    directionChanges: 2,
    setups: 4,
    cutSteps: 10,
    cutLengthMm: 9500,
  };
  assert.equal(compareCarpenterPreference(slowerTidy, fasterSlightMix), 1);
});

test('komparator celu waste stosuje względne EPS_AREA i nie robi sieczki dla 2 cm²', () => {
  const ctx = loadEngineSandbox({
    getOptimizationTarget: () => 'waste',
    isCarpenterFirstOptimizationTarget: () => false,
    getSolverFamilyPriority: () => 0,
    computeOptimizationCompositeScore: () => 0,
    computeResultFamilyCohesionMetrics: (r) => ({ orientationSplits: r.orientSplits || 0, familyBandSplits: r.bandSplits || 0, wasteCount: r.wasteCount || 0 }),
    DEFAULT_SAW_MACHINE_MODEL: { cutSpeedMmPerSec: 180, returnOverheadSec: 2.5, setupSec: 4.0, rotationSec: 6.0, sheetLoadSec: 15.0 },
  });
  vm.runInContext(
    [
      extractFunction(ENGINE_SOURCE, 'resolveSawMachineModel'),
      extractFunction(ENGINE_SOURCE, 'estimateSawCycleTimeSeconds'),
      extractFunction(ENGINE_SOURCE, 'computeSolutionCycleTimeSec'),
      extractFunction(ENGINE_SOURCE, 'compareStrict2StageResults'),
    ].join('\n\n'),
    ctx,
  );
  const sliverSavedButChopped = {
    label: 'chopped',
    skipped: 0,
    sheets: [{ sheetW: 2800, sheetH: 2070 }],
    totalScrapArea: 500000,
    totalWasteArea: 500000,
    largestUsableRemnantArea: 120000,
    wasteCount: 8,
    orientSplits: 2,
    bandSplits: 2,
    totalCutSteps: 22,
  };
  const cleanBigRemnant = {
    label: 'clean',
    skipped: 0,
    sheets: [{ sheetW: 2800, sheetH: 2070 }],
    totalScrapArea: 500200, // +2 cm² na płycie 57 960 cm² -> w ramach tolerancji 0.15%!
    totalWasteArea: 500200,
    largestUsableRemnantArea: 420000,
    wasteCount: 2,
    orientSplits: 0,
    bandSplits: 0,
    totalCutSteps: 9,
  };
  assert.equal(ctx.compareStrict2StageResults(sliverSavedButChopped, cleanBigRemnant).label, 'clean');
});



