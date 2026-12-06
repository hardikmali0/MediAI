import React from 'react';
import { AlertOctagon, PhoneCall } from 'lucide-react';
import type { EmergencyAlertPayload } from '../types/medical';

interface EmergencyBannerProps {
  emergency: EmergencyAlertPayload;
  onOpenEmergencyGuide?: () => void;
}

export const EmergencyBanner: React.FC<EmergencyBannerProps> = ({
  emergency,
  onOpenEmergencyGuide,
}) => {
  return (
    <div
      role="alert"
      className="bg-red-50 border border-red-300 rounded-xl p-6 text-red-950"
    >
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 bg-red-600 text-white rounded-lg shrink-0">
            <AlertOctagon className="w-6 h-6" />
          </div>
          <div>
            <p className="text-xs font-semibold tracking-wide text-red-700 mb-1">
              URGENT MEDICAL WARNING · {emergency.matchedCategory || 'Red-Flag Symptom Detected'}
            </p>
            <h3 className="text-lg font-bold text-red-950">{emergency.headline}</h3>
          </div>
        </div>

        <a
          href="tel:112"
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          <PhoneCall className="w-4 h-4" />
          Call 112 (India Emergency)
        </a>
      </div>

      <ul className="mt-4 space-y-2 text-sm text-red-900 list-disc pl-5">
        {emergency.immediateGuidance.map((step, idx) => (
          <li key={idx}>{step}</li>
        ))}
      </ul>

      <div className="mt-4 pt-4 border-t border-red-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <p className="text-xs text-red-800">{emergency.disclaimer}</p>
        {onOpenEmergencyGuide && (
          <button
            type="button"
            onClick={onOpenEmergencyGuide}
            className="text-xs font-semibold text-red-700 hover:text-red-900 underline whitespace-nowrap shrink-0 self-start sm:self-auto"
          >
            Open Emergency Assistance Guide
          </button>
        )}
      </div>
    </div>
  );
};
