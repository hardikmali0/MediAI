import type {
  ChatStructuredResponse,
  EmergencyAlertPayload,
  ReportTableRow,
  RiskLevel,
  SupportedLanguage,
} from '../types/medical';

async function parseResponse<T>(res: Response): Promise<T> {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface ServerHealthStatus {
  status: string;
  geminiConfigured: boolean;
  primaryModel: string;
  ttsModel: string;
  transcribeModel: string;
  rateLimitPer15Min: number;
  startedAt: string;
  uptimeSeconds: number;
  stats: {
    totalAiRequests: number;
    totalAiErrors: number;
    emergencyInterceptions: number;
  };
}

export async function fetchServerHealth(): Promise<ServerHealthStatus> {
  const res = await fetch('/api/health');
  return parseResponse<ServerHealthStatus>(res);
}

export async function sendMedicalChat(payload: {
  message: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  language: SupportedLanguage;
  patientContext?: string;
}): Promise<{
  isEmergency: boolean;
  emergency: EmergencyAlertPayload | null;
  latencyMs: number;
  data: ChatStructuredResponse;
}> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export interface SymptomCheckApiResponse {
  isEmergency: boolean;
  emergency: EmergencyAlertPayload | null;
  latencyMs: number;
  data: {
    summary: string;
    symptomsReported: string[];
    possibleExplanations: string[];
    riskIndicators: string[];
    riskLevel: RiskLevel;
    attentionLevel: string;
    recommendedSpecialist: string;
    doctorQuestions: string[];
    nextSteps: string[];
    warningSigns: string;
    limitations: string;
    disclaimer: string;
  };
}

export async function runSymptomCheckApi(payload: {
  symptoms: string[];
  freeText: string;
  onset: string;
  severity: string;
  progression: string;
  frequency: string;
  associatedSymptoms: string;
  medicalHistory: string;
  language: SupportedLanguage;
}): Promise<SymptomCheckApiResponse> {
  const res = await fetch('/api/ai/symptom-check', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export interface MultimodalApiResult {
  summary: string;
  observations: string;
  possibleExplanations: string;
  limitations: string;
  warningSigns: string;
  nextSteps: string;
  specialist: string;
  riskLevel: RiskLevel;
  disclaimer: string;
}

export async function analyzeMedicalImageApi(formData: FormData): Promise<{
  isEmergency: boolean;
  emergency?: EmergencyAlertPayload;
  latencyMs: number;
  fileName?: string;
  mimeType?: string;
  data?: MultimodalApiResult;
}> {
  const res = await fetch('/api/ai/analyze-image', {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res);
}

export async function analyzeMedicalVideoApi(payload: {
  frames: Array<{ mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }>;
  category: string;
  symptoms: string;
  language: SupportedLanguage;
  consentConfirmed: true;
}): Promise<{
  isEmergency: boolean;
  emergency?: EmergencyAlertPayload;
  latencyMs: number;
  framesAnalyzed?: number;
  data?: MultimodalApiResult;
}> {
  const res = await fetch('/api/ai/analyze-video', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export interface MedicalReportApiResponse {
  latencyMs: number;
  fileName: string;
  mimeType: string;
  data: {
    summary: string;
    reportCategory: string;
    structuredRows: ReportTableRow[];
    abnormalHighlights: string;
    missingOrUnreadable: string;
    possibleExplanations: string;
    warningSigns: string;
    nextSteps: string;
    specialist: string;
    riskLevel: RiskLevel;
    disclaimer: string;
  };
}

export async function analyzeMedicalReportApi(
  formData: FormData
): Promise<MedicalReportApiResponse> {
  const res = await fetch('/api/ai/analyze-report', {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res);
}

export interface MedicationInfoApiResponse {
  latencyMs: number;
  data: {
    medicationName: string;
    purpose: string;
    commonSideEffects: string[];
    commonPrecautions: string[];
    interactionsToReview: string[];
    whenToSeekCare: string;
    disclaimer: string;
  };
}

export async function fetchMedicationEducationApi(payload: {
  medicationName: string;
  dosage?: string;
  language: SupportedLanguage;
}): Promise<MedicationInfoApiResponse> {
  const res = await fetch('/api/ai/medication-info', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function synthesizeSpeechApi(payload: {
  text: string;
  language: SupportedLanguage;
}): Promise<{ audioBase64: string; mimeType: string }> {
  const res = await fetch('/api/ai/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseResponse(res);
}

export async function transcribeAudioApi(formData: FormData): Promise<{ transcript: string }> {
  const res = await fetch('/api/ai/transcribe', {
    method: 'POST',
    body: formData,
  });
  return parseResponse(res);
}
