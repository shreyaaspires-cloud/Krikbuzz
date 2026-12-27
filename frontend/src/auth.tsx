import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, apiClient, setAuthToken } from './api';
import type { User } from './types';

const STORAGE_KEY = 'krikbuzz:auth';

interface AuthContextValue {
  user: User | null;
  token: string | null;
  ready: boolean;
  login: (email: string, password: string) => Promise<User>;
  signup: (email: string, password: string, name: string) => Promise<User>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface StoredAuth {
  token: string;
  user: User;
}

function readStored(): StoredAuth | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.token === 'string' && parsed.user && typeof parsed.user.id === 'string') {
      return parsed as StoredAuth;
    }
  } catch {
    // ignore corrupt storage
  }
  return null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [auth, setAuth] = useState<StoredAuth | null>(() => {
    const stored = readStored();
    setAuthToken(stored?.token ?? null);
    return stored;
  });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    if (!auth?.token) {
      setReady(true);
      return;
    }
    apiClient
      .me(auth.token)
      .then((profile) => {
        if (!active) return;
        const next = { token: auth.token, user: profile.user };
        setAuth(next);
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
        setReady(true);
      })
      .catch((err: unknown) => {
        if (!active) return;
        if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
          setAuth(null);
          setAuthToken(null);
          localStorage.removeItem(STORAGE_KEY);
        }
        setReady(true);
      });
    return () => {
      active = false;
    };
    // Only validate once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const persist = useCallback((next: StoredAuth) => {
    setAuth(next);
    setAuthToken(next.token);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await apiClient.login(email, password);
      persist({ token: res.token, user: res.user });
      return res.user;
    },
    [persist],
  );

  const signup = useCallback(
    async (email: string, password: string, name: string) => {
      const res = await apiClient.signup(email, password, name);
      persist({ token: res.token, user: res.user });
      return res.user;
    },
    [persist],
  );

  const logout = useCallback(() => {
    setAuth(null);
    setAuthToken(null);
    localStorage.removeItem(STORAGE_KEY);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user: auth?.user ?? null, token: auth?.token ?? null, ready, login, signup, logout }),
    [auth, ready, login, signup, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
