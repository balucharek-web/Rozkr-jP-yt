import { useCallback, useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface RemoteVersionPayload {
  buildId?: string;
  builtAt?: string;
  commitCount?: number | null;
}

const CURRENT_BUILD_INFO: { buildId: string; builtAt: string; commitCount: number | null } =
  typeof __APP_BUILD_INFO__ !== 'undefined'
    ? __APP_BUILD_INFO__
    : { buildId: '', builtAt: '', commitCount: null };

function detectStandaloneMode(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return (
      window.matchMedia('(display-mode: standalone)').matches ||
      window.matchMedia('(display-mode: fullscreen)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true
    );
  } catch {
    return false;
  }
}

function detectIosSafari(): boolean {
  if (typeof window === 'undefined') return false;
  const ua = (window.navigator.userAgent || '').toLowerCase();
  const isIosDevice =
    /iphone|ipad|ipod/.test(ua) || (/macintosh/.test(ua) && (window.navigator.maxTouchPoints || 0) > 1);
  if (!isIosDevice) return false;
  return !/crios|fxios|edgios|opios/.test(ua);
}

export interface UsePwaResult {
  canInstall: boolean;
  isIOS: boolean;
  isStandalone: boolean;
  isOnline: boolean;
  iosGuideOpen: boolean;
  updateAvailable: boolean;
  updatesBehind: number | null;
  isUpdating: boolean;
  openIosGuide: () => void;
  closeIosGuide: () => void;
  promptInstall: () => Promise<void>;
  applyUpdate: () => Promise<void>;
  dismissUpdate: () => void;
  checkForUpdates: () => Promise<void>;
}

function stripPwaCacheBustParam(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    if (!url.searchParams.has('_pwa_v')) return;
    url.searchParams.delete('_pwa_v');
    const clean = `${url.pathname}${url.search}${url.hash}`;
    window.history.replaceState({}, '', clean);
  } catch {
    // ignore history API errors
  }
}

function waitForServiceWorkerControl(
  registration: ServiceWorkerRegistration | null,
  timeoutMs: number,
): Promise<boolean> {
  if (!registration || typeof navigator === 'undefined' || !navigator.serviceWorker) {
    return Promise.resolve(false);
  }

  return new Promise<boolean>((resolve) => {
    let settled = false;
    let watchedInstalling: ServiceWorker | null = null;
    let timerId = 0;

    const cleanup = () => {
      if (timerId) window.clearTimeout(timerId);
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      registration.removeEventListener('updatefound', onUpdateFound);
      if (watchedInstalling) {
        watchedInstalling.removeEventListener('statechange', onInstallingStateChange);
        watchedInstalling = null;
      }
    };

    const finish = (controlled: boolean) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(controlled);
    };

    const onControllerChange = () => finish(true);

    const activateWaiting = (worker: ServiceWorker | null) => {
      if (!worker) return;
      try {
        worker.postMessage({ type: 'SKIP_WAITING' });
      } catch {
        // ignore messaging errors
      }
    };

    const onInstallingStateChange = () => {
      if (!watchedInstalling) return;
      if (watchedInstalling.state === 'installed') {
        if (navigator.serviceWorker.controller) {
          activateWaiting(watchedInstalling);
        } else {
          finish(true);
        }
      } else if (watchedInstalling.state === 'activated') {
        finish(true);
      } else if (watchedInstalling.state === 'redundant') {
        finish(false);
      }
    };

    const watchWorker = (worker: ServiceWorker | null) => {
      if (!worker || watchedInstalling === worker) return;
      if (watchedInstalling) {
        watchedInstalling.removeEventListener('statechange', onInstallingStateChange);
      }
      watchedInstalling = worker;
      watchedInstalling.addEventListener('statechange', onInstallingStateChange);
      onInstallingStateChange();
    };

    const onUpdateFound = () => {
      watchWorker(registration.installing);
    };

    timerId = window.setTimeout(() => finish(false), timeoutMs);
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    registration.addEventListener('updatefound', onUpdateFound);

    if (registration.waiting) {
      activateWaiting(registration.waiting);
    } else if (registration.installing) {
      watchWorker(registration.installing);
    }
  });
}

