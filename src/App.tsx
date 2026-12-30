import { useCallback, useEffect, useRef, useState } from 'react';
import { AppFooter } from './components/layout/AppFooter';
import { AppHeader } from './components/layout/AppHeader';
import { MaterialBar } from './components/layout/MaterialBar';
import { AccountModal } from './components/modals/AccountModal';
import { ContactModal } from './components/modals/ContactModal';
import { CsvImportModal } from './components/modals/CsvImportModal';
import { HelpModal } from './components/modals/HelpModal';
import { MaterialModal } from './components/modals/MaterialModal';
import { PrivacyModal } from './components/modals/PrivacyModal';
import { ProjectsModal } from './components/modals/ProjectsModal';
import { IosInstallModal } from './components/pwa/IosInstallModal';
import { OfflineBanner } from './components/pwa/OfflineBanner';
import { CuttingWorkspace } from './components/workspace/CuttingWorkspace';
import { ToastNotification } from './components/workspace/ToastNotification';
import { createDefaultCosts } from './config/constants';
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
import { exportCutlistCsv } from './services/csvService';
import { exportLabelsPdf } from './services/pdfLabelsService';
import type { AuthUser } from './types/auth';
import type { CsvImportRow } from './types/cutlist';

export function App() {
  const { user, loading: authLoading, signIn, signOut, refreshAccess } = useAuth();
  const pwa = usePWA();
  const toast = useToast();
  const [engineReady, setEngineReady] = useState(false);

  const [helpOpen, setHelpOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [csvOpen, setCsvOpen] = useState(false);
  const [materialModalMode, setMaterialModalMode] = useState<'add' | 'edit' | null>(null);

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

  const handleOpenProjects = useCallback(() => {
    projects.refreshProjectsList();
    setProjectsOpen(true);
  }, [projects]);

  const handleOpenAdmin = useCallback(() => {
    window.location.href = './admin.html';
  }, []);

  const handleExportCsv = useCallback(() => {
    const bridge = getEngineBridge();
    if (!bridge) return;
    const count = exportCutlistCsv(
      bridge,
      projects.currentProject.name,
      projects.activeMaterial?.name || '',
    );
    if (count === 0) {
      toast.showToast('Brak formatek do wyeksportowania.');
      return;
    }
    toast.showToast('Wyeksportowano CSV (gotowy do Excela)');
  }, [projects.currentProject.name, projects.activeMaterial?.name, toast]);

  const handleImportCsvRows = useCallback(
    (rows: CsvImportRow[], replaceExisting: boolean) => {
      const bridge = getEngineBridge();
      if (!bridge) return;
      const added = bridge.addImportedItems(rows, replaceExisting);
      projects.scheduleAutosave();
      toast.showToast(`Zaimportowano ${added} szt. formatek`);
    },
    [projects, toast],
  );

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

  const handleSaveMaterial = useCallback(
    (name: string, thicknessMm: number) => {
      if (materialModalMode === 'edit') {
        projects.updateActiveMaterialMeta(name, thicknessMm);
      } else {
        projects.addMaterial(name, thicknessMm);
      }
    },
    [materialModalMode, projects],
  );

  const activeCosts = projects.activeMaterial?.costs || createDefaultCosts();

  return (
    <>
      <AppHeader
        projectName={projects.currentProject.name}
        user={user}
        authLoading={authLoading}
        helpOpen={helpOpen}
        canInstallPwa={pwa.canInstall}
        onOpenProjects={handleOpenProjects}
        onOpenAccount={handleOpenAccount}
        onOpenAdmin={handleOpenAdmin}
        onInstallPwa={() => void pwa.promptInstall()}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <MaterialBar
        materials={projects.currentProject.materials}
        activeMaterialId={projects.activeMaterialId}
        activeMaterialItemCount={projects.activeMaterialItemCount}
        onSelectMaterial={projects.switchMaterial}
        onAddMaterial={() => setMaterialModalMode('add')}
        onEditMaterial={() => setMaterialModalMode('edit')}
      />

      <CuttingWorkspace
        optimizationTarget={projects.optimizationTarget}
        edgeThicknessMm={projects.edgeThicknessMm}
        trimPerEdge={projects.trimPerEdge}
        affectedEdgeGroupsCount={projects.affectedEdgeGroupsCount}
        summaryStats={projects.summaryStats}
        costs={activeCosts}
        onChangeTarget={projects.setOptimizationTarget}
        onChangeEdgeThickness={projects.setEdgeThickness}
        onChangeTrimPerEdge={projects.setTrimPerEdge}
        onChangeCosts={projects.updateActiveMaterialCosts}
        onOpenCsvImport={() => setCsvOpen(true)}
        onExportCsv={handleExportCsv}
        onExportLabelsPdf={handleExportLabelsPdf}
      />

      <AppFooter
        onOpenContact={() => setContactOpen(true)}
        onOpenPrivacy={() => setPrivacyOpen(true)}
      />

      <HelpModal open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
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

      <ProjectsModal
        open={projectsOpen}
        currentProject={projects.currentProject}
        projectsList={projects.projectsList}
        onClose={() => setProjectsOpen(false)}
        onSave={projects.saveProjectWithName}
        onCreateNew={projects.createNewProject}
        onOpen={projects.openProjectById}
        onDuplicate={projects.duplicateProjectById}
        onDelete={projects.deleteProjectById}
        onExportJson={projects.exportProjectJson}
        onImportJson={projects.importProjectJson}
        onError={toast.showToast}
      />

      <CsvImportModal
        open={csvOpen}
        onClose={() => setCsvOpen(false)}
        onConfirmImport={handleImportCsvRows}
        onError={toast.showToast}
      />

      <MaterialModal
        mode={materialModalMode}
        activeMaterial={projects.activeMaterial}
        canDelete={projects.currentProject.materials.length > 1}
        onClose={() => setMaterialModalMode(null)}
        onSave={handleSaveMaterial}
        onDelete={projects.deleteActiveMaterial}
        onError={toast.showToast}
      />

      <IosInstallModal open={pwa.iosGuideOpen} onClose={pwa.closeIosGuide} />
      <OfflineBanner isOnline={pwa.isOnline} />
      <ToastNotification message={toast.message} visible={toast.visible} />
    </>
  );
}

export default App;
