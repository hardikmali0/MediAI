import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  ensureUserDirectoryAndProfile,
  logAuditEvent,
  savePatientProfile,
} from '../lib/firestore';
import type { PatientProfile, SupportedLanguage } from '../types/medical';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  profile: PatientProfile | null;
  isAdmin: boolean;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (fullName: string, email: string, password: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshUserStatus: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfileLocal: (next: PatientProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem('mediai_lang');
    if (saved === 'en' || saved === 'hi' || saved === 'hinglish') return saved;
    return 'en';
  });

  const loadUserProfile = useCallback(
    async (firebaseUser: User) => {
      try {
        const res = await ensureUserDirectoryAndProfile(
          firebaseUser.uid,
          firebaseUser.displayName || '',
          firebaseUser.email || '',
          language
        );
        setProfile(res.profile);
        setIsAdmin(res.isAdmin);
        if (
          res.profile.preferredLanguage &&
          ['en', 'hi', 'hinglish'].includes(res.profile.preferredLanguage)
        ) {
          setLanguageState(res.profile.preferredLanguage);
          localStorage.setItem('mediai_lang', res.profile.preferredLanguage);
        }
      } catch (err) {
        console.error('Failed to load patient profile:', err);
        const fallbackAdmin =
          firebaseUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
          firebaseUser.emailVerified;
        setIsAdmin(Boolean(fallbackAdmin));
        setProfile({
          userId: firebaseUser.uid,
          fullName: firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Patient',
          email: firebaseUser.email || '',
          preferredLanguage: language,
          dataConsentAccepted: true,
        });
      }
    },
    [language]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        await loadUserProfile(firebaseUser);
      } else {
        setProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserProfile]);

  const setLanguage = useCallback(
    (lang: SupportedLanguage) => {
      setLanguageState(lang);
      localStorage.setItem('mediai_lang', lang);
      if (user && user.emailVerified && profile) {
        const updated = { ...profile, preferredLanguage: lang };
        setProfile(updated);
        savePatientProfile(user.uid, updated).catch(() => {});
      }
    },
    [user, profile]
  );

  const signInWithGoogle = async () => {
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user) {
      await loadUserProfile(cred.user);
      await logAuditEvent('login_google', 'auth', 'success', 'User authenticated via Google');
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    if (cred.user) {
      await loadUserProfile(cred.user);
      await logAuditEvent('login_email', 'auth', 'success', 'User authenticated via email');
    }
  };

  const registerWithEmail = async (fullName: string, email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
    await updateProfile(cred.user, { displayName: fullName.trim() });
    await sendEmailVerification(cred.user);
    await loadUserProfile(cred.user);
  };

  const requestPasswordReset = async (email: string) => {
    await sendPasswordResetEmail(auth, email.trim());
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
    }
  };

  const refreshUserStatus = async () => {
    if (auth.currentUser) {
      await reload(auth.currentUser);
      setUser({ ...auth.currentUser } as User);
      await loadUserProfile(auth.currentUser);
    }
  };

  const logout = async () => {
    await logAuditEvent('logout', 'auth', 'success', 'User signed out');
    await signOut(auth);
    setProfile(null);
    setIsAdmin(false);
  };

  const refreshProfile = async () => {
    if (auth.currentUser) {
      await loadUserProfile(auth.currentUser);
    }
  };

  const updateProfileLocal = (next: PatientProfile) => {
    setProfile(next);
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
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        requestPasswordReset,
        resendVerificationEmail,
        refreshUserStatus,
        logout,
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
