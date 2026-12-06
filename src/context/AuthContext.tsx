import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  apiForgotPassword,
  apiLoginEmailPassword,
  apiLogoutEmail,
  apiRegisterEmail,
  apiRequestEmailLoginCode,
  apiResendVerificationCode,
  apiResetPassword,
  apiVerifyEmailCode,
  apiVerifyEmailLoginCode,
  hasEmailAuthSession,
  setEmailAuthToken,
  type EmailAuthUser,
} from '../lib/emailAuthClient';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  ensureUserDirectoryAndProfile,
  logAuditEvent,
  savePatientProfile,
} from '../lib/firestore';
import type { PatientProfile, SupportedLanguage } from '../types/medical';

export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  authProvider: 'firebase' | 'email';
}

interface AuthContextValue {
  user: AuthUser | null;
  authReady: boolean;
  profile: PatientProfile | null;
  isAdmin: boolean;
  language: SupportedLanguage;
  setLanguage: (lang: SupportedLanguage) => void;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (
    fullName: string,
    email: string,
    password: string
  ) => Promise<{ email: string; message: string; requiresVerification: boolean }>;
  verifyEmailCode: (email: string, code: string) => Promise<void>;
  resendEmailVerificationCode: (email: string) => Promise<{ message: string; alreadyVerified?: boolean }>;
  requestEmailLoginCode: (email: string) => Promise<{ email: string; message: string }>;
  verifyEmailLoginCode: (email: string, code: string) => Promise<void>;
  requestPasswordReset: (email: string) => Promise<{ message: string }>;
  completePasswordReset: (email: string, code: string, newPassword: string) => Promise<{ message: string }>;
  resendVerificationEmail: () => Promise<void>;
  refreshUserStatus: () => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  updateProfileLocal: (next: PatientProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseUser(u: FirebaseUser): AuthUser {
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    emailVerified: u.emailVerified,
    authProvider: 'firebase',
  };
}

function mapEmailUser(u: EmailAuthUser): AuthUser {
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    emailVerified: u.emailVerified,
    authProvider: 'email',
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<PatientProfile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const emailAuthActiveRef = useRef(false);
  const [language, setLanguageState] = useState<SupportedLanguage>(() => {
    const saved = localStorage.getItem('mediai_lang');
    if (saved === 'en' || saved === 'hi' || saved === 'hinglish') return saved;
    return 'en';
  });

  const loadUserProfile = useCallback(
    async (activeUser: AuthUser) => {
      try {
        const res = await ensureUserDirectoryAndProfile(
          activeUser.uid,
          activeUser.displayName || '',
          activeUser.email || '',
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
          activeUser.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
          activeUser.emailVerified;
        setIsAdmin(Boolean(fallbackAdmin));
        setProfile({
          userId: activeUser.uid,
          fullName: activeUser.displayName || activeUser.email?.split('@')[0] || 'Patient',
          email: activeUser.email || '',
          preferredLanguage: language,
          dataConsentAccepted: true,
        });
      }
    },
    [language]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        emailAuthActiveRef.current = false;
        setEmailAuthToken(null);
        const mapped = mapFirebaseUser(firebaseUser);
        setUser(mapped);
        await loadUserProfile(mapped);
      } else if (!emailAuthActiveRef.current && !hasEmailAuthSession()) {
        setUser(null);
        setProfile(null);
        setIsAdmin(false);
      }
      setAuthReady(true);
    });
    return unsub;
  }, [loadUserProfile]);

  const activateEmailSession = useCallback(
    async (token: string, emailUser: EmailAuthUser) => {
      // Ensure any prior Firebase session is closed cleanly
      if (auth.currentUser) {
        await signOut(auth).catch(() => {});
      }
      setEmailAuthToken(token);
      emailAuthActiveRef.current = true;
      const mapped = mapEmailUser(emailUser);
      setUser(mapped);
      await loadUserProfile(mapped);
    },
    [loadUserProfile]
  );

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
    setEmailAuthToken(null);
    emailAuthActiveRef.current = false;
    const cred = await signInWithPopup(auth, googleProvider);
    if (cred.user) {
      const mapped = mapFirebaseUser(cred.user);
      setUser(mapped);
      await loadUserProfile(mapped);
      await logAuditEvent('login_google', 'auth', 'success', 'User authenticated via Google');
    }
  };

  const signInWithEmail = async (email: string, password: string) => {
    const res = await apiLoginEmailPassword(email.trim(), password);
    await activateEmailSession(res.token, res.user);
  };

  const registerWithEmail = async (fullName: string, email: string, password: string) => {
    const res = await apiRegisterEmail(fullName.trim(), email.trim(), password);
    return {
      email: res.email,
      message: res.message,
      requiresVerification: res.requiresVerification,
    };
  };

  const verifyEmailCode = async (email: string, code: string) => {
    const res = await apiVerifyEmailCode(email.trim(), code.trim());
    await activateEmailSession(res.token, res.user);
  };

  const resendEmailVerificationCode = async (email: string) => {
    const res = await apiResendVerificationCode(email.trim());
    return { message: res.message, alreadyVerified: res.alreadyVerified };
  };

  const requestEmailLoginCode = async (email: string) => {
    const res = await apiRequestEmailLoginCode(email.trim());
    return { email: res.email, message: res.message };
  };

  const verifyEmailLoginCode = async (email: string, code: string) => {
    const res = await apiVerifyEmailLoginCode(email.trim(), code.trim());
    await activateEmailSession(res.token, res.user);
  };

  const requestPasswordReset = async (email: string) => {
    const res = await apiForgotPassword(email.trim());
    return { message: res.message };
  };

  const completePasswordReset = async (email: string, code: string, newPassword: string) => {
    const res = await apiResetPassword(email.trim(), code.trim(), newPassword);
    return { message: res.message };
  };

  const resendVerificationEmail = async () => {
    if (auth.currentUser) {
      await sendEmailVerification(auth.currentUser);
      return;
    }
    if (user?.email) {
      await apiResendVerificationCode(user.email);
    }
  };

  const refreshUserStatus = async () => {
    if (auth.currentUser) {
      await reload(auth.currentUser);
      const mapped = mapFirebaseUser(auth.currentUser);
      setUser(mapped);
      await loadUserProfile(mapped);
    } else if (user) {
      await loadUserProfile(user);
    }
  };

  const logout = async () => {
    if (emailAuthActiveRef.current || hasEmailAuthSession()) {
      await apiLogoutEmail();
      emailAuthActiveRef.current = false;
      setUser(null);
      setProfile(null);
      setIsAdmin(false);
      return;
    }
    await logAuditEvent('logout', 'auth', 'success', 'User signed out');
    await signOut(auth);
    setUser(null);
    setProfile(null);
    setIsAdmin(false);
  };

  const refreshProfile = async () => {
    if (user) {
      await loadUserProfile(user);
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
        verifyEmailCode,
        resendEmailVerificationCode,
        requestEmailLoginCode,
        verifyEmailLoginCode,
        requestPasswordReset,
        completePasswordReset,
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
