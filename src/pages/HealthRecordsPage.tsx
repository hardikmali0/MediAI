import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, FolderHeart, Plus, Search, Trash2, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { deleteMedicalRecord, listMedicalRecords, saveMedicalRecord } from '../lib/firestore';
import type { MedicalRecordItem } from '../types/medical';

const RECORD_TYPES: Array<{ id: MedicalRecordItem['recordType']; label: string }> = [
  { id: 'prescription', label: 'Prescription' },
  { id: 'lab_report', label: 'Lab Report' },
  { id: 'doctor_note', label: 'Doctor Consultation Note' },
  { id: 'ai_analysis', label: 'AI Analysis Summary' },
  { id: 'allergy_record', label: 'Allergy Record' },
  { id: 'surgery_record', label: 'Surgery / Procedure History' },
];

export const HealthRecordsPage: React.FC = () => {
  const { user } = useAuth();
  const [records, setRecords] = useState<MedicalRecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');

  const [title, setTitle] = useState('');
  const [recordType, setRecordType] = useState<MedicalRecordItem['recordType']>('lab_report');
  const [category, setCategory] = useState('General Medicine');
  const [providerName, setProviderName] = useState('');
  const [recordDate, setRecordDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attachmentName, setAttachmentName] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRecords = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      setRecords(await listMedicalRecords(user.uid));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadRecords();
  }, [loadRecords]);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (typeFilter !== 'all' && r.recordType !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          r.title.toLowerCase().includes(q) ||
          r.category.toLowerCase().includes(q) ||
          (r.providerName || '').toLowerCase().includes(q) ||
          r.notes.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [records, typeFilter, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving personal medical records.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveMedicalRecord(user.uid, {
        title,
        recordType,
        category,
        providerName,
        recordDate,
        attachmentName,
        notes,
      });
      setTitle('');
      setProviderName('');
      setAttachmentName('');
      setNotes('');
      setShowForm(false);
      await loadRecords();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save record.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = (rec: MedicalRecordItem) => {
    const content = [
      `MediAI Personal Medical Record`,
      `Title: ${rec.title}`,
      `Type: ${rec.recordType}`,
      `Category: ${rec.category}`,
      `Date: ${rec.recordDate}`,
      `Provider: ${rec.providerName || 'Not specified'}`,
      `Reference File: ${rec.attachmentName || 'None'}`,
      '',
      `Notes:\n${rec.notes}`,
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `mediai-record-${rec.recordDate}-${rec.id}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">My Personal Health Records</h2>
          <p className="text-sm text-slate-600 mt-1">
            Store prescriptions, lab summaries, doctor consultation notes, allergies, and surgical history privately in your encrypted patient vault.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowForm((s) => !s)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showForm ? 'Cancel' : 'Add Medical Record'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {showForm && (
        <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-950">New Medical Record Entry</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-title">
                Record Title
              </label>
              <input
                id="rec-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Annual Lipid Panel & CBC"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-type">
                Document Type
              </label>
              <select
                id="rec-type"
                value={recordType}
                onChange={(e) => setRecordType(e.target.value as MedicalRecordItem['recordType'])}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                {RECORD_TYPES.map((rt) => (
                  <option key={rt.id} value={rt.id}>
                    {rt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-date">
                Date
              </label>
              <input
                id="rec-date"
                type="date"
                required
                value={recordDate}
                onChange={(e) => setRecordDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-cat">
                Medical Category
              </label>
              <input
                id="rec-cat"
                type="text"
                required
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                placeholder="e.g., Cardiology, Endocrinology, Pathology"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-prov">
                Doctor / Hospital / Lab
              </label>
              <input
                id="rec-prov"
                type="text"
                value={providerName}
                onChange={(e) => setProviderName(e.target.value)}
                placeholder="e.g., Dr. Mehta · City Diagnostics"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-file">
                Reference File Name (optional)
              </label>
              <input
                id="rec-file"
                type="file"
                onChange={(e) => setAttachmentName(e.target.files?.[0]?.name || '')}
                className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-slate-50"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="rec-notes">
              Clinical Notes / Prescription Summary / Observations
            </label>
            <textarea
              id="rec-notes"
              rows={4}
              required
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Enter key findings, prescribed instructions, doctor feedback, or allergy details..."
              className="w-full px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Record'}
            </button>
          </div>
        </form>
      )}

      {/* Filters & Search */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, doctor, category, or notes..."
            className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
          />
        </div>

        <select
          aria-label="Filter by document type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-lg bg-white"
        >
          <option value="all">All Record Types</option>
          {RECORD_TYPES.map((rt) => (
            <option key={rt.id} value={rt.id}>
              {rt.label}
            </option>
          ))}
        </select>
      </div>

      {/* Records List */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading personal records...</div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center">
            <FolderHeart className="w-9 h-9 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">No medical records stored yet</p>
            <p className="text-xs text-slate-500 mt-1">
              Add your prescriptions, consultation notes, allergies, or diagnostic reports to keep everything organized chronologically.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filtered.map((rec) => (
              <div key={rec.id} className="p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums text-slate-700 font-medium">{rec.recordDate}</span>
                    <span aria-hidden="true">·</span>
                    <span>{RECORD_TYPES.find((r) => r.id === rec.recordType)?.label || rec.recordType}</span>
                    <span aria-hidden="true">·</span>
                    <span>{rec.category}</span>
                    {rec.providerName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{rec.providerName}</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-semibold text-slate-950">{rec.title}</h3>
                  <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{rec.notes}</p>
                  {rec.attachmentName && (
                    <p className="text-xs text-slate-500">Attached file reference: {rec.attachmentName}</p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handleDownload(rec)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!user) return;
                      await deleteMedicalRecord(user.uid, rec.id);
                      await loadRecords();
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg border border-transparent hover:border-red-200"
                    aria-label="Delete medical record"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
