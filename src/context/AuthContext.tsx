import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { getSupabaseConfigStatus, isSupabaseConfigured, supabase, type SupabaseConfigStatus } from '../lib/supabase';
import {
  loadAccountBundle,
  signOutFromSupabase,
} from '../lib/authService';
import type { AccountBundle, AppRole } from '../types/database';
import { getPrimaryRole } from '../utils/authValidation';

interface AuthContextValue {
  configStatus: SupabaseConfigStatus;
  configured: boolean;
  loading: boolean;
  session: Session | null;
  user: User | null;
  account: AccountBundle | null;
  roles: AppRole[];
  primaryRole: AppRole;
  sessionExpired: boolean;
  clearSessionExpired: () => void;
  refreshAccount: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const configStatus = useMemo(() => getSupabaseConfigStatus(), []);
  const [loading, setLoading] = useState<boolean>(isSupabaseConfigured);
  const [session, setSession] = useState<Session | null>(null);
  const [account, setAccount] = useState<AccountBundle | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);

  const loadBundleForUser = useCallback(async (userId: string) => {
    const res = await loadAccountBundle(userId);
    if (res.ok && res.data) {
      setAccount(res.data);
    } else {
      setAccount(null);
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let mounted = true;
    let hadActiveSession = false;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const initialSession = data.session ?? null;
      hadActiveSession = Boolean(initialSession);
      setSession(initialSession);
      if (initialSession?.user) {
        void loadBundleForUser(initialSession.user.id).finally(() => {
          if (mounted) setLoading(false);
        });
      } else {
        setLoading(false);
      }
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' && hadActiveSession) {
        setSessionExpired(true);
      }
      hadActiveSession = Boolean(nextSession);
      setSession(nextSession);
      if (nextSession?.user) {
        setSessionExpired(false);
        void loadBundleForUser(nextSession.user.id);
      } else {
        setAccount(null);
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadBundleForUser]);

  const refreshAccount = useCallback(async () => {
    if (session?.user) {
      await loadBundleForUser(session.user.id);
    }
  }, [session, loadBundleForUser]);

  const signOut = useCallback(async () => {
    await signOutFromSupabase();
    setSessionExpired(false);
    setSession(null);
    setAccount(null);
  }, []);

  const clearSessionExpired = useCallback(() => setSessionExpired(false), []);

  const roles = useMemo<AppRole[]>(() => account?.roles ?? [], [account]);
  const primaryRole = useMemo<AppRole>(() => getPrimaryRole(roles), [roles]);

  const value = useMemo<AuthContextValue>(
    () => ({
      configStatus,
      configured: isSupabaseConfigured,
      loading,
      session,
      user: session?.user ?? null,
      account,
      roles,
      primaryRole,
      sessionExpired,
      clearSessionExpired,
      refreshAccount,
      signOut,
    }),
    [
      configStatus,
      loading,
      session,
      account,
      roles,
      primaryRole,
      sessionExpired,
      clearSessionExpired,
      refreshAccount,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
