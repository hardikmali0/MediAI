import React, { useState } from 'react';
import {
  Activity,
  ArrowRight,
  ChevronDown,
  FileSearch,
  FolderHeart,
  Globe,
  Image as ImageIcon,
  Lock,
  MessageSquareHeart,
  Mic,
  PhoneCall,
  ShieldAlert,
  ShieldCheck,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { TRANSLATIONS } from '../lib/i18n';
import type { PageRoute, SupportedLanguage } from '../types/medical';
import { MediAILogo } from '../components/MediAILogo';

interface LandingPageProps {
  onNavigate: (route: PageRoute) => void;
}

const FAQS = [
  {
    q: 'Can MediAI diagnose medical conditions from photos, videos, or lab reports?',
    a: 'No. MediAI provides preliminary AI-generated observations and patient-friendly explanations to help you prepare better questions for your doctor. It never provides definitive clinical diagnoses or replaces licensed physicians, radiologists, or pathologists.',
  },
  {
    q: 'How does MediAI handle Hindi and Hinglish conversations?',
    a: 'You can switch between English, Hindi (Devanagari), and Hinglish at any time. Both the interface and the Gemini clinical assistant respond in your selected language while explaining medical terminology clearly.',
  },
  {
    q: 'How is my personal health data protected?',
    a: 'Your profile, lab analyses, medications, and records are isolated to your authenticated account with strict Firestore security rules. Administrators cannot freely browse private patient medical records, and you can delete individual records whenever you choose.',
  },
  {
    q: 'What should I do if I have chest pain, breathing trouble, or stroke symptoms?',
    a: 'Do not wait for an AI analysis. Call 112 in India (or your local emergency number) immediately and seek emergency hospital care. MediAI screens for severe red-flag symptoms and directs you straight to emergency guidance.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({ onNavigate }) => {
  const { language, setLanguage, user } = useAuth();
  const t = TRANSLATIONS[language];
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [imagingImgFailed, setImagingImgFailed] = useState(false);
  const [voiceImgFailed, setVoiceImgFailed] = useState(false);
  const [vaultImgFailed, setVaultImgFailed] = useState(false);

  const handleGetStarted = () => {
    onNavigate(user ? 'dashboard' : 'register');
  };

  return (
    <div className="min-h-screen bg-white text-[#0F172A]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-sm border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-600 rounded-md whitespace-nowrap shrink-0"
          >
            <MediAILogo variant="dark" size="md" />
          </a>

          <nav
            className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
            aria-label="Landing navigation"
          >
            <a href="#features" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              How It Works
            </a>
            <a href="#privacy" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Privacy
            </a>
            <a href="#safety" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              Safety
            </a>
            <a href="#faq" className="hover:text-[#0B1F3A] transition-colors whitespace-nowrap shrink-0">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={handleGetStarted}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {user ? t.nav.dashboard : t.landing.primaryCta}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section id="top" className="bg-[#F8FAFC] border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 lg:py-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between gap-8">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs font-medium text-[#0E7490] tracking-wide">
                    {t.tagline}
                  </p>
                  <div
                    className="inline-flex items-center p-0.5 bg-white rounded-lg border border-slate-200"
                    role="group"
                    aria-label="Select interface language"
                  >
                    {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
                      <button
                        key={lang}
                        type="button"
                        onClick={() => setLanguage(lang)}
                        className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                          language === lang
                            ? 'bg-[#0B1F3A] text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {lang === 'en' ? 'English' : lang === 'hi' ? 'हिन्दी' : 'Hinglish'}
                      </button>
                    ))}
                  </div>
                </div>

                <h1 className="font-display font-bold text-slate-950 tracking-tight leading-[1.1] text-[clamp(2.25rem,4vw,3.4rem)]">
                  {t.landing.heroTitle}
                </h1>

                <p className="text-base sm:text-lg text-slate-600 leading-relaxed max-w-xl">
                  {t.landing.heroSubtitle}
                </p>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <button
                    type="button"
                    onClick={handleGetStarted}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg transition-colors whitespace-nowrap"
                  >
                    {t.landing.primaryCta}
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <a
                    href="#features"
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold text-[#0B1F3A] bg-white hover:bg-slate-100 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {t.landing.secondaryCta}
                  </a>
                  {!user && (
                    <button
                      type="button"
                      onClick={() => onNavigate('login')}
                      className="px-4 py-3 text-sm font-medium text-slate-600 hover:text-[#0B1F3A] transition-colors whitespace-nowrap"
                    >
                      {t.nav.signIn}
                    </button>
                  )}
                </div>
              </div>

              <div className="pt-6 border-t border-slate-200 flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
                <span>Multimodal Gemini AI</span>
                <span aria-hidden="true">·</span>
                <span>English, Hindi & Hinglish</span>
                <span aria-hidden="true">·</span>
                <span>Conservative Emergency Triage (112 India)</span>
                <span aria-hidden="true">·</span>
                <span>Patient-Owned Records</span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100 relative">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_medical_companion_1796548059923.jpg"
                    alt="Modern calm clinical consultation workspace with digital tablet and stethoscope"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[320px] bg-gradient-to-br from-sky-50 to-slate-100 flex flex-col items-center justify-center p-8 text-center">
                    <MediAILogo variant="dark" size="lg" />
                    <p className="mt-3 text-sm text-slate-600">{t.tagline}</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Platform Features — 8 Core Capabilities in Asymmetric Clinical Grid */}
      <section id="features" className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-[#0E7490] mb-2">Platform Capabilities</p>
            <h2 className="text-3xl sm:text-4xl font-bold text-slate-950 tracking-tight">
              {t.landing.featuresHeading}
            </h2>
            <p className="mt-3 text-slate-600 text-base leading-relaxed">
              Every module separates observable clinical findings from preliminary educational explanations and guides you to the right specialist.
            </p>
          </div>

          {/* Primary Featured Media Bento Row */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-6">
            <div className="lg:col-span-7 bg-[#F8FAFC] border border-slate-200 rounded-xl overflow-hidden flex flex-col sm:flex-row">
              <div className="p-7 flex-1 flex flex-col justify-between">
                <div>
                  <MessageSquareHeart className="w-6 h-6 text-[#0891B2] mb-4" />
                  <h3 className="text-xl font-semibold text-slate-950 mb-2">
                    AI Medical Assistant (Medi AI)
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Structured consultations with identified symptoms, possible explanations, uncertainty notes, follow-up questions, specialist guidance, and immediate red-flag screening.
                  </p>
                </div>
                <div className="mt-6 pt-4 border-t border-slate-200 text-xs text-slate-500">
                  Consent-aware history · Zero prescription fabrication
                </div>
              </div>
              <div className="sm:w-56 md:w-64 shrink-0 bg-slate-100">
                {!imagingImgFailed ? (
                  <img
                    src="/src/assets/images/feature_multimodal_imaging_1796548064016.jpg"
                    alt="Modern clinical diagnostics workstation"
                    referrerPolicy="no-referrer"
                    onError={() => setImagingImgFailed(true)}
                    className="w-full h-full object-cover min-h-[200px]"
                  />
                ) : (
                  <div className="w-full h-full min-h-[200px] bg-sky-50 flex items-center justify-center">
                    <ImageIcon className="w-8 h-8 text-cyan-700" />
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-5 bg-[#F8FAFC] border border-slate-200 rounded-xl overflow-hidden flex flex-col">
              <div className="h-44 bg-slate-100 overflow-hidden">
                {!voiceImgFailed ? (
                  <img
                    src="/src/assets/images/feature_voice_consultation_1796548063939.jpg"
                    alt="Patient speaking with a multilingual health assistant from home"
                    referrerPolicy="no-referrer"
                    onError={() => setVoiceImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-sky-50 flex items-center justify-center">
                    <Mic className="w-8 h-8 text-cyan-700" />
                  </div>
                )}
              </div>
              <div className="p-6 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 mb-2">
                    <Mic className="w-4 h-4 text-[#0D9488]" />
                    <span>Voice & Multilingual Care</span>
                  </div>
                  <h3 className="text-lg font-semibold text-slate-950 mb-1.5">
                    Voice-Based & Multilingual Healthcare
                  </h3>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Speak naturally in English, Hindi, or Hinglish with speech-to-text and spoken medical guidance tailored to everyday Indian language.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Remaining 6 Structured Modules */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              {
                icon: ImageIcon,
                title: 'Medical Image Analysis',
                meta: 'Skin · X-ray · MRI · CT · Eye · Wound',
                desc: 'Upload clinical photographs or scan frames for preliminary visual descriptions, clear limitation notes, warning signs, and specialist referrals.',
              },
              {
                icon: Video,
                title: 'Medical Video Analysis',
                meta: 'Mobility · Gait · Tremor · Swelling',
                desc: 'Extract representative video frames to observe visible motion patterns or external progression with transparent camera and lighting disclaimers.',
              },
              {
                icon: FileSearch,
                title: 'Medical Report Analyzer',
                meta: 'PDF · CBC · Lipid · Thyroid · HbA1c',
                desc: 'Extract measured lab values, units, and printed reference ranges into a structured table explaining abnormal markers in plain language.',
              },
              {
                icon: Activity,
                title: 'Smart Symptom Checker',
                meta: 'Guided Intake · Conservative Triage',
                desc: 'Answer structured onset, severity, and progression questions to receive cautious risk guidance and questions to ask your physician.',
              },
              {
                icon: FolderHeart,
                title: 'Personal Health Records',
                meta: 'Timeline · Prescriptions · Vitals',
                desc: 'Organize lab summaries, doctor notes, allergies, medications, and real user-logged health metrics in a chronological patient timeline.',
              },
              {
                icon: Globe,
                title: 'Multilingual Accessibility',
                meta: 'English · हिन्दी · Hinglish',
                desc: 'Switch languages mid-conversation so navigation, report summaries, medication info, and chatbot responses stay fully comprehensible.',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.title}
                  className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between hover:border-cyan-600/40 transition-colors"
                >
                  <div>
                    <Icon className="w-5 h-5 text-[#0891B2] mb-4" />
                    <h3 className="text-base font-semibold text-slate-950 mb-1.5">
                      {item.title}
                    </h3>
                    <p className="text-xs text-slate-500 mb-3">{item.meta}</p>
                    <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* How MediAI Works */}
      <section id="how-it-works" className="py-20 bg-[#F8FAFC] border-y border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12">
            <p className="text-xs font-semibold text-[#0E7490] mb-2">Clinical Workflow</p>
            <h2 className="text-3xl font-bold text-slate-950 tracking-tight">
              {t.landing.howItWorks}
            </h2>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                step: '01. Share Context Safely',
                desc: 'Describe symptoms by text or voice, upload a lab report PDF, or share a medical image after confirming explicit processing consent.',
              },
              {
                step: '02. Multimodal Gemini Evaluation',
                desc: 'Our backend screens immediately for emergency red flags, then analyzes text, documents, and visual frames with strict clinical safety instructions.',
              },
              {
                step: '03. Prepare for Professional Care',
                desc: 'Review structured observations, printed lab reference comparisons, specialist suggestions, and save summaries directly to your encrypted health timeline.',
              },
            ].map((item) => (
              <div key={item.step} className="bg-white border border-slate-200 rounded-xl p-6">
                <h3 className="text-lg font-semibold text-[#0B1F3A] mb-3">{item.step}</h3>
                <p className="text-sm text-slate-600 leading-relaxed">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Privacy & Security */}
      <section id="privacy" className="py-20 bg-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-5">
              <div className="h-full min-h-[280px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                {!vaultImgFailed ? (
                  <img
                    src="/src/assets/images/security_clinical_vault_1796548061895.jpg"
                    alt="Clean modern clinical architecture representing medical data security"
                    referrerPolicy="no-referrer"
                    onError={() => setVaultImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full min-h-[280px] bg-slate-100 flex items-center justify-center">
                    <ShieldCheck className="w-10 h-10 text-[#0B1F3A]" />
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
              <div>
                <p className="text-xs font-semibold text-[#0E7490] mb-2">Data Governance</p>
                <h2 className="text-3xl font-bold text-slate-950 tracking-tight">
                  {t.landing.privacyHeading}
                </h2>
                <p className="mt-3 text-slate-600 text-sm sm:text-base leading-relaxed">
                  Designed with India’s Digital Personal Data Protection (DPDP) Act principles in mind: purpose limitation, explicit consent, patient-controlled deletion, and strict role-based separation.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {[
                  {
                    icon: Lock,
                    title: 'Strict PHI Isolation',
                    text: 'Patient profiles, reports, and consultations are locked to your verified UID. Administrators cannot view private patient records.',
                  },
                  {
                    icon: ShieldCheck,
                    title: 'Consent Before Analysis',
                    text: 'Every medical image, video, and document upload requires explicit consent and never trains models on your personal health data.',
                  },
                ].map((card) => {
                  const Icon = card.icon;
                  return (
                    <div key={card.title} className="p-5 bg-[#F8FAFC] border border-slate-200 rounded-xl">
                      <Icon className="w-5 h-5 text-[#0B1F3A] mb-3" />
                      <h3 className="text-sm font-semibold text-slate-950 mb-1">{card.title}</h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{card.text}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Medical Safety Disclaimer */}
      <section id="safety" className="py-16 bg-[#0B1F3A] text-white">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-3xl space-y-3">
              <div className="flex items-center gap-2 text-cyan-300 text-xs font-semibold">
                <ShieldAlert className="w-4 h-4" />
                <span>{t.landing.safetyHeading}</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
                Preliminary AI Guidance — Never a Substitute for Licensed Clinical Care
              </h2>
              <p className="text-sm text-slate-300 leading-relaxed">
                MediAI never diagnoses diseases conclusively, never prescribes or alters prescription medications, and never grants emergency clearance from images or videos. All outputs are preliminary educational observations requiring verification by a licensed doctor, radiologist, or pathologist.
              </p>
            </div>
            <div className="shrink-0">
              <a
                href="tel:112"
                className="inline-flex items-center gap-2 px-5 py-3 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
              >
                <PhoneCall className="w-4 h-4" />
                Emergency in India: Call 112
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ Section */}
      <section id="faq" className="py-20 bg-[#F8FAFC]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="mb-10">
            <p className="text-xs font-semibold text-[#0E7490] mb-2">Questions & Answers</p>
            <h2 className="text-3xl font-bold text-slate-950 tracking-tight">
              {t.landing.faqHeading}
            </h2>
          </div>

          <div className="divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white overflow-hidden">
            {FAQS.map((item, idx) => {
              const isOpen = openFaq === idx;
              return (
                <div key={item.q}>
                  <button
                    type="button"
                    onClick={() => setOpenFaq(isOpen ? null : idx)}
                    className="w-full px-6 py-5 text-left flex items-center justify-between gap-4 hover:bg-slate-50 transition-colors"
                    aria-expanded={isOpen}
                  >
                    <span className="text-sm sm:text-base font-semibold text-slate-900">
                      {item.q}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {isOpen && (
                    <div className="px-6 pb-5 text-sm text-slate-600 leading-relaxed">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="bg-white border-t border-slate-200 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <MediAILogo variant="dark" size="sm" />
            <p className="text-xs text-slate-500">{t.tagline}</p>
          </div>
          <div className="flex flex-wrap items-center gap-6 text-xs text-slate-600">
            <button type="button" onClick={() => onNavigate('login')} className="hover:text-slate-950">
              Sign In
            </button>
            <button type="button" onClick={() => onNavigate('register')} className="hover:text-slate-950">
              Create Account
            </button>
            <a href="#privacy" className="hover:text-slate-950">
              Privacy Policy
            </a>
            <a href="#safety" className="hover:text-slate-950">
              Medical Disclaimer
            </a>
          </div>
          <p className="text-xs text-slate-400">
            © {new Date().getFullYear()} MediAI. Educational AI assistance only.
          </p>
        </div>
      </footer>
    </div>
  );
};
