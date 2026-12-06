import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Lock, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteClinicalAnalysis,
  deleteConsultation,
  deleteHealthMetric,
  deleteMedicalRecord,
  formatFirestoreDate,
  listClinicalAnalyses,
  listConsultations,
  listHealthMetrics,
  listMedicalRecords,
  listUserAuditLogs,
  logAuditEvent,
  savePatientProfile,
} from '../lib/firestore';
import type { AuditLogItem } from '../types/medical';

export const PrivacySecurityPage: React.FC = () => {
  const { user, profile, updateProfileLocal } = useAuth();
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [consent, setConsent] = useState(profile?.dataConsentAccepted ?? true);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!user) return;
    setLoadingLogs(true);
    try {
      setAuditLogs(await listUserAuditLogs(user.uid));
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingLogs(false);
    }
  }, [user]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleToggleConsent = async () => {
    if (!user || !profile) return;
    const next = !consent;
    setConsent(next);
    const updated = { ...profile, dataConsentAccepted: next };
    await savePatientProfile(user.uid, updated);
    updateProfileLocal(updated);
    await logAuditEvent(
      next ? 'consent_granted' : 'consent_withdrawn',
      'privacy',
      'success',
      `Data processing consent set to ${next}`
    );
    setStatusMsg(
      next
        ? 'Processing consent enabled for your account.'
        : 'Processing consent paused. You can delete stored history below anytime.'
    );
    await loadLogs();
  };

  const handlePurgeAnalysesAndHistory = async () => {
    if (!user || !user.emailVerified) return;
    setDeleting(true);
    setStatusMsg(null);
    try {
      const [cons, anas, recs, mets] = await Promise.all([
        listConsultations(user.uid),
        listClinicalAnalyses(user.uid),
        listMedicalRecords(user.uid),
        listHealthMetrics(user.uid),
      ]);
      await Promise.all([
        ...cons.map((c) => deleteConsultation(user.uid, c.id)),
        ...anas.map((a) => deleteClinicalAnalysis(user.uid, a.id)),
        ...recs.map((r) => deleteMedicalRecord(user.uid, r.id)),
        ...mets.map((m) => deleteHealthMetric(user.uid, m.id)),
      ]);
      await logAuditEvent(
        'user_data_erasure',
        'patient_records',
        'success',
        'User cleared consultations, analyses, records, and metrics'
      );
      setStatusMsg('All saved consultations, AI analyses, personal records, and health metrics have been deleted.');
      await loadLogs();
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Privacy, Consent & Medical Data Security</h2>
          <p className="text-sm text-slate-600 mt-1">
            Review how MediAI protects your health data, manage processing consent, inspect your personal audit trail, and exercise data deletion.
          </p>
        </div>
        <ShieldCheck className="w-6 h-6 text-[#0891B2] shrink-0" />
      </div>

      {statusMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-bold text-slate-950">Privacy & Data Retention Policy</h3>
          <ul className="space-y-2.5 text-xs text-slate-600 leading-relaxed list-disc pl-4">
            <li>
              <strong>Strict Patient PHI Isolation:</strong> Your patient profile, consultations, analyses, records, medications, and metrics are scoped exclusively to your verified UID via Firestore security rules. Administrators do not have unrestricted access to private patient medical records.
            </li>
            <li>
              <strong>Encryption & Server-Side AI Boundaries:</strong> All data travels over HTTPS/TLS in transit and is stored encrypted at rest by Google Cloud Firestore. Gemini API credentials stay exclusively on the backend server.
            </li>
            <li>
              <strong>No Unauthorized Model Training:</strong> Uploaded medical images, video frames, and lab reports are processed temporarily in server memory solely to generate your requested observations and are not persisted as raw media blobs or used for unauthorized training.
            </li>
            <li>
              <strong>DPDP Act Design Principles:</strong> MediAI is architected with India’s Digital Personal Data Protection (DPDP) Act principles in mind (explicit consent, data minimization, purpose limitation, and user-controlled erasure). Formal legal compliance requires organizational and regulatory audit prior to clinical deployment.
            </li>
          </ul>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-bold text-slate-950 mb-2">Consent & Erasure Controls</h3>
            <label className="flex items-start gap-3 p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={handleToggleConsent}
                className="mt-0.5 rounded border-slate-300 text-cyan-700"
              />
              <span className="text-xs text-slate-700 leading-relaxed">
                <strong>Active Consent for AI Health Assistance:</strong> I permit MediAI to process information I explicitly submit for preliminary educational guidance. I may withdraw consent or delete records at any time.
              </span>
            </label>
          </div>

          <div className="p-4 bg-red-50 border border-red-200 rounded-xl space-y-3">
            <div className="flex items-center gap-2 text-red-900">
              <Lock className="w-4 h-4 shrink-0" />
              <h4 className="text-xs font-bold">Right to Erasure (Delete Stored Health Data)</h4>
            </div>
            <p className="text-xs text-red-800 leading-relaxed">
              Permanently remove all saved AI consultations, multimodal analyses, personal medical records, and logged health metrics from your account.
            </p>
            <button
              type="button"
              disabled={deleting}
              onClick={handlePurgeAnalysesAndHistory}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 rounded-lg"
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deleting ? 'Erasing Stored Records...' : 'Delete All My Health Records & History'}
            </button>
          </div>
        </div>
      </div>

      {/* Personal Security Audit Log */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-950">Your Immutable Security Audit Trail</h3>
          <span className="text-xs font-mono text-slate-500">{auditLogs.length} events</span>
        </div>

        {loadingLogs ? (
          <div className="p-6 text-xs text-slate-500">Loading audit events...</div>
        ) : auditLogs.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">No audit log events recorded yet.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Resource</th>
                  <th className="py-3 px-4">Outcome</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatFirestoreDate(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.resourceType}</td>
                    <td className="py-2.5 px-4 font-semibold text-emerald-700">{log.status}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
