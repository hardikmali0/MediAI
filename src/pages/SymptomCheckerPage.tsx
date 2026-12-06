import React, { useState } from 'react';
import {
  Activity,
  BookmarkCheck,
  BookmarkPlus,
  Download,
  Loader2,
  Mic,
  MicOff,
  ShieldAlert,
  Stethoscope,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { runSymptomCheckApi, type SymptomCheckApiResponse } from '../lib/api';
import { recordAiUsage, saveClinicalAnalysis } from '../lib/firestore';
import { TRANSLATIONS } from '../lib/i18n';
import type { EmergencyAlertPayload, PageRoute } from '../types/medical';
import { EmergencyBanner } from '../components/EmergencyBanner';

interface SymptomCheckerPageProps {
  onNavigate: (route: PageRoute) => void;
}

const SYMPTOM_GROUPS: Array<{ group: string; items: string[] }> = [
  {
    group: 'General & Fever',
    items: ['Fever', 'Fatigue / Weakness', 'Chills', 'Unexplained weight loss', 'Body aches', 'Night sweats'],
  },
  {
    group: 'Head & Neurological',
    items: ['Frequent headache', 'Dizziness / Vertigo', 'Blurred vision', 'Numbness or tingling', 'Sleep disturbance'],
  },
  {
    group: 'Chest & Breathing',
    items: ['Cough', 'Mild shortness of breath', 'Chest discomfort', 'Wheezing', 'Palpitations', 'Sore throat'],
  },
  {
    group: 'Digestive & Abdominal',
    items: ['Stomach pain', 'Nausea or vomiting', 'Acid reflux / Heartburn', 'Diarrhea', 'Constipation', 'Bloating'],
  },
  {
    group: 'Skin, Joints & Musculoskeletal',
    items: ['Skin rash or itching', 'Joint pain', 'Back pain', 'Swelling in limbs', 'Muscle cramps', 'Hair loss'],
  },
];

export const SymptomCheckerPage: React.FC<SymptomCheckerPageProps> = ({ onNavigate }) => {
  const { user, profile, language } = useAuth();
  const t = TRANSLATIONS[language];
  const [selectedSymptoms, setSelectedSymptoms] = useState<string[]>([]);
  const [freeText, setFreeText] = useState('');
  const [onset, setOnset] = useState('1–3 days ago');
  const [severity, setSeverity] = useState('Moderate');
  const [progression, setProgression] = useState('Staying the same');
  const [frequency, setFrequency] = useState('Occasional / comes and goes');
  const [associatedSymptoms, setAssociatedSymptoms] = useState('');
  const [medicalHistory, setMedicalHistory] = useState(profile?.existingConditions || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SymptomCheckApiResponse['data'] | null>(null);
  const [emergency, setEmergency] = useState<EmergencyAlertPayload | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);

  const toggleSymptom = (symptom: string) => {
    setSelectedSymptoms((prev) =>
      prev.includes(symptom) ? prev.filter((s) => s !== symptom) : [...prev, symptom]
    );
  };

  const handleVoiceInput = () => {
    const w = window as unknown as Record<string, unknown>;
    const SpeechRec = (w.SpeechRecognition || w.webkitSpeechRecognition) as
      | (new () => {
          lang: string;
          onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
          onend: () => void;
          start: () => void;
        })
      | undefined;

    if (!SpeechRec) {
      setError('Speech input is not supported in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = language === 'hi' ? 'hi-IN' : 'en-IN';
    rec.onresult = (e) => {
      const text = e.results?.[0]?.[0]?.transcript || '';
      if (text) setFreeText((prev) => (prev ? `${prev} ${text}` : text));
    };
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedSymptoms.length === 0 && !freeText.trim()) {
      setError('Please select at least one symptom or describe what you are experiencing.');
      return;
    }
    setLoading(true);
    setError(null);
    setSaved(false);
    setEmergency(null);

    try {
      const res = await runSymptomCheckApi({
        symptoms: selectedSymptoms,
        freeText,
        onset,
        severity,
        progression,
        frequency,
        associatedSymptoms,
        medicalHistory,
        language,
      });

      if (res.isEmergency && res.emergency) {
        setEmergency(res.emergency);
        recordAiUsage('symptom', language, 'emergency_triggered', res.latencyMs);
      } else {
        recordAiUsage('symptom', language, 'success', res.latencyMs);
      }
      setResult(res.data);
    } catch (err) {
      recordAiUsage('symptom', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Symptom assessment failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!user || !result) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving assessments.');
      return;
    }
    setSaving(true);
    try {
      await saveClinicalAnalysis(user.uid, {
        analysisType: 'symptom',
        category: 'symptom_check',
        title: `Symptom Assessment: ${(selectedSymptoms[0] || freeText || 'General').slice(0, 80)}`,
        language,
        userNotes: `${selectedSymptoms.join(', ')} ${freeText}`.trim(),
        summary: result.summary,
        observations: `Onset: ${onset} | Severity: ${severity} | Progression: ${progression} | Pattern: ${frequency}. Risk Indicators: ${result.riskIndicators.join('; ')}`,
        possibleExplanations: result.possibleExplanations.join('\n• '),
        warningSigns: result.warningSigns,
        nextSteps: `${result.attentionLevel}\n${result.nextSteps.join('\n• ')}`,
        specialist: result.recommendedSpecialist,
        riskLevel: result.riskLevel,
        limitations: result.limitations,
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save assessment.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const text = [
      'MediAI — Preliminary Symptom Assessment Report',
      `Generated: ${new Date().toLocaleString()}`,
      `Recommended Attention Level: ${result.attentionLevel}`,
      `Suggested Specialist: ${result.recommendedSpecialist}`,
      '',
      `Summary:\n${result.summary}`,
      '',
      `Symptoms Reported:\n- ${result.symptomsReported.join('\n- ')}`,
      '',
      `Possible Explanations (Non-Diagnostic):\n- ${result.possibleExplanations.join('\n- ')}`,
      '',
      `Questions to Discuss With a Doctor:\n- ${result.doctorQuestions.join('\n- ')}`,
      '',
      `Warning Signs:\n${result.warningSigns}`,
      '',
      `Disclaimer:\n${result.disclaimer}`,
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediai-symptom-assessment-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-slate-950">AI Symptom Assessment Engine</h2>
            <p className="text-sm text-slate-600 mt-1">
              Select symptoms or describe them by text or voice, answer clinical intake questions, and receive conservative triage guidance.
            </p>
          </div>
          <Activity className="w-6 h-6 text-[#0891B2] shrink-0" />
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

      <form onSubmit={handleAnalyze} className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Guided Symptom Selection */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">1. Guided Symptom Selection</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Select all symptoms currently affecting you ({selectedSymptoms.length} selected)
            </p>
          </div>

          <div className="space-y-4">
            {SYMPTOM_GROUPS.map((group) => (
              <div key={group.group}>
                <p className="text-xs font-medium text-slate-500 mb-2">{group.group}</p>
                <div className="flex flex-wrap gap-2">
                  {group.items.map((item) => {
                    const active = selectedSymptoms.includes(item);
                    return (
                      <button
                        key={item}
                        type="button"
                        onClick={() => toggleSymptom(item)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          active
                            ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-cyan-600/50'
                        }`}
                      >
                        {item}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="pt-2">
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="symptom-free-text" className="text-xs font-semibold text-slate-700">
                Describe symptoms in your own words (optional)
              </label>
              <button
                type="button"
                onClick={handleVoiceInput}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#0E7490] hover:underline"
              >
                {listening ? <MicOff className="w-3.5 h-3.5 text-red-600" /> : <Mic className="w-3.5 h-3.5" />}
                {listening ? 'Listening...' : 'Voice Dictate'}
              </button>
            </div>
            <textarea
              id="symptom-free-text"
              rows={3}
              value={freeText}
              onChange={(e) => setFreeText(e.target.value)}
              placeholder="Example: Throbbing headache behind my eyes after screen time for the past 2 days..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30 focus:border-cyan-600"
            />
          </div>
        </div>

        {/* Right: Structured Follow-Up Context */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900">2. Clinical Intake Follow-Up</h3>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-onset">
              When did symptoms begin?
            </label>
            <select
              id="sym-onset"
              value={onset}
              onChange={(e) => setOnset(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option>Just started (less than 6 hours)</option>
              <option>Today (6–24 hours)</option>
              <option>1–3 days ago</option>
              <option>4–7 days ago</option>
              <option>1–4 weeks ago</option>
              <option>More than a month ago</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-severity">
                How severe are they?
              </label>
              <select
                id="sym-severity"
                value={severity}
                onChange={(e) => setSeverity(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option>Mild</option>
                <option>Moderate</option>
                <option>Severe</option>
                <option>Extreme / Unbearable</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-prog">
                Are they changing?
              </label>
              <select
                id="sym-prog"
                value={progression}
                onChange={(e) => setProgression(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option>Getting worse</option>
                <option>Staying the same</option>
                <option>Gradually improving</option>
                <option>Fluctuating</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-freq">
              Do they occur continuously or occasionally?
            </label>
            <select
              id="sym-freq"
              value={frequency}
              onChange={(e) => setFrequency(e.target.value)}
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
            >
              <option>Continuous / constant</option>
              <option>Occasional / comes and goes</option>
              <option>Triggered by activity or meals</option>
              <option>Worse at night or morning</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-assoc">
              Associated symptoms (optional)
            </label>
            <input
              id="sym-assoc"
              type="text"
              value={associatedSymptoms}
              onChange={(e) => setAssociatedSymptoms(e.target.value)}
              placeholder="e.g., loss of appetite, chills, mild nausea"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="sym-hist">
              Relevant medical history (optional)
            </label>
            <input
              id="sym-hist"
              type="text"
              value={medicalHistory}
              onChange={(e) => setMedicalHistory(e.target.value)}
              placeholder="e.g., diabetes, asthma, hypertension, allergies"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-60 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? t.common.analyzing : 'Generate Preliminary Assessment'}
          </button>
        </div>
      </form>

      {/* Assessment Result */}
      {result && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs font-semibold text-[#0E7490] mb-1">
                Conservative Triage Result · Concern: {result.riskLevel.toUpperCase()}
              </p>
              <h3 className="text-lg font-bold text-slate-950">{result.attentionLevel}</h3>
              <p className="text-xs text-slate-600 mt-1 inline-flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                Suggested Specialty: <strong className="text-slate-900">{result.recommendedSpecialist}</strong>
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {t.common.downloadSummary}
              </button>
              <button
                type="button"
                disabled={saving || saved}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap"
              >
                {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                {saved ? t.common.saved : saving ? 'Saving...' : t.common.saveToHistory}
              </button>
            </div>
          </div>

          <p className="text-sm text-slate-800 leading-relaxed">{result.summary}</p>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">Possible Explanations</h4>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                {result.possibleExplanations.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">Important Risk Indicators</h4>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                {result.riskIndicators.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">Recommended Next Steps</h4>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                {result.nextSteps.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-2">Questions to Discuss With Your Doctor</h4>
              <ul className="list-disc pl-5 space-y-1.5 text-sm text-slate-700">
                {result.doctorQuestions.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="text-xs font-semibold text-amber-950">When to Seek Urgent Care</p>
              <p className="text-xs text-amber-900 leading-relaxed">{result.warningSigns}</p>
            </div>
          </div>

          <p className="text-xs text-slate-500 pt-3 border-t border-slate-200">
            <strong>Limitations:</strong> {result.limitations} — {result.disclaimer}
          </p>
        </div>
      )}
    </div>
  );
};
