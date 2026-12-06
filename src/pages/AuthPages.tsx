import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  KeyRound,
  Mail,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { activeFirebaseProjectId } from '../lib/firebase';
import { useAuth } from '../context/AuthContext';
import type { PageRoute } from '../types/medical';
import { MediAILogo } from '../components/MediAILogo';

interface AuthPagesProps {
  mode: 'login' | 'register';
  onNavigate: (route: PageRoute) => void;
}

export const AuthPages: React.FC<AuthPagesProps> = ({ mode, onNavigate }) => {
  const { signInWithGoogle, signInWithEmail, registerWithEmail, requestPasswordReset } = useAuth();
  const [view, setView] = useState<'login' | 'register' | 'forgot'>(mode);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  React.useEffect(() => {
    setView(mode);
    setError(null);
    setUnauthorizedDomain(null);
    setSuccessMsg(null);
  }, [mode]);

  const formatFirebaseAuthError = (err: unknown): string => {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/unauthorized-domain')) {
      const host = window.location.hostname || window.location.host;
      setUnauthorizedDomain(host);
      return `This domain (${host}) is not yet listed in your Firebase project's Authorized Domains for Google Sign-In.`;
    }
    if (msg.includes('auth/operation-not-allowed')) {
      return 'Email/Password sign-in is not yet enabled in your Firebase Console (Authentication → Sign-in method → Email/Password). You can use "Continue with Google" immediately above, or enable Email/Password in Firebase Console.';
    }
    if (msg.includes('auth/popup-blocked')) {
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site and click "Continue with Google" again.';
    }
    if (msg.includes('auth/popup-closed-by-user') || msg.includes('auth/cancelled-popup-request')) {
      return 'Google sign-in popup was closed before completion. Please try again.';
    }
    if (msg.includes('auth/network-request-failed')) {
      return 'Network error while reaching Firebase Authentication. Please check your internet connection and retry.';
    }
    if (msg.includes('auth/email-already-in-use')) {
      return 'An account with this email already exists. Please sign in instead.';
    }
    if (
      msg.includes('auth/invalid-credential') ||
      msg.includes('auth/wrong-password') ||
      msg.includes('auth/user-not-found')
    ) {
      return 'Incorrect email or password. Please verify your credentials or reset your password.';
    }
    if (msg.includes('auth/weak-password')) {
      return 'Password should be at least 6 characters long.';
    }
    return msg;
  };

  const handleCopyDomain = async (domain: string) => {
    try {
      await navigator.clipboard.writeText(domain);
      setCopiedDomain(true);
      window.setTimeout(() => setCopiedDomain(false), 2200);
    } catch {
      // Ignore if clipboard API restricted
    }
  };

  const handleGoogleAuth = async () => {
    setError(null);
    setUnauthorizedDomain(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      await signInWithGoogle();
      onNavigate('dashboard');
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setUnauthorizedDomain(null);
    setSuccessMsg(null);

    if (view === 'forgot') {
      if (!email.trim()) {
        setError('Please enter your registered email address.');
        return;
      }
      setLoading(true);
      try {
        await requestPasswordReset(email);
        setSuccessMsg(
          'Password reset link sent. Please check your inbox and spam folder to set a new password.'
        );
      } catch (err) {
        setError(formatFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (view === 'register') {
      if (!fullName.trim()) {
        setError('Please enter your full name.');
        return;
      }
      if (password.length < 6) {
        setError('Password must be at least 6 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      if (!consentChecked) {
        setError('Please acknowledge the medical safety disclaimer and privacy terms to create an account.');
        return;
      }
      setLoading(true);
      try {
        await registerWithEmail(fullName, email, password);
        setSuccessMsg(
          'Account created! A verification email has been sent. Please verify your email address.'
        );
        onNavigate('dashboard');
      } catch (err) {
        setError(formatFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Login
    setLoading(true);
    try {
      await signInWithEmail(email, password);
      onNavigate('dashboard');
    } catch (err) {
      setError(formatFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${activeFirebaseProjectId}/authentication/settings`;

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between p-4 sm:p-6">
      <div className="max-w-6xl w-full mx-auto pt-2">
        <button
          type="button"
          onClick={() => onNavigate('landing')}
          className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-[#0B1F3A] transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to MediAI Home
        </button>
      </div>

      <div className="max-w-md w-full mx-auto my-8 bg-white border border-slate-200 rounded-2xl p-8">
        <div className="mb-6">
          <MediAILogo variant="dark" size="md" />
          <h1 className="mt-5 text-2xl font-bold text-slate-950 tracking-tight">
            {view === 'login'
              ? 'Sign in to MediAI'
              : view === 'register'
              ? 'Create your patient account'
              : 'Reset your password'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            {view === 'login'
              ? 'Access your personal health dashboard, AI consultations, and medical records.'
              : view === 'register'
              ? 'Start organizing your medical reports and AI-assisted health guidance securely.'
              : 'Enter your email address to receive a password reset link.'}
          </p>
        </div>

        {unauthorizedDomain ? (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Authorize this domain in Firebase</p>
                <p className="text-amber-900 leading-relaxed">
                  Google Sign-In requires the current app domain to be listed under{' '}
                  <strong>Authentication → Settings → Authorized domains</strong> in your Firebase project (
                  <span className="font-mono">{activeFirebaseProjectId}</span>). If you deployed externally (e.g., Vercel) and cannot edit this project, set your own{' '}
                  <span className="font-mono">VITE_FIREBASE_*</span> environment variables and redeploy.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 bg-white border border-amber-200 rounded-lg px-3 py-2">
              <code className="text-[11px] font-mono text-slate-900 truncate">
                {unauthorizedDomain}
              </code>
              <button
                type="button"
                onClick={() => handleCopyDomain(unauthorizedDomain)}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-md shrink-0"
              >
                {copiedDomain ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-600" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    Copy
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <a
                href={firebaseAuthSettingsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg"
              >
                Open Firebase Auth Settings
                <ExternalLink className="w-3 h-3" />
              </a>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleAuth}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-amber-950 bg-white hover:bg-amber-100 border border-amber-300 rounded-lg"
              >
                <RefreshCw className="w-3 h-3" />
                Retry Sign-In
              </button>
            </div>
          </div>
        ) : (
          error && (
            <div className="mb-5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800 leading-relaxed">
              {error}
            </div>
          )
        )}

        {successMsg && (
          <div className="mb-5 p-3.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2 leading-relaxed">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>{successMsg}</span>
          </div>
        )}

        {view !== 'forgot' && (
          <>
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleAuth}
              className="w-full flex items-center justify-center gap-3 px-4 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-cyan-300" />
              Continue with Google (Instant Verified Access)
            </button>

            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-400">or use email and password</span>
              </div>
            </div>
          </>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {view === 'register' && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-name">
                Full Name
              </label>
              <input
                id="auth-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g., Aarav Sharma"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-email">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
              <input
                id="auth-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>
          </div>

          {view !== 'forgot' && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-700" htmlFor="auth-password">
                  Password
                </label>
                {view === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setView('forgot');
                      setError(null);
                      setSuccessMsg(null);
                    }}
                    className="text-xs font-medium text-[#0E7490] hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="auth-password"
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                />
              </div>
            </div>
          )}

          {view === 'register' && (
            <>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-confirm">
                  Confirm Password
                </label>
                <input
                  id="auth-confirm"
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                />
              </div>

              <label className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                  className="mt-0.5 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                />
                <span>
                  I understand MediAI is an educational AI assistance platform and not a substitute for licensed doctors or emergency medical services.
                </span>
              </label>
            </>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            {loading
              ? 'Please wait...'
              : view === 'login'
              ? 'Sign In with Email'
              : view === 'register'
              ? 'Create Account'
              : 'Send Password Reset Link'}
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-100 text-center text-xs text-slate-600">
          {view === 'login' ? (
            <>
              New to MediAI?{' '}
              <button
                type="button"
                onClick={() => onNavigate('register')}
                className="font-semibold text-[#0B1F3A] hover:underline"
              >
                Create an account
              </button>
            </>
          ) : (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => onNavigate('login')}
                className="font-semibold text-[#0B1F3A] hover:underline"
              >
                Sign in
              </button>
            </>
          )}
        </div>
      </div>

      <p className="text-center text-xs text-slate-400 pb-2">
        Your private medical records are encrypted and isolated to your verified account.
      </p>
    </div>
  );
};
