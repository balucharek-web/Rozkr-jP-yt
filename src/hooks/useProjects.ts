import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDefaultCosts,
  downloadTextFile,
  generateId,
  slugify,
} from '../config/constants';
import {
  getEngineBridge,
  setEngineEdgeThickness,
  setEngineTrimPerEdge,
  syncEngineGlobalsFromMaterial,
} from '../engine/optimizerBridge';
import { cutlistFirebaseBridge, type RawProjectInput } from '../firebase';
import {
  createMaterial,
  createProject,
  duplicateProjectRecord,
  loadLocalProjects,
  mergeProjectLists,
  saveLocalProjects,
  setLastProjectId,
} from '../services/projectStorage';
import type { AuthUser } from '../types/auth';
import type { OptimizationTarget, SummaryStats, TrimPerEdge } from '../types/cutlist';
import type { Material, MaterialCosts, Project } from '../types/project';

const EMPTY_STATS: SummaryStats = {
  sheetsCount: 0,
  sheetAreaM2: 0,
  usedAreaM2: 0,
  wasteAreaM2: 0,
  utilizationPct: 0,
  cutsCount: 0,
  cutLengthM: 0,
  edgeMm: 0,
  edgeM: 0,
  totalQty: 0,
  skipped: 0,
};

const EMPTY_TRIM: TrimPerEdge = { l: 0, r: 0, t: 0, b: 0 };

function resolveActiveMaterial(project: Project, matId: string): Material {
  return project.materials.find((m) => m.id === matId) || project.materials[0];
}

function projectHasContent(project: Project): boolean {
  return (project.materials || []).some(
    (mat) =>
      (mat.state?.itemGroups?.length ?? 0) > 0 ||
      (mat.state?.availableSheets?.length ?? 0) > 0,
  );
}

function readOpenProjectIdFromUrl(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('openProjectId');
    const trimmed = raw ? raw.trim() : '';
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

function stripOpenProjectIdFromUrl(): void {
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('openProjectId')) return;
    url.searchParams.delete('openProjectId');
    const next = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', next);
  } catch {
    // ignore history errors
  }
}

function loadInitialProject(): { project: Project; list: Project[] } {
  const list = loadLocalProjects();
  const project = createProject('Nowy projekt');
  return { project, list };
}

export interface UseProjectsOptions {
  engineReady: boolean;
  user: AuthUser | null;
  showToast: (text: string) => void;
}

