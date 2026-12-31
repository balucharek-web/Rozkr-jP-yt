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

  const checkRemoteVersion = useCallback(async () => {
    if (typeof window === 'undefined' || !navigator.onLine) return;
    if (checkingRef.current) return;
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

      if (sessionDismissedRef.current || dismissedBuildIdRef.current === remote.buildId) return;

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
        if (sessionDismissedRef.current) return;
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

    // Gdy nowy Service Worker przejmie kontrolę podczas ręcznej aktualizacji — odśwież stronę
    const onControllerChange = () => {
      if (reloadingRef.current) return;
      if (isUpdating) {
        reloadingRef.current = true;
        window.location.reload();
      }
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
  }, [checkRemoteVersion, isUpdating]);

  const applyUpdate = useCallback(async () => {
    setIsUpdating(true);
    try {
      // Usuń przestarzałe cache przeglądarki, aby pobrać w całości najnowszą wersję
      if ('caches' in window) {
        const keys = await window.caches.keys();
        await Promise.all(keys.map((key) => window.caches.delete(key)));
      }
    } catch {
      // ignore cache clearing errors
    }

    try {
      if (updateSWRef.current) {
        await updateSWRef.current(true);
      }
      if (swRegistrationRef.current) {
        await swRegistrationRef.current.update();
        if (swRegistrationRef.current.waiting) {
          swRegistrationRef.current.waiting.postMessage({ type: 'SKIP_WAITING' });
        }
      }
    } catch {
      // fallback to reload below
    }

    // Zabezpieczenie: zawsze przeładuj stronę nawet jeśli updateSW nie wykonał reloadu (np. iOS Safari)
    window.setTimeout(() => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    }, 600);
  }, []);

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
