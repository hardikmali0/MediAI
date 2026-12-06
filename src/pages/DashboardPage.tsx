import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AudioLines,
  Calendar,
  FileSearch,
  Image as ImageIcon,
  MessageSquareHeart,
  Pill,
  Plus,
  Video,
  X,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import {
  formatFirestoreDate,
  listAppointments,
  listClinicalAnalyses,
  listConsultations,
  listHealthMetrics,
  listMedications,
  listPublishedSystemContent,
  saveHealthMetric,
} from '../lib/firestore';
import type {
  AppointmentItem,
  ClinicalAnalysisRecord,
  ConsultationRecord,
  HealthMetricItem,
  MedicationItem,
  PageRoute,
  SystemContentItem,
} from '../types/medical';

import type { VideoConsultationLaunchContext } from './VideoConsultationPage';

interface DashboardPageProps {
  onNavigate: (route: PageRoute) => void;
  onLaunchVideoConsultation?: (ctx?: VideoConsultationLaunchContext) => void;
}

const METRIC_META: Record<
  HealthMetricItem['metricType'],
  { label: string; unit: string; placeholder: string; secondary?: boolean }
> = {
  blood_pressure: { label: 'Blood Pressure', unit: 'mmHg', placeholder: '120', secondary: true },
  heart_rate: { label: 'Heart Rate', unit: 'bpm', placeholder: '72' },
  blood_glucose: { label: 'Blood Glucose', unit: 'mg/dL', placeholder: '98' },
  weight: { label: 'Weight', unit: 'kg', placeholder: '68' },
  bmi: { label: 'BMI', unit: 'kg/m²', placeholder: '22.4' },
  oxygen_saturation: { label: 'Oxygen Saturation (SpO2)', unit: '%', placeholder: '98' },
};

