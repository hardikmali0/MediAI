import React, { useMemo, useState } from 'react';
import { Calendar, CheckCircle2, Info, MapPin, Search, Stethoscope, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { saveAppointment } from '../lib/firestore';
import type { PageRoute } from '../types/medical';

interface FindDoctorPageProps {
  onNavigate: (route: PageRoute) => void;
}

interface SampleDoctor {
  id: string;
  name: string;
  specialty: string;
  qualifications: string;
  clinic: string;
  city: string;
  area: string;
  methods: Array<'in_person' | 'video' | 'phone'>;
}

const SPECIALTIES = [
  'All Specialties',
  'General Physician',
  'Cardiologist',
  'Dermatologist',
  'Neurologist',
  'Psychiatrist',
  'Orthopedic Specialist',
  'Gastroenterologist',
  'Endocrinologist',
  'Pulmonologist',
  'Ophthalmologist',
];

// Clearly marked sample provider entries until an external verified healthcare directory API is connected
const SAMPLE_DIRECTORY_DOCTORS: SampleDoctor[] = [
  {
    id: 'sd1',
    name: 'Dr. Ananya Deshmukh (Sample)',
    specialty: 'General Physician',
    qualifications: 'MBBS, MD (Internal Medicine)',
    clinic: 'Sahyadri Primary Care Clinic (Sample)',
    city: 'Mumbai',
    area: 'Andheri West',
    methods: ['in_person', 'video', 'phone'],
  },
  {
    id: 'sd2',
    name: 'Dr. Rajeshwar Iyer (Sample)',
    specialty: 'Cardiologist',
    qualifications: 'MBBS, MD, DM (Cardiology)',
    clinic: 'Metro Heart Institute (Sample)',
    city: 'Bengaluru',
    area: 'Indiranagar',
    methods: ['in_person', 'video'],
  },
  {
    id: 'sd3',
    name: 'Dr. Kavita Nair (Sample)',
    specialty: 'Dermatologist',
    qualifications: 'MBBS, MD (Dermatology)',
    clinic: 'ClearSkin Clinical Center (Sample)',
    city: 'Delhi',
    area: 'South Extension',
    methods: ['in_person', 'video'],
  },
  {
    id: 'sd4',
    name: 'Dr. Siddharth Kulkarni (Sample)',
    specialty: 'Neurologist',
    qualifications: 'MBBS, MD, DM (Neurology)',
    clinic: 'Deccan Neuro Care (Sample)',
    city: 'Pune',
    area: 'Shivajinagar',
    methods: ['in_person', 'video'],
  },
  {
    id: 'sd5',
    name: 'Dr. Meera Banerjee (Sample)',
    specialty: 'Psychiatrist',
    qualifications: 'MBBS, MD (Psychiatry)',
    clinic: 'MindWell Behavioral Clinic (Sample)',
    city: 'Kolkata',
    area: 'Salt Lake',
    methods: ['in_person', 'video', 'phone'],
  },
  {
    id: 'sd6',
    name: 'Dr. Vikramjit Gill (Sample)',
    specialty: 'Orthopedic Specialist',
    qualifications: 'MBBS, MS (Orthopedics)',
    clinic: 'Apex Bone & Joint Center (Sample)',
    city: 'Chandigarh',
    area: 'Sector 17',
    methods: ['in_person'],
  },
  {
    id: 'sd7',
    name: 'Dr. Farhan Qureshi (Sample)',
    specialty: 'Gastroenterologist',
    qualifications: 'MBBS, MD, DM (Gastroenterology)',
    clinic: 'Digestive Health Associates (Sample)',
    city: 'Hyderabad',
    area: 'Banjara Hills',
    methods: ['in_person', 'video'],
  },
  {
    id: 'sd8',
    name: 'Dr. Priya Subramanian (Sample)',
    specialty: 'Endocrinologist',
    qualifications: 'MBBS, MD, DM (Endocrinology)',
    clinic: 'Metabolic & Thyroid Care (Sample)',
    city: 'Chennai',
    area: 'Adyar',
    methods: ['in_person', 'video', 'phone'],
  },
  {
    id: 'sd9',
    name: 'Dr. Arvind Malhotra (Sample)',
    specialty: 'Pulmonologist',
    qualifications: 'MBBS, MD (Pulmonary Medicine)',
    clinic: 'Respira Chest & Sleep Clinic (Sample)',
    city: 'Delhi',
    area: 'Vasant Kunj',
    methods: ['in_person', 'video'],
  },
  {
    id: 'sd10',
    name: 'Dr. Sneha Joshi (Sample)',
    specialty: 'Ophthalmologist',
    qualifications: 'MBBS, MS (Ophthalmology)',
    clinic: 'VisionCare Eye Hospital (Sample)',
    city: 'Mumbai',
    area: 'Bandra West',
    methods: ['in_person'],
  },
];

export const FindDoctorPage: React.FC<FindDoctorPageProps> = ({ onNavigate }) => {
  const { user } = useAuth();
  const [specialty, setSpecialty] = useState('All Specialties');
  const [cityQuery, setCityQuery] = useState('');
  const [locationQuery, setLocationQuery] = useState('');

  const [bookingDoctor, setBookingDoctor] = useState<SampleDoctor | null>(null);
  const [date, setDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [time, setTime] = useState('10:30');
  const [method, setMethod] = useState<'in_person' | 'video' | 'phone'>('in_person');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [bookedMsg, setBookedMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    return SAMPLE_DIRECTORY_DOCTORS.filter((doc) => {
      if (specialty !== 'All Specialties' && doc.specialty !== specialty) return false;
      if (cityQuery.trim() && !doc.city.toLowerCase().includes(cityQuery.toLowerCase())) return false;
      if (
        locationQuery.trim() &&
        !`${doc.area} ${doc.clinic} ${doc.name}`.toLowerCase().includes(locationQuery.toLowerCase())
      ) {
        return false;
      }
      return true;
    });
  }, [specialty, cityQuery, locationQuery]);

  const handleBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !bookingDoctor) return;
    if (!user.emailVerified) {
      setError('Please verify your email address before saving appointments.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await saveAppointment(user.uid, {
        doctorName: bookingDoctor.name,
        specialty: bookingDoctor.specialty,
        clinicName: bookingDoctor.clinic,
        city: bookingDoctor.city,
        consultationType: method,
        appointmentDate: date,
        appointmentTime: time,
        notes,
        isSampleDirectory: true,
      });
      setBookedMsg(
        `Sample appointment logged with ${bookingDoctor.name} for ${date} at ${time}. View it in Appointments.`
      );
      setBookingDoctor(null);
      setNotes('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to book appointment.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-950">Find a Doctor</h2>
          <p className="text-sm text-slate-600 mt-1">
            Search specialists by clinical domain, city, or locality and schedule appointments into your MediAI tracker.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('appointments')}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
        >
          <Calendar className="w-4 h-4" />
          My Appointments
        </button>
      </div>

      {/* Explicit Directory Transparency Notice */}
      <div className="bg-sky-50 border border-sky-200 rounded-xl p-4 flex items-start gap-3 text-xs text-sky-950">
        <Info className="w-4 h-4 text-[#0E7490] shrink-0 mt-0.5" />
        <div>
          <p className="font-semibold">Sample Provider Directory (External Healthcare Registry Not Connected)</p>
          <p className="text-sky-900 mt-0.5 leading-relaxed">
            No live external hospital or ABDM/HPR provider registry API is connected yet. The profiles below are clearly labeled sample entries demonstrating search and appointment workflow. You can also log appointments with your real doctor directly in the Appointments page.
          </p>
        </div>
      </div>

      {bookedMsg && (
        <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            {bookedMsg}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="text-xs font-semibold text-emerald-800 underline whitespace-nowrap"
          >
            Open Appointments
          </button>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Search Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="doc-spec">
            Specialization
          </label>
          <select
            id="doc-spec"
            value={specialty}
            onChange={(e) => setSpecialty(e.target.value)}
            className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
          >
            {SPECIALTIES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="doc-city">
            City
          </label>
          <div className="relative">
            <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              id="doc-city"
              type="text"
              value={cityQuery}
              onChange={(e) => setCityQuery(e.target.value)}
              placeholder="e.g., Mumbai, Delhi, Bengaluru"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-600 mb-1" htmlFor="doc-loc">
            Locality / Clinic / Doctor Name
          </label>
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              id="doc-loc"
              type="text"
              value={locationQuery}
              onChange={(e) => setLocationQuery(e.target.value)}
              placeholder="Search neighborhood or clinic..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-300 rounded-lg"
            />
          </div>
        </div>
      </div>

      {/* Doctor Results Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filtered.map((doc) => (
          <div
            key={doc.id}
            className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
                <span className="font-semibold text-[#0E7490]">{doc.specialty}</span>
                <span>Sample Directory Entry</span>
              </div>
              <h3 className="text-base font-bold text-slate-950">{doc.name}</h3>
              <p className="text-xs text-slate-600">{doc.qualifications}</p>
              <p className="text-xs text-slate-500 pt-1">
                {doc.clinic} · {doc.area}, {doc.city}
              </p>
              <p className="text-xs text-slate-500">
                Consultation options: {doc.methods.map((m) => m.replace('_', ' ')).join(' · ')}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                <Stethoscope className="w-3.5 h-3.5 text-[#0891B2]" />
                {doc.city}
              </span>
              <button
                type="button"
                onClick={() => {
                  setBookingDoctor(doc);
                  setMethod(doc.methods[0]);
                  setError(null);
                }}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg transition-colors whitespace-nowrap"
              >
                Book Sample Slot
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Booking Modal */}
      {bookingDoctor && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#0E7490] font-semibold">Sample Appointment Booking</p>
                <h3 className="text-lg font-bold text-slate-950">{bookingDoctor.name}</h3>
                <p className="text-xs text-slate-500">
                  {bookingDoctor.specialty} · {bookingDoctor.clinic}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBookingDoctor(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
                aria-label="Close booking dialog"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleBook} className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="bk-date">
                    Date
                  </label>
                  <input
                    id="bk-date"
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="bk-time">
                    Preferred Time
                  </label>
                  <input
                    id="bk-time"
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="bk-method">
                  Consultation Method
                </label>
                <select
                  id="bk-method"
                  value={method}
                  onChange={(e) => setMethod(e.target.value as 'in_person' | 'video' | 'phone')}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {bookingDoctor.methods.map((m) => (
                    <option key={m} value={m}>
                      {m === 'in_person' ? 'In-Person Clinic Visit' : m === 'video' ? 'Video Consultation' : 'Phone Consultation'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="bk-notes">
                  Reason for Visit / Questions to Bring
                </label>
                <textarea
                  id="bk-notes"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional symptom summary or lab report follow-up..."
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setBookingDoctor(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-600 border border-slate-300 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg"
                >
                  {saving ? 'Saving...' : 'Confirm Booking'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
