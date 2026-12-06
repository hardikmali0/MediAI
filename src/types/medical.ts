export type SupportedLanguage = 'en' | 'hi' | 'hinglish';

export type RiskLevel = 'low' | 'moderate' | 'urgent' | 'emergency';

export type PageRoute =
  | 'landing'
  | 'login'
  | 'register'
  | 'dashboard'
  | 'chatbot'
  | 'symptom-checker'
  | 'image-analyzer'
  | 'video-analyzer'
  | 'report-analyzer'
  | 'medical-history'
  | 'health-records'
  | 'medications'
  | 'voice-assistant'
  | 'find-doctor'
  | 'appointments'
  | 'video-consultation'
  | 'emergency'
  | 'profile'
  | 'settings'
  | 'privacy'
  | 'admin';

export interface PatientProfile {
  userId: string;
  fullName: string;
  email?: string;
  dateOfBirth?: string;
  age?: number;
  gender?: string;
  heightCm?: number;
  weightKg?: number;
  bloodGroup?: string;
  existingConditions?: string;
  knownAllergies?: string;
  currentMedications?: string;
  previousSurgeries?: string;
  familyHistory?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  preferredLanguage: SupportedLanguage;
  dataConsentAccepted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserDirectoryEntry {
  id: string;
  userId: string;
  displayName: string;
  role: 'patient' | 'admin';
  preferredLanguage: SupportedLanguage;
  accountStatus: 'active' | 'suspended';
  aiRequestCount: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatStructuredResponse {
  medicalAssessment: string;
  symptomsIdentified: string[];
  possibleCauses: string[];
  riskAssessment: string;
  riskLevel: RiskLevel;
  recommendedNextSteps: string[];
  medicalSpecialist: string;
  importantWarning: string;
  followUpQuestions: string[];
  disclaimer: string;
}

export interface ChatMessageItem {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  structured?: ChatStructuredResponse;
  isEmergency?: boolean;
  timestamp: string;
}

export interface ConsultationRecord {
  id: string;
  userId: string;
  title: string;
  mode: 'chat' | 'voice';
  language: SupportedLanguage;
  summary: string;
  riskLevel: RiskLevel;
  specialist: string;
  messages: Array<{ role: string; content: string; timestamp: string }>;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ReportTableRow {
  testName: string;
  patientValue: string;
  referenceRange: string;
  reportStatus: string;
  explanation: string;
}

export interface ClinicalAnalysisRecord {
  id: string;
  userId: string;
  analysisType: 'image' | 'video' | 'report' | 'symptom';
  category: string;
  title: string;
  language: SupportedLanguage;
  userNotes?: string;
  summary: string;
  observations: string;
  possibleExplanations: string;
  warningSigns: string;
  nextSteps: string;
  specialist: string;
  riskLevel: RiskLevel;
  limitations: string;
  structuredRows?: ReportTableRow[];
  fileName?: string;
  mimeType?: string;
  createdAt?: unknown;
}

export interface MedicalRecordItem {
  id: string;
  userId: string;
  title: string;
  recordType:
    | 'prescription'
    | 'lab_report'
    | 'ai_analysis'
    | 'doctor_note'
    | 'allergy_record'
    | 'surgery_record';
  category: string;
  providerName?: string;
  recordDate: string;
  notes: string;
  attachmentName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MedicationItem {
  id: string;
  userId: string;
  name: string;
  dosage: string;
  frequency: string;
  reminderTime?: string;
  startDate?: string;
  endDate?: string;
  prescribingDoctor?: string;
  status: 'active' | 'completed' | 'paused';
  aiEducationSummary?: string;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface HealthMetricItem {
  id: string;
  userId: string;
  metricType:
    | 'blood_pressure'
    | 'heart_rate'
    | 'blood_glucose'
    | 'weight'
    | 'bmi'
    | 'oxygen_saturation';
  valuePrimary: number;
  valueSecondary?: number;
  unit: string;
  recordedAt: string;
  notes?: string;
  createdAt?: unknown;
}

export interface AppointmentItem {
  id: string;
  userId: string;
  doctorName: string;
  specialty: string;
  clinicName: string;
  city: string;
  consultationType: 'in_person' | 'video' | 'phone';
  appointmentDate: string;
  appointmentTime: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  notes?: string;
  isSampleDirectory: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLogItem {
  id: string;
  userId: string;
  action: string;
  resourceType: string;
  status: 'success' | 'blocked' | 'error';
  details: string;
  createdAt?: unknown;
}

export interface AIUsageEventItem {
  id: string;
  userId: string;
  feature: 'chat' | 'image' | 'video' | 'report' | 'symptom' | 'medication' | 'voice';
  language: SupportedLanguage;
  status: 'success' | 'error' | 'emergency_triggered';
  latencyMs: number;
  createdAt?: unknown;
}

export interface SupportTicketItem {
  id: string;
  userId: string;
  userName: string;
  subject: string;
  category: 'technical' | 'privacy' | 'medical_safety' | 'account';
  message: string;
  status: 'open' | 'in_progress' | 'resolved';
  adminReply: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SystemContentItem {
  id: string;
  title: string;
  category: 'safety_notice' | 'health_guide' | 'policy_update';
  body: string;
  published: boolean;
  updatedBy: string;
  updatedAt?: unknown;
}

export interface EmergencyAlertPayload {
  isEmergency: boolean;
  matchedCategory: string | null;
  emergencyNumber: string;
  headline: string;
  immediateGuidance: string[];
  disclaimer: string;
}
