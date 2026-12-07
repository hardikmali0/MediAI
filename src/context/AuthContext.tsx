import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetchWorkspaceSession } from '../lib/emailAuthClient';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  ensureUserDirectoryAndProfile,
  savePatientProfile,
} from '../lib/firestore';
import type { PatientProfile, SupportedLanguage } from '../types/medical';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}

const DEFAULT_FALLBACK_USER: AuthUser = {
  uid: 'mediai_workspace_user',
  email: BOOTSTRAPPED_ADMIN_EMAIL,
  displayName: 'MediAI Patient',
  emailVerified: true,
};

interface AuthContextValue {
  user: AuthUser;
  authReady: boolean;
  profile: PatientProfile | null;
  isAdmin: boolean;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  refreshProfile: () => Promise<void>;
  updateProfileLocal: (next: PatientProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser>(DEFAULT_FALLBACK_USER);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(true);
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem('mediai_lang');
    if (saved === 'en' || saved === 'hi' || saved === 'hinglish') return saved;
    return 'en';
  });

  const loadWorkspaceProfile = useCallback(
    async (activeUser: AuthUser) => {
      try {
        const res = await ensureUserDirectoryAndProfile(
          activeUser.uid,
          activeUser.displayName || 'MediAI Patient',
          activeUser.email || BOOTSTRAPPED_ADMIN_EMAIL,
          language
        );
        setProfile(res.profile);
        setIsAdmin(true);
        if (
          res.profile.preferredLanguage &&
          ['en', 'hi', 'hinglish'].includes(res.profile.preferredLanguage)
        ) {
          setLanguageState(res.profile.preferredLanguage);
          localStorage.setItem('mediai_lang', res.profile.preferredLanguage);
        }
      } catch (err) {
        console.error('Failed to load patient profile:', err);
        setIsAdmin(true);
        setProfile({
          userId: activeUser.uid,
          fullName: activeUser.displayName || 'MediAI Patient',
          email: activeUser.email || BOOTSTRAPPED_ADMIN_EMAIL,
          preferredLanguage: language,
          dataConsentAccepted: true,
        });
      }
    },
    [language]
  );

  useEffect(() => {
    let active = true;
    (async () => {
      let resolvedUser = DEFAULT_FALLBACK_USER;
      try {
        const res = await apiFetchWorkspaceSession();
        if (res.user) {
          resolvedUser = {
            uid: res.user.uid,
            email: res.user.email,
            displayName: res.user.displayName,
            emailVerified: true,
          };
        }
      } catch {
        // Fall back gracefully if backend is momentarily unavailable
      }
      if (!active) return;
      setUser(resolvedUser);
      await loadWorkspaceProfile(resolvedUser);
      if (active) {
        setAuthReady(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadWorkspaceProfile]);

  const setLanguage = useCallback(
    (lang: SupportedLanguage) => {
      setLanguageState(lang);
      localStorage.setItem('mediai_lang', lang);
      if (profile) {
        const updated = { ...profile, preferredLanguage: lang };
        setProfile(updated);
        savePatientProfile(user.uid, updated).catch(() => {});
      }
    },
    [user, profile]
  );

  const refreshProfile = async () => {
    await loadWorkspaceProfile(user);
  };

  const updateProfileLocal = (next: PatientProfile) => {
    setProfile(next);
    if (next.fullName) {
      setUser((prev) => ({ ...prev, displayName: next.fullName }));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        profile,
        isAdmin,
        language,
        setLanguage,
        refreshProfile,
        updateProfileLocal,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
