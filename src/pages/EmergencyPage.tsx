import React from 'react';
import { AlertOctagon, PhoneCall, ShieldAlert, UserCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const RED_FLAG_CONDITIONS = [
  {
    title: 'Severe Chest Pain or Pressure',
    details: 'Crushing, tight, or squeezing chest discomfort, especially spreading to the arm, jaw, neck, or back, or paired with sweating or dizziness.',
  },
  {
    title: 'Difficulty Breathing',
    details: 'Severe shortness of breath, gasping for air, inability to speak full sentences, bluish lips or fingernails, or choking.',
  },
  {
    title: 'Signs of Stroke (F.A.S.T.)',
    details: 'Sudden facial drooping, arm weakness or numbness on one side, slurred speech, or sudden loss of vision or balance.',
  },
  {
    title: 'Loss of Consciousness',
    details: 'Fainting, unresponsiveness, difficulty waking up, or collapse.',
  },
  {
    title: 'Severe Bleeding or Trauma',
    details: 'Uncontrolled bleeding, deep wounds, coughing or vomiting blood, or serious head/neck injury.',
  },
  {
    title: 'Severe Allergic Reaction (Anaphylaxis)',
    details: 'Rapid swelling of lips, tongue, or throat, widespread hives with wheezing, or sudden drop in blood pressure.',
  },
  {
    title: 'Seizures or Convulsions',
    details: 'First-time seizure, seizure lasting longer than 5 minutes, repeated seizures, or injury during a seizure.',
  },
  {
    title: 'Severe Confusion or Sudden Delirium',
    details: 'Sudden disorientation, inability to recognize surroundings, extreme agitation, or suspected poisoning/overdose.',
  },
];

export const EmergencyPage: React.FC = () => {
  const { profile } = useAuth();

  return (
    <div className="space-y-6">
      {/* Primary Emergency Callout */}
      <div className="bg-red-700 text-white rounded-2xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-3 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-red-100">
            <AlertOctagon className="w-4 h-4" />
            <span>Emergency Health Assistance · Do Not Delay for AI Analysis</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
            If You Suspect a Medical Emergency, Seek Help Immediately
          </h2>
          <p className="text-sm text-red-100 leading-relaxed">
            Never wait for an AI chatbot reply, medical image analysis, or video review when severe or sudden symptoms occur. Contact emergency services or go to the nearest hospital emergency department immediately.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col gap-3 shrink-0">
          <a
            href="tel:112"
            className="inline-flex items-center justify-center gap-2.5 px-6 py-3.5 bg-white text-red-700 hover:bg-red-50 font-bold text-base rounded-xl transition-colors whitespace-nowrap"
          >
            <PhoneCall className="w-5 h-5" />
            Call 112 (India Emergency)
          </a>
          <a
            href="tel:108"
            className="inline-flex items-center justify-center gap-2 px-6 py-2.5 bg-red-800 hover:bg-red-900 border border-red-500/40 text-white font-semibold text-xs rounded-xl transition-colors whitespace-nowrap"
          >
            Ambulance Helpline (108 · Regional India)
          </a>
        </div>
      </div>

      {/* Patient Personal Emergency Contact Card */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <UserCheck className="w-5 h-5 text-[#0B1F3A] mt-0.5 shrink-0" />
          <div>
            <p className="text-xs font-semibold text-slate-500">Your Saved Personal Emergency Contact</p>
            <p className="text-sm font-bold text-slate-950 mt-0.5">
              {profile?.emergencyContactName || 'Not added yet — set one in Patient Profile'}
            </p>
            {profile?.emergencyContactPhone && (
              <p className="text-xs font-mono text-slate-600 mt-0.5">{profile.emergencyContactPhone}</p>
            )}
          </div>
        </div>
        {profile?.emergencyContactPhone && (
          <a
            href={`tel:${profile.emergencyContactPhone.replace(/[^+\d]/g, '')}`}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg whitespace-nowrap"
          >
            <PhoneCall className="w-3.5 h-3.5" />
            Call Emergency Contact
          </a>
        )}
      </div>

      {/* Red-Flag Checklist */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <ShieldAlert className="w-5 h-5 text-red-600" />
          <h3 className="text-lg font-bold text-slate-950">
            Symptoms Requiring Immediate Emergency Care
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {RED_FLAG_CONDITIONS.map((item) => (
            <div key={item.title} className="p-4 bg-[#F8FAFC] border border-slate-200 rounded-xl">
              <h4 className="text-sm font-bold text-slate-950 mb-1">{item.title}</h4>
              <p className="text-xs text-slate-600 leading-relaxed">{item.details}</p>
            </div>
          ))}
        </div>

        <p className="text-xs text-slate-500 pt-3 border-t border-slate-200">
          Availability of 112, 108, or local emergency numbers may vary by region and telecom network. If you are outside India, dial your country’s local emergency number (e.g., 911, 999, or 112).
        </p>
      </div>
    </div>
  );
};
