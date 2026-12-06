import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Clock,
  Loader2,
  Pill,
  Plus,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { fetchMedicationEducationApi, type MedicationInfoApiResponse } from '../lib/api';
import {
  deleteMedication,
  listMedications,
  recordAiUsage,
  saveMedication,
  updateMedicationStatus,
} from '../lib/firestore';
import type { MedicationItem } from '../types/medical';

export const MedicationsPage: React.FC = () => {
  const { user, language } = useAuth();
  const [meds, setMeds] = useState<MedicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  // Add Medication Form
  const [name, setName] = useState('');
  const [dosage, setDosage] = useState('');
  const [frequency, setFrequency] = useState('Once daily (After breakfast)');
  const [reminderTime, setReminderTime] = useState('08:30');
  const [startDate, setStartDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [prescribingDoctor, setPrescribingDoctor] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // AI Educational Lookup
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [eduInfo, setEduInfo] = useState<MedicationInfoApiResponse['data'] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMeds = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      setMeds(await listMedications(user.uid));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadMeds();
  }, [loadMeds]);

  const handleAddMedication = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving medications.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveMedication(user.uid, {
        name,
        dosage,
        frequency,
        reminderTime,
        startDate,
        endDate,
        prescribingDoctor,
        status: 'active',
        notes,
      });
      setName('');
      setDosage('');
      setPrescribingDoctor('');
      setNotes('');
      setShowAdd(false);
      await loadMeds();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save medication.');
    } finally {
      setSaving(false);
    }
  };

  const handleLookupEducation = async (medName: string, medDosage?: string) => {
    const queryName = medName.trim();
    if (!queryName) return;
    setLookupQuery(queryName);
    setLookupLoading(true);
    setError(null);
    try {
      const res = await fetchMedicationEducationApi({
        medicationName: queryName,
        dosage: medDosage,
        language,
      });
      setEduInfo(res.data);
      recordAiUsage('medication', language, 'success', res.latencyMs);
    } catch (err) {
      recordAiUsage('medication', language, 'error', 0);
      setError(err instanceof Error ? err.message : 'Failed to fetch educational medicine info.');
    } finally {
      setLookupLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Medication Manager & Educational Guide</h2>
          <p className="text-sm text-slate-600 mt-1">
            Track your prescribed schedule and look up general educational information about purposes, side effects, and precautions. Never change or stop prescribed dosages without your doctor.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg whitespace-nowrap shrink-0"
        >
          {showAdd ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showAdd ? 'Cancel' : 'Add Prescribed Medicine'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAddMedication} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-950">Add Medication From Your Prescription</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-name">
                Medication Name
              </label>
              <input
                id="med-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Metformin, Atorvastatin"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-dose">
                Prescribed Dosage
              </label>
              <input
                id="med-dose"
                type="text"
                required
                value={dosage}
                onChange={(e) => setDosage(e.target.value)}
                placeholder="e.g., 500 mg"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-freq">
                Frequency
              </label>
              <input
                id="med-freq"
                type="text"
                required
                value={frequency}
                onChange={(e) => setFrequency(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-time">
                Reminder Time
              </label>
              <input
                id="med-time"
                type="time"
                value={reminderTime}
                onChange={(e) => setReminderTime(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-start">
                Start Date
              </label>
              <input
                id="med-start"
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-end">
                End Date (optional)
              </label>
              <input
                id="med-end"
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-doc">
                Prescribing Doctor
              </label>
              <input
                id="med-doc"
                type="text"
                value={prescribingDoctor}
                onChange={(e) => setPrescribingDoctor(e.target.value)}
                placeholder="e.g., Dr. R. Verma"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="med-notes">
                Notes
              </label>
              <input
                id="med-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g., Take with food"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Medication'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Prescribed Schedule */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">Your Prescription Schedule</h3>
            <span className="text-xs font-mono text-slate-500">{meds.length} tracked</span>
          </div>

          {loading ? (
            <div className="p-6 text-xs text-slate-500">Loading medications...</div>
          ) : meds.length === 0 ? (
            <div className="p-10 text-center">
              <Pill className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              <p className="text-sm font-medium text-slate-700">No medications logged yet</p>
              <p className="text-xs text-slate-500 mt-1">
                Add medications prescribed by your doctor to maintain reminders and medication history.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {meds.map((med) => (
                <div key={med.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h4 className="text-base font-semibold text-slate-950">
                        {med.name}{' '}
                        <span className="text-sm font-normal text-slate-500">· {med.dosage}</span>
                      </h4>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {med.frequency}
                        {med.prescribingDoctor ? ` · Prescribed by ${med.prescribingDoctor}` : ''}
                      </p>
                      <div className="flex flex-wrap items-center gap-3 mt-1.5 text-xs text-slate-500">
                        {med.reminderTime && (
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-[#0B1F3A]">
                            <Clock className="w-3.5 h-3.5 text-[#0891B2]" />
                            Reminder {med.reminderTime}
                          </span>
                        )}
                        {med.startDate && <span>From {med.startDate}</span>}
                        {med.endDate && <span>Until {med.endDate}</span>}
                        <span className="font-medium capitalize text-slate-700">Status: {med.status}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleLookupEducation(med.name, med.dosage)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#0E7490] bg-cyan-50 hover:bg-cyan-100 border border-cyan-200 rounded-lg whitespace-nowrap"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        AI Medicine Info
                      </button>

                      <select
                        aria-label={`Change status for ${med.name}`}
                        value={med.status}
                        onChange={async (e) => {
                          if (!user) return;
                          await updateMedicationStatus(
                            user.uid,
                            med.id,
                            e.target.value as MedicationItem['status']
                          );
                          await loadMeds();
                        }}
                        className="px-2 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      >
                        <option value="active">Active</option>
                        <option value="paused">Paused</option>
                        <option value="completed">Completed</option>
                      </select>

                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          await deleteMedication(user.uid, med.id);
                          await loadMeds();
                        }}
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                        aria-label={`Delete ${med.name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                  {med.notes && <p className="text-xs text-slate-500">Prescription note: {med.notes}</p>}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: AI Educational Information Panel (Clearly Separated from Prescription) */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div>
            <p className="text-xs font-semibold text-[#0E7490] mb-1">
              AI-Generated Educational Reference (Not a Prescription)
            </p>
            <h3 className="text-base font-bold text-slate-950">Look Up Medicine Information</h3>
            <p className="text-xs text-slate-500 mt-1">
              Learn about general purpose, common side effects, precautions, and interactions to review with a pharmacist or doctor.
            </p>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleLookupEducation(lookupQuery);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={lookupQuery}
              onChange={(e) => setLookupQuery(e.target.value)}
              placeholder="Enter medicine name (e.g., Paracetamol, Metformin)"
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
            <button
              type="submit"
              disabled={lookupLoading || !lookupQuery.trim()}
              className="px-4 py-2 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-xs font-semibold rounded-lg whitespace-nowrap"
            >
              {lookupLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Explain'}
            </button>
          </form>

          {eduInfo ? (
            <div className="space-y-4 pt-3 border-t border-slate-200 text-sm text-slate-700">
              <div>
                <h4 className="text-base font-bold text-slate-950">{eduInfo.medicationName}</h4>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">{eduInfo.purpose}</p>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-[#0B1F3A] mb-1">Common Side Effects</h5>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  {eduInfo.commonSideEffects.map((s, i) => (
                    <li key={i}>{s}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-[#0B1F3A] mb-1">Common Precautions</h5>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  {eduInfo.commonPrecautions.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              </div>

              <div>
                <h5 className="text-xs font-semibold text-[#0B1F3A] mb-1">
                  Interactions to Review With Pharmacist / Doctor
                </h5>
                <ul className="list-disc pl-4 space-y-1 text-xs">
                  {eduInfo.interactionsToReview.map((inter, i) => (
                    <li key={i}>{inter}</li>
                  ))}
                </ul>
              </div>

              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex items-start gap-2 text-xs text-amber-950">
                <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <span>{eduInfo.whenToSeekCare}</span>
              </div>

              <p className="text-[11px] text-slate-500 pt-2 border-t border-slate-200">
                {eduInfo.disclaimer}
              </p>
            </div>
          ) : (
            <div className="py-8 text-center text-xs text-slate-500 bg-[#F8FAFC] rounded-lg border border-slate-200">
              Search any medicine name or click “AI Medicine Info” on one of your prescriptions.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
