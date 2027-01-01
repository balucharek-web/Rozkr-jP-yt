import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'baluch.arek@gmail.com';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';
  const detail = error instanceof Error ? error.message : String(error);
  console.error(`[firestore:${operationType}] ${path || 'unknown'}${code ? ` (${code})` : ''}: ${detail}`);
  if (code === 'permission-denied') {
    throw new Error('Brak uprawnień do wykonania tej operacji.');
  }
  if (code === 'unavailable' || detail.toLowerCase().includes('offline')) {
    throw new Error('Brak połączenia z bazą danych. Sprawdź internet i spróbuj ponownie.');
  }
  throw new Error('Operacja bazodanowa nie powiodła się.');
}

export interface CutlistFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin: boolean;
  allowed: boolean;
}

export interface AllowedUserRecord {
  id: string;
  email: string;
  note: string;
  active: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface AllowedDomainRecord {
  id: string;
  domain: string;
  groupName: string;
  note: string;
  active: boolean;
  addedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RawProjectInput {
  id?: string;
  name?: string;
  activeMaterialId?: string;
  materials?: Record<string, unknown>[];
  updatedAt?: string;
  createdAt?: string;
}

export interface AdminProjectRecord {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerDisplayName: string;
  name: string;
  activeMaterialId: string;
  materials: Record<string, unknown>[];
  itemCount: number;
  materialCount: number;
  createdAt: string;
  updatedAt: string;
}

function normalizeEmail(raw: string): string {
  return String(raw || '').trim().toLowerCase();
}

const DOMAIN_REGEX = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/;

export function normalizeDomain(raw: string): string {
  const cleaned = String(raw || '').trim().toLowerCase().replace(/^@+/, '');
  if (cleaned.length < 4 || cleaned.length > 253 || !DOMAIN_REGEX.test(cleaned)) {
    return '';
  }
  return cleaned;
}

async function sha256Hex(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(normalizeEmail(text));
  const buf = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function sanitizeDocId(raw: string | undefined, prefix: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned.length >= 1) return cleaned;
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function toIsoString(val: unknown): string {
  if (!val) return '';
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  return '';
}

function sanitizeValueForFirestore(value: unknown, depth = 0): unknown {
  if (depth > 10) return null;
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (Array.isArray(value)) {
    const result: unknown[] = [];
    for (let i = 0; i < value.length; i++) {
      const cleaned = sanitizeValueForFirestore(value[i], depth + 1);
      if (cleaned !== undefined) result.push(cleaned);
    }
    return result;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v === undefined || typeof v === 'function' || typeof v === 'symbol') continue;
      out[k] = sanitizeValueForFirestore(v, depth + 1);
    }
    return out;
  }
  return null;
}

function sanitizeMaterialsForCloud(rawMaterials: Record<string, unknown>[] | undefined): {
  materials: Record<string, unknown>[];
  itemCount: number;
} {
  const source = Array.isArray(rawMaterials) && rawMaterials.length > 0 ? rawMaterials.slice(0, 20) : [];
  let itemCount = 0;

  const stripAndClone = (stripHeavySheets: boolean): Record<string, unknown>[] =>
    source.map((mat, idx) => {
      const rawState = (mat.state && typeof mat.state === 'object' ? mat.state : {}) as Record<string, unknown>;
      const itemGroups = Array.isArray(rawState.itemGroups) ? rawState.itemGroups : [];
      if (!stripHeavySheets) {
        itemCount += itemGroups.reduce((acc, g) => {
          const qty = Number((g as Record<string, unknown>)?.qty);
          return acc + (Number.isFinite(qty) && qty > 0 ? Math.round(qty) : 1);
        }, 0);
      }
      const slimState: Record<string, unknown> = {
        kerf: Number.isFinite(Number(rawState.kerf)) ? Number(rawState.kerf) : 3,
        sheetTrim: Number.isFinite(Number(rawState.sheetTrim)) ? Number(rawState.sheetTrim) : 0,
        sheetGrainEnabled: Boolean(rawState.sheetGrainEnabled),
        sheetGrainDirection: rawState.sheetGrainDirection === 'vertical' ? 'vertical' : 'horizontal',
        optimizationMode: String(rawState.optimizationMode || 'auto'),
        optimizationTarget: String(rawState.optimizationTarget || 'waste'),
        availableSheets: sanitizeValueForFirestore(Array.isArray(rawState.availableSheets) ? rawState.availableSheets : []) as unknown[],
        itemGroups: sanitizeValueForFirestore(itemGroups) as unknown[],
        items: stripHeavySheets ? [] : (sanitizeValueForFirestore(Array.isArray(rawState.items) ? rawState.items : []) as unknown[]),
        sheets: stripHeavySheets ? [] : (sanitizeValueForFirestore(Array.isArray(rawState.sheets) ? rawState.sheets : []) as unknown[]),
        skipped: Number.isFinite(Number(rawState.skipped)) ? Number(rawState.skipped) : 0,
        edgeThicknessMm: Number.isFinite(Number(rawState.edgeThicknessMm)) ? Number(rawState.edgeThicknessMm) : 0,
        trimPerEdge: sanitizeValueForFirestore(rawState.trimPerEdge || { l: 0, r: 0, t: 0, b: 0 }),
      };
      return {
        id: sanitizeDocId(typeof mat.id === 'string' ? mat.id : undefined, `mat_${idx}`),
        name: String(mat.name || `Materiał ${idx + 1}`).slice(0, 120),
        thicknessMm: Number.isFinite(Number(mat.thicknessMm)) ? Number(mat.thicknessMm) : 18,
        costs: sanitizeValueForFirestore(mat.costs || {}),
        state: slimState,
      };
    });

  let candidate = stripAndClone(false);
  let byteEstimate = 0;
  try {
    byteEstimate = new Blob([JSON.stringify(candidate)]).size;
  } catch {
    byteEstimate = 0;
  }
  if (byteEstimate > 450_000) {
    candidate = stripAndClone(true);
  }
  return { materials: candidate, itemCount: Math.min(100000, Math.max(0, itemCount)) };
}

async function resolveIsAdmin(user: User | null): Promise<boolean> {
  if (!user || !user.emailVerified) return false;
  if (normalizeEmail(user.email || '') === BOOTSTRAPPED_ADMIN_EMAIL) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

async function resolveIsAllowed(user: User | null, isAdmin: boolean): Promise<boolean> {
  if (!user || !user.emailVerified || !user.email) return false;
  if (isAdmin) return true;
  const email = normalizeEmail(user.email);
  try {
    const hash = await sha256Hex(email);
    const snap = await getDoc(doc(db, 'allowedUsers', hash));
    if (snap.exists()) {
      return snap.data().active === true;
    }
  } catch (err) {
    const code =
      typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code || '')
        : '';
    if (code !== 'permission-denied') {
      return false;
    }
  }
  const parts = email.split('@');
  if (parts.length !== 2) return false;
  const domain = normalizeDomain(parts[1]);
  if (!domain) return false;
  try {
    const domainHash = await sha256Hex(domain);
    const domainSnap = await getDoc(doc(db, 'allowedDomains', domainHash));
    return domainSnap.exists() && domainSnap.data().active === true;
  } catch {
    return false;
  }
}

let cachedUserInfo: CutlistFirebaseUser | null = null;
const authListeners = new Set<(user: CutlistFirebaseUser | null) => void>();
let initialAuthResolved = false;
const syncedUserUids = new Set<string>();
const pendingEnsureUserDocs = new Map<string, Promise<void>>();

async function ensureUserDocs(user: User): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  if (syncedUserUids.has(user.uid)) return;