export function useProjects({ engineReady, user, showToast }: UseProjectsOptions) {
  const initial = useMemo(() => loadInitialProject(), []);
  const [projectsList, setProjectsList] = useState<Project[]>(initial.list);
  const [currentProject, setCurrentProject] = useState<Project>(initial.project);
  const [activeMaterialId, setActiveMaterialId] = useState<string>(
    () => initial.project.activeMaterialId || initial.project.materials[0]?.id || '',
  );
  const [edgeThicknessMm, setEdgeThicknessState] = useState<number>(() => {
    const mat = resolveActiveMaterial(initial.project, initial.project.activeMaterialId);
    return Number(mat?.state?.edgeThicknessMm ?? 0);
  });
  const [trimPerEdge, setTrimPerEdgeState] = useState<TrimPerEdge>(() => {
    const mat = resolveActiveMaterial(initial.project, initial.project.activeMaterialId);
    return { ...EMPTY_TRIM, ...(mat?.state?.trimPerEdge ?? {}) };
  });
  const [optimizationTarget, setOptimizationTargetState] = useState<OptimizationTarget | string>(() => {
    const mat = resolveActiveMaterial(initial.project, initial.project.activeMaterialId);
    return mat?.state?.optimizationTarget || 'waste';
  });
  const [summaryStats, setSummaryStats] = useState<SummaryStats>(EMPTY_STATS);
  const [engineTick, setEngineTick] = useState(0);

  const projectRef = useRef<Project>(currentProject);
  const activeMatIdRef = useRef<string>(activeMaterialId);
  const edgeThicknessRef = useRef<number>(edgeThicknessMm);
  const trimRef = useRef<TrimPerEdge>(trimPerEdge);
  const targetRef = useRef<OptimizationTarget | string>(optimizationTarget);
  const userRef = useRef<AuthUser | null>(user);
  const autosaveTimerRef = useRef<number | null>(null);
  const cloudSaveTimerRef = useRef<number | null>(null);
  const cloudSyncedUidRef = useRef<string | null>(null);
  const initialAppliedRef = useRef(false);
  const pendingOpenProjectIdRef = useRef<string | null>(readOpenProjectIdFromUrl());
  const suppressAutosaveUntilRef = useRef<number>(0);

  useEffect(() => { projectRef.current = currentProject; }, [currentProject]);
  useEffect(() => { activeMatIdRef.current = activeMaterialId; }, [activeMaterialId]);
  useEffect(() => { edgeThicknessRef.current = edgeThicknessMm; }, [edgeThicknessMm]);
  useEffect(() => { trimRef.current = trimPerEdge; }, [trimPerEdge]);
  useEffect(() => { targetRef.current = optimizationTarget; }, [optimizationTarget]);
  useEffect(() => { userRef.current = user; }, [user]);

  const isCloudSignedIn = useCallback(() => {
    const u = userRef.current;
    return Boolean(u && u.emailVerified);
  }, []);

  const refreshStatsFromEngine = useCallback(() => {
    const bridge = getEngineBridge();
    if (!bridge) return;
    setSummaryStats(bridge.getSummaryStats());
    setEngineTick((t) => t + 1);
  }, []);

  const captureActiveMaterialIntoProject = useCallback((proj: Project, matId: string): Project => {
    const bridge = getEngineBridge();
    if (!bridge) return proj;
    const snap = bridge.getStateSnapshot();
    const nextState = {
      ...snap,
      edgeThicknessMm: edgeThicknessRef.current,
      optimizationTarget: targetRef.current,
      trimPerEdge: { ...trimRef.current },
    };
    const materials = proj.materials.map((m) =>
      m.id === matId ? { ...m, state: nextState } : m,
    );
    return { ...proj, activeMaterialId: matId, materials };
  }, []);

  const syncProjectToCloud = useCallback(
    async (project: Project, notify: boolean): Promise<boolean> => {
      if (!isCloudSignedIn()) return false;
      try {
        await cutlistFirebaseBridge.saveProject(project as unknown as RawProjectInput);
        setProjectsList((prev) => {
          const next = prev.map((p) => (p.id === project.id ? { ...p, source: 'cloud' as const } : p));
          saveLocalProjects(next);
          return next;
        });
        setCurrentProject((prev) => (prev.id === project.id ? { ...prev, source: 'cloud' } : prev));
        if (notify) showToast(`Projekt zapisany w chmurze: ${project.name}`);
        return true;
      } catch (err) {
        console.warn('[projects] Nie udało się zsynchronizować projektu z Firestore:', err);
        if (notify) showToast('Zapisano lokalnie (brak połączenia z chmurą)');
        return false;
      }
    },
    [isCloudSignedIn, showToast],
  );

  const scheduleCloudSave = useCallback(() => {
    if (!isCloudSignedIn()) return;
    if (cloudSaveTimerRef.current !== null) {
      window.clearTimeout(cloudSaveTimerRef.current);
    }
    cloudSaveTimerRef.current = window.setTimeout(() => {
      void syncProjectToCloud(projectRef.current, false);
    }, 2800);
  }, [isCloudSignedIn, syncProjectToCloud]);

  const persistProject = useCallback(
    (silent: boolean, overrideName?: string): Project => {
      const captured = captureActiveMaterialIntoProject(projectRef.current, activeMatIdRef.current);
      const updated: Project = {
        ...captured,
        name: overrideName?.trim() || captured.name,
        updatedAt: new Date().toISOString(),
      };
      if (silent && !projectHasContent(updated)) {
        return updated;
      }
      projectRef.current = updated;
      setCurrentProject(updated);

      const listNow = loadLocalProjects();
      const idx = listNow.findIndex((p) => p.id === updated.id);
      const nextList = idx >= 0 ? listNow.map((p, i) => (i === idx ? updated : p)) : [updated, ...listNow];
      saveLocalProjects(nextList);
      setLastProjectId(updated.id);
      setProjectsList(nextList);

      if (!silent) {
        if (isCloudSignedIn()) {
          void syncProjectToCloud(updated, true);
        } else {
          showToast(`Projekt zapisany: ${updated.name}`);
        }
      } else {
        scheduleCloudSave();
      }
      return updated;
    },
    [captureActiveMaterialIntoProject, isCloudSignedIn, scheduleCloudSave, showToast, syncProjectToCloud],
  );

  const scheduleAutosave = useCallback(() => {
    if (Date.now() < suppressAutosaveUntilRef.current) return;
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      persistProject(true);
    }, 900);
  }, [persistProject]);

  const applyMaterialToEngine = useCallback(
    (project: Project, material: Material) => {
      const bridge = getEngineBridge();
      const nextEdge = Number(material.state?.edgeThicknessMm ?? 0);
      const nextTrim: TrimPerEdge = { ...EMPTY_TRIM, ...(material.state?.trimPerEdge ?? {}) };
      const nextTarget = material.state?.optimizationTarget || 'waste';

      setActiveMaterialId(material.id);
      activeMatIdRef.current = material.id;
      setEdgeThicknessState(nextEdge);
      edgeThicknessRef.current = nextEdge;
      setTrimPerEdgeState(nextTrim);
      trimRef.current = nextTrim;
      setOptimizationTargetState(nextTarget);
      targetRef.current = nextTarget;

      syncEngineGlobalsFromMaterial(material);
      if (bridge) {
        bridge.applyStateSnapshot(material.state);
        setSummaryStats(bridge.getSummaryStats());
        setEngineTick((t) => t + 1);
      }

      const nextProject = { ...project, activeMaterialId: material.id };
      projectRef.current = nextProject;
      setCurrentProject(nextProject);
    },
    [],
  );

  // Always start with an empty configurator on mount
  useEffect(() => {
    if (!engineReady || initialAppliedRef.current) return;
    initialAppliedRef.current = true;
    const mat = resolveActiveMaterial(projectRef.current, activeMatIdRef.current);
    syncEngineGlobalsFromMaterial(mat);
    refreshStatsFromEngine();
  }, [engineReady, refreshStatsFromEngine]);

  // Load a specific project requested from the admin panel (?openProjectId=...)
  useEffect(() => {
    const targetId = pendingOpenProjectIdRef.current;
    if (!targetId || !engineReady || !user || !user.emailVerified) return;
    pendingOpenProjectIdRef.current = null;
    stripOpenProjectIdFromUrl();

    void cutlistFirebaseBridge
      .getProjectById(targetId)
      .then((found) => {
        if (!found || !Array.isArray(found.materials) || !found.materials.length) {
          showToast('Nie znaleziono wybranego projektu w chmurze.');
          return;
        }
        const clonedMaterials = JSON.parse(JSON.stringify(found.materials)) as Material[];
        const workingCopy: Project = {
          id: generateId('proj'),
          name: found.name || 'Projekt',
          updatedAt: new Date().toISOString(),
          activeMaterialId: clonedMaterials.some((m) => m.id === found.activeMaterialId)
            ? found.activeMaterialId
            : clonedMaterials[0].id,
          materials: clonedMaterials,
          source: 'local',
        };
        suppressAutosaveUntilRef.current = Date.now() + 2000;
        const targetMat = resolveActiveMaterial(workingCopy, workingCopy.activeMaterialId);
        applyMaterialToEngine(workingCopy, targetMat);
        showToast(`Wczytano projekt: ${workingCopy.name} (kopia robocza)`);
      })
      .catch((err) => {
        console.warn('[projects] Nie udało się wczytać projektu z chmury:', err);
        showToast((err as Error)?.message || 'Nie udało się wczytać wybranego projektu.');
      });
  }, [engineReady, user, applyMaterialToEngine, showToast]);

  // Listen to engine state updates
  useEffect(() => {
    const onUpdated = () => {
      refreshStatsFromEngine();
      scheduleAutosave();
    };
    window.addEventListener('cutlist:updated', onUpdated);
    return () => window.removeEventListener('cutlist:updated', onUpdated);
  }, [refreshStatsFromEngine, scheduleAutosave]);

  // Cloud merge on Google sign-in
  useEffect(() => {
    if (!user || !user.emailVerified) {
      cloudSyncedUidRef.current = null;
      return;
    }
    if (cloudSyncedUidRef.current === user.uid) return;
    cloudSyncedUidRef.current = user.uid;

    void cutlistFirebaseBridge
      .listProjects()
      .then((cloudRaw) => {
        if (!Array.isArray(cloudRaw) || !cloudRaw.length) return;
        const cloudList = cloudRaw as unknown as Project[];
        const merged = mergeProjectLists(loadLocalProjects(), cloudList);
        saveLocalProjects(merged);
        setProjectsList(merged);
        showToast(`Zsynchronizowano projekty z chmurą (${cloudList.length})`);
      })
      .catch((err) => {
        console.warn('[projects] Nie udało się pobrać projektów z chmury:', err);
      });
  }, [user, showToast]);

  useEffect(() => {
    return () => {
      if (autosaveTimerRef.current !== null) window.clearTimeout(autosaveTimerRef.current);
      if (cloudSaveTimerRef.current !== null) window.clearTimeout(cloudSaveTimerRef.current);
    };
  }, []);

  const activeMaterial = useMemo(
    () => resolveActiveMaterial(currentProject, activeMaterialId),
    [currentProject, activeMaterialId],
  );

  const affectedEdgeGroupsCount = useMemo(() => {
    void engineTick;
    const bridge = getEngineBridge();
    if (!bridge) return 0;
    return bridge.getItemGroups().filter((g) => {
      const e = g.edges || {};
      return Boolean(e.l || e.r || e.t || e.b);
    }).length;
  }, [engineTick]);

  const activeMaterialItemCount = useMemo(() => {
    void engineTick;
    const bridge = getEngineBridge();
    if (!bridge) {
      return (activeMaterial?.state?.itemGroups || []).reduce(
        (sum, g) => sum + Math.max(1, Number(g.qty) || 1),
        0,
      );
    }
    return bridge.getItemGroups().reduce((sum, g) => sum + Math.max(1, Number(g.qty) || 1), 0);
  }, [engineTick, activeMaterial]);

  const handleSetOptimizationTarget = useCallback(
    (target: OptimizationTarget | string) => {
      setOptimizationTargetState(target);
      targetRef.current = target;
      const bridge = getEngineBridge();
      bridge?.setOptimizationTarget(target);
      scheduleAutosave();
    },
    [scheduleAutosave],
  );

  const handleSetEdgeThickness = useCallback(
    (mm: number) => {
      const next = Math.max(0, Number(mm) || 0);
      setEdgeThicknessState(next);
      edgeThicknessRef.current = next;
      setEngineEdgeThickness(next);
      scheduleAutosave();
    },
    [scheduleAutosave],
  );

  const handleSetTrimPerEdge = useCallback(
    (nextTrim: TrimPerEdge) => {
      const clean: TrimPerEdge = {
        l: Math.max(0, Number(nextTrim.l) || 0),
        r: Math.max(0, Number(nextTrim.r) || 0),
        t: Math.max(0, Number(nextTrim.t) || 0),
        b: Math.max(0, Number(nextTrim.b) || 0),
      };
      setTrimPerEdgeState(clean);
      trimRef.current = clean;
      setEngineTrimPerEdge(clean);
      const maxTrim = Math.max(clean.l, clean.r, clean.t, clean.b);
      if (maxTrim > 0) {
        const trimInput = document.getElementById('sheetTrim') as HTMLInputElement | null;
        if (trimInput) trimInput.value = String(maxTrim);
      }
      scheduleAutosave();
    },
    [scheduleAutosave],
  );

  const updateActiveMaterialCosts = useCallback(
    (patch: Partial<MaterialCosts>) => {
      setCurrentProject((prev) => {
        const next: Project = {
          ...prev,
          materials: prev.materials.map((m) =>
            m.id === activeMatIdRef.current
              ? { ...m, costs: { ...createDefaultCosts(), ...m.costs, ...patch } }
              : m,
          ),
        };
        projectRef.current = next;
        return next;
      });
      scheduleAutosave();
    },
    [scheduleAutosave],
  );

  const switchMaterial = useCallback(
    (nextMaterialId: string) => {
      if (nextMaterialId === activeMatIdRef.current) return;
      const captured = captureActiveMaterialIntoProject(projectRef.current, activeMatIdRef.current);
      const nextMat = captured.materials.find((m) => m.id === nextMaterialId);
      if (!nextMat) return;
      applyMaterialToEngine(captured, nextMat);
      persistProject(true);
    },
    [captureActiveMaterialIntoProject, applyMaterialToEngine, persistProject],
  );

  const addMaterial = useCallback(
    (name: string, thicknessMm: number) => {
      const captured = captureActiveMaterialIntoProject(projectRef.current, activeMatIdRef.current);
      const newMat = createMaterial(name, thicknessMm);
      const nextProj: Project = {
        ...captured,
        materials: [...captured.materials, newMat],
      };
      applyMaterialToEngine(nextProj, newMat);
      persistProject(true);
    },
    [captureActiveMaterialIntoProject, applyMaterialToEngine, persistProject],
  );

  const updateActiveMaterialMeta = useCallback(
    (name: string, thicknessMm: number) => {
      setCurrentProject((prev) => {
        const next: Project = {
          ...prev,
          materials: prev.materials.map((m) =>
            m.id === activeMatIdRef.current ? { ...m, name, thicknessMm } : m,
          ),
        };
        projectRef.current = next;
        return next;
      });
      scheduleAutosave();
    },
    [scheduleAutosave],
  );

  const deleteActiveMaterial = useCallback(() => {
    const proj = projectRef.current;
    if (proj.materials.length <= 1) return;
    const remaining = proj.materials.filter((m) => m.id !== activeMatIdRef.current);
    const nextProj: Project = { ...proj, materials: remaining };
    applyMaterialToEngine(nextProj, remaining[0]);
    persistProject(true);
  }, [applyMaterialToEngine, persistProject]);

  const saveProjectWithName = useCallback(
    (name: string) => {
      persistProject(false, name);
    },
    [persistProject],
  );

  const createNewProject = useCallback(() => {
    persistProject(true);
    const count = loadLocalProjects().length + 1;
    const fresh = createProject(`Projekt ${count}`);
    applyMaterialToEngine(fresh, fresh.materials[0]);
    persistProject(false);
    return fresh;
  }, [persistProject, applyMaterialToEngine]);

  const openProjectById = useCallback(
    (projectId: string): Project | null => {
      const found = loadLocalProjects().find((p) => p.id === projectId);
      if (!found) return null;
      const mat = resolveActiveMaterial(found, found.activeMaterialId);
      applyMaterialToEngine(found, mat);
      setLastProjectId(found.id);
      showToast(`Wczytano projekt: ${found.name}`);
      return found;
    },
    [applyMaterialToEngine, showToast],
  );

  const duplicateProjectById = useCallback((projectId: string) => {
    const listNow = loadLocalProjects();
    const found = listNow.find((p) => p.id === projectId);
    if (!found) return;
    const copy = duplicateProjectRecord(found);
    const nextList = [copy, ...listNow];
    saveLocalProjects(nextList);
    setProjectsList(nextList);
  }, []);

  const deleteProjectById = useCallback(
    (projectId: string) => {
      const nextList = loadLocalProjects().filter((p) => p.id !== projectId);
      saveLocalProjects(nextList);
      setProjectsList(nextList);
      if (isCloudSignedIn()) {
        cutlistFirebaseBridge.deleteProject(projectId).catch((err) => {
          console.warn('[projects] Nie udało się usunąć projektu z chmury:', err);
        });
      }
      if (projectRef.current.id === projectId) {
        const fallback = nextList[0] || createProject('Nowy projekt');
        applyMaterialToEngine(fallback, resolveActiveMaterial(fallback, fallback.activeMaterialId));
      }
    },
    [isCloudSignedIn, applyMaterialToEngine],
  );

  const exportProjectJson = useCallback(() => {
    const saved = persistProject(true);
    downloadTextFile(
      JSON.stringify(saved, null, 2),
      `${slugify(saved.name)}.json`,
      'application/json;charset=utf-8',
    );
    showToast('Pobrano plik projektu JSON');
  }, [persistProject, showToast]);

  const importProjectJson = useCallback(
    (rawJson: string): Project => {
      const parsed = JSON.parse(rawJson) as Project;
      if (!parsed || !Array.isArray(parsed.materials) || !parsed.materials.length) {
        throw new Error('Nieprawidłowy plik projektu.');
      }
      const imported: Project = {
        ...parsed,
        id: generateId('proj'),
        updatedAt: new Date().toISOString(),
        source: 'local',
      };
      const targetMat = resolveActiveMaterial(imported, imported.activeMaterialId);
      applyMaterialToEngine(imported, targetMat);
      persistProject(false);
      return imported;
    },
    [applyMaterialToEngine, persistProject],
  );

  const refreshProjectsList = useCallback(() => {
    persistProject(true);
    setProjectsList(loadLocalProjects());
  }, [persistProject]);

  return {
    currentProject,
    projectsList,
    activeMaterial,
    activeMaterialId,
    activeMaterialItemCount,
    edgeThicknessMm,
    trimPerEdge,
    optimizationTarget,
    summaryStats,
    affectedEdgeGroupsCount,
    setOptimizationTarget: handleSetOptimizationTarget,
    setEdgeThickness: handleSetEdgeThickness,
    setTrimPerEdge: handleSetTrimPerEdge,
    updateActiveMaterialCosts,
    switchMaterial,
    addMaterial,
    updateActiveMaterialMeta,
    deleteActiveMaterial,
    saveProjectWithName,
    createNewProject,
    openProjectById,
    duplicateProjectById,
    deleteProjectById,
    exportProjectJson,
    importProjectJson,
    refreshProjectsList,
    scheduleAutosave,
  };
}
