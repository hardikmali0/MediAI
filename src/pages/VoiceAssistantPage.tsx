import React, { useEffect, useRef, useState } from 'react';
import {
  AudioLines,
  BookmarkCheck,
  BookmarkPlus,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  PhoneOff,
  RotateCcw,
  Send,
  ShieldAlert,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useGeminiLiveVoice,
  type LiveVoiceName,
} from '../hooks/useGeminiLiveVoice';
import { sendMedicalChat, synthesizeSpeechApi, transcribeAudioApi } from '../lib/api';
import { recordAiUsage, saveConsultation } from '../lib/firestore';
import { LANGUAGE_LABELS } from '../lib/i18n';
import type { EmergencyAlertPayload, PageRoute, SupportedLanguage } from '../types/medical';
import { EmergencyBanner } from '../components/EmergencyBanner';

interface VoiceAssistantPageProps {
  onNavigate: (route: PageRoute) => void;
}

interface VoiceTurn {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  language: SupportedLanguage;
  specialist?: string;
  riskLevel?: string;
  timestamp: string;
}

const VOICE_OPTIONS: Array<{ id: LiveVoiceName; label: string }> = [
  { id: 'Kore', label: 'Kore · Warm Clinical' },
  { id: 'Zephyr', label: 'Zephyr · Calm & Clear' },
  { id: 'Puck', label: 'Puck · Friendly' },
  { id: 'Charon', label: 'Charon · Deep & Steady' },
  { id: 'Fenrir', label: 'Fenrir · Crisp' },
];

const QUICK_VOICE_PROMPTS = [
  'I have had a mild headache since yesterday — what should I check?',
  'Can you explain what an HbA1c test measures in simple terms?',
  'Mujhe 2 din se halka bukhar aur body ache hai, mujhe kya dhyan rakhna chahiye?',
  'What side effects should I ask my doctor about for blood pressure medicines?',
];

function formatDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const VoiceAssistantPage: React.FC<VoiceAssistantPageProps> = ({ onNavigate }) => {
  const { user, profile, language, setLanguage } = useAuth();
  const live = useGeminiLiveVoice();

  const [mode, setMode] = useState<'live' | 'structured'>('live');
  const [voiceName, setVoiceName] = useState<LiveVoiceName>('Kore');
  const [shareProfileContext, setShareProfileContext] = useState(false);
  const [liveTextInput, setLiveTextInput] = useState('');
  const [liveSaved, setLiveSaved] = useState(false);
  const [liveSaving, setLiveSaving] = useState(false);
  const [liveSaveError, setLiveSaveError] = useState<string | null>(null);

  // Structured Turn-by-Turn Voice Q&A state
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [listening, setListening] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [useGeminiTts, setUseGeminiTts] = useState(true);
  const [manualInput, setManualInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [emergency, setEmergency] = useState<EmergencyAlertPayload | null>(null);
  const [saved, setSaved] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const liveTranscriptEndRef = useRef<HTMLDivElement | null>(null);

  // Auto-scroll live voice transcript
  useEffect(() => {
    liveTranscriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [live.transcript.length, live.liveUserDraft, live.liveAiDraft]);

  // Mid-session language switch when user toggles language while live voice chat is active
  const handleLanguageChange = (nextLang: SupportedLanguage) => {
    setLanguage(nextLang);
    if (live.status === 'live') {
      live.updateLiveLanguage(nextLang);
    }
  };

  const buildPatientContext = (): string | undefined => {
    if (!shareProfileContext || !profile) return undefined;
    const parts: string[] = [];
    if (profile.age) parts.push(`Age: ${profile.age}`);
    if (profile.gender) parts.push(`Gender: ${profile.gender}`);
    if (profile.bloodGroup) parts.push(`Blood group: ${profile.bloodGroup}`);
    if (profile.existingConditions) parts.push(`Existing conditions: ${profile.existingConditions}`);
    if (profile.knownAllergies) parts.push(`Allergies: ${profile.knownAllergies}`);
    if (profile.currentMedications) parts.push(`Current medications: ${profile.currentMedications}`);
    return parts.length > 0 ? parts.join(' | ') : undefined;
  };

  const handleStartLiveVoice = async () => {
    setLiveSaved(false);
    setLiveSaveError(null);
    const startedAt = Date.now();
    await live.startSession({
      language,
      voiceName,
      patientContext: buildPatientContext(),
    });
    recordAiUsage('voice', language, 'success', Date.now() - startedAt);
  };

  const handleSaveLiveTranscript = async () => {
    if (!user) return;
    if (!user.emailVerified) {
      setLiveSaveError('Please verify your email address before saving voice history.');
      return;
    }
    const items = [...live.transcript];
    if (live.liveUserDraft.trim()) {
      items.push({
        id: 'draft_u',
        role: 'user',
        text: live.liveUserDraft.trim(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }
    if (live.liveAiDraft.trim()) {
      items.push({
        id: 'draft_a',
        role: 'assistant',
        text: live.liveAiDraft.trim(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      });
    }
    if (items.length === 0) return;

    setLiveSaving(true);
    setLiveSaveError(null);
    try {
      const firstUser = items.find((t) => t.role === 'user')?.text || 'Live AI Voice Chat';
      const lastAi = [...items].reverse().find((t) => t.role === 'assistant');
      await saveConsultation(user.uid, {
        title: `Live Voice: ${firstUser.slice(0, 100)}`,
        mode: 'voice',
        language,
        summary: lastAi?.text || firstUser,
        riskLevel: live.emergency ? 'emergency' : 'low',
        specialist: 'General Physician',
        messages: items.map((t) => ({
          role: t.role,
          content: t.text,
          timestamp: t.timestamp,
        })),
      });
      setLiveSaved(true);
    } catch (err) {
      setLiveSaveError(err instanceof Error ? err.message : 'Unable to save voice transcript.');
    } finally {
      setLiveSaving(false);
    }
  };

  // --- Structured Turn-by-Turn Voice Q&A helpers ---
  const stopSpeech = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  };

  const speakResponse = async (text: string, lang: SupportedLanguage) => {
    stopSpeech();
    setSpeaking(true);

    if (useGeminiTts) {
      try {
        const res = await synthesizeSpeechApi({ text, language: lang });
        const audio = new Audio(`data:${res.mimeType};base64,${res.audioBase64}`);
        audioRef.current = audio;
        audio.onended = () => setSpeaking(false);
        audio.onerror = () => setSpeaking(false);
        await audio.play();
        return;
      } catch {
        // Fall back to browser Web Speech API
      }
    }

    if ('speechSynthesis' in window) {
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'hi' ? 'hi-IN' : 'en-IN';
      utter.onend = () => setSpeaking(false);
      utter.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(utter);
    } else {
      setSpeaking(false);
    }
  };

  const processSpokenQuestion = async (spokenText: string) => {
    const clean = spokenText.trim();
    if (!clean) return;
    setError(null);
    setSaved(false);
    setProcessing(true);

    const userTurn: VoiceTurn = {
      id: `vu_${Date.now()}`,
      role: 'user',
      text: clean,
      language,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);

    try {
      const res = await sendMedicalChat({
        message: clean,
        history: nextTurns.slice(-6, -1).map((t) => ({ role: t.role, content: t.text })),
        language,
        patientContext: buildPatientContext(),
      });

      if (res.isEmergency && res.emergency) {
        setEmergency(res.emergency);
        recordAiUsage('voice', language, 'emergency_triggered', res.latencyMs);
      } else {
        setEmergency(null);
        recordAiUsage('voice', language, 'success', res.latencyMs);
      }

      const spokenReply = `${res.data.medicalAssessment} ${res.data.riskAssessment} ${res.data.importantWarning}`;
      const aiTurn: VoiceTurn = {
        id: `va_${Date.now()}`,
        role: 'assistant',
        text: spokenReply,
        language,
        specialist: res.data.medicalSpecialist,
        riskLevel: res.data.riskLevel,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      };

      setTurns((prev) => [...prev, aiTurn]);
      if (autoSpeak) {
        await speakResponse(spokenReply, language);
      }
    } catch (err) {
      recordAiUsage('voice', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Voice assistant request failed.');
    } finally {
      setProcessing(false);
    }
  };

  const startWebSpeech = () => {
    const w = window as unknown as Record<string, unknown>;
    const SpeechRec = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          interimResults: boolean;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onerror: () => void;
          onend: () => void;
          start: () => void;
        })
      | undefined;

    if (!SpeechRec) {
      startServerAudioRecording();
      return;
    }

    setError(null);
    stopSpeech();
    const rec = new SpeechRec();
    rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.interimResults = false;
    rec.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) processSpokenQuestion(transcript);
    };
    rec.onerror = () => {
      setListening(false);
      setError('Microphone capture failed or permission denied. You can also record audio or type below.');
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const startServerAudioRecording = async () => {
    setError(null);
    stopSpeech();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const formData = new FormData();
        formData.append('audio', blob, 'voice-input.webm');
        formData.append('language', language);
        setProcessing(true);
        try {
          const { transcript } = await transcribeAudioApi(formData);
          if (transcript) {
            await processSpokenQuestion(transcript);
          } else {
            setError('Could not hear speech clearly. Please try speaking closer to the microphone.');
            setProcessing(false);
          }
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Audio transcription failed.');
          setProcessing(false);
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingAudio(true);
    } catch {
      setError('Microphone permission is required for voice recording.');
    }
  };

  const stopServerAudioRecording = () => {
    if (mediaRecorderRef.current && recordingAudio) {
      mediaRecorderRef.current.stop();
      setRecordingAudio(false);
    }
  };

  const handleSaveStructuredSession = async () => {
    if (!user || turns.length === 0) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving voice history.');
      return;
    }
    const firstUser = turns.find((t) => t.role === 'user')?.text || 'Voice Consultation';
    const lastAi = [...turns].reverse().find((t) => t.role === 'assistant');
    await saveConsultation(user.uid, {
      title: `Voice: ${firstUser.slice(0, 100)}`,
      mode: 'voice',
      language,
      summary: lastAi?.text || firstUser,
      riskLevel: (lastAi?.riskLevel as 'low' | 'moderate' | 'urgent' | 'emergency') || 'low',
      specialist: lastAi?.specialist || 'General Physician',
      messages: turns.map((t) => ({ role: t.role, content: t.text, timestamp: t.timestamp })),
    });
    setSaved(true);
  };

  const activeEmergency = mode === 'live' ? live.emergency : emergency;
  const activeLevel = live.aiSpeaking ? live.aiLevel : live.micLevel;
  const ringScale = 1 + Math.min(0.45, activeLevel / 200);
  const hasLiveTranscript =
    live.transcript.length > 0 || Boolean(live.liveUserDraft.trim() || live.liveAiDraft.trim());

  return (
    <div className="space-y-6">
      {/* Header + Mode Switcher + Language Controls */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#0E7490] mb-1">
            Gemini Multimodal Voice AI
          </p>
          <h2 className="text-xl font-bold text-slate-950">AI Voice Chat & Health Assistant</h2>
          <p className="text-sm text-slate-600 mt-1">
            Have a real-time, hands-free spoken health conversation with Medi AI in English, Hindi, or Hinglish—or switch to structured Q&amp;A anytime.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Mode Toggle */}
          <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
            <button
              type="button"
              onClick={() => setMode('live')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'live'
                  ? 'bg-[#0B1F3A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <AudioLines className="w-3.5 h-3.5" />
              Live AI Voice Chat
            </button>
            <button
              type="button"
              onClick={() => {
                if (live.status === 'live') live.disconnect();
                setMode('structured');
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                mode === 'structured'
                  ? 'bg-[#0B1F3A] text-white shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Structured Voice Q&amp;A
            </button>
          </div>

          {/* Language Toggle */}
          <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => handleLanguageChange(lang)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  language === lang ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                {LANGUAGE_LABELS[lang]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Immediate Red-Flag Emergency Banner */}
      {activeEmergency && (
        <EmergencyBanner
          emergency={activeEmergency}
          onOpenEmergencyGuide={() => {
            if (live.status === 'live') live.disconnect();
            onNavigate('emergency');
          }}
        />
      )}

      {/* ================================================================= */}
      {/* MODE 1: REAL-TIME FULL-DUPLEX AI VOICE CHAT (gemini-4-live)       */}
      {/* ================================================================= */}
      {mode === 'live' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Left 5 cols: Live Voice Stage & Controls */}
          <div className="lg:col-span-5 bg-[#0B1F3A] text-white rounded-2xl p-6 flex flex-col justify-between gap-6 border border-slate-800">
            {/* Top Status Row */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs">
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    live.status === 'live'
                      ? live.aiSpeaking
                        ? 'bg-emerald-400 animate-pulse'
                        : 'bg-cyan-400 animate-pulse'
                      : live.status === 'connecting'
                      ? 'bg-amber-400 animate-pulse'
                      : 'bg-slate-500'
                  }`}
                />
                <span className="font-medium text-slate-200">
                  {live.status === 'live'
                    ? live.aiSpeaking
                      ? 'Medi AI Speaking'
                      : live.muted
                      ? 'Mic Muted'
                      : 'Listening Live'
                    : live.status === 'connecting'
                    ? 'Connecting...'
                    : 'Ready for Live Voice'}
                </span>
              </div>

              {live.status === 'live' && (
                <span className="px-2.5 py-1 rounded-lg bg-white/10 font-mono tabular-nums text-xs text-cyan-200">
                  {formatDuration(live.elapsedSeconds)}
                </span>
              )}
            </div>

            {/* Interactive Acoustic Orb */}
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-5">
              <div className="relative w-40 h-40 flex items-center justify-center">
                {/* Outer Reactive Acoustic Ring */}
                <div
                  className={`absolute inset-0 rounded-full transition-transform duration-100 ${
                    live.status === 'live'
                      ? live.aiSpeaking
                        ? 'bg-emerald-400/20 border border-emerald-300/40'
                        : 'bg-cyan-400/20 border border-cyan-300/40'
                      : 'bg-white/5 border border-white/10'
                  }`}
                  style={{
                    transform: live.status === 'live' ? `scale(${ringScale})` : 'scale(1)',
                  }}
                />
                {/* Inner Core Orb */}
                <div
                  className={`relative w-28 h-28 rounded-full flex items-center justify-center shadow-lg transition-colors ${
                    live.status === 'live'
                      ? live.aiSpeaking
                        ? 'bg-gradient-to-br from-emerald-400 to-teal-600 text-slate-950'
                        : live.muted
                        ? 'bg-slate-700 text-slate-300'
                        : 'bg-gradient-to-br from-cyan-400 to-sky-600 text-slate-950'
                      : 'bg-white/10 text-cyan-200 border border-white/15'
                  }`}
                >
                  {live.status === 'connecting' ? (
                    <Loader2 className="w-10 h-10 animate-spin text-cyan-300" />
                  ) : live.status === 'live' && live.muted ? (
                    <MicOff className="w-10 h-10" />
                  ) : (
                    <AudioLines className="w-10 h-10" />
                  )}
                </div>
              </div>

              <div className="space-y-1 max-w-xs">
                <h3 className="text-base font-semibold text-white">
                  {live.status === 'live'
                    ? live.aiSpeaking
                      ? 'Medi AI is responding...'
                      : live.muted
                      ? 'Microphone paused'
                      : 'Speak naturally — I am listening'
                    : live.status === 'connecting'
                    ? 'Opening real-time audio channel...'
                    : 'Hands-Free AI Voice Chat'}
                </h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {live.status === 'live'
                    ? 'Interrupt anytime by speaking, or switch between English, Hindi, and Hinglish live.'
                    : 'Real-time two-way voice powered by Gemini Live. Ideal for discussing symptoms, reports, or medication questions hands-free.'}
                </p>
              </div>

              {/* Audio Input/Output Bar */}
              {live.status === 'live' && (
                <div className="w-full max-w-xs space-y-1.5">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{live.aiSpeaking ? 'Medi AI Voice' : 'Your Microphone'}</span>
                    <span className="font-mono">{activeLevel}%</span>
                  </div>
                  <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all duration-75 rounded-full ${
                        live.aiSpeaking ? 'bg-emerald-400' : 'bg-cyan-400'
                      }`}
                      style={{ width: `${activeLevel}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Voice Preferences & Primary Action Buttons */}
            <div className="space-y-4">
              {live.status !== 'live' && (
                <div className="space-y-3 bg-white/5 border border-white/10 rounded-xl p-3.5 text-left">
                  <div>
                    <label
                      htmlFor="live-voice-select"
                      className="block text-[11px] font-medium text-slate-300 mb-1"
                    >
                      Assistant Voice
                    </label>
                    <select
                      id="live-voice-select"
                      value={voiceName}
                      onChange={(e) => setVoiceName(e.target.value as LiveVoiceName)}
                      className="w-full px-3 py-2 text-xs rounded-lg bg-[#0F294A] border border-white/15 text-white"
                    >
                      {VOICE_OPTIONS.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={shareProfileContext}
                      onChange={(e) => setShareProfileContext(e.target.checked)}
                      className="rounded border-white/30"
                    />
                    <span>Share my patient profile context (allergies, conditions, meds)</span>
                  </label>
                </div>
              )}

              {live.error && (
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-400/30 text-xs text-red-100">
                  {live.error}
                </div>
              )}

              {live.status !== 'live' ? (
                <button
                  type="button"
                  disabled={live.status === 'connecting'}
                  onClick={handleStartLiveVoice}
                  className="w-full inline-flex items-center justify-center gap-2.5 px-6 py-3.5 rounded-xl bg-cyan-400 hover:bg-cyan-300 disabled:opacity-60 text-slate-950 font-semibold text-sm transition-colors"
                >
                  {live.status === 'connecting' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Connecting Live Voice...
                    </>
                  ) : (
                    <>
                      <Mic className="w-4 h-4" />
                      Start Live AI Voice Chat
                    </>
                  )}
                </button>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={live.toggleMute}
                    className={`inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold transition-colors ${
                      live.muted
                        ? 'bg-amber-500 hover:bg-amber-400 text-slate-950'
                        : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                    }`}
                  >
                    {live.muted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                    {live.muted ? 'Unmute Mic' : 'Mute Mic'}
                  </button>
                  <button
                    type="button"
                    onClick={live.disconnect}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors"
                  >
                    <PhoneOff className="w-4 h-4" />
                    End Voice Chat
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Right 7 cols: Live Transcript + Text Injection + Save to History */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl flex flex-col min-h-[520px] max-h-[640px]">
            <div className="px-5 py-3.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-950">Live Voice Transcript</h3>
                <p className="text-[11px] text-slate-500">
                  Real-time captions of your spoken conversation with Medi AI
                </p>
              </div>
              <div className="flex items-center gap-2">
                {hasLiveTranscript && (
                  <>
                    <button
                      type="button"
                      disabled={liveSaving || liveSaved}
                      onClick={handleSaveLiveTranscript}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap"
                    >
                      {liveSaved ? (
                        <BookmarkCheck className="w-3.5 h-3.5" />
                      ) : (
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      )}
                      {liveSaved ? 'Saved' : liveSaving ? 'Saving...' : 'Save to History'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        live.clearTranscript();
                        setLiveSaved(false);
                        setLiveSaveError(null);
                      }}
                      className="p-1.5 text-slate-500 hover:text-slate-900 border border-slate-200 rounded-lg"
                      title="Clear transcript"
                      aria-label="Clear transcript"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </button>
                  </>
                )}
              </div>
            </div>

            {liveSaveError && (
              <div className="mx-5 mt-3 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
                {liveSaveError}
              </div>
            )}

            {/* Transcript Feed */}
            <div className="flex-1 overflow-y-auto p-5 space-y-3">
              {!hasLiveTranscript ? (
                <div className="py-6 space-y-5">
                  <div className="text-center space-y-1">
                    <p className="text-sm font-semibold text-slate-900">
                      Click “Start Live AI Voice Chat” and start speaking
                    </p>
                    <p className="text-xs text-slate-500">
                      Or try one of these conversation starters once connected:
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {QUICK_VOICE_PROMPTS.map((q) => (
                      <button
                        key={q}
                        type="button"
                        disabled={live.status !== 'live'}
                        onClick={() => live.sendLiveText(q)}
                        className="text-left p-3 text-xs text-slate-700 bg-[#F8FAFC] hover:bg-sky-50 disabled:opacity-60 border border-slate-200 rounded-xl transition-colors"
                      >
                        “{q}”
                      </button>
                    ))}
                  </div>
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-950">
                    <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <p className="leading-relaxed">
                      Medi AI provides preliminary educational health guidance only—not a medical diagnosis or prescription. In emergencies, call <strong>112</strong> (India) immediately.
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {live.transcript.map((item) => (
                    <div
                      key={item.id}
                      className={`flex flex-col ${
                        item.role === 'user' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <span className="text-[10px] text-slate-400 mb-0.5 px-1">
                        {item.role === 'user' ? 'You' : `Medi AI (${voiceName})`} · {item.timestamp}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed ${
                          item.role === 'user'
                            ? 'bg-[#0B1F3A] text-white'
                            : 'bg-[#F8FAFC] border border-slate-200 text-slate-800'
                        }`}
                      >
                        {item.text}
                      </div>
                    </div>
                  ))}

                  {live.liveUserDraft.trim() && (
                    <div className="flex flex-col items-end">
                      <span className="text-[10px] text-cyan-700 mb-0.5 px-1">You (speaking...)</span>
                      <div className="max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed bg-[#0B1F3A]/85 text-white">
                        {live.liveUserDraft}
                      </div>
                    </div>
                  )}

                  {live.liveAiDraft.trim() && (
                    <div className="flex flex-col items-start">
                      <span className="text-[10px] text-emerald-700 mb-0.5 px-1">
                        Medi AI (speaking...)
                      </span>
                      <div className="max-w-[85%] rounded-xl px-4 py-2.5 text-sm leading-relaxed bg-emerald-50/70 border border-emerald-200 text-slate-900">
                        {live.liveAiDraft}
                      </div>
                    </div>
                  )}
                  <div ref={liveTranscriptEndRef} />
                </>
              )}
            </div>

            {/* Optional Mid-Call Text Input (e.g. typing lab values or medicine names while talking) */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!liveTextInput.trim() || live.status !== 'live') return;
                live.sendLiveText(liveTextInput);
                setLiveTextInput('');
              }}
              className="p-3.5 border-t border-slate-200 bg-[#F8FAFC] rounded-b-2xl flex items-center gap-2"
            >
              <input
                type="text"
                disabled={live.status !== 'live'}
                value={liveTextInput}
                onChange={(e) => setLiveTextInput(e.target.value)}
                placeholder={
                  live.status === 'live'
                    ? 'Optionally type a lab value or medicine spelling during the voice chat...'
                    : 'Start Live AI Voice Chat to speak or send live notes...'
                }
                className="flex-1 px-3.5 py-2 text-xs bg-white border border-slate-300 disabled:bg-slate-100 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30"
              />
              <button
                type="submit"
                disabled={live.status !== 'live' || !liveTextInput.trim()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-40 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5" />
                Send
              </button>
            </form>
          </div>
        </div>
      ) : (
        /* ================================================================= */
        /* MODE 2: STRUCTURED TURN-BY-TURN VOICE Q&A (STT + Structured + TTS) */
        /* ================================================================= */
        <div className="space-y-5">
          {error && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
              {error}
            </div>
          )}

          <div className="bg-[#0B1F3A] text-white rounded-xl p-8 flex flex-col items-center text-center space-y-5">
            <div className="flex flex-wrap items-center justify-center gap-4">
              <button
                type="button"
                disabled={processing || recordingAudio}
                onClick={startWebSpeech}
                className={`inline-flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-semibold text-sm transition-colors ${
                  listening
                    ? 'bg-red-600 text-white'
                    : 'bg-cyan-500 hover:bg-cyan-400 text-slate-950'
                }`}
              >
                {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                {listening ? 'Listening...' : `Speak Now (${LANGUAGE_LABELS[language]})`}
              </button>

              {!recordingAudio ? (
                <button
                  type="button"
                  disabled={processing || listening}
                  onClick={startServerAudioRecording}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl text-sm font-medium bg-white/10 hover:bg-white/15 border border-white/15 text-white transition-colors"
                >
                  <Mic className="w-4 h-4 text-cyan-300" />
                  Record for Gemini Transcription
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopServerAudioRecording}
                  className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors"
                >
                  <Square className="w-4 h-4" />
                  Stop &amp; Transcribe
                </button>
              )}

              {speaking && (
                <button
                  type="button"
                  onClick={stopSpeech}
                  className="inline-flex items-center gap-2 px-4 py-3.5 rounded-xl text-sm font-medium bg-white/10 hover:bg-white/20 text-white"
                >
                  <VolumeX className="w-4 h-4" />
                  Stop Audio
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-center gap-5 text-xs text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoSpeak}
                  onChange={(e) => setAutoSpeak(e.target.checked)}
                  className="rounded"
                />
                Auto-speak responses
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={useGeminiTts}
                  onChange={(e) => setUseGeminiTts(e.target.checked)}
                  className="rounded"
                />
                Use Gemini Neural Voice (TTS)
              </label>
            </div>

            {processing && (
              <div className="inline-flex items-center gap-2 text-xs text-cyan-300">
                <Loader2 className="w-4 h-4 animate-spin" />
                Understanding your question and preparing spoken response...
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = manualInput.trim();
                  if (text) {
                    setManualInput('');
                    processSpokenQuestion(text);
                  }
                }}
                className="flex-1 flex gap-2"
              >
                <input
                  type="text"
                  value={manualInput}
                  onChange={(e) => setManualInput(e.target.value)}
                  placeholder={
                    language === 'hi'
                      ? 'या यहाँ हिंदी में टाइप करें (उदा: मुझे दो दिन से हल्का बुखार और सिरदर्द है)'
                      : language === 'hinglish'
                      ? 'Ya yahan type karein (e.g., Mujhe 2 din se halka bukhar aur sar dard hai)'
                      : 'Or type a health question to hear a spoken explanation...'
                  }
                  className="flex-1 px-4 py-2.5 text-sm border border-slate-300 rounded-lg"
                />
                <button
                  type="submit"
                  disabled={processing || !manualInput.trim()}
                  className="px-4 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg whitespace-nowrap"
                >
                  Ask &amp; Speak
                </button>
              </form>

              {turns.length > 0 && (
                <button
                  type="button"
                  disabled={saved}
                  onClick={handleSaveStructuredSession}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                >
                  {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                  {saved ? 'Saved' : 'Save History'}
                </button>
              )}
            </div>

            <div className="space-y-3">
              {turns.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-6">
                  Your structured voice Q&amp;A transcript will appear here.
                </p>
              ) : (
                turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`p-4 rounded-xl text-sm leading-relaxed ${
                      turn.role === 'user'
                        ? 'bg-sky-50 border border-sky-200 text-slate-900'
                        : 'bg-[#F8FAFC] border border-slate-200 text-slate-800'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                      <span>
                        {turn.role === 'user' ? 'You' : 'Medi AI Voice'} · {LANGUAGE_LABELS[turn.language]} · {turn.timestamp}
                      </span>
                      {turn.role === 'assistant' && (
                        <button
                          type="button"
                          onClick={() => speakResponse(turn.text, turn.language)}
                          className="inline-flex items-center gap-1 text-[#0E7490] font-medium hover:underline"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          Replay
                        </button>
                      )}
                    </div>
                    <p>{turn.text}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
