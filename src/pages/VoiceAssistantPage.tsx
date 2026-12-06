import React, { useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Loader2,
  Mic,
  MicOff,
  Square,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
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

export const VoiceAssistantPage: React.FC<VoiceAssistantPageProps> = ({ onNavigate }) => {
  const { user, language, setLanguage } = useAuth();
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
        // Gracefully fall back to browser Web Speech API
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

  // Primary Browser Speech-to-Text (instant for English/Hindi/Hinglish)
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

  // Gemini Server-Side Audio Transcription Recorder (for accents & Hindi/Hinglish accuracy)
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

  const handleSaveSession = async () => {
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

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">AI Health Voice Assistant</h2>
          <p className="text-sm text-slate-600 mt-1">
            Speak symptoms or medical questions naturally in English, Hindi, or Hinglish and switch languages anytime during the conversation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex p-1 bg-slate-100 rounded-lg border border-slate-200">
            {(['en', 'hi', 'hinglish'] as SupportedLanguage[]).map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => setLanguage(lang)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  language === lang ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600'
                }`}
              >
                {LANGUAGE_LABELS[lang]}
              </button>
            ))}
          </div>

          {turns.length > 0 && (
            <button
              type="button"
              disabled={saved}
              onClick={handleSaveSession}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap"
            >
              {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
              {saved ? 'Saved' : 'Save History'}
            </button>
          )}
        </div>
      </div>

      {emergency && (
        <EmergencyBanner
          emergency={emergency}
          onOpenEmergencyGuide={() => onNavigate('emergency')}
        />
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Voice Control Deck */}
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
              Stop & Transcribe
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

      {/* Type Fallback + Conversation Transcript */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const text = manualInput.trim();
            if (text) {
              setManualInput('');
              processSpokenQuestion(text);
            }
          }}
          className="flex gap-2"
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
            Ask & Speak
          </button>
        </form>

        <div className="space-y-3">
          {turns.length === 0 ? (
            <p className="text-xs text-slate-500 text-center py-6">
              Your voice conversation transcript will appear here.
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
  );
};
