import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Plus, Trash2, Video, X, XCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  deleteAppointment,
  listAppointments,
  saveAppointment,
  updateAppointmentStatus,
} from '../lib/firestore';
import type { AppointmentItem } from '../types/medical';
import type { VideoConsultationLaunchContext } from './VideoConsultationPage';

interface AppointmentsPageProps {
  onLaunchVideoConsultation?: (ctx?: VideoConsultationLaunchContext) => void;
}

export const AppointmentsPage: React.FC<AppointmentsPageProps> = ({
  onLaunchVideoConsultation,
}) => {
  const { user } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);

  const [doctorName, setDoctorName] = useState('');
  const [specialty, setSpecialty] = useState('General Physician');
  const [clinicName, setClinicName] = useState('');
  const [city, setCity] = useState('');
  const [consultationType, setConsultationType] = useState<'in_person' | 'video' | 'phone'>('in_person');
  const [appointmentDate, setAppointmentDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [appointmentTime, setAppointmentTime] = useState('11:00');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      setAppointments(await listAppointments(user.uid));
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving appointments.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveAppointment(user.uid, {
        doctorName,
        specialty,
        clinicName,
        city,
        consultationType,
        appointmentDate,
        appointmentTime,
        notes,
        isSampleDirectory: false,
      });
      setDoctorName('');
      setClinicName('');
      setCity('');
      setNotes('');
      setShowAdd(false);
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save appointment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Appointment Management</h2>
          <p className="text-sm text-slate-600 mt-1">
            Track upcoming consultations with your real healthcare providers or review sample bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((s) => !s)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg whitespace-nowrap shrink-0"
        >
          {showAdd ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          {showAdd ? 'Cancel' : 'Log Doctor Appointment'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleAdd} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-slate-950">Add Personal Doctor Appointment</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-doc">
                Doctor Name
              </label>
              <input
                id="ap-doc"
                type="text"
                required
                value={doctorName}
                onChange={(e) => setDoctorName(e.target.value)}
                placeholder="e.g., Dr. S. Patel"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-spec">
                Specialty
              </label>
              <input
                id="ap-spec"
                type="text"
                required
                value={specialty}
                onChange={(e) => setSpecialty(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-clinic">
                Hospital / Clinic
              </label>
              <input
                id="ap-clinic"
                type="text"
                required
                value={clinicName}
                onChange={(e) => setClinicName(e.target.value)}
                placeholder="e.g., Apollo Clinic"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-city">
                City
              </label>
              <input
                id="ap-city"
                type="text"
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="e.g., Pune"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-date">
                Date & Time
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  id="ap-date"
                  type="date"
                  required
                  value={appointmentDate}
                  onChange={(e) => setAppointmentDate(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <input
                  aria-label="Appointment time"
                  type="time"
                  required
                  value={appointmentTime}
                  onChange={(e) => setAppointmentTime(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-type">
                Method
              </label>
              <select
                id="ap-type"
                value={consultationType}
                onChange={(e) => setConsultationType(e.target.value as 'in_person' | 'video' | 'phone')}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="in_person">In-Person Visit</option>
                <option value="video">Video Consultation</option>
                <option value="phone">Phone Call</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="ap-notes">
              Notes / Questions to Bring
            </label>
            <input
              id="ap-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Bring recent CBC and HbA1c reports"
              className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg"
            >
              {saving ? 'Saving...' : 'Save Appointment'}
            </button>
          </div>
        </form>
      )}

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="p-6 text-xs text-slate-500">Loading appointments...</div>
        ) : appointments.length === 0 ? (
          <div className="p-12 text-center">
            <Calendar className="w-9 h-9 text-slate-300 mx-auto mb-2" />
            <p className="text-sm font-semibold text-slate-800">No appointments scheduled</p>
            <p className="text-xs text-slate-500 mt-1">
              Log your clinic visits here or schedule from the Find a Doctor directory.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {appointments.map((apt) => (
              <div key={apt.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono tabular-nums font-semibold text-[#0B1F3A]">
                      {apt.appointmentDate} · {apt.appointmentTime}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{apt.consultationType.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-semibold uppercase ${
                        apt.status === 'scheduled'
                          ? 'text-[#0E7490]'
                          : apt.status === 'completed'
                          ? 'text-emerald-700'
                          : 'text-slate-500'
                      }`}
                    >
                      {apt.status}
                    </span>
                    {apt.isSampleDirectory && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Sample Directory</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-base font-bold text-slate-950">{apt.doctorName}</h3>
                  <p className="text-xs text-slate-600">
                    {apt.specialty} · {apt.clinicName}, {apt.city}
                  </p>
                  {apt.notes && <p className="text-xs text-slate-500 pt-1">Notes: {apt.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {apt.status === 'scheduled' && (
                    <>
                      {onLaunchVideoConsultation && (
                        <button
                          type="button"
                          onClick={() =>
                            onLaunchVideoConsultation({
                              doctorName: apt.doctorName,
                              specialty: apt.specialty,
                              role: 'patient',
                            })
                          }
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-lg whitespace-nowrap"
                        >
                          <Video className="w-3.5 h-3.5" />
                          Join Video
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          await updateAppointmentStatus(user.uid, apt.id, 'completed');
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Complete
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (!user) return;
                          await updateAppointmentStatus(user.uid, apt.id, 'cancelled');
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      if (!user) return;
                      await deleteAppointment(user.uid, apt.id);
                      await loadData();
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                    aria-label="Delete appointment"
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
