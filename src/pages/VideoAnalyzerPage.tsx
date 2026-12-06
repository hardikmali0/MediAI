import React, { useRef, useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Film,
  Loader2,
  ShieldAlert,
  Stethoscope,
  Upload,
  Video,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { analyzeMedicalVideoApi, type MultimodalApiResult } from '../lib/api';
import { recordAiUsage, saveClinicalAnalysis } from '../lib/firestore';
import { TRANSLATIONS } from '../lib/i18n';
import type { EmergencyAlertPayload, PageRoute } from '../types/medical';
import { EmergencyBanner } from '../components/EmergencyBanner';

interface VideoAnalyzerPageProps {
  onNavigate: (route: PageRoute) => void;
}

const VIDEO_CATEGORIES = [
  { id: 'mobility', label: 'Movement & Mobility', hint: 'Observe visible joint motion, posture, or movement range' },
  { id: 'skin_progression', label: 'Skin Progression', hint: 'Compare external skin appearance across frames' },
  { id: 'tremor', label: 'Visible Tremor', hint: 'Describe observable repetitive movement without diagnosing neurology' },
  { id: 'gait', label: 'Walking & Gait', hint: 'Observe visible walking symmetry and stride posture' },
  { id: 'swelling_wound', label: 'Swelling & Wound', hint: 'Observe external swelling or wound surface from multiple angles' },
];

async function extractVideoFrames(
  videoUrl: string,
  maxFrames = 5
): Promise<Array<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }>> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.src = videoUrl;
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';

    video.onerror = () => reject(new Error('Could not decode video file in browser.'));

    video.onloadedmetadata = async () => {
      try {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
        const canvas = document.createElement('canvas');
        const maxWidth = 640;
        const scale = video.videoWidth > maxWidth ? maxWidth / video.videoWidth : 1;
        canvas.width = Math.max(160, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(120, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas context unavailable for frame extraction.'));
          return;
        }

        const count = Math.min(maxFrames, Math.max(2, Math.ceil(duration)));
        const frames: Array<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }> = [];

        for (let i = 0; i < count; i++) {
          const targetTime = Math.min(
            Math.max(0.05, ((i + 0.5) / count) * duration),
            Math.max(0.05, duration - 0.05)
          );
          await new Promise<void>((resSeek) => {
            const onSeeked = () => {
              video.removeEventListener('seeked', onSeeked);
              resSeek();
            };
            video.addEventListener('seeked', onSeeked);
            video.currentTime = targetTime;
          });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
          const base64 = dataUrl.split(',')[1] || '';
          if (base64) {
            frames.push({ dataUrl, base64, mimeType: 'image/jpeg' });
          }
        }
        resolve(frames);
      } catch (err) {
        reject(err);
      }
    };
  });
}

