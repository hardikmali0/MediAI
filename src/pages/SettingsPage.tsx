import React, { useState } from 'react';
import { CheckCircle2, Globe, HelpCircle, KeyRound, Settings } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { createSupportTicket } from '../lib/firestore';
import { LANGUAGE_LABELS } from '../lib/i18n';
import type { SupportedLanguage, SupportTicketItem } from '../types/medical';

export const SettingsPage: React.FC = () => {
  const { user, profile, language, setLanguage, requestPasswordReset, completePasswordReset } =
    useAuth();
  const [resetSent, setResetSent] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetting, setResetting] = useState(false);

  // Support ticket form
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState<SupportTicketItem['category']>('technical');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [ticketSuccess, setTicketSuccess] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);

  const handlePasswordReset = async () => {
    if (!user?.email) return;
    setResetError(null);
    setResetMessage(null);
    setResetting(true);
    try {
      const res = await requestPasswordReset(user.email);
      setResetSent(true);
      setResetMessage(res.message);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to send password reset code.');
    } finally {
      setResetting(false);
    }
  };

  const handleCompleteReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setResetError(null);
    setResetting(true);
    try {
      const res = await completePasswordReset(user.email, resetCode, newPassword);
      setResetSent(false);
      setResetCode('');
      setNewPassword('');
      setResetMessage(res.message);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setResetting(false);
    }
  };

  const handleTicketSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setTicketError('Please verify your email address before submitting support requests.');
      return;
    }
    setSubmitting(true);
    setTicketError(null);
    setTicketSuccess(null);
    try {
      await createSupportTicket(
        user.uid,
        profile?.fullName || user.displayName || 'Patient',
        subject,
        category,
        message
      );
      setSubject('');
      setMessage('');
      setTicketSuccess('Support request submitted. Our administrators can now respond from the Support Desk.');
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : 'Failed to submit support request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Account Settings & Support</h2>
          <p className="text-sm text-slate-600 mt-1">
            Manage multilingual preferences, account credentials, and contact platform support.
          </p>
        </div>
        <Settings className="w-6 h-6 text-[#0891B2] shrink-0" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Language & Account Security */}
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[#0891B2]" />
              <h3 className="text-sm font-semibold text-slate-950">Interface & AI Response Language</h3>
            </div>
            <p className="text-xs text-slate-600">
              Controls both UI labels and the language used by Medi AI Chatbot, Symptom Checker, Report Analyzer, and Voice Assistant.
            </p>
            <div className="grid grid-cols-3 gap-2">
              {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`py-2.5 px-3 text-xs font-semibold rounded-lg border transition-colors ${
                    language === lang
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  {LANGUAGE_LABELS[lang]}
                </button>
              ))}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-[#0891B2]" />
              <h3 className="text-sm font-semibold text-slate-950">Authentication & Password Reset</h3>
            </div>
            <div className="text-xs text-slate-600 space-y-1">
              <p>
                Signed in email: <strong className="text-slate-900">{user?.email || '—'}</strong>
              </p>
              <p>
                Verification status:{' '}
                <strong className={user?.emailVerified ? 'text-emerald-700' : 'text-amber-700'}>
                  {user?.emailVerified ? 'Verified' : 'Pending Email Verification'}
                </strong>
              </p>
            </div>
            {resetMessage && (
              <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 p-2.5 rounded-lg">
                {resetMessage}
              </p>
            )}
            {resetError && (
              <p className="text-xs text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg">
                {resetError}
              </p>
            )}
            {resetSent ? (
              <form onSubmit={handleCompleteReset} className="space-y-2.5 pt-1">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={resetCode}
                  onChange={(e) => setResetCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit code from email"
                  className="w-full px-3 py-2 text-xs font-mono tracking-widest border border-slate-300 rounded-lg"
                />
                <input
                  type="password"
                  minLength={6}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="New password (min 6 characters)"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={resetting}
                  className="px-4 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg"
                >
                  {resetting ? 'Updating...' : 'Update Password'}
                </button>
              </form>
            ) : (
              <button
                type="button"
                disabled={resetting}
                onClick={handlePasswordReset}
                className="px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg"
              >
                {resetting ? 'Sending...' : 'Send Password Reset Code'}
              </button>
            )}
          </div>
        </div>

        {/* Support Ticket Form */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[#0891B2]" />
            <h3 className="text-sm font-semibold text-slate-950">Contact MediAI Support</h3>
          </div>
          <p className="text-xs text-slate-600">
            Report a technical issue, privacy question, or safety concern. Do not use support tickets for urgent medical symptoms — call 112 in emergencies.
          </p>

          {ticketSuccess && (
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{ticketSuccess}</span>
            </div>
          )}

          {ticketError && (
            <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {ticketError}
            </div>
          )}

          <form onSubmit={handleTicketSubmit} className="space-y-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sup-cat">
                Category
              </label>
              <select
                id="sup-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as SupportTicketItem['category'])}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="technical">Technical Issue</option>
                <option value="privacy">Privacy & Data Request</option>
                <option value="medical_safety">Medical Safety Feedback</option>
                <option value="account">Account Access</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sup-sub">
                Subject
              </label>
              <input
                id="sup-sub"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your request"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sup-msg">
                Message
              </label>
              <textarea
                id="sup-msg"
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Describe your question or issue..."
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 rounded-lg"
            >
              {submitting ? 'Submitting...' : 'Submit Support Request'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