  const existingTask = pendingEnsureUserDocs.get(user.uid);
  if (existingTask) {
    return existingTask;
  }

  const task = (async () => {
    const userPath = `users/${user.uid}`;
    const userRef = doc(db, 'users', user.uid);
    let userExists = false;
    try {
      const userSnap = await getDoc(userRef);
      userExists = userSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, userPath);
    }

    if (!userExists) {
      try {
        await setDoc(userRef, {
          ownerId: user.uid,
          displayName: String(user.displayName || '').slice(0, 120),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }
    }

    const infoPath = `users/${user.uid}/private/info`;
    const infoRef = doc(db, 'users', user.uid, 'private', 'info');
    let infoExists = false;
    try {
      const infoSnap = await getDoc(infoRef);
      infoExists = infoSnap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, infoPath);
    }

    if (!infoExists) {
      try {
        await setDoc(infoRef, {
          ownerId: user.uid,
          email: normalizeEmail(user.email || ''),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, infoPath);
      }
    }

    syncedUserUids.add(user.uid);
  })().finally(() => {
    pendingEnsureUserDocs.delete(user.uid);
  });

  pendingEnsureUserDocs.set(user.uid, task);
  return task;
}

async function buildUserInfo(user: User | null): Promise<CutlistFirebaseUser | null> {
  if (!user) return null;
  const isAdmin = await resolveIsAdmin(user);
  const allowed = await resolveIsAllowed(user, isAdmin);
  return {
    uid: user.uid,
    email: normalizeEmail(user.email || ''),
    displayName: user.displayName || '',
    emailVerified: user.emailVerified,
    isAdmin,
    allowed,
  };
}

function notifyAuthListeners(user: CutlistFirebaseUser | null): void {
  authListeners.forEach((cb) => {
    try {
      cb(user);
    } catch (err) {
      console.warn('[firebase] Błąd listenera autoryzacji:', err);
    }
  });
}

onAuthStateChanged(auth, async (fbUser) => {
  if (fbUser && fbUser.emailVerified) {
    try {
      await ensureUserDocs(fbUser);
    } catch (err) {
      console.warn('[firebase] Nie udało się zsynchronizować profilu użytkownika:', err);
    }
  }
  cachedUserInfo = await buildUserInfo(fbUser);
  initialAuthResolved = true;
  notifyAuthListeners(cachedUserInfo);
});

export const cutlistFirebaseBridge = {
  projectId: firebaseConfig.projectId,
  databaseId: firebaseConfig.firestoreDatabaseId,
  isReady(): boolean {
    return initialAuthResolved;
  },
  getCurrentUser(): CutlistFirebaseUser | null {
    return cachedUserInfo;
  },
  async getIdToken(forceRefresh = false): Promise<string> {
    const fbUser = auth.currentUser;
    if (!fbUser) return '';
    return fbUser.getIdToken(forceRefresh);
  },
  async refreshCurrentUser(): Promise<CutlistFirebaseUser | null> {
    cachedUserInfo = await buildUserInfo(auth.currentUser);
    notifyAuthListeners(cachedUserInfo);
    return cachedUserInfo;
  },
  onAuthChange(cb: (user: CutlistFirebaseUser | null) => void): () => void {
    authListeners.add(cb);
    if (initialAuthResolved) {
      try {
        cb(cachedUserInfo);
      } catch (err) {
        console.warn('[firebase] Błąd listenera autoryzacji:', err);
      }
    }
    return () => {
      authListeners.delete(cb);
    };
  },
  async signInWithGoogle(): Promise<CutlistFirebaseUser> {
    const result = await signInWithPopup(auth, googleProvider);
    if (result.user.emailVerified) {
      await ensureUserDocs(result.user);
    }
    cachedUserInfo = await buildUserInfo(result.user);
    notifyAuthListeners(cachedUserInfo);
    if (!cachedUserInfo) throw new Error('Logowanie nie powiodło się.');
    return cachedUserInfo;
  },
  async signOut(): Promise<void> {
    const uid = auth.currentUser?.uid;
    await firebaseSignOut(auth);
    if (uid) syncedUserUids.delete(uid);
    cachedUserInfo = null;
    notifyAuthListeners(null);
  },
  // ── Biała lista użytkowników (panel administratora) ──────────────────────
  async listAllowedUsers(): Promise<AllowedUserRecord[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const path = 'allowedUsers';
    try {
      const q = query(collection(db, 'allowedUsers'), limit(200));
      const snap = await getDocs(q);
      const rows: AllowedUserRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          email: String(data.email || ''),
          note: String(data.note || ''),
          active: data.active === true,
          addedBy: String(data.addedBy || ''),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      rows.sort((a, b) => a.email.localeCompare(b.email, 'pl'));
      return rows;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  },
  async upsertAllowedUser(input: { email: string; note?: string; active?: boolean }): Promise<string> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const email = normalizeEmail(input.email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error('Podaj poprawny adres e-mail.');
    }
    const note = String(input.note || '').trim().slice(0, 120);
    const active = input.active !== false;
    const id = await sha256Hex(email);
    const ref = doc(db, 'allowedUsers', id);
    const path = `allowedUsers/${id}`;
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          note,
          active,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          email,
          note,
          active,
          addedBy: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
  async deleteAllowedUser(idOrEmail: string): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const id = idOrEmail.includes('@') ? await sha256Hex(idOrEmail) : sanitizeDocId(idOrEmail, 'u');
    const path = `allowedUsers/${id}`;
    try {
      await deleteDoc(doc(db, 'allowedUsers', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  },
  // ── Grupy użytkowników po domenie e-mail (panel administratora) ──────────
  async listAllowedDomains(): Promise<AllowedDomainRecord[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const path = 'allowedDomains';
    try {
      const q = query(collection(db, 'allowedDomains'), limit(200));
      const snap = await getDocs(q);
      const rows: AllowedDomainRecord[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          domain: String(data.domain || ''),
          groupName: String(data.groupName || ''),
          note: String(data.note || ''),
          active: data.active === true,
          addedBy: String(data.addedBy || ''),
          createdAt: toIsoString(data.createdAt),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      rows.sort((a, b) => a.domain.localeCompare(b.domain, 'pl'));
      return rows;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  },
  async upsertAllowedDomain(input: {
    domain: string;
    groupName: string;
    note?: string;
    active?: boolean;
  }): Promise<string> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const domain = normalizeDomain(input.domain);
    if (!domain) {
      throw new Error('Podaj poprawną domenę (np. leroymerlin.pl).');
    }
    const groupName = String(input.groupName || '').trim().slice(0, 80);
    if (!groupName) {
      throw new Error('Podaj nazwę grupy.');
    }
    const note = String(input.note || '').trim().slice(0, 120);
    const active = input.active !== false;
    const id = await sha256Hex(domain);
    const ref = doc(db, 'allowedDomains', id);
    const path = `allowedDomains/${id}`;
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          groupName,
          note,
          active,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          domain,
          groupName,
          note,
          active,
          addedBy: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
  async deleteAllowedDomain(idOrDomain: string): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const trimmed = String(idOrDomain || '').trim().toLowerCase();
    const isHash = /^[a-f0-9]{64}$/.test(trimmed);
    const id = isHash ? trimmed : await sha256Hex(normalizeDomain(trimmed) || trimmed);
    const path = `allowedDomains/${id}`;
    try {
      await deleteDoc(doc(db, 'allowedDomains', id));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  },
  // ── Projekty użytkownika w chmurze Firestore ─────────────────────────────
  async listProjects(): Promise<Record<string, unknown>[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) return [];
    const path = 'projects';
    try {
      const q = query(collection(db, 'projects'), where('ownerId', '==', fbUser.uid), limit(50));
      const snap = await getDocs(q);
      const list = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || 'Projekt'),
          activeMaterialId: String(data.activeMaterialId || ''),
          materials: Array.isArray(data.materials) ? data.materials : [],
          itemCount: Number(data.itemCount) || 0,
          materialCount: Number(data.materialCount) || 1,
          createdAt: toIsoString(data.createdAt) || new Date().toISOString(),
          updatedAt: toIsoString(data.updatedAt) || new Date().toISOString(),
          source: 'cloud',
        };
      });
      list.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  },
  async saveProject(rawProject: RawProjectInput): Promise<string> {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) throw new Error('Zaloguj się przez Google, aby zapisać projekt w chmurze.');
    const projectId = sanitizeDocId(rawProject.id, 'proj');
    const { materials, itemCount } = sanitizeMaterialsForCloud(rawProject.materials);
    if (!materials.length) throw new Error('Projekt musi zawierać co najmniej jeden materiał.');
    const activeMatIdRaw = sanitizeDocId(rawProject.activeMaterialId, 'mat').slice(0, 80);
    const activeMaterialId = materials.some((m) => m.id === activeMatIdRaw)
      ? activeMatIdRaw
      : String(materials[0].id);
    const name = String(rawProject.name || 'Nowy projekt').trim().slice(0, 120) || 'Nowy projekt';

    const ref = doc(db, 'projects', projectId);
    const path = `projects/${projectId}`;
    try {
      const existing = await getDoc(ref);
      if (existing.exists()) {
        await updateDoc(ref, {
          name,
          activeMaterialId,
          materials,
          itemCount,
          materialCount: materials.length,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(ref, {
          ownerId: fbUser.uid,
          name,
          activeMaterialId,
          materials,
          itemCount,
          materialCount: materials.length,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return projectId;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, path);
    }
  },
  async deleteProject(projectId: string): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) return;
    const safeId = sanitizeDocId(projectId, 'proj');
    const path = `projects/${safeId}`;
    try {
      await deleteDoc(doc(db, 'projects', safeId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  },
  async getProjectById(projectId: string): Promise<AdminProjectRecord | null> {
    const fbUser = auth.currentUser;
    if (!fbUser || !fbUser.emailVerified) {
      throw new Error('Zaloguj się przez Google, aby wczytać projekt.');
    }
    const safeId = sanitizeDocId(projectId, 'proj');
    const path = `projects/${safeId}`;
    try {
      const snap = await getDoc(doc(db, 'projects', safeId));
      if (!snap.exists()) return null;
      const data = snap.data();
      const materials = Array.isArray(data.materials)
        ? data.materials.filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
        : [];
      return {
        id: snap.id,
        ownerId: String(data.ownerId || '').trim(),
        ownerEmail: '',
        ownerDisplayName: '',
        name: String(data.name || 'Projekt'),
        activeMaterialId: String(data.activeMaterialId || ''),
        materials,
        itemCount: Number(data.itemCount) || 0,
        materialCount: Number(data.materialCount) || materials.length || 1,
        createdAt: toIsoString(data.createdAt) || '',
        updatedAt: toIsoString(data.updatedAt) || '',
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  },
  async listAllProjectsForAdmin(): Promise<AdminProjectRecord[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const path = 'projects';
    try {
      const [projSnap, usersSnap] = await Promise.all([
        getDocs(query(collection(db, 'projects'), limit(100))),
        getDocs(query(collection(db, 'users'), limit(100))).catch(() => null),
      ]);

      const usersMap = new Map<string, string>();
      if (usersSnap) {
        for (const uDoc of usersSnap.docs) {
          const uData = uDoc.data();
          usersMap.set(uDoc.id, String(uData.displayName || '').trim());
        }
      }

      const ownerIds = Array.from(
        new Set(
          projSnap.docs
            .map((d) => String(d.data().ownerId || '').trim())
            .filter((uid) => uid.length > 0),
        ),
      );

      const emailMap = new Map<string, string>();
      await Promise.all(
        ownerIds.map(async (uid) => {
          if (!usersMap.has(uid)) return;
          try {
            const infoSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
            if (infoSnap.exists()) {
              const em = String(infoSnap.data().email || '').trim();
              if (em) emailMap.set(uid, em);
            }
          } catch {
            // Ignoruj brak dokumentu prywatnego — wyświetlimy nazwę lub ID użytkownika.
          }
        }),
      );

      const list: AdminProjectRecord[] = projSnap.docs.map((d) => {
        const data = d.data();
        const ownerId = String(data.ownerId || '').trim();
        const materials = Array.isArray(data.materials)
          ? data.materials.filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          : [];
        return {
          id: d.id,
          ownerId,
          ownerEmail: emailMap.get(ownerId) || (ownerId === fbUser.uid ? normalizeEmail(fbUser.email || '') : ''),
          ownerDisplayName: usersMap.get(ownerId) || (ownerId === fbUser.uid ? String(fbUser.displayName || '') : ''),
          name: String(data.name || 'Projekt'),
          activeMaterialId: String(data.activeMaterialId || ''),
          materials,
          itemCount: Number(data.itemCount) || 0,
          materialCount: Number(data.materialCount) || materials.length || 1,
          createdAt: toIsoString(data.createdAt) || '',
          updatedAt: toIsoString(data.updatedAt) || '',
        };
      });

      list.sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
      return list;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  },
  // ── Wiadomości kontaktowe ────────────────────────────────────────────────
  async listContactMessages(): Promise<Record<string, unknown>[]> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const path = 'contactMessages';
    try {
      const q = query(collection(db, 'contactMessages'), limit(100));
      const snap = await getDocs(q);
      const rows = snap.docs.map((d) => {
        const m = d.data();
        const rawMeta = Array.isArray(m.attachmentsMeta) ? m.attachmentsMeta : [];
        const attachmentsMeta = rawMeta
          .slice(0, 3)
          .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
          .map((item) => ({
            id: sanitizeDocId(typeof item.id === 'string' ? item.id : undefined, 'att'),
            name: String(item.name || 'zalacznik').slice(0, 120),
            mimeType: String(item.mimeType || 'application/octet-stream').slice(0, 80),
            sizeBytes: Number(item.sizeBytes) || 0,
          }));
        return {
          id: d.id,
          name: String(m.name || ''),
          email: String(m.email || ''),
          message: String(m.message || ''),
          status: m.status === 'done' ? 'done' : 'open',
          attachmentCount: Number.isFinite(Number(m.attachmentCount))
            ? Number(m.attachmentCount)
            : attachmentsMeta.length,
          attachmentsMeta,
          createdAt: toIsoString(m.createdAt),
          updatedAt: toIsoString(m.updatedAt),
          source: 'firebase',
        };
      });
      rows.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      return rows;
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  },
  async submitContactMessage(input: {
    name?: string;
    email: string;
    message: string;
    attachments?: { name: string; mimeType: string; sizeBytes: number; dataUrl: string }[];
  }): Promise<string> {
    const id = sanitizeDocId(`msg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`, 'msg');
    const path = `contactMessages/${id}`;
    const safeAttachments = Array.isArray(input.attachments) ? input.attachments.slice(0, 3) : [];
    const attachmentsWithIds = safeAttachments.map((att, idx) => ({
      id: sanitizeDocId(`att_${idx + 1}_${Math.random().toString(36).slice(2, 8)}`, 'att'),
      name: String(att.name || `zalacznik_${idx + 1}`).trim().slice(0, 120),
      mimeType: String(att.mimeType || '').trim(),
      sizeBytes: Math.max(1, Math.min(650000, Math.round(Number(att.sizeBytes) || 1))),
      dataUrl: String(att.dataUrl || ''),
    }));
    const attachmentsMeta = attachmentsWithIds.map(({ id: attId, name, mimeType, sizeBytes }) => ({
      id: attId,
      name,
      mimeType,
      sizeBytes,
    }));

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'contactMessages', id), {
        name: String(input.name || '').trim().slice(0, 100),
        email: normalizeEmail(input.email).slice(0, 254),
        message: String(input.message || '').trim().slice(0, 5000),
        status: 'open',
        attachmentCount: attachmentsMeta.length,
        attachmentsMeta,
        createdAt: serverTimestamp(),
      });
      for (const att of attachmentsWithIds) {
        batch.set(doc(db, 'contactMessages', id, 'attachments', att.id), {
          name: att.name,
          mimeType: att.mimeType,
          sizeBytes: att.sizeBytes,
          dataUrl: att.dataUrl,
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return id;
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }
  },
  async setContactMessageStatus(messageId: string, status: 'open' | 'done'): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const safeId = sanitizeDocId(messageId, 'msg');
    const path = `contactMessages/${safeId}`;
    try {
      await updateDoc(doc(db, 'contactMessages', safeId), {
        status: status === 'done' ? 'done' : 'open',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, path);
    }
  },
  async deleteContactMessage(messageId: string): Promise<void> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const safeId = sanitizeDocId(messageId, 'msg');
    const path = `contactMessages/${safeId}`;
    try {
      const attCol = collection(db, 'contactMessages', safeId, 'attachments');
      const attSnap = await getDocs(query(attCol, limit(10))).catch(() => null);
      const batch = writeBatch(db);
      if (attSnap) {
        for (const attDoc of attSnap.docs) {
          batch.delete(attDoc.ref);
        }
      }
      batch.delete(doc(db, 'contactMessages', safeId));
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  },
  async getContactAttachment(
    messageId: string,
    attachmentId: string,
  ): Promise<{ id: string; name: string; mimeType: string; sizeBytes: number; dataUrl: string } | null> {
    const fbUser = auth.currentUser;
    if (!fbUser || !(await resolveIsAdmin(fbUser))) {
      throw new Error('Brak uprawnień administratora.');
    }
    const safeMsgId = sanitizeDocId(messageId, 'msg');
    const safeAttId = sanitizeDocId(attachmentId, 'att');
    const path = `contactMessages/${safeMsgId}/attachments/${safeAttId}`;
    try {
      const snap = await getDoc(doc(db, 'contactMessages', safeMsgId, 'attachments', safeAttId));
      if (!snap.exists()) return null;
      const d = snap.data();
      return {
        id: snap.id,
        name: String(d.name || 'zalacznik'),
        mimeType: String(d.mimeType || ''),
        sizeBytes: Number(d.sizeBytes) || 0,
        dataUrl: String(d.dataUrl || ''),
      };
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }
  },
};

declare global {
  interface Window {
    CutlistFirebase?: typeof cutlistFirebaseBridge;
  }
}

window.CutlistFirebase = cutlistFirebaseBridge;
window.dispatchEvent(new CustomEvent('cutlist:firebase-ready', { detail: cutlistFirebaseBridge }));
