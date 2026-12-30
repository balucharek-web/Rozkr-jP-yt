import type { Material, Project } from '../types/project';
import {
  LS_CURRENT_PROJECT_ID,
  LS_PROJECTS_KEY,
  createDefaultCosts,
  createEmptyCutlistState,
  generateId,
} from '../config/constants';

export function createMaterial(name = 'Płyta laminowana 18 mm', thicknessMm = 18): Material {
  return {
    id: generateId('mat'),
    name,
    thicknessMm: Number(thicknessMm) || 18,
    costs: createDefaultCosts(),
    state: createEmptyCutlistState(),
  };
}

export function createProject(name = 'Nowy projekt'): Project {
  const firstMaterial = createMaterial('Płyta laminowana 18 mm', 18);
  return {
    id: generateId('proj'),
    name,
    updatedAt: new Date().toISOString(),
    activeMaterialId: firstMaterial.id,
    materials: [firstMaterial],
    source: 'local',
  };
}

export function loadLocalProjects(): Project[] {
  try {
    const raw = localStorage.getItem(LS_PROJECTS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as Project[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalProjects(list: Project[]): void {
  try {
    localStorage.setItem(LS_PROJECTS_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn('[projects] Nie udało się zapisać projektów lokalnie:', err);
  }
}

export function getLastProjectId(): string | null {
  try {
    return localStorage.getItem(LS_CURRENT_PROJECT_ID);
  } catch {
    return null;
  }
}

export function setLastProjectId(projectId: string): void {
  try {
    localStorage.setItem(LS_CURRENT_PROJECT_ID, projectId);
  } catch {
    // ignore storage quota errors
  }
}

export function mergeProjectLists(localList: Project[], cloudList: Project[]): Project[] {
  const byId = new Map<string, Project>();
  localList.forEach((p) => {
    if (p && p.id) byId.set(p.id, p);
  });
  cloudList.forEach((cp) => {
    if (!cp || !cp.id) return;
    const existing = byId.get(cp.id);
    const cloudTime = new Date(cp.updatedAt || 0).getTime();
    const localTime = existing ? new Date(existing.updatedAt || 0).getTime() : -1;
    if (!existing || cloudTime >= localTime) {
      byId.set(cp.id, { ...cp, source: 'cloud' });
    } else {
      byId.set(cp.id, { ...existing, source: 'cloud' });
    }
  });
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime(),
  );
}

export function countProjectItems(project: Project): number {
  return (project.materials || []).reduce((sum, mat) => {
    const groups = mat.state?.itemGroups || [];
    return (
      sum +
      groups.reduce((gs, g) => gs + Math.max(1, Number(g.qty) || 1), 0)
    );
  }, 0);
}

export function duplicateProjectRecord(source: Project): Project {
  const clone = JSON.parse(JSON.stringify(source)) as Project;
  return {
    ...clone,
    id: generateId('proj'),
    name: `${source.name} (kopia)`,
    updatedAt: new Date().toISOString(),
    source: 'local',
  };
}
