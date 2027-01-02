import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

const ENGINE_PATH = path.resolve(import.meta.dirname, '../public/js/optimizer-engine.js');
const ENGINE_SOURCE = fs.readFileSync(ENGINE_PATH, 'utf8');

function loadFullEngine() {
  const noop = () => {};
  const makeStubEl = () => ({
    value: '', checked: false, textContent: '', innerHTML: '', className: '',
    style: {}, dataset: {},
    classList: { add: noop, remove: noop, toggle: noop, contains: () => false },
    addEventListener: noop, removeEventListener: noop, appendChild: noop, removeChild: noop,
    querySelector: () => null, querySelectorAll: () => [], closest: () => null,
    setAttribute: noop, getAttribute: () => null, focus: noop, select: noop, setSelectionRange: noop,
    getBoundingClientRect: () => ({ x: 0, y: 0, width: 1000, height: 600, top: 0, left: 0, right: 1000, bottom: 600 }),
    clientWidth: 1000, clientHeight: 600,
  });
  const doc = {
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [],
    createElement: makeStubEl, createElementNS: makeStubEl,
    addEventListener: noop, removeEventListener: noop,
    body: makeStubEl(), documentElement: makeStubEl(), activeElement: null,
  };
  const sandbox = {
    console: { log: noop, warn: noop, error: noop, info: noop },
    Math, Number, String, Boolean, Array, Object, Set, Map, WeakMap, WeakSet,
    JSON, Date, RegExp, Error, TypeError, RangeError, Float64Array, Int32Array, Uint8Array,
    Promise, parseInt, parseFloat, isNaN, isFinite,
    performance: { now: () => Date.now() },
    setTimeout: () => 0, clearTimeout: noop, setInterval: () => 0, clearInterval: noop,
    requestAnimationFrame: noop, cancelAnimationFrame: noop, structuredClone,
    localStorage: { getItem: () => null, setItem: noop, removeItem: noop },
    navigator: { userAgent: 'node-benchmark' },
    location: { href: 'http://localhost/', protocol: 'http:', origin: 'http://localhost' },
    CustomEvent: class CustomEvent { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
    Event: class Event { constructor(type) { this.type = type; } },
    Blob: class Blob {}, URL: { createObjectURL: () => '', revokeObjectURL: noop },
    document: doc, window: null, globalThis: null, self: null,
    fetch: () => Promise.resolve({ ok: false, text: () => Promise.resolve('') }),
    addEventListener: noop, removeEventListener: noop, dispatchEvent: noop,
    devicePixelRatio: 1, innerWidth: 1280, innerHeight: 800,
    matchMedia: () => ({ matches: false, addEventListener: noop, removeEventListener: noop }),
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(ENGINE_SOURCE, sandbox);
  return sandbox;
}

function expandItems(defs) {
  const items = [];
  let id = 1;
  for (const d of defs) {
    for (let i = 0; i < d.q; i++) {
      items.push({
        id: `it_${id++}`,
        w: d.w,
        h: d.h,
        origW: d.w,
        origH: d.h,
        name: d.name || `${d.w}x${d.h}`,
        grain: d.grain || 'any',
        edges: {},
      });
    }
  }
  return items;
}

function expandSheets(defs) {
  const sheets = [];
  let id = 1;
  for (const d of defs) {
    for (let i = 0; i < d.q; i++) {
      sheets.push({
        id: `sh_${id++}`,
        w: d.w,
        h: d.h,
        qty: 1,
        name: d.name || `${d.w}x${d.h} #${i + 1}`,
        type: d.type || 'main',
      });
    }
  }
  return sheets;
}

const BENCHMARKS = [
  {
    name: 'small-wardrobe',
    kerf: 3, trim: 10, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 4 }],
    items: [
      { w: 2100, h: 600, q: 2, name: 'Bok' },
      { w: 800, h: 600, q: 4, name: 'Półka' },
      { w: 2050, h: 450, q: 2, name: 'Front' },
      { w: 764, h: 550, q: 4, name: 'Półka wewn.' },
      { w: 764, h: 100, q: 4, name: 'Cokół' },
    ],
  },
  {
    name: 'kitchen-carcass-31',
    kerf: 3, trim: 10, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 3 }],
    items: [
      { w: 510, h: 60, q: 10, name: '510x60' },
      { w: 350, h: 80, q: 9, name: '350x80' },
      { w: 550, h: 550, q: 1, name: 'Listwa 58' },
      { w: 240, h: 230, q: 4, name: '240x230' },
      { w: 780, h: 460, q: 4, name: 'Front 93' },
      { w: 990, h: 460, q: 3, name: 'Wypelnienie 1' },
    ],
  },
  {
    name: 'kitchen-grain-24',
    kerf: 3.2, trim: 10, grain: true, grainDir: 'horizontal',
    sheets: [{ w: 2800, h: 2070, q: 6 }],
    items: [
      { w: 720, h: 596, q: 6, grain: 'horizontal', name: 'Front dolny' },
      { w: 720, h: 396, q: 4, grain: 'horizontal', name: 'Front górny' },
      { w: 720, h: 496, q: 4, grain: 'horizontal', name: 'Front śr.' },
      { w: 564, h: 210, q: 6, grain: 'any', name: 'Szuflada' },
      { w: 1200, h: 580, q: 2, grain: 'horizontal', name: 'Panel wys.' },
      { w: 900, h: 120, q: 2, grain: 'horizontal', name: 'Maskownica' },
    ],
  },
  {
    name: 'tight-batch-repeat',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 8 }],
    items: [
      { w: 920, h: 680, q: 10, name: 'A' },
      { w: 850, h: 510, q: 10, name: 'B' },
      { w: 620, h: 440, q: 10, name: 'C' },
      { w: 480, h: 310, q: 10, name: 'D' },
    ],
  },
  {
    name: 'high-variety-unique',
    kerf: 3, trim: 5, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 6 }],
    items: [
      { w: 1410, h: 630, q: 1 }, { w: 1320, h: 590, q: 1 }, { w: 1180, h: 710, q: 1 },
      { w: 1040, h: 540, q: 1 }, { w: 980, h: 660, q: 1 }, { w: 910, h: 490, q: 1 },
      { w: 870, h: 580, q: 1 }, { w: 820, h: 430, q: 1 }, { w: 760, h: 620, q: 1 },
      { w: 730, h: 390, q: 1 }, { w: 690, h: 520, q: 1 }, { w: 650, h: 470, q: 1 },
      { w: 610, h: 340, q: 1 }, { w: 580, h: 410, q: 1 }, { w: 540, h: 290, q: 1 },
      { w: 510, h: 370, q: 1 }, { w: 490, h: 260, q: 1 }, { w: 460, h: 320, q: 1 },
      { w: 430, h: 240, q: 1 }, { w: 410, h: 280, q: 1 }, { w: 390, h: 210, q: 1 },
      { w: 360, h: 190, q: 1 }, { w: 340, h: 250, q: 1 }, { w: 310, h: 170, q: 1 },
      { w: 280, h: 220, q: 1 }, { w: 250, h: 150, q: 1 },
    ],
  },
  {
    name: 'mixed-sheets-pool',
    kerf: 3, trim: 0, grain: false,
    sheets: [
      { w: 2800, h: 2070, q: 2, type: 'full' },
      { w: 1400, h: 2070, q: 3, type: 'half' },
      { w: 1000, h: 1000, q: 2, type: 'remnant' },
    ],
    items: [
      { w: 1250, h: 650, q: 4, name: 'Bok' },
      { w: 900, h: 580, q: 6, name: 'Półka' },
      { w: 720, h: 450, q: 8, name: 'Front' },
      { w: 480, h: 360, q: 10, name: 'Wkład' },
    ],
  },
  {
    name: 'tiny-and-huge',
    kerf: 3, trim: 10, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 6 }],
    items: [
      { w: 2400, h: 620, q: 4, name: 'Bok duży' },
      { w: 760, h: 580, q: 4, name: 'Dno' },
      { w: 560, h: 100, q: 12, name: 'Trawers' },
      { w: 380, h: 90, q: 12, name: 'Cokół mały' },
    ],
  },
  {
    name: 'long-strips-shelf',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 4 }],
    items: [
      { w: 2400, h: 120, q: 10, name: 'Listwa długa' },
      { w: 1800, h: 150, q: 10, name: 'Listwa śr.' },
      { w: 900, h: 300, q: 10, name: 'Półka wąska' },
      { w: 600, h: 240, q: 6, name: 'Krótka' },
    ],
  },
  {
    name: 'tight-2sheet-puzzle',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 4 }],
    // Total area ~10.67 m² vs 2 * 5.796 = 11.59 m² (~92% fill!)
    items: [
      { w: 1380, h: 1020, q: 2, name: 'Panel XL' },
      { w: 1380, h: 680, q: 4, name: 'Bok L' },
      { w: 910, h: 560, q: 4, name: 'Półka M' },
      { w: 690, h: 520, q: 4, name: 'Front S' },
      { w: 560, h: 280, q: 4, name: 'Listwa' },
    ],
  },
  {
    name: 'tight-3sheet-csp',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 6 }],
    // ~91% fill of 3 sheets
    items: [
      { w: 1100, h: 720, q: 6, name: 'A' },
      { w: 980, h: 540, q: 8, name: 'B' },
      { w: 740, h: 480, q: 8, name: 'C' },
      { w: 560, h: 380, q: 8, name: 'D' },
      { w: 420, h: 260, q: 10, name: 'E' },
    ],
  },
  {
    name: 'large-workshop-60',
    kerf: 3.2, trim: 10, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 12 }],
    items: [
      { w: 1200, h: 600, q: 6 },
      { w: 900, h: 560, q: 8 },
      { w: 780, h: 480, q: 8 },
      { w: 720, h: 396, q: 8 },
      { w: 600, h: 450, q: 8 },
      { w: 540, h: 220, q: 8 },
      { w: 460, h: 180, q: 8 },
      { w: 350, h: 120, q: 6 },
    ],
  },
  {
    name: 'exact-fit-3sheet',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 5 }],
    // ~98.8% fill of 3 sheets (3 proven feasible)
    items: [
      { w: 1398, h: 1033, q: 12, name: 'Q' },
    ],
  },
  {
    name: 'awful-1d-2sheet',
    kerf: 3, trim: 0, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 4 }],
    // Classic 91.7% fill 2-sheet strip puzzle
    items: [
      { w: 1500, h: 1020, q: 2, name: 'Big' },
      { w: 1290, h: 1020, q: 2, name: 'Mate' },
      { w: 1390, h: 1020, q: 2, name: 'Half' },
      { w: 690, h: 1020, q: 2, name: 'Small' },
    ],
  },
  {
    name: 'hard-4sheet-95pct',
    kerf: 3, trim: 10, grain: false,
    sheets: [{ w: 2800, h: 2070, q: 8 }],
    // Tight 4-sheet fill (~94%) with mixed awkward dimensions
    items: [
      { w: 1380, h: 990, q: 4, name: 'XL' },
      { w: 1180, h: 790, q: 6, name: 'L' },
      { w: 940, h: 680, q: 6, name: 'M' },
      { w: 720, h: 520, q: 8, name: 'S' },
      { w: 580, h: 410, q: 10, name: 'XS' },
      { w: 410, h: 310, q: 10, name: 'XXS' },
    ],
  },
  {
    name: 'hard-5sheet-grain',
    kerf: 3.2, trim: 10, grain: true, grainDir: 'horizontal',
    sheets: [{ w: 2800, h: 2070, q: 10 }],
    // High-variety grained kitchen/wardrobe order (~90% of 5 sheets)
    items: [
      { w: 2050, h: 580, q: 4, grain: 'horizontal', name: 'Bok szafy' },
      { w: 1420, h: 596, q: 4, grain: 'horizontal', name: 'Front wys.' },
      { w: 980, h: 560, q: 6, grain: 'horizontal', name: 'Drzwi' },
      { w: 760, h: 520, q: 8, grain: 'horizontal', name: 'Front' },
      { w: 690, h: 440, q: 8, grain: 'horizontal', name: 'Klap' },
      { w: 580, h: 260, q: 12, grain: 'any', name: 'Szuflada' },
      { w: 490, h: 320, q: 10, grain: 'horizontal', name: 'Wstawka' },
    ],
  },
];

