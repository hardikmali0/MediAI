import React, { useState } from 'react';
import {
  Activity,
  Calendar,
  FileSearch,
  FileText,
  Film,
  FolderHeart,
  History,
  Image as ImageIcon,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareHeart,
  Mic,
  PhoneCall,
  Pill,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserCircle,
  UserCog,
  Video,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { LANGUAGE_LABELS, TRANSLATIONS } from '../lib/i18n';
import type { PageRoute, SupportedLanguage } from '../types/medical';
import { MediAILogo } from './MediAILogo';

interface AppShellProps {
  currentRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
  children: React.ReactNode;
}

interface NavGroup {
  label: string;
  items: Array<{
    route: PageRoute;
    labelKey: keyof typeof TRANSLATIONS.en.nav;
    icon: React.ComponentType<{ className?: string }>;
    urgent?: boolean;
    adminOnly?: boolean;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Clinical AI',
    items: [
      { route: 'dashboard', labelKey: 'dashboard', icon: LayoutDashboard },
      { route: 'chatbot', labelKey: 'chatbot', icon: MessageSquareHeart },
      { route: 'symptom-checker', labelKey: 'symptomChecker', icon: Activity },
      { route: 'voice-assistant', labelKey: 'voiceAssistant', icon: Mic },
    ],
  },
  {
    label: 'Multimodal Analysis',
    items: [
      { route: 'image-analyzer', labelKey: 'imageAnalyzer', icon: ImageIcon },
      { route: 'video-analyzer', labelKey: 'videoAnalyzer', icon: Film },
      { route: 'report-analyzer', labelKey: 'reportAnalyzer', icon: FileSearch },
    ],
  },
  {
    label: 'Personal Health',
    items: [
      { route: 'video-consultation', labelKey: 'videoConsultation', icon: Video },
      { route: 'medical-history', labelKey: 'medicalHistory', icon: History },
      { route: 'health-records', labelKey: 'healthRecords', icon: FolderHeart },
      { route: 'medications', labelKey: 'medications', icon: Pill },
      { route: 'find-doctor', labelKey: 'findDoctor', icon: Stethoscope },
      { route: 'appointments', labelKey: 'appointments', icon: Calendar },
    ],
  },
  {
    label: 'Safety & Account',
    items: [
      { route: 'emergency', labelKey: 'emergency', icon: ShieldAlert, urgent: true },
      { route: 'profile', labelKey: 'profile', icon: UserCircle },
      { route: 'privacy', labelKey: 'privacy', icon: ShieldCheck },
      { route: 'settings', labelKey: 'settings', icon: Settings },
      { route: 'admin', labelKey: 'admin', icon: UserCog, adminOnly: true },
    ],
  },
];

export const AppShell: React.FC<AppShellProps> = ({
  currentRoute,
  onNavigate,
  children,
}) => {
  const { user, profile, isAdmin, language, setLanguage, logout, resendVerificationEmail, refreshUserStatus } = useAuth();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const t = TRANSLATIONS[language];

  const handleSelectRoute = (route: PageRoute) => {
    onNavigate(route);
    setMobileOpen(false);
  };

  const currentNavLabel = (() => {
    for (const g of NAV_GROUPS) {
      const found = g.items.find((i) => i.route === currentRoute);
      if (found) return t.nav[found.labelKey];
    }
    return 'MediAI';
  })();

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full bg-[#0B1F3A] text-slate-200">
      <div className="px-5 py-5 border-b border-white/10 flex items-center justify-between">
        <button
          type="button"
          onClick={() => handleSelectRoute('dashboard')}
          className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 rounded-md"
        >
          <MediAILogo variant="light" size="md" />
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 text-slate-300 hover:text-white rounded-md"
          aria-label="Close navigation"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Main navigation">
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter((item) => !item.adminOnly || isAdmin);
          if (visibleItems.length === 0) return null;
          return (
            <div key={group.label}>
              <p className="px-3 mb-2 text-[11px] font-medium tracking-wider text-slate-400">
                {group.label}
              </p>
              <div className="space-y-0.5">
                {visibleItems.map((item) => {
                  const Icon = item.icon;
                  const active = currentRoute === item.route;
                  return (
                    <button
                      key={item.route}
                      type="button"
                      onClick={() => handleSelectRoute(item.route)}
                      className={`w-full flex items-center gap-3 px-3 py-2 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                        active
                          ? item.urgent
                            ? 'bg-red-600 text-white'
                            : 'bg-cyan-500/15 text-cyan-200'
                          : item.urgent
                          ? 'text-red-300 hover:bg-red-600/20 hover:text-red-200'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="truncate">{t.nav[item.labelKey]}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3">
        <div className="flex items-center gap-3 px-2">
          <div className="w-8 h-8 rounded-full bg-cyan-600/30 text-cyan-200 flex items-center justify-center text-xs font-semibold shrink-0">
            {(profile?.fullName || user?.email || 'P').slice(0, 2).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-white truncate">
              {profile?.fullName || user?.displayName || 'Patient'}
            </p>
            <p className="text-[11px] text-slate-400 truncate">
              {isAdmin ? 'Administrator' : 'Patient Account'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => logout()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:bg-white/10 rounded-lg transition-colors whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          {t.nav.signOut}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8FAFC] text-[#0F172A]">
      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileOpen(false)}
          />
          <div className="relative w-72 max-w-[85vw] h-full z-10">
            {renderSidebarContent()}
          </div>
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean Contextual Top Bar */}
        <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 hidden sm:inline whitespace-nowrap">MediAI</span>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">/</span>
              <h1 className="font-display font-semibold text-slate-900 truncate">
                {currentNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {/* Language Segmented Selector */}
            <div
              className="hidden sm:flex items-center p-0.5 bg-slate-100 rounded-lg border border-slate-200"
              role="group"
              aria-label="Select language"
            >
              {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
                <button
                  key={lang}
                  type="button"
                  onClick={() => setLanguage(lang)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    language === lang
                      ? 'bg-white text-[#0B1F3A] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {lang === 'en' ? 'EN' : lang === 'hi' ? 'हिन्दी' : 'Hinglish'}
                </button>
              ))}
            </div>

            <select
              aria-label="Language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as SupportedLanguage)}
              className="sm:hidden text-xs font-medium border border-slate-200 rounded-lg px-2 py-1.5 bg-white text-slate-700"
            >
              {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
                <option key={lang} value={lang}>
                  {LANGUAGE_LABELS[lang]}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => handleSelectRoute('emergency')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              <span className="hidden md:inline">{t.emergencyQuickAction}</span>
              <span className="md:hidden">112</span>
            </button>
          </div>
        </header>

        {/* Email Verification Notice (when registered via email/password and unverified) */}
        {user && !user.emailVerified && (
          <div className="bg-amber-50 border-b border-amber-200 px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Please verify your email address ({user.email}) to unlock cloud saving for medical records and analyses.
                {verifyNotice ? ` ${verifyNotice}` : ''}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await resendVerificationEmail();
                    setVerifyNotice('Verification email sent.');
                  } catch {
                    setVerifyNotice('Could not send email right now.');
                  }
                }}
                className="px-2.5 py-1 font-medium text-amber-900 bg-white border border-amber-300 rounded-md hover:bg-amber-100 whitespace-nowrap"
              >
                Resend Email
              </button>
              <button
                type="button"
                onClick={() => refreshUserStatus()}
                className="px-2.5 py-1 font-medium text-white bg-[#0B1F3A] rounded-md hover:bg-[#13315C] whitespace-nowrap"
              >
                I Verified
              </button>
            </div>
          </div>
        )}

        {/* Main Content Viewport */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1320px] w-full mx-auto">
          {children}
        </main>

        {/* Quiet Clinical Safety Footer */}
        <footer className="border-t border-slate-200 bg-white px-4 sm:px-6 lg:px-8 py-4 mt-8">
          <div className="max-w-[1320px] mx-auto flex flex-col md:flex-row md:items-center justify-between gap-2 text-xs text-slate-500">
            <p className="leading-relaxed">{t.safetyBanner}</p>
            <div className="flex items-center gap-4 shrink-0 whitespace-nowrap">
              <button
                type="button"
                onClick={() => handleSelectRoute('privacy')}
                className="hover:text-slate-900 underline-offset-2 hover:underline"
              >
                {t.nav.privacy}
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => handleSelectRoute('emergency')}
                className="text-red-700 font-medium hover:underline"
              >
                {t.nav.emergency}
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
};
