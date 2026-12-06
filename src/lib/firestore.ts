import { Timestamp } from 'firebase/firestore';
import {
  apiAdminDelete,
  apiAdminGet,
  apiAdminPatch,
  apiAdminPost,
  apiCreateSqlCollectionItem,
  apiDeleteSqlCollectionItem,
  apiFetchSqlUserProfile,
  apiListPublishedSystemContent,
  apiListSqlCollection,
  apiPatchSqlCollectionItem,
  apiRecordSqlAiUsage,
  apiSaveSqlUserProfile,
} from './emailAuthClient';
import type {
  AIUsageEventItem,
  AppointmentItem,
  AuditLogItem,
  ClinicalAnalysisRecord,
  ConsultationRecord,
  HealthMetricItem,
  MedicalRecordItem,
  MedicationItem,
  PatientProfile,
  SupportedLanguage,
  SupportTicketItem,
  SystemContentItem,
  UserDirectoryEntry,
} from '../types/medical';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'hardikmali1110@gmail.com';

function clampString(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

export function formatFirestoreDate(ts: unknown): string {
  if (!ts) return '—';
  if (ts instanceof Timestamp) {
    return ts.toDate().toLocaleString();
  }
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    const secs = Number((ts as { seconds: number }).seconds);
    return new Date(secs * 1000).toLocaleString();
  }
  if (typeof ts === 'string' || ts instanceof Date) {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? String(ts) : parsed.toLocaleString();
  }
  return '—';
}

export async function ensureUserDirectoryAndProfile(
  _uid: string,
  _displayName: string,
  _email: string,
  _preferredLanguage: SupportedLanguage = 'en'
): Promise<{ profile: PatientProfile; isAdmin: boolean }> {
  return apiFetchSqlUserProfile<PatientProfile>();
}

export async function savePatientProfile(
  uid: string,
  profile: Omit<PatientProfile, 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const payload: Record<string, unknown> = {
    userId: uid,
    fullName: clampString(profile.fullName || 'Patient', 120),
    preferredLanguage: profile.preferredLanguage || 'en',
    dataConsentAccepted: Boolean(profile.dataConsentAccepted),
  };

  if (profile.email !== undefined) payload.email = clampString(profile.email, 160);
  if (profile.dateOfBirth !== undefined) payload.dateOfBirth = clampString(profile.dateOfBirth, 20);
  if (typeof profile.age === 'number' && !Number.isNaN(profile.age)) {
    payload.age = Math.max(0, Math.min(130, Math.round(profile.age)));
  }
  if (profile.gender !== undefined) payload.gender = clampString(profile.gender, 40);
  if (typeof profile.heightCm === 'number' && !Number.isNaN(profile.heightCm)) {
    payload.heightCm = profile.heightCm;
  }
  if (typeof profile.weightKg === 'number' && !Number.isNaN(profile.weightKg)) {
    payload.weightKg = profile.weightKg;
  }
  if (profile.bloodGroup !== undefined) payload.bloodGroup = clampString(profile.bloodGroup, 12);
  if (profile.existingConditions !== undefined)
    payload.existingConditions = clampString(profile.existingConditions, 1500);
  if (profile.knownAllergies !== undefined)
    payload.knownAllergies = clampString(profile.knownAllergies, 1500);
  if (profile.currentMedications !== undefined)
    payload.currentMedications = clampString(profile.currentMedications, 1500);
  if (profile.previousSurgeries !== undefined)
    payload.previousSurgeries = clampString(profile.previousSurgeries, 1500);
  if (profile.familyHistory !== undefined)
    payload.familyHistory = clampString(profile.familyHistory, 1500);
  if (profile.emergencyContactName !== undefined)
    payload.emergencyContactName = clampString(profile.emergencyContactName, 120);
  if (profile.emergencyContactPhone !== undefined)
    payload.emergencyContactPhone = clampString(profile.emergencyContactPhone, 30);

  await apiSaveSqlUserProfile(payload);
}