export const DashboardPage: React.FC<DashboardPageProps> = ({
  onNavigate,
  onLaunchVideoConsultation,
}) => {
  const { user, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [consultations, setConsultations] = useState<ConsultationRecord[]>([]);
  const [analyses, setAnalyses] = useState<ClinicalAnalysisRecord[]>([]);
  const [metrics, setMetrics] = useState<HealthMetricItem[]>([]);
  const [medications, setMedications] = useState<MedicationItem[]>([]);
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [notices, setNotices] = useState<SystemContentItem[]>([]);

  const [selectedChartMetric, setSelectedChartMetric] =
    useState<HealthMetricItem['metricType']>('heart_rate');
  const [showMetricForm, setShowMetricForm] = useState(false);
  const [metricType, setMetricType] = useState<HealthMetricItem['metricType']>('blood_pressure');
  const [valPrimary, setValPrimary] = useState('');
  const [valSecondary, setValSecondary] = useState('');
  const [metricDate, setMetricDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [metricNotes, setMetricNotes] = useState('');
  const [savingMetric, setSavingMetric] = useState(false);
  const [metricError, setMetricError] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [cons, anas, mets, meds, apts, sys] = await Promise.all([
        listConsultations(user.uid),
        listClinicalAnalyses(user.uid),
        listHealthMetrics(user.uid),
        listMedications(user.uid),
        listAppointments(user.uid),
        listPublishedSystemContent(),
      ]);
      setConsultations(cons);
      setAnalyses(anas);
      setMetrics(mets);
      setMedications(meds);
      setAppointments(apts);
      setNotices(sys);
    } catch (err) {
      console.error('Dashboard load error:', err);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const latestByType = useMemo(() => {
    const map: Partial<Record<HealthMetricItem['metricType'], HealthMetricItem>> = {};
    for (const m of metrics) {
      if (!map[m.metricType]) map[m.metricType] = m;
    }
    return map;
  }, [metrics]);

  const computedProfileBmi = useMemo(() => {
    if (profile?.heightCm && profile?.weightKg && profile.heightCm > 0) {
      const hm = profile.heightCm / 100;
      return Number((profile.weightKg / (hm * hm)).toFixed(1));
    }
    return null;
  }, [profile]);

  const chartSeries = useMemo(() => {
    return metrics
      .filter((m) => m.metricType === selectedChartMetric)
      .slice()
      .reverse()
      .map((m) => ({
        date: m.recordedAt,
        primary: m.valuePrimary,
        secondary: m.valueSecondary,
      }));
  }, [metrics, selectedChartMetric]);

  const handleLogMetric = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setMetricError('Please verify your email address before saving health metrics.');
      return;
    }
    const primary = Number(valPrimary);
    if (Number.isNaN(primary) || primary <= 0) {
      setMetricError('Enter a valid numeric reading.');
      return;
    }
    const secondary = METRIC_META[metricType].secondary ? Number(valSecondary) : undefined;
    if (METRIC_META[metricType].secondary && (Number.isNaN(secondary) || (secondary ?? 0) <= 0)) {
      setMetricError('Enter both systolic and diastolic blood pressure values.');
      return;
    }
    setSavingMetric(true);
    setMetricError(null);
    try {
      await saveHealthMetric(user.uid, {
        metricType,
        valuePrimary: primary,
        valueSecondary: secondary,
        unit: METRIC_META[metricType].unit,
        recordedAt: metricDate,
        notes: metricNotes,
      });
      setValPrimary('');
      setValSecondary('');
      setMetricNotes('');
      setShowMetricForm(false);
      await loadAll();
    } catch (err) {
      setMetricError(err instanceof Error ? err.message : 'Unable to save metric.');
    } finally {
      setSavingMetric(false);
    }
  };

  const recentReports = analyses.filter((a) => a.analysisType === 'report').slice(0, 3);
  const recentImaging = analyses.filter((a) => a.analysisType === 'image' || a.analysisType === 'video').slice(0, 3);
  const upcomingAppointments = appointments.filter((a) => a.status === 'scheduled').slice(0, 4);
  const activeMedications = medications.filter((m) => m.status === 'active').slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Welcome Banner + Quick Clinical Launchers */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div>
          <p className="text-xs font-medium text-[#0E7490] mb-1">Personal Health Dashboard</p>
          <h2 className="text-2xl font-bold text-slate-950 tracking-tight">
            Welcome back, {profile?.fullName || user?.displayName || 'Patient'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {profile?.bloodGroup ? `Blood Group ${profile.bloodGroup} · ` : ''}
            {profile?.age ? `Age ${profile.age} · ` : ''}
            {profile?.knownAllergies ? `Allergies recorded` : 'Complete your patient profile for personalized context'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('chatbot')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg transition-colors whitespace-nowrap"
          >
            <MessageSquareHeart className="w-4 h-4 text-cyan-300" />
            Ask Medi AI
          </button>
          <button
            type="button"
            onClick={() => onNavigate('voice-assistant')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#0B1F3A] bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 rounded-lg transition-colors whitespace-nowrap"
          >
            <AudioLines className="w-4 h-4 text-[#0891B2]" />
            AI Voice Chat
          </button>
          <button
            type="button"
            onClick={() =>
              onLaunchVideoConsultation
                ? onLaunchVideoConsultation()
                : onNavigate('video-consultation')
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-lg transition-colors whitespace-nowrap"
          >
            <Video className="w-4 h-4" />
            Video Consult
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-analyzer')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
          >
            <FileSearch className="w-4 h-4 text-[#0891B2]" />
            Analyze Report
          </button>
          <button
            type="button"
            onClick={() => onNavigate('image-analyzer')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
          >
            <ImageIcon className="w-4 h-4 text-[#0891B2]" />
            Image Scan
          </button>
          <button
            type="button"
            onClick={() => onNavigate('symptom-checker')}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-50 border border-slate-300 rounded-lg transition-colors whitespace-nowrap"
          >
            <Activity className="w-4 h-4 text-[#0891B2]" />
            Check Symptoms
          </button>
        </div>
      </div>

      {/* Admin Published Safety Notices (if any) */}
      {notices.length > 0 && (
        <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 space-y-1">
          <p className="text-xs font-semibold text-[#0B1F3A]">
            Platform Health Notice · {notices[0].title}
          </p>
          <p className="text-xs text-slate-700 leading-relaxed">{notices[0].body}</p>
        </div>
      )}

      {/* Health Metric Cards (Strictly Real Patient-Provided Readings Only — Zero Fabricated Numbers) */}
      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-950">Your Recorded Health Metrics</h3>
            <p className="text-xs text-slate-500">
              Only actual measurements logged by you are displayed here. No placeholder readings are fabricated.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowMetricForm((s) => !s)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-lg transition-colors whitespace-nowrap self-start sm:self-auto"
          >
            {showMetricForm ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {showMetricForm ? 'Close Form' : 'Log Measurement'}
          </button>
        </div>

        {showMetricForm && (
          <form
            onSubmit={handleLogMetric}
            className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 items-end"
          >
            {metricError && (
              <div className="sm:col-span-2 lg:col-span-5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                {metricError}
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="m-type">
                Metric
              </label>
              <select
                id="m-type"
                value={metricType}
                onChange={(e) => setMetricType(e.target.value as HealthMetricItem['metricType'])}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {(Object.keys(METRIC_META) as HealthMetricItem['metricType'][]).map((k) => (
                  <option key={k} value={k}>
                    {METRIC_META[k].label} ({METRIC_META[k].unit})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="m-val1">
                {metricType === 'blood_pressure' ? 'Systolic (mmHg)' : `Value (${METRIC_META[metricType].unit})`}
              </label>
              <input
                id="m-val1"
                type="number"
                step="any"
                required
                value={valPrimary}
                onChange={(e) => setValPrimary(e.target.value)}
                placeholder={METRIC_META[metricType].placeholder}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            {METRIC_META[metricType].secondary ? (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="m-val2">
                  Diastolic (mmHg)
                </label>
                <input
                  id="m-val2"
                  type="number"
                  step="any"
                  required
                  value={valSecondary}
                  onChange={(e) => setValSecondary(e.target.value)}
                  placeholder="80"
                  className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="m-notes">
                  Notes (optional)
                </label>
                <input
                  id="m-notes"
                  type="text"
                  value={metricNotes}
                  onChange={(e) => setMetricNotes(e.target.value)}
                  placeholder="e.g., fasting, resting"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="m-date">
                Date
              </label>
              <input
                id="m-date"
                type="date"
                required
                value={metricDate}
                onChange={(e) => setMetricDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <button
              type="submit"
              disabled={savingMetric}
              className="py-2 px-4 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
            >
              {savingMetric ? 'Saving...' : 'Save Reading'}
            </button>
          </form>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
          {(Object.keys(METRIC_META) as HealthMetricItem['metricType'][]).map((key) => {
            const meta = METRIC_META[key];
            const reading = latestByType[key];
            const displayVal =
              reading
                ? key === 'blood_pressure' && reading.valueSecondary
                  ? `${reading.valuePrimary}/${reading.valueSecondary}`
                  : String(reading.valuePrimary)
                : key === 'bmi' && computedProfileBmi
                ? String(computedProfileBmi)
                : '—';

            return (
              <button
                key={key}
                type="button"
                onClick={() => setSelectedChartMetric(key)}
                className={`text-left bg-white border rounded-xl p-4 transition-colors ${
                  selectedChartMetric === key
                    ? 'border-cyan-600 ring-1 ring-cyan-600/20'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <p className="text-xs font-medium text-slate-500 truncate">{meta.label}</p>
                <div className="mt-2 flex items-baseline gap-1.5">
                  <span className="text-xl font-bold font-mono tabular-nums text-slate-950">
                    {displayVal}
                  </span>
                  <span className="text-xs text-slate-500">{meta.unit}</span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 truncate">
                  {reading
                    ? `Logged ${reading.recordedAt}`
                    : key === 'bmi' && computedProfileBmi
                    ? 'From profile height/weight'
                    : 'Not logged yet'}
                </p>
              </button>
            );
          })}
        </div>

        {/* Historical Trend Chart (Only when >= 2 logged entries exist) */}
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h4 className="text-sm font-semibold text-slate-900">
                Historical Trend — {METRIC_META[selectedChartMetric].label}
              </h4>
              <p className="text-xs text-slate-500">
                Click any metric card above to inspect its recorded measurements over time.
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500">
              {chartSeries.length} reading{chartSeries.length === 1 ? '' : 's'}
            </span>
          </div>

          {chartSeries.length >= 2 ? (
            <div className="h-56 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={chartSeries} margin={{ top: 5, right: 16, left: 0, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis dataKey="date" tick={{ fontSize: 11, fill: '#64748B' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#64748B' }} />
                  <Tooltip />
                  <Line
                    type="monotone"
                    dataKey="primary"
                    name={selectedChartMetric === 'blood_pressure' ? 'Systolic' : METRIC_META[selectedChartMetric].label}
                    stroke="#0891B2"
                    strokeWidth={2}
                    dot={{ r: 4 }}
                  />
                  {selectedChartMetric === 'blood_pressure' && (
                    <Line
                      type="monotone"
                      dataKey="secondary"
                      name="Diastolic"
                      stroke="#0B1F3A"
                      strokeWidth={2}
                      dot={{ r: 4 }}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-10 text-center bg-[#F8FAFC] rounded-lg border border-dashed border-slate-200">
              <p className="text-sm font-medium text-slate-700">
                Log at least 2 measurements for {METRIC_META[selectedChartMetric].label} to view a trend chart.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMetricType(selectedChartMetric);
                  setShowMetricForm(true);
                }}
                className="mt-3 px-3.5 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
              >
                Log {METRIC_META[selectedChartMetric].label}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Activity Grid: Consultations, Reports, Imaging, Appointments & Medications */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 cols */}
        <div className="lg:col-span-7 space-y-6">
          {/* Recent AI Consultations */}
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-slate-950">Recent AI Consultations</h3>
              <button
                type="button"
                onClick={() => onNavigate('medical-history')}
                className="text-xs font-medium text-[#0E7490] hover:underline"
              >
                View all
              </button>
            </div>
            {loading ? (
              <p className="text-xs text-slate-400">Loading consultations...</p>
            ) : consultations.length === 0 ? (
              <div className="py-6 text-center bg-[#F8FAFC] rounded-lg">
                <p className="text-xs text-slate-500">No saved AI consultations yet.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('chatbot')}
                  className="mt-2 text-xs font-semibold text-[#0E7490] hover:underline"
                >
                  Start your first Medi AI consultation
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {consultations.slice(0, 4).map((c) => (
                  <div key={c.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{c.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{c.summary}</p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {c.mode === 'voice' ? 'Voice' : 'Chat'} · {c.specialist} · Concern: {c.riskLevel}
                      </p>
                    </div>
                    <span className="text-[11px] font-mono text-slate-400 whitespace-nowrap shrink-0">
                      {formatFirestoreDate(c.createdAt)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Recent Lab Reports & Imaging/Video Analyses */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-950">Recent Report Analyses</h3>
                <button
                  type="button"
                  onClick={() => onNavigate('report-analyzer')}
                  className="text-xs font-medium text-[#0E7490] hover:underline"
                >
                  New
                </button>
              </div>
              {recentReports.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No lab report analyses saved yet.</p>
              ) : (
                <div className="space-y-3">
                  {recentReports.map((r) => (
                    <div key={r.id} className="pb-2.5 border-b border-slate-100 last:border-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">{r.title}</p>
                      <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{r.summary}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-semibold text-slate-950">Recent Image & Video</h3>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => onNavigate('image-analyzer')}
                    className="font-medium text-[#0E7490] hover:underline"
                  >
                    Image
                  </button>
                  <span className="text-slate-300">/</span>
                  <button
                    type="button"
                    onClick={() => onNavigate('video-analyzer')}
                    className="font-medium text-[#0E7490] hover:underline"
                  >
                    Video
                  </button>
                </div>
              </div>
              {recentImaging.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No image or video observations saved yet.</p>
              ) : (
                <div className="space-y-3">
                  {recentImaging.map((item) => (
                    <div key={item.id} className="pb-2.5 border-b border-slate-100 last:border-0 flex items-start gap-2">
                      {item.analysisType === 'video' ? (
                        <Video className="w-3.5 h-3.5 text-[#0891B2] shrink-0 mt-0.5" />
                      ) : (
                        <ImageIcon className="w-3.5 h-3.5 text-[#0891B2] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900 truncate">{item.title}</p>
                        <p className="text-[11px] text-slate-500 line-clamp-2 mt-0.5">{item.summary}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right 5 cols: Medications & Appointments */}
        <div className="lg:col-span-5 space-y-6">
          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Pill className="w-4 h-4 text-[#0D9488]" />
                <h3 className="text-sm font-semibold text-slate-950">Active Medication Reminders</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('medications')}
                className="text-xs font-medium text-[#0E7490] hover:underline"
              >
                Manage
              </button>
            </div>
            {activeMedications.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No active medications scheduled. Add prescribed medicines to track dosage times.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {activeMedications.map((med) => (
                  <div key={med.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{med.name}</p>
                      <p className="text-xs text-slate-500">
                        {med.dosage} · {med.frequency}
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-[#0B1F3A] shrink-0">
                      {med.reminderTime || 'Daily'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#0891B2]" />
                <h3 className="text-sm font-semibold text-slate-950">Upcoming Appointments</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('appointments')}
                className="text-xs font-medium text-[#0E7490] hover:underline"
              >
                View all
              </button>
            </div>
            {upcomingAppointments.length === 0 ? (
              <div className="py-3">
                <p className="text-xs text-slate-500">No upcoming appointments booked.</p>
                <button
                  type="button"
                  onClick={() => onNavigate('find-doctor')}
                  className="mt-2 text-xs font-semibold text-[#0E7490] hover:underline"
                >
                  Explore specialists or log an appointment
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {upcomingAppointments.map((apt) => (
                  <div key={apt.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{apt.doctorName}</p>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {apt.specialty} · {apt.appointmentDate} {apt.appointmentTime}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onLaunchVideoConsultation
                          ? onLaunchVideoConsultation({
                              doctorName: apt.doctorName,
                              specialty: apt.specialty,
                              role: 'patient',
                            })
                          : onNavigate('video-consultation')
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#0B1F3A] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg shrink-0 whitespace-nowrap"
                    >
                      <Video className="w-3 h-3 text-[#0891B2]" />
                      Join Video
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
