import React, { useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Download,
  Image as ImageIcon,
  Loader2,
  ShieldAlert,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { analyzeMedicalImageApi, type MultimodalApiResult } from '../lib/api';
import { recordAiUsage, saveClinicalAnalysis } from '../lib/firestore';
import { TRANSLATIONS } from '../lib/i18n';
import type { EmergencyAlertPayload, PageRoute } from '../types/medical';
import { EmergencyBanner } from '../components/EmergencyBanner';

interface ImageAnalyzerPageProps {
  onNavigate: (route: PageRoute) => void;
}

const IMAGE_CATEGORIES = [
  { id: 'skin', label: 'Skin Condition', hint: 'Redness, rashes, acne, swelling, discoloration, lesions' },
  { id: 'xray', label: 'X-ray Scan', hint: 'Chest, bone, or joint X-rays (requires radiologist review)' },
  { id: 'mri', label: 'MRI Scan', hint: 'Anatomical MRI slice preview (requires radiologist review)' },
  { id: 'ct', label: 'CT Scan', hint: 'CT scan image frame (requires formal radiology review)' },
  { id: 'eye', label: 'Eye Photograph', hint: 'External eye redness, swelling, or visible irritation' },
  { id: 'wound', label: 'Wound Assessment', hint: 'Wound appearance, surrounding redness, discharge signs' },
];

export const ImageAnalyzerPage: React.FC<ImageAnalyzerPageProps> = ({ onNavigate }) => {
  const { user, profile, language } = useAuth();
  const t = TRANSLATIONS[language];
  const [category, setCategory] = useState('skin');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [symptoms, setSymptoms] = useState('');
  const [history, setHistory] = useState(profile?.existingConditions || '');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MultimodalApiResult | null>(null);
  const [analyzedAt, setAnalyzedAt] = useState<string | null>(null);
  const [emergency, setEmergency] = useState<EmergencyAlertPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleFileChange = (selected: File | null) => {
    setError(null);
    setResult(null);
    setSaved(false);
    if (!selected) {
      setFile(null);
      setPreviewUrl(null);
      return;
    }
    const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!allowed.includes(selected.type)) {
      setError('Unsupported image type. Please upload JPG, JPEG, PNG, or WEBP.');
      return;
    }
    if (selected.size > 8 * 1024 * 1024) {
      setError('Image exceeds the 8 MB size limit.');
      return;
    }
    setFile(selected);
    const url = URL.createObjectURL(selected);
    setPreviewUrl(url);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please upload a medical image first.');
      return;
    }
    if (!consent) {
      setError('Please confirm consent before submitting your image for AI observation.');
      return;
    }
    setLoading(true);
    setError(null);
    setEmergency(null);
    setSaved(false);

    try {
      const formData = new FormData();
      formData.append('image', file);
      formData.append('category', category);
      formData.append('symptoms', symptoms);
      formData.append('history', history);
      formData.append('language', language);
      formData.append('consentConfirmed', 'true');

      const res = await analyzeMedicalImageApi(formData);
      if (res.isEmergency && res.emergency) {
        setEmergency(res.emergency);
        recordAiUsage('image', language, 'emergency_triggered', res.latencyMs);
      } else if (res.data) {
        setResult(res.data);
        setAnalyzedAt(new Date().toLocaleString());
        recordAiUsage('image', language, 'success', res.latencyMs);
      }
    } catch (err) {
      recordAiUsage('image', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Image analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!user || !result) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving analyses.');
      return;
    }
    setSaving(true);
    try {
      const catLabel = IMAGE_CATEGORIES.find((c) => c.id === category)?.label || category;
      await saveClinicalAnalysis(user.uid, {
        analysisType: 'image',
        category,
        title: `${catLabel} Observation (${file?.name || 'Image'})`,
        language,
        userNotes: symptoms,
        summary: result.summary,
        observations: result.observations,
        possibleExplanations: result.possibleExplanations,
        warningSigns: result.warningSigns,
        nextSteps: result.nextSteps,
        specialist: result.specialist,
        riskLevel: result.riskLevel,
        limitations: result.limitations,
        fileName: file?.name,
        mimeType: file?.type,
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save analysis.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const content = [
      'MediAI — Preliminary Medical Image Observation Report',
      `Category: ${category.toUpperCase()}`,
      `File: ${file?.name || 'Uploaded image'}`,
      `Date & Time: ${analyzedAt || new Date().toLocaleString()}`,
      `Suggested Specialist: ${result.specialist}`,
      '',
      `Summary:\n${result.summary}`,
      '',
      `Preliminary Visual Observations:\n${result.observations}`,
      '',
      `Possible Explanations (Non-Diagnostic):\n${result.possibleExplanations}`,
      '',
      `Confidence & Methodological Limitations:\n${result.limitations}`,
      '',
      `Warning Signs:\n${result.warningSigns}`,
      '',
      `Recommended Next Steps:\n${result.nextSteps}`,
      '',
      `Disclaimer:\n${result.disclaimer}`,
    ].join('\n');

    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediai-image-analysis-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">AI Medical Image Analyzer</h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload skin photos, X-ray, MRI, CT, external eye, or wound photographs for preliminary Gemini multimodal observations. Never a clinical diagnosis.
          </p>
        </div>
        <ImageIcon className="w-6 h-6 text-[#0891B2] shrink-0" />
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Upload & Category Column */}
        <form onSubmit={handleAnalyze} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2">1. Select Medical Image Category</p>
            <div className="grid grid-cols-2 gap-2">
              {IMAGE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategory(cat.id)}
                  className={`p-2.5 text-left rounded-lg border transition-colors ${
                    category === cat.id
                      ? 'bg-[#0B1F3A] text-white border-[#0B1F3A]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-cyan-600/50'
                  }`}
                >
                  <p className="text-xs font-semibold">{cat.label}</p>
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-500 mt-2">
              {IMAGE_CATEGORIES.find((c) => c.id === category)?.hint}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2">2. Upload Image (JPG, PNG, WEBP · Max 8 MB)</p>
            <label className="block border-2 border-dashed border-slate-300 hover:border-cyan-600 rounded-xl p-5 text-center cursor-pointer transition-colors bg-[#F8FAFC]">
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                className="hidden"
              />
              {previewUrl ? (
                <div className="space-y-2">
                  <img
                    src={previewUrl}
                    alt="Uploaded medical image preview"
                    className="max-h-52 mx-auto rounded-lg object-contain border border-slate-200"
                  />
                  <p className="text-xs text-slate-600 truncate">{file?.name}</p>
                  <p className="text-[11px] text-[#0E7490] font-medium">Click to replace image</p>
                </div>
              ) : (
                <div className="py-4 space-y-2">
                  <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-sm font-medium text-slate-700">Choose an image file</p>
                  <p className="text-xs text-slate-500">Processed temporarily on server — raw images are not published</p>
                </div>
              )}
            </label>
          </div>

          <div>
            <label htmlFor="img-sym" className="block text-xs font-medium text-slate-700 mb-1">
              3. Related Symptoms (Optional)
            </label>
            <textarea
              id="img-sym"
              rows={2}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="e.g., itching for 4 days, mild swelling, pain on pressure..."
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div>
            <label htmlFor="img-hist" className="block text-xs font-medium text-slate-700 mb-1">
              Relevant Medical History (Optional)
            </label>
            <input
              id="img-hist"
              type="text"
              value={history}
              onChange={(e) => setHistory(e.target.value)}
              placeholder="e.g., diabetes, recent injury, known skin allergies"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-slate-600 leading-relaxed cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-0.5 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
            />
            <span>{t.common.consentRequired}</span>
          </label>

          <button
            type="submit"
            disabled={loading || !file || !consent}
            className="w-full py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? t.common.analyzing : t.common.analyze}
          </button>
        </form>

        {/* Results Column */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          {!result ? (
            <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center p-6">
              <ImageIcon className="w-10 h-10 text-slate-300 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">
                Preliminary Observation Panel
              </h3>
              <p className="text-sm text-slate-500 max-w-md mt-1 leading-relaxed">
                Select an image category, upload a clear photograph or scan frame, and confirm consent to view structured AI observations, uncertainty limitations, and specialist recommendations.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">
                    {IMAGE_CATEGORIES.find((c) => c.id === category)?.label} · {analyzedAt} · Concern: {result.riskLevel.toUpperCase()}
                  </p>
                  <h3 className="text-lg font-bold text-slate-950 mt-0.5">
                    Preliminary Visual Report
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 inline-flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                    Recommended Specialist: <strong className="text-slate-900">{result.specialist}</strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export
                  </button>
                  <button
                    type="button"
                    disabled={saving || saved}
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap"
                  >
                    {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                    {saved ? t.common.saved : saving ? 'Saving...' : t.common.saveToHistory}
                  </button>
                </div>
              </div>

              <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Summary</h4>
                  <p>{result.summary}</p>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Visible AI Observations</h4>
                  <p className="whitespace-pre-line">{result.observations}</p>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Possible Explanations (Non-Diagnostic)</h4>
                  <p className="whitespace-pre-line">{result.possibleExplanations}</p>
                </div>

                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <h4 className="text-xs font-semibold text-slate-900 mb-1">Uncertainty & Clinical Limitations</h4>
                  <p className="text-xs text-slate-600 leading-relaxed">{result.limitations}</p>
                </div>

                <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="text-xs font-semibold text-amber-950 mb-0.5">Warning Signs</h4>
                    <p className="text-xs text-amber-900 leading-relaxed">{result.warningSigns}</p>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Recommended Next Steps</h4>
                  <p className="whitespace-pre-line">{result.nextSteps}</p>
                </div>
              </div>

              <p className="text-xs text-slate-500 pt-3 border-t border-slate-200">
                {result.disclaimer}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
