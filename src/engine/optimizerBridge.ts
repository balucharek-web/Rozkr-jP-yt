import type { CutlistEngineBridge, TrimPerEdge } from '../types/cutlist';
import type { Material } from '../types/project';

type CalculateFn = (options?: Record<string, unknown>) => Promise<unknown> | unknown;

export interface EngineGlobalFunctions {
  calculate?: CalculateFn;
  __origCutlistCalculate?: CalculateFn;
  hasValidCalculationInputsForGate?: () => boolean;
  loadSample?: () => void;
  clearAll?: () => void;
  exportPDF?: () => void;
  exportPNG?: () => void;
  printSheet?: () => void;
  handleOptimizationModeChange?: (value: string) => void;
  toggleSheetGrainUI?: () => void;
  setSheetGrain?: (dir: 'horizontal' | 'vertical') => void;
  updateSheetDraftField?: (rowId: string, field: 'w' | 'h' | 'qty', value: string) => void;
  finalizeSheetDraftRow?: (rowId: string) => void;
  handleSheetDraftKeydown?: (event: KeyboardEvent, rowId: string) => void;
  startManualCutPlanEdit?: () => void;
  acceptManualCutPlanEdit?: () => void;
  toggleDisableCutPlan?: () => void;
  CutlistProBridge?: CutlistEngineBridge;
  __edgeThicknessMm?: number;
  __trimPerEdge?: TrimPerEdge;
  __usableWasteMinW?: number;
  __usableWasteMinH?: number;
  __autoWorkshopThresholds?: boolean;
  __solverCosts?: Record<string, unknown> | null;
  __optimizerEngineScriptPromise?: Promise<boolean>;
}

declare global {
  interface Window extends EngineGlobalFunctions {}
}

let activeGateCheck: (() => boolean) | null = null;
let activeAuthRequiredHandler: ((pendingArgs: Record<string, unknown> | undefined) => void) | null = null;
let gateInstalled = false;

export function getEngineBridge(): CutlistEngineBridge | null {
  return window.CutlistProBridge ?? null;
}

export function setEngineEdgeThickness(mm: number): void {
  window.__edgeThicknessMm = Math.max(0, Number(mm) || 0);
}

export function setEngineTrimPerEdge(trim: TrimPerEdge): void {
  window.__trimPerEdge = {
    l: Math.max(0, Number(trim.l) || 0),
    r: Math.max(0, Number(trim.r) || 0),
    t: Math.max(0, Number(trim.t) || 0),
    b: Math.max(0, Number(trim.b) || 0),
  };
}

export function syncEngineGlobalsFromMaterial(material: Material): void {
  setEngineEdgeThickness(Number(material.state?.edgeThicknessMm ?? 0));
  setEngineTrimPerEdge(material.state?.trimPerEdge ?? { l: 0, r: 0, t: 0, b: 0 });
}

export function installCalculateAuthGate(
  canCalculate: () => boolean,
  onRequireAuth: (pendingOptions: Record<string, unknown> | undefined) => void,
): void {
  activeGateCheck = canCalculate;
  activeAuthRequiredHandler = onRequireAuth;

  if (gateInstalled || typeof window.calculate !== 'function') return;
  const original = window.__origCutlistCalculate ?? window.calculate;
  window.__origCutlistCalculate = original;
  gateInstalled = true;

  window.calculate = async (options?: Record<string, unknown>) => {
    if (typeof window.hasValidCalculationInputsForGate === 'function' && !window.hasValidCalculationInputsForGate()) {
      return;
    }
    if (activeGateCheck && !activeGateCheck()) {
      activeAuthRequiredHandler?.(options);
      return;
    }
    return original(options);
  };
}

export function runOriginalCalculate(options?: Record<string, unknown>): void {
  const fn = window.__origCutlistCalculate ?? window.calculate;
  if (typeof fn === 'function') {
    void fn(options);
  }
}

export function callEngineFn<K extends keyof EngineGlobalFunctions>(
  name: K,
  ...args: EngineGlobalFunctions[K] extends ((...a: infer P) => unknown) | undefined ? P : never
): void {
  const fn = window[name];
  if (typeof fn === 'function') {
    (fn as (...a: unknown[]) => unknown)(...args);
  }
}

export function loadOptimizerEngine(): Promise<boolean> {
  if (window.CutlistProBridge) {
    return Promise.resolve(true);
  }
  if (window.__optimizerEngineScriptPromise) {
    return window.__optimizerEngineScriptPromise;
  }

  window.__optimizerEngineScriptPromise = new Promise<boolean>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-optimizer-engine="true"]');
    if (existing) {
      if (window.CutlistProBridge) {
        resolve(true);
        return;
      }
      existing.addEventListener('load', () => resolve(Boolean(window.CutlistProBridge)), { once: true });
      existing.addEventListener('error', () => reject(new Error('Nie udało się wczytać silnika rozkroju.')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = './js/optimizer-engine.js';
    script.async = false;
    script.dataset.optimizerEngine = 'true';
    script.onload = () => {
      if (document.readyState !== 'loading') {
        document.dispatchEvent(new Event('DOMContentLoaded', { bubbles: true }));
      }
      resolve(Boolean(window.CutlistProBridge));
    };
    script.onerror = () => {
      window.__optimizerEngineScriptPromise = undefined;
      reject(new Error('Nie udało się wczytać silnika rozkroju.'));
    };
    document.body.appendChild(script);
  });

  return window.__optimizerEngineScriptPromise;
}
