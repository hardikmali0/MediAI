import React, { useEffect, useState } from 'react';
import { CheckCircle2, Save, UserCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { logAuditEvent, savePatientProfile } from '../lib/firestore';
import type { PatientProfile, SupportedLanguage } from '../types/medical';

export const PatientProfilePage: React.FC = () => {
  const { user, profile, updateProfileLocal, setLanguage } = useAuth();
  const [form, setForm] = useState<PatientProfile>({
    userId: user?.uid || '',
    fullName: profile?.fullName || user?.displayName || '',
    email: profile?.email || user?.email || '',
    dateOfBirth: profile?.dateOfBirth || '',
    age: profile?.age,
    gender: profile?.gender || '',
    heightCm: profile?.heightCm,
    weightKg: profile?.weightKg,
    bloodGroup: profile?.bloodGroup || '',
    existingConditions: profile?.existingConditions || '',
    knownAllergies: profile?.knownAllergies || '',
    currentMedications: profile?.currentMedications || '',
    previousSurgeries: profile?.previousSurgeries || '',
    familyHistory: profile?.familyHistory || '',
    emergencyContactName: profile?.emergencyContactName || '',
    emergencyContactPhone: profile?.emergencyContactPhone || '',
    preferredLanguage: profile?.preferredLanguage || 'en',
    dataConsentAccepted: profile?.dataConsentAccepted ?? true,
  });

  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile) {
      setForm((prev) => ({ ...prev, ...profile }));
    }
  }, [profile]);

  const bmiPreview =
    form.heightCm && form.weightKg && form.heightCm > 0
      ? (form.weightKg / Math.pow(form.heightCm / 100, 2)).toFixed(1)
      : null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving profile updates.');
      return;
    }
    setSaving(true);
    setError(null);
    setSavedMsg(null);
    try {
      await savePatientProfile(user.uid, form);
      updateProfileLocal({ ...form, userId: user.uid });
      setLanguage(form.preferredLanguage);
      await logAuditEvent('update_profile', 'private_profile', 'success', 'Updated patient medical profile');
      setSavedMsg('Patient profile saved securely to your private account.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save patient profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Patient Profile</h2>
          <p className="text-sm text-slate-600 mt-1">
            All fields other than your name are optional. Share only what helps you track your health safely. Your profile is isolated strictly to your own account.
          </p>
        </div>
        <UserCircle className="w-7 h-7 text-[#0891B2] shrink-0" />
      </div>

      {savedMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{savedMsg}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <form onSubmit={handleSave} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div>
          <h3 className="text-sm font-semibold text-[#0B1F3A] mb-4">Basic Demographics & Vitals</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-name">
                Full Name
              </label>
              <input
                id="p-name"
                type="text"
                required
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-dob">
                Date of Birth (Optional)
              </label>
              <input
                id="p-dob"
                type="date"
                value={form.dateOfBirth || ''}
                onChange={(e) => {
                  const dob = e.target.value;
                  let calcAge = form.age;
                  if (dob) {
                    const diff = Date.now() - new Date(dob).getTime();
                    calcAge = Math.max(0, Math.floor(diff / (365.25 * 24 * 3600 * 1000)));
                  }
                  setForm({ ...form, dateOfBirth: dob, age: calcAge });
                }}
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-age">
                Age (Years)
              </label>
              <input
                id="p-age"
                type="number"
                min={0}
                max={130}
                value={form.age ?? ''}
                onChange={(e) =>
                  setForm({ ...form, age: e.target.value ? Number(e.target.value) : undefined })
                }
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-gender">
                Gender (Optional)
              </label>
              <select
                id="p-gender"
                value={form.gender || ''}
                onChange={(e) => setForm({ ...form, gender: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Prefer not to say</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Non-binary">Non-binary</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-height">
                Height (cm)
              </label>
              <input
                id="p-height"
                type="number"
                step="0.1"
                value={form.heightCm ?? ''}
                onChange={(e) =>
                  setForm({ ...form, heightCm: e.target.value ? Number(e.target.value) : undefined })
                }
                placeholder="e.g., 172"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-weight">
                Weight (kg)
              </label>
              <input
                id="p-weight"
                type="number"
                step="0.1"
                value={form.weightKg ?? ''}
                onChange={(e) =>
                  setForm({ ...form, weightKg: e.target.value ? Number(e.target.value) : undefined })
                }
                placeholder="e.g., 68"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-blood">
                Blood Group
              </label>
              <select
                id="p-blood"
                value={form.bloodGroup || ''}
                onChange={(e) => setForm({ ...form, bloodGroup: e.target.value })}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="">Not specified</option>
                {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                  <option key={bg} value={bg}>
                    {bg}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-lang">
                Preferred Language
              </label>
              <select
                id="p-lang"
                value={form.preferredLanguage}
                onChange={(e) =>
                  setForm({ ...form, preferredLanguage: e.target.value as SupportedLanguage })
                }
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="en">English</option>
                <option value="hi">हिन्दी (Hindi)</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </div>
          </div>

          {bmiPreview && (
            <p className="mt-3 text-xs text-slate-500">
              Calculated BMI from your entered height & weight:{' '}
              <span className="font-mono font-semibold text-slate-900">{bmiPreview} kg/m²</span>
            </p>
          )}
        </div>

        <div className="pt-5 border-t border-slate-200">
          <h3 className="text-sm font-semibold text-[#0B1F3A] mb-4">Clinical History (Optional)</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-cond">
                Existing Medical Conditions
              </label>
              <textarea
                id="p-cond"
                rows={2}
                value={form.existingConditions || ''}
                onChange={(e) => setForm({ ...form, existingConditions: e.target.value })}
                placeholder="e.g., Hypertension, Type 2 Diabetes, Asthma"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-allergy">
                Known Allergies
              </label>
              <textarea
                id="p-allergy"
                rows={2}
                value={form.knownAllergies || ''}
                onChange={(e) => setForm({ ...form, knownAllergies: e.target.value })}
                placeholder="e.g., Penicillin, Sulfa drugs, Peanuts"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-meds">
                Current Medications
              </label>
              <textarea
                id="p-meds"
                rows={2}
                value={form.currentMedications || ''}
                onChange={(e) => setForm({ ...form, currentMedications: e.target.value })}
                placeholder="List regular medicines and dosages prescribed by your doctor"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-surg">
                Previous Surgeries
              </label>
              <textarea
                id="p-surg"
                rows={2}
                value={form.previousSurgeries || ''}
                onChange={(e) => setForm({ ...form, previousSurgeries: e.target.value })}
                placeholder="e.g., Appendectomy (2019)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-fam">
                Family Medical History
              </label>
              <textarea
                id="p-fam"
                rows={2}
                value={form.familyHistory || ''}
                onChange={(e) => setForm({ ...form, familyHistory: e.target.value })}
                placeholder="e.g., Maternal history of thyroid disorder, paternal cardiac disease"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="pt-5 border-t border-slate-200">
          <h3 className="text-sm font-semibold text-[#0B1F3A] mb-4">Emergency Contact</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-ec-name">
                Contact Name & Relationship
              </label>
              <input
                id="p-ec-name"
                type="text"
                value={form.emergencyContactName || ''}
                onChange={(e) => setForm({ ...form, emergencyContactName: e.target.value })}
                placeholder="e.g., Riya Sharma (Spouse)"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="p-ec-phone">
                Phone Number
              </label>
              <input
                id="p-ec-phone"
                type="tel"
                value={form.emergencyContactPhone || ''}
                onChange={(e) => setForm({ ...form, emergencyContactPhone: e.target.value })}
                placeholder="e.g., +91 98XXXXXXXX"
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end pt-2">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving Profile...' : 'Save Patient Profile'}
          </button>
        </div>
      </form>
    </div>
  );
};
