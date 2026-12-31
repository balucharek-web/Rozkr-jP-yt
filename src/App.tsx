import { useCallback, useEffect, useRef, useState } from 'react';
import { AppFooter } from './components/layout/AppFooter';
import { AppHeader } from './components/layout/AppHeader';
import { AccountModal } from './components/modals/AccountModal';
import { ContactModal } from './components/modals/ContactModal';
import { HelpModal } from './components/modals/HelpModal';
import { PrivacyModal } from './components/modals/PrivacyModal';
import { IosInstallModal } from './components/pwa/IosInstallModal';
import { OfflineBanner } from './components/pwa/OfflineBanner';
import { UpdateBanner } from './components/pwa/UpdateBanner';
import { CuttingWorkspace } from './components/workspace/CuttingWorkspace';
import { ToastNotification } from './components/workspace/ToastNotification';
import {
  getEngineBridge,
  installCalculateAuthGate,
  loadOptimizerEngine,
  runOriginalCalculate,
} from './engine/optimizerBridge';
import { useAuth } from './hooks/useAuth';
import { useProjects } from './hooks/useProjects';
import { usePWA } from './hooks/usePWA';
import { useToast } from './hooks/useToast';
import { exportLabelsPdf } from './services/pdfLabelsService';
import type { AuthUser } from './types/auth';

export function App() {
  const { user, loading: authLoading, signIn, signOut, refreshAccess } = useAuth();
  const pwa = usePWA();
  const toast = useToast();
  const [engineReady, setEngineReady] = useState(false);

  const [helpOpen, setHelpOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const [accountOpen, setAccountOpen] = useState(false);
  const [accountInitialMsg, setAccountInitialMsg] = useState('');
  const [accountInitialKind, setAccountInitialKind] = useState<'' | 'quota-error' | 'quota-success'>('');
  const pendingCalcArgsRef = useRef<{ pending: boolean; options?: Record<string, unknown> }>({
    pending: false,
  });
  const userRef = useRef<AuthUser | null>(user);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const projects = useProjects({
    engineReady,
    user,
    showToast: toast.showToast,
  });

  // Load legacy optimizer engine once after React mounts the workspace DOM
  useEffect(() => {
    let active = true;
    loadOptimizerEngine()
      .then((ok) => {
        if (!active || !ok) return;
        installCalculateAuthGate(
          () => {
            const current = userRef.current;
            return Boolean(current && (current.allowed || current.isAdmin));
          },
          (pendingOptions) => {
            const current = userRef.current;
            if (!current) {
              pendingCalcArgsRef.current = { pending: true, options: pendingOptions };
              setAccountInitialMsg('Zaloguj się kontem Google, aby uruchomić obliczenia rozkroju.');
              setAccountInitialKind('');
            } else {
              pendingCalcArgsRef.current = { pending: false };
              setAccountInitialMsg(
                'Twoje konto nie znajduje się na liście uprawnionych użytkowników. Poproś administratora o dodanie adresu e-mail.',
              );
              setAccountInitialKind('quota-error');
            }
            setAccountOpen(true);
          },
        );
        setEngineReady(true);
      })
      .catch((err) => {
        console.error('[engine] Nie udało się uruchomić silnika rozkroju:', err);
        toast.showToast('Błąd uruchamiania silnika rozkroju');
      });

    return () => {
      active = false;
    };
  }, [toast.showToast]);

  const handleOpenAccount = useCallback(() => {
    pendingCalcArgsRef.current = { pending: false };
    setAccountInitialMsg('');
    setAccountInitialKind('');
    setAccountOpen(true);
  }, []);

  const handleAuthSuccess = useCallback(() => {
    const pending = pendingCalcArgsRef.current;
    pendingCalcArgsRef.current = { pending: false };
    if (pending.pending) {
      runOriginalCalculate(pending.options);
    }
  }, []);

  const handleOpenAdmin = useCallback(() => {
    window.location.href = './admin.html';
  }, []);

  const handleExportLabelsPdf = useCallback(() => {
    const bridge = getEngineBridge();
    if (!bridge) return;
    void exportLabelsPdf(
      bridge,
      projects.currentProject.name,
      projects.activeMaterial?.name || '',
    )
      .then((count) => {
        if (count === 0) {
          toast.showToast('Brak formatek do wydruku etykiet!');
          return;
        }
        toast.showToast(`Wygenerowano ${count} etykiet PDF`);
      })
      .catch((err) => {
        console.error('[pdf-labels] Błąd generowania etykiet:', err);
        toast.showToast('Nie udało się wygenerować etykiet PDF');
      });
  }, [projects.currentProject.name, projects.activeMaterial?.name, toast]);

  return (
    <>
      <AppHeader
        user={user}
        authLoading={authLoading}
        helpOpen={helpOpen}
        canInstallPwa={pwa.canInstall}
        onOpenAccount={handleOpenAccount}
        onOpenAdmin={handleOpenAdmin}
        onInstallPwa={() => void pwa.promptInstall()}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <CuttingWorkspace
        optimizationTarget={projects.optimizationTarget}
        edgeThicknessMm={projects.edgeThicknessMm}
        affectedEdgeGroupsCount={projects.affectedEdgeGroupsCount}
        onChangeTarget={projects.setOptimizationTarget}
        onChangeEdgeThickness={projects.setEdgeThickness}
        onExportLabelsPdf={handleExportLabelsPdf}
      />

      <AppFooter
        onOpenContact={() => setContactOpen(true)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ContactModal
        open={contactOpen}
        defaultEmail={user?.email || ''}
        defaultName={user?.displayName || ''}
        onClose={() => setContactOpen(false)}
      />
      <PrivacyModal open={privacyOpen} onClose={() => setPrivacyOpen(false)} />

      <AccountModal
        open={accountOpen}
        user={user}
        initialMessage={accountInitialMsg}
        initialNoticeKind={accountInitialKind}
        onClose={() => {
          setAccountOpen(false);
          pendingCalcArgsRef.current = { pending: false };
        }}
        onSignIn={signIn}
        onSignOut={signOut}
        onRefreshAccess={refreshAccess}
        onAuthSuccess={handleAuthSuccess}
      />

      <IosInstallModal open={pwa.iosGuideOpen} onClose={pwa.closeIosGuide} />
      <UpdateBanner
        visible={pwa.updateAvailable}
        updatesBehind={pwa.updatesBehind}
        isUpdating={pwa.isUpdating}
        onUpdate={() => void pwa.applyUpdate()}
        onDismiss={pwa.dismissUpdate}
      />
      <OfflineBanner isOnline={pwa.isOnline} />
      <ToastNotification message={toast.message} visible={toast.visible} />
    </>
  );
}

export default App;