export async function logAuditEvent(
  action: string,
  resourceType: string,
  status: 'success' | 'blocked' | 'error',
  details: string
): Promise<void> {
  try {
    await apiCreateSqlCollectionItem('auditLogs', {
      action: clampString(action, 100),
      resourceType: clampString(resourceType, 80),
      status,
      details: clampString(details, 400),
    });
  } catch {
    // Non-blocking audit log
  }
}

export async function recordAiUsage(
  feature: AIUsageEventItem['feature'],
  language: SupportedLanguage,
  status: AIUsageEventItem['status'],
  latencyMs: number
): Promise<void> {
  try {
    await apiRecordSqlAiUsage({ feature, language, status, latencyMs });
  } catch {
    // Non-blocking telemetry
  }
}

// --- Consultations ---
export async function saveConsultation(
  uid: string,
  input: Omit<ConsultationRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = await apiCreateSqlCollectionItem('consultations', {
    userId: uid,
    title: clampString(input.title || 'Medi AI Consultation', 180),
    mode: input.mode,
    language: input.language,
    summary: clampString(input.summary, 3000),
    riskLevel: input.riskLevel,
    specialist: clampString(input.specialist || 'General Physician', 120),
    messages: input.messages.slice(-25).map((m) => ({
      role: clampString(m.role, 20),
      content: clampString(m.content, 1200),
      timestamp: clampString(m.timestamp, 40),
    })),
  });
  await logAuditEvent('save_consultation', 'consultations', 'success', `Saved ${input.mode} consultation`);
  return id;
}

export async function listConsultations(_uid: string): Promise<ConsultationRecord[]> {
  return apiListSqlCollection<ConsultationRecord>('consultations');
}

export async function deleteConsultation(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('consultations', id);
  await logAuditEvent('delete_consultation', 'consultations', 'success', `Deleted consultation ${id}`);
}

// --- Clinical Analyses ---
export async function saveClinicalAnalysis(
  uid: string,
  input: Omit<ClinicalAnalysisRecord, 'id' | 'userId' | 'createdAt'>
): Promise<string> {
  const payload: Record<string, unknown> = {
    userId: uid,
    analysisType: input.analysisType,
    category: clampString(input.category, 80),
    title: clampString(input.title, 180),
    language: input.language,
    summary: clampString(input.summary, 3000),
    observations: clampString(input.observations, 4000),
    possibleExplanations: clampString(input.possibleExplanations, 4000),
    warningSigns: clampString(input.warningSigns, 2500),
    nextSteps: clampString(input.nextSteps, 2500),
    specialist: clampString(input.specialist || 'General Physician', 120),
    riskLevel: input.riskLevel,
    limitations: clampString(input.limitations, 2000),
  };
  if (input.userNotes) payload.userNotes = clampString(input.userNotes, 2000);
  if (input.fileName) payload.fileName = clampString(input.fileName, 200);
  if (input.mimeType) payload.mimeType = clampString(input.mimeType, 100);
  if (input.structuredRows && input.structuredRows.length > 0) {
    payload.structuredRows = input.structuredRows.slice(0, 40).map((r) => ({
      testName: clampString(r.testName, 120),
      patientValue: clampString(r.patientValue, 80),
      referenceRange: clampString(r.referenceRange, 100),
      reportStatus: clampString(r.reportStatus, 40),
      explanation: clampString(r.explanation, 500),
    }));
  }

  const id = await apiCreateSqlCollectionItem('analyses', payload);
  await logAuditEvent('save_analysis', 'analyses', 'success', `Saved ${input.analysisType} analysis`);
  return id;
}

export async function listClinicalAnalyses(_uid: string): Promise<ClinicalAnalysisRecord[]> {
  return apiListSqlCollection<ClinicalAnalysisRecord>('analyses');
}

export async function deleteClinicalAnalysis(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('analyses', id);
  await logAuditEvent('delete_analysis', 'analyses', 'success', `Deleted analysis ${id}`);
}