const targetArg = process.argv.find((a) => a.startsWith('--target='));
const targets = targetArg ? targetArg.slice(9).split(',') : ['sheets'];
const strictArg = process.argv.find((a) => a.startsWith('--strict='));
const strictModes = strictArg ? strictArg.slice(9).split(',').map((v) => v === 'true') : [false, true];
const modeArg = process.argv.find((a) => a.startsWith('--mode='));
const optMode = modeArg ? modeArg.slice(7) : 'standard';

const ctx = loadFullEngine();
let totalSheetsAll = 0;
let totalGapAll = 0;
let totalSkippedAll = 0;
let totalWasteM2All = 0;
let totalScrapM2All = 0;
let totalCutsAll = 0;
let totalCycleSecAll = 0;
let totalMsAll = 0;
let totalFeasErrs = 0;

const rows = [];
for (const target of targets) {
  for (const strict of strictModes) {
    for (const job of BENCHMARKS) {
      vm.runInContext(`
        sheetTrimMm = ${job.trim};
        sheetTrimPerEdge = { l: ${job.trim}, r: ${job.trim}, t: ${job.trim}, b: ${job.trim} };
        sheetGrainEnabled = ${Boolean(job.grain)};
        sheetGrainDirection = '${job.grainDir || 'horizontal'}';
        panelSawStrict2Stage = ${strict};
        cutAlgorithmMode = '${strict ? 'strict-2stage' : 'cutlist-multi'}';
        optimizationTarget = '${target}';
        usableWasteMinW = 80;
        usableWasteMinH = 300;
        autoWorkshopThresholds = true;
      `, ctx);

      const t0 = Date.now();
      const res = ctx.optimizeForMultipleSheets(expandItems(job.items), expandSheets(job.sheets), job.kerf, {
        silent: true,
        mode: optMode,
      });
      const ms = Date.now() - t0;

      const sheetsUsed = res.sheets.length;
      const lb = res.lowerBoundSheets || 0;
      const lpLb = res.lpLowerBoundSheets || 0;
      const lpEst = res.lpHeuristicEstimateSheets || 0;
      const bestLb = Math.max(lb, lpLb);
      const gap = res.skipped === 0 && bestLb > 0 ? Math.max(0, sheetsUsed - bestLb) : -1;
      const wasteM2 = (res.totalWasteArea || 0) / 1e6;
      const scrapM2 = (res.totalScrapArea || 0) / 1e6;
      const cuts = res.totalCutSteps || 0;
      const cycleSec = res.estimatedCycleTimeSec || 0;
      const coh = ctx.computeResultFamilyCohesionMetrics(res);
      const feasErrs = res.sheets.reduce(
        (sum, sh) => sum + ctx.validateSheetPhysicalFeasibility(sh, job.kerf, { requireGuillotinePlan: true }).length,
        0,
      );
      const rem = res.largestUsableRemnantDims || { w: 0, h: 0 };

      totalSheetsAll += sheetsUsed;
      totalGapAll += gap > 0 ? gap : 0;
      totalSkippedAll += res.skipped || 0;
      totalWasteM2All += wasteM2;
      totalScrapM2All += scrapM2;
      totalCutsAll += cuts;
      totalCycleSecAll += cycleSec;
      totalMsAll += ms;
      totalFeasErrs += feasErrs;

      const rowObj = {
        target,
        strict: strict ? '2st' : 'cut',
        job: job.name,
        sheets: sheetsUsed,
        LB: bestLb,
        lpEst,
        gap,
        skip: res.skipped || 0,
        util: `${res.utilization}%`,
        wasteM2: wasteM2.toFixed(2),
        scrapM2: scrapM2.toFixed(2),
        cuts,
        sec: Math.round(cycleSec),
        rem: `${Math.round(rem.w)}x${Math.round(rem.h)}`,
        splits: `${coh.orientationSplits}/${coh.familyBandSplits}`,
        strat: (res.searchKey || '').slice(0, 22),
        ms,
        err: feasErrs,
      };
      rows.push(rowObj);
      console.log(
        `${rowObj.strict} | ${rowObj.job.padEnd(20)} | sh=${rowObj.sheets}/${rowObj.LB}(lpE=${rowObj.lpEst}) (gap=${rowObj.gap}, skip=${rowObj.skip}) | util=${rowObj.util.padStart(5)} | w=${rowObj.wasteM2}m²(sc=${rowObj.scrapM2}) | cuts=${String(rowObj.cuts).padStart(3)} | ${String(rowObj.sec).padStart(3)}s | rem=${rowObj.rem.padEnd(9)} | spl=${rowObj.splits} | ${rowObj.strat.padEnd(22)} | ${rowObj.ms}ms | err=${rowObj.err}`
      );
    }
  }
}

console.log(
  `SUMMARY mode=${optMode} targets=${targets.join(',')} | totalSheets=${totalSheetsAll} | totalGap=${totalGapAll} | skipped=${totalSkippedAll} | wasteM2=${totalWasteM2All.toFixed(2)} | scrapM2=${totalScrapM2All.toFixed(2)} | cuts=${totalCutsAll} | cycleSec=${Math.round(totalCycleSecAll)} | feasErrs=${totalFeasErrs} | totalMs=${totalMsAll}`
);
