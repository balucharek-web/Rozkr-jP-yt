import { useCallback, useEffect, useState } from 'react';
import { cutlistFirebaseBridge } from '../firebase';
import type { AuthUser } from '../types/auth';

export interface UseAuthResult {
  user: AuthUser | null;
  loading: boolean;
  signIn: () => Promise<AuthUser>;
  signOut: () => Promise<void>;
  refreshAccess: () => Promise<AuthUser | null>;
}

export function useAuth(): UseAuthResult {
  const [user, setUser] = useState<AuthUser | null>(() => cutlistFirebaseBridge.getCurrentUser());
  const [loading, setLoading] = useState<boolean>(() => !cutlistFirebaseBridge.isReady());

  useEffect(() => {
    const unsubscribe = cutlistFirebaseBridge.onAuthChange((nextUser) => {
      setUser(nextUser);
      setLoading(false);
    });
    return unsubscribe;
  }, []);

  const signIn = useCallback(async () => {
    const nextUser = await cutlistFirebaseBridge.signInWithGoogle();
    setUser(nextUser);
    return nextUser;
  }, []);

  const signOut = useCallback(async () => {
    await cutlistFirebaseBridge.signOut();
    setUser(null);
  }, []);

  const refreshAccess = useCallback(async () => {
    const nextUser = await cutlistFirebaseBridge.refreshCurrentUser();
    setUser(nextUser);
    return nextUser;
  }, []);

  return { user, loading, signIn, signOut, refreshAccess };
}
