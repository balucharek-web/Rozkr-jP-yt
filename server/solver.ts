import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ENGINE_PATH = path.resolve(__dirname, 'engine', 'optimizer-engine.js');
const SOLVER_TIMEOUT_MS = 60_000;

export interface SolverRequestPayload {
  context?: Record<string, unknown>;
  items: unknown[];
  availableSheets: unknown[];
  existingSheets?: unknown[];
  kerf: number;
  options?: Record<string, unknown>;
}

interface PendingJob {
  requestId: string;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: NodeJS.Timeout;
}

let cachedWorkerBootstrapCode: string | null = null;
let workerInstance: Worker | null = null;
let workerBusy = false;
let requestSeq = 0;
const jobQueue: {
  payload: SolverRequestPayload;
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}[] = [];
let activeJob: PendingJob | null = null;

function buildWorkerBootstrapCode(): string {
  if (cachedWorkerBootstrapCode) return cachedWorkerBootstrapCode;
  const engineSource = fs.readFileSync(ENGINE_PATH, 'utf8');
  cachedWorkerBootstrapCode = `
'use strict';
const { parentPort } = require('node:worker_threads');
const { performance } = require('node:perf_hooks');

globalThis.self = globalThis;
globalThis.window = globalThis;
globalThis.performance = globalThis.performance || performance;

function createWorkerDomStubNode() {
  let textValue = '';
  return {
    tagName: 'DIV',
    style: {},
    classList: { add(){}, remove(){}, toggle(){ return false; }, contains(){ return false; } },
    appendChild(){},
    removeChild(){},
    remove(){},
    setAttribute(){},
    getAttribute(){ return null; },
    addEventListener(){},
    removeEventListener(){},
    dispatchEvent(){ return true; },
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

globalThis.document = {
  readyState: 'complete',
  activeElement: null,
  body: createWorkerDomStubNode(),
  addEventListener(){},
  removeEventListener(){},
  dispatchEvent(){ return true; },
  getElementById(){ return null; },
  querySelector(){ return null; },
  querySelectorAll(){ return []; },
  createElement(){ return createWorkerDomStubNode(); },
  createElementNS(){ return createWorkerDomStubNode(); }
};
globalThis.alert = function(message) { throw new Error(String(message || 'alert() is not available on server')); };
globalThis.confirm = function() { return false; };
globalThis.requestAnimationFrame = function(cb) { return setTimeout(() => cb(Date.now()), 0); };
globalThis.cancelAnimationFrame = function(h) { clearTimeout(h); };
globalThis.CustomEvent = globalThis.CustomEvent || function CustomEvent(type, params) {
  return { type, detail: params && params.detail };
};

${engineSource}

parentPort.on('message', function(data) {
  if (!data || data.type !== 'solve') return;
  const requestId = data.requestId;
  const startedAt = performance.now();
  const previousContext = typeof captureOptimizationBenchmarkContext === 'function'
    ? captureOptimizationBenchmarkContext()
    : null;
  try {
    if (data.context && typeof restoreOptimizationBenchmarkContext === 'function') {
      restoreOptimizationBenchmarkContext(data.context);
    }
    const kerf = parseDim(data.kerf, 0);
    let result = tryBuildPreservedLayoutResult(
      Array.isArray(data.items) ? data.items : [],
      Array.isArray(data.availableSheets) ? data.availableSheets : [],
      Array.isArray(data.existingSheets) ? data.existingSheets : [],
      kerf,
      data.options || {}
    );
    if (!result) {
      result = optimizeForMultipleSheets(
        Array.isArray(data.items) ? data.items : [],
        Array.isArray(data.availableSheets) ? data.availableSheets : [],
        kerf,
        data.options || {}
      );
    }
    result = finalizeOptimizationResultForDisplay(result, kerf);
    parentPort.postMessage({
      type: 'solve-result',
      requestId,
      result,
      durationMs: roundDim(performance.now() - startedAt)
    });
  } catch (error) {
    parentPort.postMessage({
      type: 'solve-error',
      requestId,
      error: error && error.message ? error.message : String(error)
    });
  } finally {
    if (previousContext && typeof restoreOptimizationBenchmarkContext === 'function') {
      restoreOptimizationBenchmarkContext(previousContext);
    }
  }
});
`;
  return cachedWorkerBootstrapCode;
}

function resetWorker(): void {
  if (workerInstance) {
    try {
      void workerInstance.terminate();
    } catch {
      /* ignore */
    }
    workerInstance = null;
  }
  workerBusy = false;
}

function ensureWorker(): Worker {
  if (workerInstance) return workerInstance;
  const worker = new Worker(buildWorkerBootstrapCode(), { eval: true });
  worker.on('message', (msg: { type?: string; requestId?: string; result?: unknown; error?: string }) => {
    if (!activeJob || msg.requestId !== activeJob.requestId) return;
    const job = activeJob;
    activeJob = null;
    clearTimeout(job.timer);
    workerBusy = false;
    if (msg.type === 'solve-result') {
      job.resolve(msg.result);
    } else {
      job.reject(new Error(msg.error || 'Błąd silnika rozkroju na serwerze.'));
    }
    processNextJob();
  });
  worker.on('error', (err) => {
    const job = activeJob;
    activeJob = null;
    if (job) {
      clearTimeout(job.timer);
      job.reject(err instanceof Error ? err : new Error(String(err)));
    }
    resetWorker();
    processNextJob();
  });
  worker.on('exit', (code) => {
    if (code !== 0 && activeJob) {
      const job = activeJob;
      activeJob = null;
      clearTimeout(job.timer);
      job.reject(new Error('Proces silnika rozkroju został przerwany.'));
    }
    workerInstance = null;
    workerBusy = false;
    processNextJob();
  });
  workerInstance = worker;
  return worker;
}

function processNextJob(): void {
  if (workerBusy || jobQueue.length === 0) return;
  const next = jobQueue.shift()!;
  workerBusy = true;
  const requestId = `srv-solve-${++requestSeq}`;
  const timer = setTimeout(() => {
    if (activeJob && activeJob.requestId === requestId) {
      const job = activeJob;
      activeJob = null;
      resetWorker();
      job.reject(new Error('Obliczenia na serwerze przekroczyły limit czasu (60 s).'));
      processNextJob();
    }
  }, SOLVER_TIMEOUT_MS);

  activeJob = {
    requestId,
    resolve: next.resolve,
    reject: next.reject,
    timer,
  };

  try {
    ensureWorker().postMessage({
      type: 'solve',
      requestId,
      context: next.payload.context || null,
      items: next.payload.items,
      availableSheets: next.payload.availableSheets,
      existingSheets: next.payload.existingSheets || [],
      kerf: next.payload.kerf,
      options: next.payload.options || {},
    });
  } catch (err) {
    if (activeJob && activeJob.requestId === requestId) {
      activeJob = null;
      clearTimeout(timer);
    }
    resetWorker();
    next.reject(err instanceof Error ? err : new Error(String(err)));
    processNextJob();
  }
}

export function runServerOptimization(payload: SolverRequestPayload): Promise<unknown> {
  if (jobQueue.length >= 20) {
    return Promise.reject(new Error('Serwer obliczeń jest chwilowo przeciążony. Spróbuj za chwilę.'));
  }
  return new Promise((resolve, reject) => {
    jobQueue.push({ payload, resolve, reject });
    processNextJob();
  });
}
