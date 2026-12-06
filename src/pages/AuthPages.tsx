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
  MailCheck,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { activeFirebaseProjectId } from '../lib/firebase';
import { EmailAuthError } from '../lib/emailAuthClient';
import { useAuth } from '../context/AuthContext';
import type { PageRoute } from '../types/medical';
import { MediAILogo } from '../components/MediAILogo';

interface AuthPagesProps {
  mode: 'login' | 'register';
  onNavigate: (route: PageRoute) => void;
}

type AuthView = 'login' | 'register' | 'verify-email' | 'otp-login' | 'forgot' | 'reset';

export const AuthPages: React.FC<AuthPagesProps> = ({ mode, onNavigate }) => {
  const {
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    verifyEmailCode,
    resendEmailVerificationCode,
    requestEmailLoginCode,
    verifyEmailLoginCode,
    requestPasswordReset,
    completePasswordReset,
  } = useAuth();

  const [view, setView] = useState<AuthView>(mode);
  const [loginMethod, setLoginMethod] = useState<'password' | 'code'>('password');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [consentChecked, setConsentChecked] = useState(true);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unauthorizedDomain, setUnauthorizedDomain] = useState<string | null>(null);
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  React.useEffect(() => {
    setView(mode);
    setError(null);
    setUnauthorizedDomain(null);
    setSuccessMsg(null);
    setOtpCode('');
  }, [mode]);

  const clearAlerts = () => {
    setError(null);
    setUnauthorizedDomain(null);
    setSuccessMsg(null);
  };

  const formatAuthError = (err: unknown): string => {
    if (err instanceof EmailAuthError) {
      return err.message;
    }
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('auth/unauthorized-domain')) {
      const host = window.location.hostname || window.location.host;
      setUnauthorizedDomain(host);
      return `This domain (${host}) is not listed in Firebase Authorized Domains for Google Sign-In. You can sign in directly with Email above instead.`;
    }
    if (msg.includes('auth/popup-blocked')) {
      return 'Your browser blocked the Google sign-in popup. Please allow popups or sign in with Email above.';
    }
    if (msg.includes('auth/popup-closed-by-user') || msg.includes('auth/cancelled-popup-request')) {
      return 'Google sign-in popup was closed before completion. Please try again.';
    }
    if (msg.includes('auth/network-request-failed')) {
      return 'Network error while contacting authentication services. Please check your connection and retry.';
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
    clearAlerts();
    setLoading(true);
    try {
      await signInWithGoogle();
      onNavigate('dashboard');
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendCode = async () => {
    if (!email.trim()) return;
    setError(null);
    setSuccessMsg(null);
    setResending(true);
    try {
      if (view === 'verify-email') {
        const res = await resendEmailVerificationCode(email);
        setSuccessMsg(res.message);
        if (res.alreadyVerified) {
          setView('login');
        }
      } else if (view === 'otp-login') {
        const res = await requestEmailLoginCode(email);
        setSuccessMsg(res.message);
      } else if (view === 'reset') {
        const res = await requestPasswordReset(email);
        setSuccessMsg(res.message);
      }
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearAlerts();

    if (view === 'forgot') {
      if (!email.trim()) {
        setError('Please enter your registered email address.');
        return;
      }
      setLoading(true);
      try {
        const res = await requestPasswordReset(email);
        setOtpCode('');
        setPassword('');
        setConfirmPassword('');
        setView('reset');
        setSuccessMsg(res.message);
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (view === 'reset') {
      if (otpCode.trim().length !== 6) {
        setError('Please enter the 6-digit reset code sent to your email.');
        return;
      }
      if (password.length < 6) {
        setError('New password must be at least 6 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setLoading(true);
      try {
        const res = await completePasswordReset(email, otpCode, password);
        setPassword('');
        setConfirmPassword('');
        setOtpCode('');
        setLoginMethod('password');
        setView('login');
        setSuccessMsg(res.message);
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (view === 'verify-email') {
      if (otpCode.trim().length !== 6) {
        setError('Please enter the 6-digit verification code from your email.');
        return;
      }
      setLoading(true);
      try {
        await verifyEmailCode(email, otpCode);
        onNavigate('dashboard');
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    if (view === 'otp-login') {
      if (otpCode.trim().length !== 6) {
        setError('Please enter the 6-digit sign-in code sent to your email.');
        return;
      }
      setLoading(true);
      try {
        await verifyEmailLoginCode(email, otpCode);
        onNavigate('dashboard');
      } catch (err) {
        setError(formatAuthError(err));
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
      if (!email.trim()) {
        setError('Please enter a valid email address.');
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
        const res = await registerWithEmail(fullName, email, password);
        setEmail(res.email);
        setOtpCode('');
        setView('verify-email');
        setSuccessMsg(res.message);
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Login view
    if (loginMethod === 'code') {
      if (!email.trim()) {
        setError('Please enter your email address.');
        return;
      }
      setLoading(true);
      try {
        const res = await requestEmailLoginCode(email);
        setEmail(res.email);
        setOtpCode('');
        setView('otp-login');
        setSuccessMsg(res.message);
      } catch (err) {
        setError(formatAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    // Standard email + password sign in
    setLoading(true);
    try {
      await signInWithEmail(email, password);
      onNavigate('dashboard');
    } catch (err) {
      if (err instanceof EmailAuthError && err.code === 'EMAIL_NOT_VERIFIED') {
        if (err.email) setEmail(err.email);
        setOtpCode('');
        setView('verify-email');
        setError(err.message);
      } else {
        setError(formatAuthError(err));
      }
    } finally {
      setLoading(false);
    }
  };

  const firebaseAuthSettingsUrl = `https://console.firebase.google.com/project/${activeFirebaseProjectId}/authentication/settings`;

  const heading = (() => {
    switch (view) {
      case 'login':
        return 'Sign in to MediAI';
      case 'register':
        return 'Create your patient account';
      case 'verify-email':
        return 'Verify your email';
      case 'otp-login':
        return 'Enter your sign-in code';
      case 'forgot':
        return 'Reset your password';
      case 'reset':
        return 'Choose a new password';
    }
  })();

  const subheading = (() => {
    switch (view) {
      case 'login':
        return 'Access your personal health dashboard, AI consultations, and medical records.';
      case 'register':
        return 'Create a verified account with your email address to save reports and AI guidance securely.';
      case 'verify-email':
        return `Enter the 6-digit verification code sent to ${email || 'your email'}.`;
      case 'otp-login':
        return `Enter the 6-digit one-time sign-in code sent to ${email || 'your email'}.`;
      case 'forgot':
        return 'Enter your email address to receive a 6-digit password reset code.';
      case 'reset':
        return `Enter the 6-digit reset code sent to ${email || 'your email'} and set a new password.`;
    }
  })();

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
          <h1 className="mt-5 text-2xl font-bold text-slate-950 tracking-tight">{heading}</h1>
          <p className="mt-1.5 text-sm text-slate-600">{subheading}</p>
        </div>

        {unauthorizedDomain ? (
          <div className="mb-5 p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 space-y-3">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Google Sign-In requires domain authorization</p>
                <p className="text-amber-900 leading-relaxed">
                  You can sign in immediately using <strong>Email & Password</strong> or{' '}
                  <strong>Email Code</strong> below. To enable Google Sign-In on this domain, add it under{' '}
                  <strong>Authentication → Settings → Authorized domains</strong> in Firebase (
                  <span className="font-mono">{activeFirebaseProjectId}</span>).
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
                Retry Google Sign-In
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

        {view === 'login' && (
          <div className="mb-5 grid grid-cols-2 p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => {
                setLoginMethod('password');
                clearAlerts();
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                loginMethod === 'password'
                  ? 'bg-white text-[#0B1F3A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Email & Password
            </button>
            <button
              type="button"
              onClick={() => {
                setLoginMethod('code');
                clearAlerts();
              }}
              className={`py-1.5 text-xs font-semibold rounded-md transition-colors ${
                loginMethod === 'code'
                  ? 'bg-white text-[#0B1F3A] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Email Login Code
            </button>
          </div>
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

          {(view === 'login' || view === 'register' || view === 'forgot') && (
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
          )}

          {(view === 'verify-email' || view === 'otp-login' || view === 'reset') && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-700" htmlFor="auth-otp">
                  6-Digit Verification Code
                </label>
                <button
                  type="button"
                  disabled={resending}
                  onClick={handleResendCode}
                  className="text-xs font-medium text-[#0E7490] hover:underline disabled:opacity-50"
                >
                  {resending ? 'Sending...' : 'Resend code'}
                </button>
              </div>
              <div className="relative">
                <MailCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                <input
                  id="auth-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="000000"
                  className="w-full pl-10 pr-3.5 py-2.5 text-base font-mono tracking-[0.28em] border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                />
              </div>
            </div>
          )}

          {((view === 'login' && loginMethod === 'password') ||
            view === 'register' ||
            view === 'reset') && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="block text-xs font-medium text-slate-700" htmlFor="auth-password">
                  {view === 'reset' ? 'New Password' : 'Password'}
                </label>
                {view === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setView('forgot');
                      clearAlerts();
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
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
                />
              </div>
            </div>
          )}

          {(view === 'register' || view === 'reset') && (
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1.5" htmlFor="auth-confirm">
                Confirm Password
              </label>
              <input
                id="auth-confirm"
                type="password"
                required
                minLength={6}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
              />
            </div>
          )}

          {view === 'register' && (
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
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            {loading
              ? 'Please wait...'
              : view === 'login'
              ? loginMethod === 'code'
                ? 'Send 6-Digit Sign-In Code'
                : 'Sign In with Email'
              : view === 'register'
              ? 'Create Account & Verify Email'
              : view === 'verify-email'
              ? 'Verify Email & Sign In'
              : view === 'otp-login'
              ? 'Verify Code & Sign In'
              : view === 'forgot'
              ? 'Send Password Reset Code'
              : 'Update Password'}
          </button>

          {(view === 'verify-email' || view === 'otp-login' || view === 'forgot' || view === 'reset') && (
            <button
              type="button"
              onClick={() => {
                setView('login');
                setOtpCode('');
                clearAlerts();
              }}
              className="w-full py-2 text-xs font-medium text-slate-600 hover:text-[#0B1F3A] transition-colors"
            >
              Back to Sign In
            </button>
          )}
        </form>

        {(view === 'login' || view === 'register') && (
          <>
            <div className="relative my-6">
              <div className="absolute inset-0 flex items-center">
                <div className="w-full border-t border-slate-200" />
              </div>
              <div className="relative flex justify-center text-xs">
                <span className="bg-white px-3 text-slate-400">or continue with</span>
              </div>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleAuth}
              className="w-full flex items-center justify-center gap-2.5 px-4 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-cyan-300" />
              Continue with Google
            </button>
          </>
        )}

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
                onClick={() => {
                  setView('login');
                  clearAlerts();
                  onNavigate('login');
                }}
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
