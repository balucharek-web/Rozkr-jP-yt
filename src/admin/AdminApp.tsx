import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { cutlistFirebaseBridge, type AllowedUserRecord } from '../firebase';
import type { AuthUser, ContactMessageRecord } from '../types/auth';

type MessageKind = 'error' | 'success';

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
  const [messages, setMessages] = useState<ContactMessageRecord[]>([]);
  const [messagesLoaded, setMessagesLoaded] = useState(false);

  const [newEmail, setNewEmail] = useState('');
  const [newNote, setNewNote] = useState('');
  const [addingUser, setAddingUser] = useState(false);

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
    void loadMessages();
  }, [loadAllowedUsers, loadMessages]);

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
          <span className="summary-label">Wiadomości kontaktowe</span>
          <strong className="summary-value">{messagesLoaded ? messages.length : '—'}</strong>
        </div>
      </section>

      <section className="summary-card settings-card">
        <div className="section-heading">
          <div>
            <h2>Uprawnieni użytkownicy (biała lista)</h2>
            <p className="settings-help" style={{ marginBottom: 0 }}>
              Tylko adresy Google znajdujące się na tej liście (oraz konto administratora) mogą korzystać
              z konfiguratora i synchronizacji projektów w Firebase.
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
                <th>Treść</th>
              </tr>
            </thead>
            <tbody>
              {!messagesLoaded ? (
                <tr>
                  <td colSpan={3} className="empty">
                    Brak wiadomości.
                  </td>
                </tr>
              ) : !messages.length ? (
                <tr>
                  <td colSpan={3} className="empty">
                    Brak wiadomości.
                  </td>
                </tr>
              ) : (
                messages.map((msg) => (
                  <tr key={msg.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatPlDate(msg.createdAt)}</td>
                    <td>
                      <strong>{msg.name || '—'}</strong>
                      <div className="muted">{msg.email}</div>
                    </td>
                    <td style={{ whiteSpace: 'pre-wrap', maxWidth: '520px' }}>{msg.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}

export default AdminApp;