export function usePWA(): UsePwaResult {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandaloneMode);
  const [isIOS] = useState<boolean>(detectIosSafari);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
  );
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  const [updateAvailable, setUpdateAvailable] = useState(false);
  const [updatesBehind, setUpdatesBehind] = useState<number | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  const swRegistrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const dismissedBuildIdRef = useRef<string | null>(null);
  const sessionDismissedRef = useRef(false);
  const checkingRef = useRef(false);
  const lastCheckAtRef = useRef(0);
  const reloadingRef = useRef(false);
  const isUpdatingRef = useRef(false);
  const remoteBuildIdRef = useRef<string | null>(null);

  // Usuń jednorazowy parametr cache-bustingu z adresu URL po aktualizacji
  useEffect(() => {
    stripPwaCacheBustParam();
  }, []);

  const performFreshReload = useCallback((cacheBustToken?: string) => {
    if (reloadingRef.current || typeof window === 'undefined') return;
    reloadingRef.current = true;
    try {
      const url = new URL(window.location.href);
      const token = cacheBustToken || String(Date.now());
      url.searchParams.set('_pwa_v', token);
      window.location.replace(url.toString());
    } catch {
      window.location.reload();
    }
  }, []);

  const checkRemoteVersion = useCallback(async () => {
    if (typeof window === 'undefined' || !navigator.onLine) return;
    if (checkingRef.current || isUpdatingRef.current || reloadingRef.current) return;
    const now = Date.now();
    if (now - lastCheckAtRef.current < 10_000) return;
    lastCheckAtRef.current = now;
    checkingRef.current = true;

    try {
      // 1. Poproś Service Worker o sprawdzenie nowej paczki w tle
      if (swRegistrationRef.current) {
        try {
          await swRegistrationRef.current.update();
        } catch {
          // ignore network errors during SW update check
        }
      }

      // 2. Sprawdź świeży plik version.json bez cache (wykrywa też wiele aktualizacji naraz)
      const res = await fetch(`./version.json?t=${Date.now()}`, {
        cache: 'no-store',
        headers: {
          'Cache-Control': 'no-cache',
          Pragma: 'no-cache',
        },
      });
      if (!res.ok) return;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) return;

      const remote = (await res.json()) as RemoteVersionPayload;
      if (!remote || typeof remote.buildId !== 'string' || !remote.buildId) return;

      const currentBuildId = CURRENT_BUILD_INFO.buildId;
      if (!currentBuildId || remote.buildId === currentBuildId) return;

      if (
        isUpdatingRef.current ||
        reloadingRef.current ||
        sessionDismissedRef.current ||
        dismissedBuildIdRef.current === remote.buildId
      ) {
        return;
      }

      remoteBuildIdRef.current = remote.buildId;

      const remoteCount =
        typeof remote.commitCount === 'number' && Number.isFinite(remote.commitCount) && remote.commitCount > 0
          ? remote.commitCount
          : null;
      const currentCount =
        typeof CURRENT_BUILD_INFO.commitCount === 'number' &&
        Number.isFinite(CURRENT_BUILD_INFO.commitCount) &&
        CURRENT_BUILD_INFO.commitCount > 0
          ? CURRENT_BUILD_INFO.commitCount
          : null;

      const behind = remoteCount !== null && currentCount !== null && remoteCount > currentCount
        ? remoteCount - currentCount
        : null;

      setUpdatesBehind(behind);
      setUpdateAvailable(true);
    } catch {
      // offline or transient failure — keep silent
    } finally {
      checkingRef.current = false;
    }
  }, []);

  useEffect(() => {
    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        if (sessionDismissedRef.current || isUpdatingRef.current || reloadingRef.current) return;
        setUpdateAvailable(true);
        // Spróbuj zaktualizować metadane w tle bez pokazywania kolejnego osobnego powiadomienia
        lastCheckAtRef.current = 0;
        void checkRemoteVersion();
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        swRegistrationRef.current = registration;
        void checkRemoteVersion();
      },
      onRegisterError(error) {
        console.warn('[pwa] Błąd rejestracji service workera:', error);
      },
    });
    updateSWRef.current = updateSW;
  }, [checkRemoteVersion]);

  useEffect(() => {
    // Sprawdź od razu po uruchomieniu, po powrocie do aplikacji, po odzyskaniu sieci i co 5 min
    const checkTimer = window.setInterval(() => {
      void checkRemoteVersion();
    }, 5 * 60 * 1000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkRemoteVersion();
      }
    };
    const onFocus = () => {
      void checkRemoteVersion();
    };
    const onOnline = () => {
      setIsOnline(true);
      lastCheckAtRef.current = 0;
      void checkRemoteVersion();
    };
    const onOffline = () => setIsOnline(false);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setIosGuideOpen(false);
    };

    // Gdy nowy Service Worker przejmie kontrolę podczas ręcznej aktualizacji — odśwież stronę świeżym URL
    const onControllerChange = () => {
      if (!isUpdatingRef.current || reloadingRef.current) return;
      performFreshReload(remoteBuildIdRef.current || undefined);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVisibility);
    navigator.serviceWorker?.addEventListener('controllerchange', onControllerChange);

    void checkRemoteVersion();

    return () => {
      window.clearInterval(checkTimer);
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisibility);
      navigator.serviceWorker?.removeEventListener('controllerchange', onControllerChange);
    };
  }, [checkRemoteVersion, performFreshReload]);

  const applyUpdate = useCallback(async () => {
    if (isUpdatingRef.current || reloadingRef.current) return;
    isUpdatingRef.current = true;
    setIsUpdating(true);

    const cacheBustToken = remoteBuildIdRef.current || String(Date.now());
    const reg = swRegistrationRef.current;

    try {
      // 1. Najpierw uruchom pobranie nowego Service Workera (nie usuwaj cache w trakcie jego instalacji!)
      if (reg) {
        try {
          await reg.update();
        } catch {
          // ignore transient network errors
        }
      }

      // 2. Jeśli nowy SW jest już pobrany lub właśnie się instaluje — aktywuj go i poczekaj na przejęcie kontroli
      if (reg && (reg.waiting || reg.installing)) {
        const controlled = await waitForServiceWorkerControl(reg, 8000);
        if (controlled) {
          performFreshReload(cacheBustToken);
          return;
        }
      }

      // 3. Jeśli nadal nie było gotowego SW (np. rozjazd HTTP cache / CDN) — odśwież index.html w cache przeglądarki
      try {
        await fetch('./index.html', { cache: 'reload' });
      } catch {
        // ignore if offline or relative index path not served directly
      }

      try {
        if ('caches' in window) {
          const keys = await window.caches.keys();
          await Promise.all(keys.map((key) => window.caches.delete(key)));
        }
      } catch {
        // ignore cache clearing errors
      }

      // 4. Spróbuj jeszcze raz wyrejestrować stary SW tylko gdy wykryto inną wersję bez oczekującego SW
      if (reg) {
        try {
          await reg.unregister();
        } catch {
          // ignore unregister errors
        }
      }
    } catch {
      // przejdź do świeżego przeładowania poniżej
    }

    // 5. Zawsze zakończ pojedynczym przeładowaniem z pominięciem starego cache index.html
    performFreshReload(cacheBustToken);
  }, [performFreshReload]);

  const dismissUpdate = useCallback(() => {
    // Jedno powiadomienie na sesję — nawet jeśli w tle pojawią się kolejne aktualizacje, nie wyskakują następne banery
    sessionDismissedRef.current = true;
    setUpdateAvailable(false);
    if (typeof window !== 'undefined' && navigator.onLine) {
      void fetch(`./version.json?t=${Date.now()}`, { cache: 'no-store' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: RemoteVersionPayload | null) => {
          if (data && typeof data.buildId === 'string') {
            dismissedBuildIdRef.current = data.buildId;
          }
        })
        .catch(() => {});
    }
  }, []);

  const promptInstall = useCallback(async () => {
    if (deferredPrompt) {
      const promptEvent = deferredPrompt;
      setDeferredPrompt(null);
      try {
        await promptEvent.prompt();
        const choice = await promptEvent.userChoice;
        if (choice.outcome === 'accepted') {
          setIsStandalone(true);
        }
      } catch {
        // user dismissed or prompt unavailable
      }
      return;
    }
    if (isIOS && !isStandalone) {
      setIosGuideOpen(true);
    }
  }, [deferredPrompt, isIOS, isStandalone]);

  const openIosGuide = useCallback(() => setIosGuideOpen(true), []);
  const closeIosGuide = useCallback(() => setIosGuideOpen(false), []);

  const canInstall = !isStandalone && (Boolean(deferredPrompt) || isIOS);

  return {
    canInstall,
    isIOS,
    isStandalone,
    isOnline,
    iosGuideOpen,
    updateAvailable,
    updatesBehind,
    isUpdating,
    openIosGuide,
    closeIosGuide,
    promptInstall,
    applyUpdate,
    dismissUpdate,
    checkForUpdates: checkRemoteVersion,
  };
}