// --- Medical Records ---
export async function saveMedicalRecord(
  uid: string,
  input: Omit<MedicalRecordItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const payload: Record<string, unknown> = {
    userId: uid,
    title: clampString(input.title, 180),
    recordType: input.recordType,
    category: clampString(input.category, 80),
    recordDate: clampString(input.recordDate, 20),
    notes: clampString(input.notes, 4000),
  };
  if (input.providerName) payload.providerName = clampString(input.providerName, 120);
  if (input.attachmentName) payload.attachmentName = clampString(input.attachmentName, 200);

  const id = await apiCreateSqlCollectionItem('records', payload);
  await logAuditEvent('create_record', 'records', 'success', `Added ${input.recordType} record`);
  return id;
}

export async function listMedicalRecords(_uid: string): Promise<MedicalRecordItem[]> {
  return apiListSqlCollection<MedicalRecordItem>('records');
}

export async function deleteMedicalRecord(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('records', id);
  await logAuditEvent('delete_record', 'records', 'success', `Deleted record ${id}`);
}

// --- Medications ---
export async function saveMedication(
  uid: string,
  input: Omit<MedicationItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const payload: Record<string, unknown> = {
    userId: uid,
    name: clampString(input.name, 140),
    dosage: clampString(input.dosage, 80),
    frequency: clampString(input.frequency, 80),
    status: input.status,
  };
  if (input.reminderTime) payload.reminderTime = clampString(input.reminderTime, 20);
  if (input.startDate) payload.startDate = clampString(input.startDate, 20);
  if (input.endDate) payload.endDate = clampString(input.endDate, 20);
  if (input.prescribingDoctor) payload.prescribingDoctor = clampString(input.prescribingDoctor, 120);
  if (input.aiEducationSummary) payload.aiEducationSummary = clampString(input.aiEducationSummary, 4000);
  if (input.notes) payload.notes = clampString(input.notes, 1000);

  const id = await apiCreateSqlCollectionItem('medications', payload);
  await logAuditEvent('add_medication', 'medications', 'success', `Added medication ${input.name}`);
  return id;
}

export async function updateMedicationStatus(
  _uid: string,
  id: string,
  status: MedicationItem['status'],
  aiEducationSummary?: string
): Promise<void> {
  const patch: Record<string, unknown> = { status };
  if (aiEducationSummary !== undefined) {
    patch.aiEducationSummary = clampString(aiEducationSummary, 4000);
  }
  await apiPatchSqlCollectionItem('medications', id, patch);
}

export async function listMedications(_uid: string): Promise<MedicationItem[]> {
  return apiListSqlCollection<MedicationItem>('medications');
}

export async function deleteMedication(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('medications', id);
  await logAuditEvent('delete_medication', 'medications', 'success', `Deleted medication ${id}`);
}

// --- Health Metrics ---
export async function saveHealthMetric(
  uid: string,
  input: Omit<HealthMetricItem, 'id' | 'userId' | 'createdAt'>
): Promise<string> {
  const payload: Record<string, unknown> = {
    userId: uid,
    metricType: input.metricType,
    valuePrimary: Number(input.valuePrimary),
    unit: clampString(input.unit, 24),
    recordedAt: clampString(input.recordedAt, 32),
  };
  if (typeof input.valueSecondary === 'number' && !Number.isNaN(input.valueSecondary)) {
    payload.valueSecondary = input.valueSecondary;
  }
  if (input.notes) payload.notes = clampString(input.notes, 400);

  return apiCreateSqlCollectionItem('metrics', payload);
}

export async function listHealthMetrics(_uid: string): Promise<HealthMetricItem[]> {
  return apiListSqlCollection<HealthMetricItem>('metrics');
}

export async function deleteHealthMetric(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('metrics', id);
}

