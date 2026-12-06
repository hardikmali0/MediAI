import React, { useRef, useState } from 'react';
import {
  AudioLines,
  BookmarkCheck,
  BookmarkPlus,
  Loader2,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Stethoscope,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { sendMedicalChat } from '../lib/api';
import { recordAiUsage, saveConsultation } from '../lib/firestore';
import { TRANSLATIONS } from '../lib/i18n';
import type { ChatMessageItem, EmergencyAlertPayload, PageRoute } from '../types/medical';
import { EmergencyBanner } from '../components/EmergencyBanner';

interface MediAIChatbotPageProps {
  onNavigate: (route: PageRoute) => void;
}

const EXAMPLE_PROMPTS = [
  'Why am I experiencing frequent headaches?',
  'What are the possible causes of chest pain?',
  'Why do I have persistent stomach pain?',
  'What does my blood test indicate if HbA1c is 6.8%?',
  'What are the common symptoms of diabetes?',
  'What does high cholesterol mean?',
  'What are the possible causes of hair loss?',
];

function riskLabelStyle(level: string): string {
  switch (level) {
    case 'emergency':
      return 'text-red-700 bg-red-50 border-red-200';
    case 'urgent':
      return 'text-amber-800 bg-amber-50 border-amber-200';
    case 'moderate':
      return 'text-sky-800 bg-sky-50 border-sky-200';
    default:
      return 'text-emerald-800 bg-emerald-50 border-emerald-200';
  }
}

export const MediAIChatbotPage: React.FC<MediAIChatbotPageProps> = ({ onNavigate }) => {
  const { user, profile, language } = useAuth();
  const t = TRANSLATIONS[language];
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [input, setInput] = useState('');
  const [shareProfileContext, setShareProfileContext] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [emergencyAlert, setEmergencyAlert] = useState<EmergencyAlertPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<unknown>(null);

  const buildPatientContextString = (): string | undefined => {
    if (!shareProfileContext || !profile) return undefined;
    const parts: string[] = [];
    if (profile.age) parts.push(`Age: ${profile.age}`);
    if (profile.gender) parts.push(`Gender: ${profile.gender}`);
    if (profile.existingConditions) parts.push(`Conditions: ${profile.existingConditions}`);
    if (profile.knownAllergies) parts.push(`Allergies: ${profile.knownAllergies}`);
    if (profile.currentMedications) parts.push(`Current medications: ${profile.currentMedications}`);
    return parts.length > 0 ? parts.join(' | ') : undefined;
  };

  const handleSend = async (overrideMessage?: string) => {
    const text = (overrideMessage ?? input).trim();
    if (!text || loading) return;

    setError(null);
    setSavedId(null);
    const userMsg: ChatMessageItem = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    if (!overrideMessage) setInput('');
    setLoading(true);

    try {
      const historyPayload = nextMessages.slice(-8, -1).map((m) => ({
        role: m.role,
        content: m.structured ? m.structured.medicalAssessment : m.content,
      }));

      const res = await sendMedicalChat({
        message: text,
        history: historyPayload,
        language,
        patientContext: buildPatientContextString(),
      });

      if (res.isEmergency && res.emergency) {
        setEmergencyAlert(res.emergency);
        recordAiUsage('chat', language, 'emergency_triggered', res.latencyMs);
      } else {
        setEmergencyAlert(null);
        recordAiUsage('chat', language, 'success', res.latencyMs);
      }

      const aiMsg: ChatMessageItem = {
        id: `a_${Date.now()}`,
        role: 'assistant',
        content: res.data.medicalAssessment,
        structured: res.data,
        isEmergency: res.isEmergency,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, aiMsg]);
    } catch (err) {
      recordAiUsage('chat', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Unable to reach Medi AI service.');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleVoice = () => {
    const w = window as unknown as Record<string, unknown>;
    const SpeechRecognitionCtor = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
          stop: () => void;
        })
      | undefined;

    if (!SpeechRecognitionCtor) {
      setError('Browser speech recognition is not supported here. Try Chrome/Edge or use the Voice Assistant page.');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    const rec = new SpeechRecognitionCtor();
    rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const speakText = (text: string) => {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    window.speechSynthesis.speak(utter);
  };

  const handleSaveConversation = async () => {
    if (!user || messages.length === 0) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving consultations to cloud history.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const firstUser = messages.find((m) => m.role === 'user')?.content || 'Medical Consultation';
      const lastAi = [...messages].reverse().find((m) => m.role === 'assistant');
      const id = await saveConsultation(user.uid, {
        title: firstUser.slice(0, 120),
        mode: 'chat',
        language,
        summary: lastAi?.structured?.medicalAssessment || lastAi?.content || firstUser,
        riskLevel: lastAi?.structured?.riskLevel || 'low',
        specialist: lastAi?.structured?.medicalSpecialist || 'General Physician',
        messages: messages.map((m) => ({
          role: m.role,
          content: m.structured ? m.structured.medicalAssessment : m.content,
          timestamp: m.timestamp,
        })),
      });
      setSavedId(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save consultation.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Medi AI Medical Assistant</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Ask health questions, explain symptoms or lab terms, and receive structured educational guidance in English, Hindi, or Hinglish.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('voice-assistant')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <AudioLines className="w-3.5 h-3.5 text-[#0891B2]" />
            Live AI Voice Chat
          </button>

          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={shareProfileContext}
              onChange={(e) => setShareProfileContext(e.target.checked)}
              className="rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
            />
            Share profile context
          </label>

          {messages.length > 0 && (
            <>
              <button
                type="button"
                disabled={saving || Boolean(savedId)}
                onClick={handleSaveConversation}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
              >
                {savedId ? (
                  <>
                    <BookmarkCheck className="w-3.5 h-3.5 text-cyan-300" />
                    {t.common.saved}
                  </>
                ) : (
                  <>
                    <BookmarkPlus className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : t.common.saveToHistory}
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  setEmergencyAlert(null);
                  setSavedId(null);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 bg-white border border-slate-200 rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                New Chat
              </button>
            </>
          )}
        </div>
      </div>

      {/* Immediate Emergency Red-Flag Interruption */}
      {emergencyAlert && (
        <EmergencyBanner
          emergency={emergencyAlert}
          onOpenEmergencyGuide={() => onNavigate('emergency')}
        />
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Conversation Viewport */}
      <div className="bg-white border border-slate-200 rounded-xl flex flex-col min-h-[520px]">
        <div className="flex-1 p-5 sm:p-6 space-y-6 overflow-y-auto max-h-[620px]">
          {messages.length === 0 ? (
            <div className="py-6 space-y-6">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold text-[#0E7490] mb-1.5">
                  Structured Preliminary Guidance
                </p>
                <h3 className="text-lg font-semibold text-slate-900">
                  How can Medi AI help you understand your health today?
                </h3>
                <p className="text-sm text-slate-600 mt-1 leading-relaxed">
                  Every reply organizes identified symptoms, possible explanations, concern levels, follow-up questions, and red-flag warnings without claiming a definitive diagnosis.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {EXAMPLE_PROMPTS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => handleSend(q)}
                    className="text-left p-3.5 text-sm text-slate-700 bg-[#F8FAFC] hover:bg-sky-50/70 border border-slate-200 hover:border-cyan-600/40 rounded-lg transition-colors"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div className="text-[11px] text-slate-400 mb-1 px-1">
                  {msg.role === 'user' ? 'You' : 'Medi AI'} · {msg.timestamp}
                </div>

                {msg.role === 'user' ? (
                  <div className="max-w-2xl bg-[#0B1F3A] text-white px-4 py-3 rounded-xl text-sm leading-relaxed">
                    {msg.content}
                  </div>
                ) : msg.structured ? (
                  <div className="w-full bg-[#F8FAFC] border border-slate-200 rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                      <div className="flex items-center gap-3">
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-md border ${riskLabelStyle(
                            msg.structured.riskLevel
                          )}`}
                        >
                          Concern Level: {msg.structured.riskLevel.toUpperCase()}
                        </span>
                        <span className="text-xs text-slate-600 inline-flex items-center gap-1.5">
                          <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                          {msg.structured.medicalSpecialist}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          speakText(
                            `${msg.structured?.medicalAssessment}. ${msg.structured?.riskAssessment}. ${msg.structured?.importantWarning}`
                          )
                        }
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#0B1F3A]"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                        Listen
                      </button>
                    </div>

                    <div>
                      <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">
                        Medical Assessment
                      </h4>
                      <p className="text-sm text-slate-800 leading-relaxed">
                        {msg.structured.medicalAssessment}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {msg.structured.symptomsIdentified.length > 0 && (
                        <div>
                          <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1.5">
                            Symptoms Identified
                          </h4>
                          <ul className="list-disc pl-4 space-y-1 text-sm text-slate-700">
                            {msg.structured.symptomsIdentified.map((s, i) => (
                              <li key={i}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {msg.structured.possibleCauses.length > 0 && (
                        <div>
                          <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1.5">
                            Possible Causes (Non-Diagnostic)
                          </h4>
                          <ul className="list-disc pl-4 space-y-1 text-sm text-slate-700">
                            {msg.structured.possibleCauses.map((c, i) => (
                              <li key={i}>{c}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200">
                      <div>
                        <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">
                          Risk Assessment & Uncertainty
                        </h4>
                        <p className="text-sm text-slate-700 leading-relaxed">
                          {msg.structured.riskAssessment}
                        </p>
                      </div>

                      <div>
                        <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1.5">
                          Recommended Next Steps
                        </h4>
                        <ul className="list-disc pl-4 space-y-1 text-sm text-slate-700">
                          {msg.structured.recommendedNextSteps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <h4 className="text-xs font-semibold text-amber-950 mb-0.5">
                          Important Warning
                        </h4>
                        <p className="text-xs text-amber-900 leading-relaxed">
                          {msg.structured.importantWarning}
                        </p>
                      </div>
                    </div>

                    {msg.structured.followUpQuestions.length > 0 && (
                      <div className="pt-2">
                        <p className="text-xs font-medium text-slate-500 mb-2">
                          Suggested follow-up questions:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          {msg.structured.followUpQuestions.map((fq, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => handleSend(fq)}
                              className="text-left text-xs font-medium text-[#0E7490] bg-white hover:bg-cyan-50 border border-cyan-200 px-3 py-1.5 rounded-lg transition-colors"
                            >
                              {fq}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-200">
                      {msg.structured.disclaimer}
                    </p>
                  </div>
                ) : (
                  <div className="max-w-2xl bg-[#F8FAFC] border border-slate-200 px-4 py-3 rounded-xl text-sm text-slate-800">
                    {msg.content}
                  </div>
                )}
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2.5 text-sm text-slate-500 py-2">
              <Loader2 className="w-4 h-4 animate-spin text-[#0891B2]" />
              <span>{t.common.analyzing}</span>
            </div>
          )}
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="p-4 border-t border-slate-200 bg-[#F8FAFC] rounded-b-xl flex items-center gap-2.5"
        >
          <button
            type="button"
            onClick={handleToggleVoice}
            className={`p-2.5 rounded-lg border transition-colors shrink-0 ${
              listening
                ? 'bg-red-600 text-white border-red-600'
                : 'bg-white text-slate-600 hover:text-[#0B1F3A] border-slate-300'
            }`}
            title={listening ? 'Stop voice dictation' : 'Speak your question'}
            aria-label={listening ? 'Stop voice dictation' : 'Speak your question'}
          >
            {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              language === 'hi'
                ? 'अपने लक्षण, रिपोर्ट या स्वास्थ्य प्रश्न हिंदी में लिखें...'
                : language === 'hinglish'
                ? 'Apne symptoms, report ya health sawaal yahan likhein...'
                : 'Describe your symptoms, ask about a lab report, or ask a health question...'
            }
            className="flex-1 bg-white px-4 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
          />

          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
