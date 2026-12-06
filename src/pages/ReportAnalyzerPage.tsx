import React, { useState } from 'react';
import {
  BookmarkCheck,
  BookmarkPlus,
  Download,
  FileSearch,
  FileText,
  Loader2,
  ShieldAlert,
  Stethoscope,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { analyzeMedicalReportApi, type MedicalReportApiResponse } from '../lib/api';
import { recordAiUsage, saveClinicalAnalysis } from '../lib/firestore';
import { TRANSLATIONS } from '../lib/i18n';

const REPORT_TYPES = [
  'Complete Blood Count (CBC)',
  'Lipid Profile',
  'Liver Function Test (LFT)',
  'Kidney Function Test (KFT)',
  'Thyroid Profile (TSH / T3 / T4)',
  'Diabetes & HbA1c Report',
  'Urine Analysis Report',
  'ECG Report',
  'Discharge Summary',
  'Prescription / Clinical Note',
  'Other Medical Document',
];

function statusStyle(status: string): string {
  const s = status.toLowerCase();
  if (s.includes('high') || s.includes('critical') || s.includes('elevated')) {
    return 'text-red-700 font-semibold';
  }
  if (s.includes('low')) {
    return 'text-amber-800 font-semibold';
  }
  if (s.includes('normal')) {
    return 'text-emerald-700 font-medium';
  }
  return 'text-slate-600';
}

export const ReportAnalyzerPage: React.FC = () => {
  const { user, language } = useAuth();
  const t = TRANSLATIONS[language];
  const [reportType, setReportType] = useState(REPORT_TYPES[0]);
  const [file, setFile] = useState<File | null>(null);
  const [notes, setNotes] = useState('');
  const [consent, setConsent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<MedicalReportApiResponse['data'] | null>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleFileChange = (selected: File | null) => {
    setError(null);
    setResult(null);
    setSaved(false);
    if (!selected) {
      setFile(null);
      return;
    }
    const allowed = [
      'application/pdf',
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'text/plain',
    ];
    if (!allowed.includes(selected.type)) {
      setError('Unsupported format. Upload PDF, JPG, PNG, WEBP, or TXT.');
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setError('Document exceeds the 10 MB size limit.');
      return;
    }
    setFile(selected);
  };

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please upload a medical report or lab document.');
      return;
    }
    if (!consent) {
      setError('Please confirm consent before processing your document.');
      return;
    }
    setLoading(true);
    setError(null);
    setSaved(false);

    try {
      const formData = new FormData();
      formData.append('document', file);
      formData.append('reportType', reportType);
      formData.append('notes', notes);
      formData.append('language', language);
      formData.append('consentConfirmed', 'true');

      const res = await analyzeMedicalReportApi(formData);
      setResult(res.data);
      recordAiUsage('report', language, 'success', res.latencyMs);
    } catch (err) {
      recordAiUsage('report', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Document analysis failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    if (!user || !result) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving report analyses.');
      return;
    }
    setSaving(true);
    try {
      await saveClinicalAnalysis(user.uid, {
        analysisType: 'report',
        category: result.reportCategory || reportType,
        title: `${result.reportCategory || reportType} (${file?.name || 'Report'})`,
        language,
        userNotes: notes,
        summary: result.summary,
        observations: result.abnormalHighlights,
        possibleExplanations: result.possibleExplanations,
        warningSigns: result.warningSigns,
        nextSteps: result.nextSteps,
        specialist: result.specialist,
        riskLevel: result.riskLevel,
        limitations: result.missingOrUnreadable,
        structuredRows: result.structuredRows,
        fileName: file?.name,
        mimeType: file?.type,
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save report analysis.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const rowsText = result.structuredRows
      .map(
        (r) =>
          `${r.testName} | ${r.patientValue} | Ref: ${r.referenceRange} | Status: ${r.reportStatus} | ${r.explanation}`
      )
      .join('\n');

    const text = [
      'MediAI — Medical Report Explanation Summary',
      `Document: ${file?.name || reportType}`,
      `Generated: ${new Date().toLocaleString()}`,
      `Suggested Specialist: ${result.specialist}`,
      '',
      `Summary:\n${result.summary}`,
      '',
      'Structured Results:',
      rowsText || 'No tabular values extracted.',
      '',
      `Abnormal Highlights:\n${result.abnormalHighlights}`,
      '',
      `Missing or Unreadable Information:\n${result.missingOrUnreadable}`,
      '',
      `Disclaimer:\n${result.disclaimer}`,
    ].join('\n');

    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediai-report-summary-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Medical Report & Document Analyzer</h2>
          <p className="text-sm text-slate-600 mt-1">
            Upload PDF lab reports, blood panels, prescriptions, or scanned documents. Gemini extracts measured values and printed reference ranges into a clear patient table without inventing missing ranges.
          </p>
        </div>
        <FileSearch className="w-6 h-6 text-[#0891B2] shrink-0" />
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleAnalyze} className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <div>
            <label htmlFor="rep-type" className="block text-xs font-semibold text-slate-900 mb-1.5">
              1. Document / Report Category
            </label>
            <select
              id="rep-type"
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg bg-white"
            >
              {REPORT_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="rep-notes" className="block text-xs font-semibold text-slate-900 mb-1.5">
              2. Patient Context / Questions (Optional)
            </label>
            <input
              id="rep-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Fasting blood draw taken this morning; feeling tired lately"
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-900 mb-1.5">
            3. Upload Medical Document (PDF, JPG, PNG, WEBP, or TXT · Max 10 MB)
          </p>
          <label className="block border-2 border-dashed border-slate-300 hover:border-cyan-600 rounded-xl p-6 text-center cursor-pointer transition-colors bg-[#F8FAFC]">
            <input
              type="file"
              accept="application/pdf,image/jpeg,image/png,image/webp,text/plain"
              onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
              className="hidden"
            />
            {file ? (
              <div className="flex items-center justify-center gap-3">
                <FileText className="w-6 h-6 text-[#0891B2]" />
                <div className="text-left">
                  <p className="text-sm font-semibold text-slate-900">{file.name}</p>
                  <p className="text-xs text-slate-500">
                    {(file.size / 1024).toFixed(1)} KB · Click to choose a different file
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Upload className="w-7 h-7 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-700">
                  Click to upload a PDF lab report or scanned prescription
                </p>
                <p className="text-xs text-slate-500">
                  Supports CBC, Lipid, LFT, KFT, Thyroid, HbA1c, ECG, Discharge Summaries & more
                </p>
              </div>
            )}
          </label>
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

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={loading || !file || !consent}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg transition-colors"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? t.common.analyzing : 'Analyze Medical Document'}
          </button>
        </div>
      </form>

      {result && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <p className="text-xs text-slate-500">
                {result.reportCategory} · Concern: {result.riskLevel.toUpperCase()}
              </p>
              <h3 className="text-lg font-bold text-slate-950 mt-0.5">
                Plain-Language Report Breakdown
              </h3>
              <p className="text-xs text-slate-600 mt-1 inline-flex items-center gap-1.5">
                <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                Suggested Reviewer: <strong className="text-slate-900">{result.specialist}</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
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

          {/* Structured Lab Results Table */}
          <div>
            <h4 className="text-xs font-semibold text-[#0B1F3A] mb-3">
              Extracted Test Values & Laboratory Reference Ranges
            </h4>
            {result.structuredRows.length > 0 ? (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-700">
                      <th className="py-3 px-4">Test Name</th>
                      <th className="py-3 px-4">Patient Value</th>
                      <th className="py-3 px-4">Reference Range</th>
                      <th className="py-3 px-4">Report Status</th>
                      <th className="py-3 px-4">Plain-Language Explanation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-sm">
                    {result.structuredRows.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/60">
                        <td className="py-3 px-4 font-medium text-slate-900">{row.testName}</td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-900">
                          {row.patientValue}
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums text-slate-600 text-xs">
                          {row.referenceRange}
                        </td>
                        <td className={`py-3 px-4 text-xs whitespace-nowrap ${statusStyle(row.reportStatus)}`}>
                          {row.reportStatus}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 leading-relaxed max-w-md">
                          {row.explanation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-slate-500 p-4 bg-slate-50 border border-slate-200 rounded-lg">
                No tabular numeric test rows were detected in this document. See narrative explanation below.
              </p>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-sm text-slate-700">
            <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1.5">Highlighted Findings</h4>
              <p className="text-xs leading-relaxed whitespace-pre-line">{result.abnormalHighlights}</p>
            </div>
            <div className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1.5">Missing or Unreadable Information</h4>
              <p className="text-xs leading-relaxed whitespace-pre-line">{result.missingOrUnreadable}</p>
            </div>
          </div>

          <div className="space-y-3 text-sm text-slate-700 leading-relaxed">
            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">What Abnormal Values May Indicate</h4>
              <p className="whitespace-pre-line">{result.possibleExplanations}</p>
            </div>
            <div>
              <h4 className="text-xs font-semibold text-[#0B1F3A] mb-1">Recommended Next Steps</h4>
              <p className="whitespace-pre-line">{result.nextSteps}</p>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-900 leading-relaxed">
              <strong>Clinical Verification Note:</strong> {result.warningSigns} Abnormal or normal results always require interpretation alongside symptoms, medical history, and a licensed physician’s assessment.
            </p>
          </div>

          <p className="text-xs text-slate-500 pt-3 border-t border-slate-200">{result.disclaimer}</p>
        </div>
      )}
    </div>
  );
};