// --- Appointments ---
export async function saveAppointment(
  uid: string,
  input: Omit<AppointmentItem, 'id' | 'userId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const payload: Record<string, unknown> = {
    userId: uid,
    doctorName: clampString(input.doctorName, 140),
    specialty: clampString(input.specialty, 100),
    clinicName: clampString(input.clinicName, 160),
    city: clampString(input.city, 80),
    consultationType: input.consultationType,
    appointmentDate: clampString(input.appointmentDate, 20),
    appointmentTime: clampString(input.appointmentTime, 20),
    isSampleDirectory: Boolean(input.isSampleDirectory),
  };
  if (input.notes) payload.notes = clampString(input.notes, 1000);

  const id = await apiCreateSqlCollectionItem('appointments', payload);
  await logAuditEvent('book_appointment', 'appointments', 'success', `Scheduled with ${input.doctorName}`);
  return id;
}

export async function updateAppointmentStatus(
  _uid: string,
  id: string,
  status: 'completed' | 'cancelled'
): Promise<void> {
  await apiPatchSqlCollectionItem('appointments', id, { status });
}

export async function listAppointments(_uid: string): Promise<AppointmentItem[]> {
  return apiListSqlCollection<AppointmentItem>('appointments');
}

export async function deleteAppointment(_uid: string, id: string): Promise<void> {
  await apiDeleteSqlCollectionItem('appointments', id);
}

// --- Support Tickets & Audit Logs ---
export async function createSupportTicket(
  _uid: string,
  userName: string,
  subject: string,
  category: SupportTicketItem['category'],
  message: string
): Promise<string> {
  return apiCreateSqlCollectionItem('supportTickets', {
    userName: clampString(userName || 'Patient', 120),
    subject: clampString(subject, 160),
    category,
    message: clampString(message, 2000),
    status: 'open',
    adminReply: '',
  });
}

export async function listUserAuditLogs(_uid: string): Promise<AuditLogItem[]> {
  return apiListSqlCollection<AuditLogItem>('auditLogs');
}

// --- Admin Queries ---
export async function adminListUserDirectory(): Promise<UserDirectoryEntry[]> {
  return apiAdminGet<UserDirectoryEntry>('users');
}

export async function adminUpdateUserStatus(
  targetUid: string,
  accountStatus: 'active' | 'suspended'
): Promise<void> {
  await apiAdminPatch(`users/${encodeURIComponent(targetUid)}/status`, { accountStatus });
}

export async function adminListAIUsageEvents(): Promise<AIUsageEventItem[]> {
  return apiAdminGet<AIUsageEventItem>('ai-usage');
}

export async function adminListAuditLogs(): Promise<AuditLogItem[]> {
  return apiAdminGet<AuditLogItem>('audit-logs');
}

export async function adminListSupportTickets(): Promise<SupportTicketItem[]> {
  return apiAdminGet<SupportTicketItem>('support-tickets');
}

export async function adminReplySupportTicket(
  ticketId: string,
  status: SupportTicketItem['status'],
  adminReply: string
): Promise<void> {
  await apiAdminPatch(`support-tickets/${encodeURIComponent(ticketId)}`, {
    status,
    adminReply: clampString(adminReply, 2000),
  });
}

export async function listPublishedSystemContent(): Promise<SystemContentItem[]> {
  try {
    return await apiListPublishedSystemContent<SystemContentItem>();
  } catch {
    return [];
  }
}

export async function adminListSystemContent(): Promise<SystemContentItem[]> {
  return apiAdminGet<SystemContentItem>('system-content');
}

export async function adminSaveSystemContent(
  _uid: string,
  input: { title: string; category: SystemContentItem['category']; body: string; published: boolean }
): Promise<string> {
  const res = await apiAdminPost('system-content', {
    title: clampString(input.title, 160),
    category: input.category,
    body: clampString(input.body, 4000),
    published: Boolean(input.published),
  });
  return res.id;
}

export async function adminDeleteSystemContent(id: string): Promise<void> {
  await apiAdminDelete(`system-content/${encodeURIComponent(id)}`);
}
