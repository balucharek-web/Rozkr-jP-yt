import { useCallback, useEffect, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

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
  openIosGuide: () => void;
  closeIosGuide: () => void;
  promptInstall: () => Promise<void>;
}

export function usePWA(): UsePwaResult {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState<boolean>(detectStandaloneMode);
  const [isIOS] = useState<boolean>(detectIosSafari);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean' ? navigator.onLine : true,
  );
  const [iosGuideOpen, setIosGuideOpen] = useState(false);

  useEffect(() => {
    const intervalMs = 60 * 60 * 1000;
    registerSW({
      immediate: true,
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        window.setInterval(() => {
          void registration.update();
        }, intervalMs);
      },
      onRegisterError(error) {
        console.warn('[pwa] Błąd rejestracji service workera:', error);
      },
    });
  }, []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsStandalone(true);
      setIosGuideOpen(false);
    };

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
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
    openIosGuide,
    closeIosGuide,
    promptInstall,
  };
}