export const VideoAnalyzerPage: React.FC<VideoAnalyzerPageProps> = ({ onNavigate }) => {
  const { user, language } = useAuth();
  const t = TRANSLATIONS[language];
  const [category, setCategory] = useState('mobility');
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [extractedFrames, setExtractedFrames] = useState<
    Array<{ dataUrl: string; base64: string; mimeType: 'image/jpeg' }>
  >([]);
  const [extracting, setExtracting] = useState(false);
  const [symptoms, setSymptoms] = useState('');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MultimodalApiResult | null>(null);
  const [emergency, setEmergency] = useState<EmergencyAlertPayload | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const handleVideoUpload = async (selected: File | null) => {
    setError(null);
    setResult(null);
    setSaved(false);
    setExtractedFrames([]);
    if (!selected) {
      setVideoFile(null);
      setVideoUrl(null);
      return;
    }
    if (!selected.type.startsWith('video/')) {
      setError('Please upload a supported video file (MP4, WEBM, or MOV).');
      return;
    }
    if (selected.size > 30 * 1024 * 1024) {
      setError('Please upload a short video under 30 MB.');
      return;
    }
    const url = URL.createObjectURL(selected);
    setVideoFile(selected);
    setVideoUrl(url);
    setExtracting(true);
    try {
      const frames = await extractVideoFrames(url, 5);
      setExtractedFrames(frames);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Could not extract frames from this video codec. Try an MP4 or WEBM clip.'
      );
    } finally {
      setExtracting(false);
    }
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (extractedFrames.length === 0) {
      setError('Please upload a valid short video so representative frames can be extracted.');
      return;
    }
    if (!consent) {
      setError('Please confirm consent before running video frame analysis.');
      return;
    }
    setLoading(true);
    setError(null);
    setEmergency(null);
    setSaved(false);

    try {
      const catLabel = VIDEO_CATEGORIES.find((c) => c.id === category)?.label || category;
      const res = await analyzeMedicalVideoApi({
        frames: extractedFrames.map((f) => ({ mimeType: f.mimeType, data: f.base64 })),
        category: catLabel,
        symptoms,
        language,
        consentConfirmed: true,
      });

      if (res.isEmergency && res.emergency) {
        setEmergency(res.emergency);
        recordAiUsage('video', language, 'emergency_triggered', res.latencyMs);
      } else if (res.data) {
        setResult(res.data);
        recordAiUsage('video', language, 'success', res.latencyMs);
      }
    } catch (err) {
      recordAiUsage('video', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!user || !result) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving video analyses.');
      return;
    }
    setSaving(true);
    try {
      const catLabel = VIDEO_CATEGORIES.find((c) => c.id === category)?.label || category;
      await saveClinicalAnalysis(user.uid, {
        analysisType: 'video',
        category,
        title: `${catLabel} Video Observation`,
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
        fileName: videoFile?.name,
        mimeType: videoFile?.type,
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save video report.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">AI Medical Video Analyzer</h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload a short clip to extract representative sequential frames for observable movement, gait, tremor, or external swelling notes. Never grants emergency clearance.
          </p>
        </div>
        <Video className="w-6 h-6 text-[#0891B2] shrink-0" />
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
        <form onSubmit={handleAnalyze} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2">1. Select Video Assessment Focus</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {VIDEO_CATEGORIES.map((cat) => (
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
              {VIDEO_CATEGORIES.find((c) => c.id === category)?.hint}
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-900 mb-2">2. Upload Short Video (MP4, WEBM · Max 30 MB)</p>
            <label className="block border-2 border-dashed border-slate-300 hover:border-cyan-600 rounded-xl p-4 text-center cursor-pointer transition-colors bg-[#F8FAFC]">
              <input
                type="file"
                accept="video/mp4,video/webm,video/quicktime"
                onChange={(e) => handleVideoUpload(e.target.files?.[0] || null)}
                className="hidden"
              />
              {!videoUrl ? (
                <div className="py-5 space-y-2">
                  <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                  <p className="text-sm font-medium text-slate-700">Select a short video clip</p>
                  <p className="text-xs text-slate-500">Up to 5 representative frames are extracted locally</p>
                </div>
              ) : (
                <div className="space-y-2">
                  <video
                    ref={videoRef}
                    src={videoUrl}
                    controls
                    className="w-full max-h-48 rounded-lg bg-slate-950"
                  />
                  <p className="text-xs text-slate-600 truncate">{videoFile?.name}</p>
                </div>
              )}
            </label>

            {extracting && (
              <div className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#0891B2]" />
                Extracting representative video frames...
              </div>
            )}

            {extractedFrames.length > 0 && (
              <div className="mt-3">
                <p className="text-[11px] font-medium text-slate-500 mb-1.5 flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[#0891B2]" />
                  Extracted Frames ({extractedFrames.length} frames ready for Gemini analysis)
                </p>
                <div className="grid grid-cols-5 gap-1.5">
                  {extractedFrames.map((f, idx) => (
                    <img
                      key={idx}
                      src={f.dataUrl}
                      alt={`Extracted frame ${idx + 1}`}
                      className="w-full h-14 object-cover rounded border border-slate-200"
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <div>
            <label htmlFor="vid-sym" className="block text-xs font-medium text-slate-700 mb-1">
              3. Relevant Symptoms & Context
            </label>
            <textarea
              id="vid-sym"
              rows={2}
              value={symptoms}
              onChange={(e) => setSymptoms(e.target.value)}
              placeholder="e.g., noticed right hand shaking slightly while holding a cup for 2 weeks..."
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
            disabled={loading || extracting || extractedFrames.length === 0 || !consent}
            className="w-full py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? t.common.analyzing : 'Analyze Extracted Frames'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
          {!result ? (
            <div className="h-full min-h-[380px] flex flex-col items-center justify-center text-center p-6">
              <Video className="w-10 h-10 text-slate-300 mb-3" />
              <h3 className="text-base font-semibold text-slate-900">
                Structured Video Observation Report
              </h3>
              <p className="text-sm text-slate-500 max-w-md mt-1 leading-relaxed">
                MediAI evaluates sequential visual frames for observable external characteristics while transparently reporting camera, lighting, and clinical limitations.
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">
                    {VIDEO_CATEGORIES.find((c) => c.id === category)?.label} · {extractedFrames.length} Frames · Concern: {result.riskLevel.toUpperCase()}
                  </p>
                  <h3 className="text-lg font-bold text-slate-950 mt-0.5">
                    Video Frame Observation Summary
                  </h3>
                  <p className="text-xs text-slate-600 mt-1 inline-flex items-center gap-1.5">
                    <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                    Suggested Specialist: <strong className="text-slate-900">{result.specialist}</strong>
                  </p>
                </div>

                <button
                  type="button"
                  disabled={saving || saved}
                  onClick={handleSave}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-60 rounded-lg whitespace-nowrap shrink-0"
                >
                  {saved ? <BookmarkCheck className="w-3.5 h-3.5" /> : <BookmarkPlus className="w-3.5 h-3.5" />}
                  {saved ? t.common.saved : saving ? 'Saving...' : t.common.saveToHistory}
                </button>
              </div>

              <div className="space-y-4 text-sm text-slate-700 leading-relaxed">
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Summary</h4>
                  <p>{result.summary}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Observable Visual Findings</h4>
                  <p className="whitespace-pre-line">{result.observations}</p>
                </div>
                <div>
                  <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Possible Explanations (Non-Diagnostic)</h4>
                  <p className="whitespace-pre-line">{result.possibleExplanations}</p>
                </div>
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <h4 className="text-xs font-semibold text-slate-900 mb-1">
                    Video, Lighting & Clinical Limitations
                  </h4>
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
