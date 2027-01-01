import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  cutlistFirebaseBridge,
  normalizeDomain,
  type AdminProjectRecord,
  type AllowedDomainRecord,
  type AllowedUserRecord,
} from '../firebase';
import { downloadTextFile, slugify } from '../config/constants';
import { dataUrlToSafeBlobUrl, formatBytes } from '../services/contactService';
import type { AuthUser, ContactAttachmentMeta, ContactMessageRecord } from '../types/auth';

type MessageKind = 'error' | 'success';

interface AttachmentPreviewState {
  name: string;
  mimeType: string;
  sizeBytes: number;
  blobUrl: string;
}

interface BannerState {
  text: string;
  kind: MessageKind;
}

function formatPlDate(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminApp() {
  const [adminUser, setAdminUser] = useState<AuthUser | null>(null);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginBanner, setLoginBanner] = useState<BannerState | null>(null);
  const [banner, setBanner] = useState<BannerState | null>(null);

  const [allowedUsers, setAllowedUsers] = useState<AllowedUserRecord[]>([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [allowedDomains, setAllowedDomains] = useState<AllowedDomainRecord[]>([]);
  const [domainsLoading, setDomainsLoading] = useState(true);
  const [projects, setProjects] = useState<AdminProjectRecord[]>([]);
  const [projectsLoading, setProjectsLoading] = useState(true);
  const [projectSearch, setProjectSearch] = useState('');
  const [projectOwnerFilter, setProjectOwnerFilter] = useState('');
  const [busyProjectId, setBusyProjectId] = useState<string | null>(null);
  const [confirmDeleteProjectId, setConfirmDeleteProjectId] = useState<string | null>(null);
  const [previewProject, setPreviewProject] = useState<AdminProjectRecord | null>(null);
  const [messages, setMessages] = useState<ContactMessageRecord[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);
  const [busyMsgId, setBusyMsgId] = useState<string | null>(null);
  const [loadingAttKey, setLoadingAttKey] = useState<string | null>(null);
  const [attPreview, setAttPreview] = useState<AttachmentPreviewState | null>(null);

  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [addingUser, setAddingUser] = useState(false);

  const [newDomain, setNewDomain] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [newDomainNote, setNewDomainNote] = useState('');
  const [addingDomain, setAddingDomain] = useState(false);

  const closeAttPreview = useCallback(() => {
    setAttPreview((prev) => {
      if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
      return null;
    });
  }, []);

  useEffect(() => {
    if (!attPreview && !previewProject) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (attPreview) closeAttPreview();
        if (previewProject) setPreviewProject(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [attPreview, previewProject, closeAttPreview]);

  useEffect(() => {
    return () => {
      if (attPreview?.blobUrl) URL.revokeObjectURL(attPreview.blobUrl);
    };
  }, [attPreview]);

  const loadAllowedUsers = useCallback(async () => {
    setUsersLoading(true);
    try {
      const rows = await cutlistFirebaseBridge.listAllowedUsers();
      setAllowedUsers(rows || []);
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się pobrać listy użytkowników.',
        kind: 'error',
      });
    } finally {
      setUsersLoading(false);
    }
  }, []);

  const loadAllowedDomains = useCallback(async () => {
    setDomainsLoading(true);
    try {
      const rows = await cutlistFirebaseBridge.listAllowedDomains();
      setAllowedDomains(rows || []);
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się pobrać listy grup domenowych.',
        kind: 'error',
      });
    } finally {
      setDomainsLoading(false);
    }
  }, []);

  const loadProjects = useCallback(async () => {
    setProjectsLoading(true);
    try {
      const rows = await cutlistFirebaseBridge.listAllProjectsForAdmin();
      setProjects(rows || []);
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się pobrać listy zapisanych projektów.',
        kind: 'error',
      });
    } finally {
      setProjectsLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async () => {
    try {
      const rows = (await cutlistFirebaseBridge.listContactMessages()) as unknown as ContactMessageRecord[];
      setMessages(rows || []);
      setMessagesLoaded(true);
    } catch {
      setMessages([]);
      setMessagesLoaded(false);
    }
  }, []);

  const refreshAll = useCallback(() => {
    void loadAllowedUsers();
    void loadAllowedDomains();
    void loadProjects();
    void loadMessages();
  }, [loadAllowedUsers, loadAllowedDomains, loadProjects, loadMessages]);

  useEffect(() => {
    const unsubscribe = cutlistFirebaseBridge.onAuthChange((user) => {
      if (user && user.isAdmin) {
        setAdminUser(user);
        setLoginBanner(null);
        setBanner(null);
        refreshAll();
      } else {
        setAdminUser(null);
      }
    });
    return unsubscribe;
  }, [refreshAll]);

  const handleGoogleLogin = async () => {
    setLoginBusy(true);
    setLoginBanner(null);
    try {
      const user = await cutlistFirebaseBridge.signInWithGoogle();
      if (!user || !user.isAdmin) {
        await cutlistFirebaseBridge.signOut().catch(() => {});
        throw new Error('To konto Google nie ma uprawnień administratora.');
      }
      setAdminUser(user);
      refreshAll();
    } catch (err) {
      const errObj = err as { code?: string; message?: string };
      if (errObj?.code !== 'auth/popup-closed-by-user' && errObj?.code !== 'auth/cancelled-popup-request') {
        setLoginBanner({
          text: errObj?.message || 'Nie udało się zalogować.',
          kind: 'error',
        });
      }
    } finally {
      setLoginBusy(false);
    }
  };

  const handleLogout = async () => {
    await cutlistFirebaseBridge.signOut().catch(() => {});
    setAdminUser(null);
    setLoginBanner(null);
    setBanner(null);
  };

  const handleAddUser = async (e: FormEvent) => {
    e.preventDefault();
    const email = newEmail.trim().toLowerCase();
    const note = newNote.trim();
    if (!email) return;
    setAddingUser(true);
    setBanner(null);
    try {
      await cutlistFirebaseBridge.upsertAllowedUser({ email, note, active: true });
      setNewEmail('');
      setNewNote('');
      setBanner({ text: `Dodano dostęp dla: ${email}`, kind: 'success' });
      await loadAllowedUsers();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się dodać użytkownika.',
        kind: 'error',
      });
    } finally {
      setAddingUser(false);
    }
  };

  const handleToggleUser = async (user: AllowedUserRecord) => {
    try {
      await cutlistFirebaseBridge.upsertAllowedUser({
        email: user.email,
        note: user.note,
        active: !user.active,
      });
      setBanner({
        text: `${!user.active ? 'Przywrócono dostęp: ' : 'Zablokowano dostęp: '}${user.email}`,
        kind: 'success',
      });
      await loadAllowedUsers();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się zaktualizować statusu.',
        kind: 'error',
      });
    }
  };

  const handleRemoveUser = async (user: AllowedUserRecord) => {
    try {
      await cutlistFirebaseBridge.deleteAllowedUser(user.id);
      setBanner({ text: `Usunięto z listy: ${user.email}`, kind: 'success' });
      await loadAllowedUsers();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się usunąć użytkownika.',
        kind: 'error',
      });
    }
  };

  const handleAddDomain = async (e: FormEvent) => {
    e.preventDefault();
    const domain = normalizeDomain(newDomain);
    if (!domain) {
      setBanner({ text: 'Podaj poprawną domenę e-mail (np. leroymerlin.pl).', kind: 'error' });
      return;
    }
    const groupName = newGroupName.trim();
    if (!groupName) {
      setBanner({ text: 'Podaj nazwę grupy.', kind: 'error' });
      return;
    }
    const note = newDomainNote.trim();
    setAddingDomain(true);
    setBanner(null);
    try {
      await cutlistFirebaseBridge.upsertAllowedDomain({ domain, groupName, note, active: true });
      setNewDomain('');
      setNewGroupName('');
      setNewDomainNote('');
      setBanner({ text: `Dodano grupę „${groupName}” (@${domain})`, kind: 'success' });
      await loadAllowedDomains();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się dodać grupy domenowej.',
        kind: 'error',
      });
    } finally {
      setAddingDomain(false);
    }
  };

  const handleToggleDomain = async (entry: AllowedDomainRecord) => {
    try {
      await cutlistFirebaseBridge.upsertAllowedDomain({
        domain: entry.domain,
        groupName: entry.groupName,
        note: entry.note,
        active: !entry.active,
      });
      setBanner({
        text: `${!entry.active ? 'Przywrócono dostęp grupy: ' : 'Zablokowano dostęp grupy: '}@${entry.domain}`,
        kind: 'success',
      });
      await loadAllowedDomains();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się zaktualizować statusu grupy.',
        kind: 'error',
      });
    }
  };

  const handleRemoveDomain = async (entry: AllowedDomainRecord) => {
    try {
      await cutlistFirebaseBridge.deleteAllowedDomain(entry.id);
      setBanner({ text: `Usunięto grupę: @${entry.domain}`, kind: 'success' });
      await loadAllowedDomains();
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się usunąć grupy domenowej.',
        kind: 'error',
      });
    }
  };

  const handleOpenProjectInConfigurator = (project: AdminProjectRecord) => {
    window.location.href = `./?openProjectId=${encodeURIComponent(project.id)}`;
  };

  const handleDownloadProjectJson = (project: AdminProjectRecord) => {
    const payload = {
      id: project.id,
      name: project.name,
      activeMaterialId: project.activeMaterialId,
      materials: project.materials,
      createdAt: project.createdAt,
      updatedAt: project.updatedAt,
    };
    downloadTextFile(
      JSON.stringify(payload, null, 2),
      `${slugify(project.name || 'projekt')}.json`,
      'application/json;charset=utf-8',
    );
  };

  const handleDeleteProject = async (project: AdminProjectRecord) => {
    setBusyProjectId(project.id);
    setBanner(null);
    try {
      await cutlistFirebaseBridge.deleteProject(project.id);
      setProjects((prev) => prev.filter((p) => p.id !== project.id));
      setConfirmDeleteProjectId((prev) => (prev === project.id ? null : prev));
      setPreviewProject((prev) => (prev?.id === project.id ? null : prev));
      setBanner({ text: `Usunięto projekt z chmury: ${project.name}`, kind: 'success' });
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się usunąć projektu.',
        kind: 'error',
      });
    } finally {
      setBusyProjectId(null);
    }
  };

  const handleToggleMessageStatus = async (msg: ContactMessageRecord) => {
    const nextStatus = msg.status === 'done' ? 'open' : 'done';
    setBusyMsgId(msg.id);
    setBanner(null);
    try {
      await cutlistFirebaseBridge.setContactMessageStatus(msg.id, nextStatus);
      setMessages((prev) =>
        prev.map((row) => (row.id === msg.id ? { ...row, status: nextStatus } : row)),
      );
      setBanner({
        text: nextStatus === 'done' ? 'Oznaczono wiadomość jako zrobioną.' : 'Przywrócono wiadomość jako nową.',
        kind: 'success',
      });
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się zmienić statusu wiadomości.',
        kind: 'error',
      });
    } finally {
      setBusyMsgId(null);
    }
  };

  const handleDeleteMessage = async (msg: ContactMessageRecord) => {
    setBusyMsgId(msg.id);
    setBanner(null);
    try {
      await cutlistFirebaseBridge.deleteContactMessage(msg.id);
      setMessages((prev) => prev.filter((row) => row.id !== msg.id));
      setBanner({ text: 'Usunięto wiadomość.', kind: 'success' });
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się usunąć wiadomości.',
        kind: 'error',
      });
    } finally {
      setBusyMsgId(null);
    }
  };

  const handleOpenAttachment = async (msgId: string, meta: ContactAttachmentMeta) => {
    const key = `${msgId}:${meta.id}`;
    setLoadingAttKey(key);
    setBanner(null);
    try {
      const record = await cutlistFirebaseBridge.getContactAttachment(msgId, meta.id);
      if (!record || !record.dataUrl) {
        throw new Error('Nie znaleziono pliku załącznika.');
      }
      const blobUrl = dataUrlToSafeBlobUrl(record.dataUrl, record.mimeType);
      if (!blobUrl) {
        throw new Error('Nie udało się bezpiecznie otworzyć załącznika.');
      }
      setAttPreview((prev) => {
        if (prev?.blobUrl) URL.revokeObjectURL(prev.blobUrl);
        return {
          name: record.name || meta.name,
          mimeType: record.mimeType || meta.mimeType,
          sizeBytes: record.sizeBytes || meta.sizeBytes,
          blobUrl,
        };
      });
    } catch (err) {
      setBanner({
        text: (err as Error)?.message || 'Nie udało się pobrać załącznika.',
        kind: 'error',
      });
    } finally {
      setLoadingAttKey(null);
    }
  };

  if (!adminUser) {
    return (
      <div id="loginScreen" className="login-wrap">
        <h1>Panel administratora</h1>
        <div className="subtitle">
          Zaloguj się kontem Google administratora, aby zarządzać listą uprawnionych osób i wiadomościami.
        </div>
        {loginBanner && (
          <div className={`message visible ${loginBanner.kind}`}>{loginBanner.text}</div>
        )}
        <button
          type="button"
          className="primary"
          disabled={loginBusy}
          onClick={() => void handleGoogleLogin()}
        >
          Zaloguj przez Google (Administrator)
        </button>
      </div>
    );
  }

  const activeCount = allowedUsers.filter((u) => u.active).length;
  const blockedCount = allowedUsers.length - activeCount;
  const activeDomainCount = allowedDomains.filter((d) => d.active).length;
  const openMsgCount = messages.filter((m) => m.status !== 'done').length;
  const projectOwners = Array.from(
    new Map(
      projects.map((p) => [
        p.ownerId,
        p.ownerEmail || p.ownerDisplayName || p.ownerId || 'Nieznany',
      ]),
    ).entries(),
  );
  const projectSearchLower = projectSearch.trim().toLowerCase();
  const filteredProjects = projects.filter((p) => {
    if (projectOwnerFilter && p.ownerId !== projectOwnerFilter) return false;
    if (!projectSearchLower) return true;
    return (
      p.name.toLowerCase().includes(projectSearchLower) ||
      p.ownerEmail.toLowerCase().includes(projectSearchLower) ||
      p.ownerDisplayName.toLowerCase().includes(projectSearchLower) ||
      p.ownerId.toLowerCase().includes(projectSearchLower)
    );
  });

  return (
    <main className="page" id="adminPage">
      <div className="topbar">
        <div>
          <h1>Panel administratora — Rozkrój Pro</h1>
          <div className="subtitle">
            {`Zalogowano: ${adminUser.email} • silnik rozkroju działa w przeglądarce`}
          </div>
        </div>
        <div className="toolbar">
          <button type="button" onClick={() => { window.location.href = './'; }}>
            ← Wróć do konfiguratora
          </button>
          <button type="button" onClick={refreshAll}>
            Odśwież
          </button>
          <button type="button" onClick={() => void handleLogout()}>
            Wyloguj
          </button>
        </div>
      </div>

      {banner && <div className={`message visible ${banner.kind}`}>{banner.text}</div>}

      <section className="summary" aria-label="Podsumowanie">
        <div className="summary-card">
          <span className="summary-label">Aktywni użytkownicy</span>
          <strong className="summary-value">{usersLoading ? '—' : activeCount}</strong>
        </div>
        <div className="summary-card">
          <span className="summary-label">Zablokowani</span>
          <strong className="summary-value">{usersLoading ? '—' : blockedCount}</strong>
        </div>
        <div className="summary-card">
          <span className="summary-label">Aktywne grupy (domeny)</span>
          <strong className="summary-value">{domainsLoading ? '—' : activeDomainCount}</strong>
        </div>
        <div className="summary-card">
          <span className="summary-label">Zapisane projekty (chmura)</span>
          <strong className="summary-value">{projectsLoading ? '—' : projects.length}</strong>
        </div>
        <div className="summary-card">
          <span className="summary-label">Wiadomości kontaktowe (do zrobienia)</span>
          <strong className="summary-value">
            {messagesLoaded ? `${openMsgCount} / ${messages.length}` : '—'}
          </strong>
        </div>
      </section>

      <section className="summary-card settings-card">
        <div className="section-heading">
          <div>
            <h2>Grupy użytkowników (domeny e-mail)</h2>
            <p className="settings-help" style={{ marginBottom: 0 }}>
              Wszyscy logujący się zweryfikowanym kontem Google z podanej domeny (np.{' '}
              <strong>leroymerlin.pl</strong>) otrzymają dostęp. Indywidualna blokada na liście
              użytkowników poniżej ma zawsze wyższy priorytet.
            </p>
          </div>
        </div>

        <form className="add-domain-form" onSubmit={(e) => void handleAddDomain(e)} style={{ marginTop: '14px' }}>
          <input
            type="text"
            maxLength={253}
            placeholder="Domena e-mail (np. leroymerlin.pl)"
            required
            value={newDomain}
            onChange={(e) => setNewDomain(e.target.value)}
          />
          <input
            type="text"
            maxLength={80}
            placeholder="Nazwa grupy (np. Leroy Merlin)"
            required
            value={newGroupName}
            onChange={(e) => setNewGroupName(e.target.value)}
          />
          <input
            type="text"
            maxLength={120}
            placeholder="Notatka (opcjonalnie)"
            value={newDomainNote}
            onChange={(e) => setNewDomainNote(e.target.value)}
          />
          <button type="submit" className="primary" disabled={addingDomain}>
            + Dodaj grupę
          </button>
        </form>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Grupa</th>
                <th>Domena</th>
                <th>Notatka</th>
                <th>Status</th>
                <th>Dodano</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {domainsLoading ? (
                <tr>
                  <td colSpan={6} className="empty">
                    Ładowanie grup…
                  </td>
                </tr>
              ) : !allowedDomains.length ? (
                <tr>
                  <td colSpan={6} className="empty">
                    Brak zdefiniowanych grup domenowych.
                  </td>
                </tr>
              ) : (
                allowedDomains.map((entry) => (
                  <tr key={entry.id}>
                    <td>
                      <strong>{entry.groupName}</strong>
                    </td>
                    <td>{`@${entry.domain}`}</td>
                    <td>{entry.note || <span className="muted">—</span>}</td>
                    <td>
                      <span className={`status ${entry.active ? 'active' : 'blocked'}`}>
                        {entry.active ? 'Aktywna' : 'Zablokowana'}
                      </span>
                    </td>
                    <td className="muted">{formatPlDate(entry.createdAt)}</td>
                    <td>
                      <div className="action-group">
                        <button type="button" onClick={() => void handleToggleDomain(entry)}>
                          {entry.active ? 'Zablokuj' : 'Aktywuj'}
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => void handleRemoveDomain(entry)}
                        >
                          Usuń
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="summary-card settings-card">
        <div className="section-heading">
          <div>
            <h2>Uprawnieni użytkownicy (biała lista)</h2>
            <p className="settings-help" style={{ marginBottom: 0 }}>
              Indywidualna lista kont Google (poza aktywnymi grupami domenowymi i kontem administratora).
              Zablokowanie adresu na tej liście blokuje dostęp nawet wtedy, gdy jego domena jest aktywna.
            </p>
          </div>
        </div>

        <form className="add-user-form" onSubmit={(e) => void handleAddUser(e)} style={{ marginTop: '14px' }}>
          <input
            type="email"
            placeholder="Adres e-mail Google (np. jan@gmail.com)"
            required
            value={newEmail}
            onChange={(e) => setNewEmail(e.target.value)}
          />
          <input
            type="text"
            maxLength={120}
            placeholder="Notatka (opcjonalnie, np. firma / imię)"
            value={newNote}
            onChange={(e) => setNewNote(e.target.value)}
          />
          <button type="submit" className="primary" disabled={addingUser}>
            + Dodaj dostęp
          </button>
        </form>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Adres e-mail</th>
                <th>Notatka</th>
                <th>Status</th>
                <th>Dodano</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {usersLoading ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Ładowanie listy…
                  </td>
                </tr>
              ) : !allowedUsers.length ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Lista jest pusta — obecnie dostęp ma tylko konto administratora.
                  </td>
                </tr>
              ) : (
                allowedUsers.map((user) => (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.email}</strong>
                    </td>
                    <td>{user.note || <span className="muted">—</span>}</td>
                    <td>
                      <span className={`status ${user.active ? 'active' : 'blocked'}`}>
                        {user.active ? 'Aktywny' : 'Zablokowany'}
                      </span>
                    </td>
                    <td className="muted">{formatPlDate(user.createdAt)}</td>
                    <td>
                      <div className="action-group">
                        <button type="button" onClick={() => void handleToggleUser(user)}>
                          {user.active ? 'Zablokuj' : 'Aktywuj'}
                        </button>
                        <button
                          type="button"
                          className="danger"
                          onClick={() => void handleRemoveUser(user)}
                        >
                          Usuń
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="summary-card settings-card">
        <div className="section-heading">
          <div>
            <h2>Zapisane projekty w chmurze</h2>
            <p className="settings-help" style={{ marginBottom: 0 }}>
              Projekty wszystkich zalogowanych użytkowników (zapisywane automatycznie w tle oraz ręcznie w Firestore).
            </p>
          </div>
          <button type="button" onClick={() => void loadProjects()} disabled={projectsLoading}>
            Odśwież
          </button>
        </div>

        <div className="projects-toolbar">
          <input
            type="text"
            placeholder="Szukaj po nazwie projektu, e-mailu lub nazwie użytkownika…"
            value={projectSearch}
            onChange={(e) => setProjectSearch(e.target.value)}
          />
          <select
            value={projectOwnerFilter}
            onChange={(e) => setProjectOwnerFilter(e.target.value)}
            aria-label="Filtruj po użytkowniku"
          >
            <option value="">Wszyscy użytkownicy ({projectOwners.length})</option>
            {projectOwners.map(([uid, label]) => (
              <option key={uid} value={uid}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Projekt</th>
                <th>Użytkownik</th>
                <th>Materiały / formatki</th>
                <th>Ostatnia zmiana</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {projectsLoading ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Ładowanie projektów…
                  </td>
                </tr>
              ) : !filteredProjects.length ? (
                <tr>
                  <td colSpan={5} className="empty">
                    {projects.length
                      ? 'Brak projektów pasujących do filtra.'
                      : 'Brak zapisanych projektów w chmurze.'}
                  </td>
                </tr>
              ) : (
                filteredProjects.map((proj) => {
                  const isBusy = busyProjectId === proj.id;
                  const confirming = confirmDeleteProjectId === proj.id;
                  return (
                    <tr key={proj.id}>
                      <td>
                        <strong>{proj.name}</strong>
                        <div className="muted">{proj.id}</div>
                      </td>
                      <td>
                        <strong>{proj.ownerDisplayName || proj.ownerEmail || '—'}</strong>
                        <div className="muted">{proj.ownerEmail || proj.ownerId}</div>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {`${proj.materialCount} mat. • ${proj.itemCount} form.`}
                      </td>
                      <td className="muted" style={{ whiteSpace: 'nowrap' }}>
                        {formatPlDate(proj.updatedAt || proj.createdAt)}
                      </td>
                      <td>
                        <div className="action-group">
                          <button
                            type="button"
                            className="primary"
                            onClick={() => handleOpenProjectInConfigurator(proj)}
                          >
                            Otwórz
                          </button>
                          <button type="button" onClick={() => setPreviewProject(proj)}>
                            Podgląd
                          </button>
                          <button type="button" onClick={() => handleDownloadProjectJson(proj)}>
                            JSON
                          </button>
                          {confirming ? (
                            <>
                              <button
                                type="button"
                                className="danger"
                                disabled={isBusy}
                                onClick={() => void handleDeleteProject(proj)}
                              >
                                {isBusy ? 'Usuwanie…' : 'Potwierdź'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteProjectId(null)}
                              >
                                Anuluj
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              className="danger"
                              disabled={isBusy}
                              onClick={() => setConfirmDeleteProjectId(proj.id)}
                            >
                              Usuń
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="summary-card settings-card">
        <div className="section-heading">
          <div>
            <h2>Wiadomości z formularza kontaktowego</h2>
            <p className="settings-help" style={{ marginBottom: 0 }}>
              Wiadomości zapisane w dedykowanej bazie Firestore.
            </p>
          </div>
          <button type="button" onClick={() => void loadMessages()}>
            Odśwież
          </button>
        </div>
        <div className="table-scroll" style={{ marginTop: '10px' }}>
          <table>
            <thead>
              <tr>
                <th>Data</th>
                <th>Nadawca</th>
                <th>Treść i załączniki</th>
                <th>Status</th>
                <th>Akcje</th>
              </tr>
            </thead>
            <tbody>
              {!messagesLoaded ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Ładowanie wiadomości…
                  </td>
                </tr>
              ) : !messages.length ? (
                <tr>
                  <td colSpan={5} className="empty">
                    Brak wiadomości.
                  </td>
                </tr>
              ) : (
                messages.map((msg) => {
                  const isDone = msg.status === 'done';
                  const isBusy = busyMsgId === msg.id;
                  return (
                    <tr key={msg.id} className={isDone ? 'msg-row-done' : ''}>
                      <td style={{ whiteSpace: 'nowrap' }}>{formatPlDate(msg.createdAt)}</td>
                      <td>
                        <strong>{msg.name || '—'}</strong>
                        <div className="muted">{msg.email}</div>
                      </td>
                      <td style={{ maxWidth: '460px' }}>
                        <div className="msg-text" style={{ whiteSpace: 'pre-wrap' }}>
                          {msg.message}
                        </div>
                        {Array.isArray(msg.attachmentsMeta) && msg.attachmentsMeta.length > 0 && (
                          <div className="att-list">
                            {msg.attachmentsMeta.map((att) => {
                              const attKey = `${msg.id}:${att.id}`;
                              const isLoading = loadingAttKey === attKey;
                              const isPdf = att.mimeType === 'application/pdf';
                              return (
                                <button
                                  key={att.id}
                                  type="button"
                                  className="att-chip"
                                  disabled={isLoading}
                                  title={`Otwórz załącznik: ${att.name}`}
                                  onClick={() => void handleOpenAttachment(msg.id, att)}
                                >
                                  <span>{isPdf ? 'PDF' : 'IMG'}</span>
                                  <span className="att-chip-name">
                                    {isLoading ? 'Ładowanie…' : att.name}
                                  </span>
                                  <span className="att-chip-size">{formatBytes(att.sizeBytes)}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </td>
                      <td>
                        <span className={`status ${isDone ? 'done' : 'open'}`}>
                          {isDone ? 'Zrobiona' : 'Nowa'}
                        </span>
                      </td>
                      <td>
                        <div className="action-group">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleMessageStatus(msg)}
                          >
                            {isDone ? 'Cofnij' : 'Zrobione'}
                          </button>
                          <button
                            type="button"
                            className="danger"
                            disabled={isBusy}
                            onClick={() => void handleDeleteMessage(msg)}
                          >
                            Usuń
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {attPreview && (
        <div
          className="att-modal-overlay"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeAttPreview();
          }}
        >
          <section className="att-modal-box" role="dialog" aria-modal="true" aria-label={attPreview.name}>
            <div className="att-modal-header">
              <div className="att-modal-title" title={attPreview.name}>
                {attPreview.name} ({formatBytes(attPreview.sizeBytes)})
              </div>
              <div className="att-modal-actions">
                <a
                  href={attPreview.blobUrl}
                  download={attPreview.name}
                  className="btn-link"
                >
                  Pobierz
                </a>
                <button type="button" onClick={closeAttPreview}>
                  Zamknij
                </button>
              </div>
            </div>
            <div className="att-modal-body">
              {attPreview.mimeType === 'application/pdf' ? (
                <iframe
                  src={attPreview.blobUrl}
                  title={attPreview.name}
                  className="att-modal-pdf"
                />
              ) : (
                <img
                  src={attPreview.blobUrl}
                  alt={attPreview.name}
                  className="att-modal-img"
                />
              )}
            </div>
          </section>
        </div>
      )}

      {previewProject && (
        <div
          className="att-modal-overlay"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPreviewProject(null);
          }}
        >
          <section className="att-modal-box" role="dialog" aria-modal="true" aria-label={previewProject.name}>
            <div className="att-modal-header">
              <div className="att-modal-title" title={previewProject.name}>
                {`Projekt: ${previewProject.name}`}
              </div>
              <div className="att-modal-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() => handleOpenProjectInConfigurator(previewProject)}
                >
                  Otwórz w konfiguratorze
                </button>
                <button type="button" onClick={() => handleDownloadProjectJson(previewProject)}>
                  Pobierz JSON
                </button>
                <button type="button" onClick={() => setPreviewProject(null)}>
                  Zamknij
                </button>
              </div>
            </div>
            <div className="att-modal-body project-preview-body">
              <div className="project-meta-grid">
                <div className="project-meta-item">
                  <span className="project-meta-label">Użytkownik</span>
                  <strong>{previewProject.ownerEmail || previewProject.ownerDisplayName || previewProject.ownerId}</strong>
                </div>
                <div className="project-meta-item">
                  <span className="project-meta-label">Ostatnia aktualizacja</span>
                  <strong>{formatPlDate(previewProject.updatedAt || previewProject.createdAt)}</strong>
                </div>
                <div className="project-meta-item">
                  <span className="project-meta-label">Materiały / formatki</span>
                  <strong>{`${previewProject.materialCount} mat. • ${previewProject.itemCount} form.`}</strong>
                </div>
              </div>

              {previewProject.materials.map((rawMat, matIdx) => {
                const matName = String(rawMat.name || `Materiał ${matIdx + 1}`);
                const state = (rawMat.state && typeof rawMat.state === 'object'
                  ? rawMat.state
                  : {}) as Record<string, unknown>;
                const sheets = Array.isArray(state.availableSheets)
                  ? (state.availableSheets as Record<string, unknown>[])
                  : [];
                const itemGroups = Array.isArray(state.itemGroups)
                  ? (state.itemGroups as Record<string, unknown>[])
                  : [];
                return (
                  <div className="project-mat-card" key={String(rawMat.id || matIdx)}>
                    <h3>{matName}</h3>
                    <div className="muted" style={{ marginBottom: '8px' }}>
                      {sheets.length
                        ? `Płyty: ${sheets.map((s) => `${String(s.w ?? '?')}×${String(s.h ?? '?')} mm (${String(s.qty ?? 1)} szt.)`).join(', ')}`
                        : 'Brak zdefiniowanych płyt.'}
                    </div>
                    {!itemGroups.length ? (
                      <div className="muted">Brak formatek w tym materiale.</div>
                    ) : (
                      <div className="table-scroll">
                        <table>
                          <thead>
                            <tr>
                              <th>Nazwa</th>
                              <th>Wymiary</th>
                              <th>Ilość</th>
                              <th>Obrót / Słoje</th>
                            </tr>
                          </thead>
                          <tbody>
                            {itemGroups.map((g, gi) => {
                              const grain = String(g.grain || 'any');
                              const grainLabel = grain === 'any' || grain === 'none' ? 'Dowolnie' : grain === 'horizontal' ? 'Poziomo' : 'Pionowo';
                              return (
                                <tr key={String(g.id || gi)}>
                                  <td>{String(g.name || '—')}</td>
                                  <td style={{ whiteSpace: 'nowrap' }}>{`${String(g.w ?? '?')} × ${String(g.h ?? '?')} mm`}</td>
                                  <td>{String(g.qty ?? 1)}</td>
                                  <td>{grainLabel}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </main>
  );
}

export default AdminApp;
