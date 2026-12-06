import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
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

function makeSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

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
  if (typeof ts === 'string') {
    const parsed = new Date(ts);
    return Number.isNaN(parsed.getTime()) ? ts : parsed.toLocaleString();
  }
  return '—';
}

export async function ensureUserDirectoryAndProfile(
  uid: string,
  displayName: string,
  email: string,
  preferredLanguage: SupportedLanguage = 'en'
): Promise<{ profile: PatientProfile; isAdmin: boolean }> {
  const isBootstrapped =
    email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL &&
    auth.currentUser?.emailVerified === true;

  const dirPath = `userDirectory/${uid}`;
  const dirRef = doc(db, 'userDirectory', uid);
  let role: 'patient' | 'admin' = isBootstrapped ? 'admin' : 'patient';

  try {
    const dirSnap = await getDoc(dirRef);
    if (!dirSnap.exists() && auth.currentUser?.emailVerified) {
      await setDoc(dirRef, {
        userId: uid,
        displayName: clampString(displayName || email.split('@')[0] || 'Patient', 120),
        role,
        preferredLanguage,
        accountStatus: 'active',
        aiRequestCount: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (dirSnap.exists()) {
      const existingRole = dirSnap.data().role;
      if (existingRole === 'admin' || isBootstrapped) {
        role = 'admin';
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, dirPath);
  }

  // Check explicit admins collection if not bootstrapped
  if (role !== 'admin') {
    try {
      const adminSnap = await getDoc(doc(db, 'admins', uid));
      if (adminSnap.exists()) role = 'admin';
    } catch {
      // Non-admin read denial is expected if doc absent
    }
  }

  const profilePath = `users/${uid}/private/profile`;
  const profileRef = doc(db, 'users', uid, 'private', 'profile');
  try {
    const profSnap = await getDoc(profileRef);
    if (profSnap.exists()) {
      return { profile: profSnap.data() as PatientProfile, isAdmin: role === 'admin' };
    }
    const defaultProfile: PatientProfile = {
      userId: uid,
      fullName: clampString(displayName || email.split('@')[0] || 'Patient', 120),
      email: clampString(email, 160),
      preferredLanguage,
      dataConsentAccepted: true,
    };
    if (auth.currentUser?.emailVerified) {
      await setDoc(profileRef, {
        ...defaultProfile,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return { profile: defaultProfile, isAdmin: role === 'admin' };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }
}

export async function savePatientProfile(
  uid: string,
  profile: Omit<PatientProfile, 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const path = `users/${uid}/private/profile`;
  const ref = doc(db, 'users', uid, 'private', 'profile');
  const payload: Record<string, unknown> = {
    userId: uid,
    fullName: clampString(profile.fullName || 'Patient', 120),
    preferredLanguage: profile.preferredLanguage || 'en',
    dataConsentAccepted: Boolean(profile.dataConsentAccepted),
    updatedAt: serverTimestamp(),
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

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, { ...payload, createdAt: serverTimestamp() });
    }
    // Sync non-PII displayName & preferredLanguage to userDirectory
    const dirRef = doc(db, 'userDirectory', uid);
    const dirSnap = await getDoc(dirRef);
    if (dirSnap.exists()) {
      await updateDoc(dirRef, {
        displayName: payload.fullName,
        preferredLanguage: payload.preferredLanguage,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function logAuditEvent(
  action: string,
  resourceType: string,
  status: 'success' | 'blocked' | 'error',
  details: string
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const id = makeSafeId('aud');
  try {
    await setDoc(doc(db, 'auditLogs', id), {
      userId: uid,
      action: clampString(action, 100),
      resourceType: clampString(resourceType, 80),
      status,
      details: clampString(details, 400),
      createdAt: serverTimestamp(),
    });
  } catch {
    // Do not break clinical UX if non-critical audit append fails
  }
}

export async function recordAiUsage(
  feature: AIUsageEventItem['feature'],
  language: SupportedLanguage,
  status: AIUsageEventItem['status'],
  latencyMs: number
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || !auth.currentUser?.emailVerified) return;
  const id = makeSafeId('aiu');
  try {
    await setDoc(doc(db, 'aiUsageEvents', id), {
      userId: uid,
      feature,
      language,
      status,
      latencyMs: Math.max(0, Math.min(300000, Math.round(latencyMs))),
      createdAt: serverTimestamp(),
    });
    const dirRef = doc(db, 'userDirectory', uid);
    const dirSnap = await getDoc(dirRef);
    if (dirSnap.exists()) {
      await updateDoc(dirRef, {
        aiRequestCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Non-blocking telemetry
  }
}

// --- Consultations ---
export async function saveConsultation(
  uid: string,
  input: Omit<ConsultationRecord, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('con');
  const path = `users/${uid}/consultations/${id}`;
  try {
    await setDoc(doc(db, 'users', uid, 'consultations', id), {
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
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent('save_consultation', 'consultations', 'success', `Saved ${input.mode} consultation`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listConsultations(uid: string): Promise<ConsultationRecord[]> {
  const path = `users/${uid}/consultations`;
  try {
    const q = query(
      collection(db, 'users', uid, 'consultations'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ConsultationRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteConsultation(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/consultations/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'consultations', id));
    await logAuditEvent('delete_consultation', 'consultations', 'success', `Deleted consultation ${id}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Clinical Analyses (Image, Video, Report, Symptom) ---
export async function saveClinicalAnalysis(
  uid: string,
  input: Omit<ClinicalAnalysisRecord, 'id' | 'userId' | 'createdAt'>
): Promise<string> {
  const id = makeSafeId('ana');
  const path = `users/${uid}/analyses/${id}`;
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
    createdAt: serverTimestamp(),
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

  try {
    await setDoc(doc(db, 'users', uid, 'analyses', id), payload);
    await logAuditEvent('save_analysis', 'analyses', 'success', `Saved ${input.analysisType} analysis`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listClinicalAnalyses(uid: string): Promise<ClinicalAnalysisRecord[]> {
  const path = `users/${uid}/analyses`;
  try {
    const q = query(
      collection(db, 'users', uid, 'analyses'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ClinicalAnalysisRecord, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteClinicalAnalysis(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/analyses/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'analyses', id));
    await logAuditEvent('delete_analysis', 'analyses', 'success', `Deleted analysis ${id}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Medical Records ---
export async function saveMedicalRecord(
  uid: string,
  input: Omit<MedicalRecordItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('rec');
  const path = `users/${uid}/records/${id}`;
  const payload: Record<string, unknown> = {
    userId: uid,
    title: clampString(input.title, 180),
    recordType: input.recordType,
    category: clampString(input.category, 80),
    recordDate: clampString(input.recordDate, 20),
    notes: clampString(input.notes, 4000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.providerName) payload.providerName = clampString(input.providerName, 120);
  if (input.attachmentName) payload.attachmentName = clampString(input.attachmentName, 200);

  try {
    await setDoc(doc(db, 'users', uid, 'records', id), payload);
    await logAuditEvent('create_record', 'records', 'success', `Added ${input.recordType} record`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listMedicalRecords(uid: string): Promise<MedicalRecordItem[]> {
  const path = `users/${uid}/records`;
  try {
    const q = query(
      collection(db, 'users', uid, 'records'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MedicalRecordItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteMedicalRecord(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/records/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'records', id));
    await logAuditEvent('delete_record', 'records', 'success', `Deleted record ${id}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Medications ---
export async function saveMedication(
  uid: string,
  input: Omit<MedicationItem, 'id' | 'userId' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('med');
  const path = `users/${uid}/medications/${id}`;
  const payload: Record<string, unknown> = {
    userId: uid,
    name: clampString(input.name, 140),
    dosage: clampString(input.dosage, 80),
    frequency: clampString(input.frequency, 80),
    status: input.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.reminderTime) payload.reminderTime = clampString(input.reminderTime, 20);
  if (input.startDate) payload.startDate = clampString(input.startDate, 20);
  if (input.endDate) payload.endDate = clampString(input.endDate, 20);
  if (input.prescribingDoctor) payload.prescribingDoctor = clampString(input.prescribingDoctor, 120);
  if (input.aiEducationSummary) payload.aiEducationSummary = clampString(input.aiEducationSummary, 4000);
  if (input.notes) payload.notes = clampString(input.notes, 1000);

  try {
    await setDoc(doc(db, 'users', uid, 'medications', id), payload);
    await logAuditEvent('add_medication', 'medications', 'success', `Added medication ${input.name}`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateMedicationStatus(
  uid: string,
  id: string,
  status: MedicationItem['status'],
  aiEducationSummary?: string
): Promise<void> {
  const path = `users/${uid}/medications/${id}`;
  const updatePayload: Record<string, unknown> = {
    status,
    updatedAt: serverTimestamp(),
  };
  if (aiEducationSummary !== undefined) {
    updatePayload.aiEducationSummary = clampString(aiEducationSummary, 4000);
  }
  try {
    await updateDoc(doc(db, 'users', uid, 'medications', id), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listMedications(uid: string): Promise<MedicationItem[]> {
  const path = `users/${uid}/medications`;
  try {
    const q = query(
      collection(db, 'users', uid, 'medications'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<MedicationItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteMedication(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/medications/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'medications', id));
    await logAuditEvent('delete_medication', 'medications', 'success', `Deleted medication ${id}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Health Metrics ---
export async function saveHealthMetric(
  uid: string,
  input: Omit<HealthMetricItem, 'id' | 'userId' | 'createdAt'>
): Promise<string> {
  const id = makeSafeId('met');
  const path = `users/${uid}/metrics/${id}`;
  const payload: Record<string, unknown> = {
    userId: uid,
    metricType: input.metricType,
    valuePrimary: Number(input.valuePrimary),
    unit: clampString(input.unit, 24),
    recordedAt: clampString(input.recordedAt, 32),
    createdAt: serverTimestamp(),
  };
  if (typeof input.valueSecondary === 'number' && !Number.isNaN(input.valueSecondary)) {
    payload.valueSecondary = input.valueSecondary;
  }
  if (input.notes) payload.notes = clampString(input.notes, 400);

  try {
    await setDoc(doc(db, 'users', uid, 'metrics', id), payload);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listHealthMetrics(uid: string): Promise<HealthMetricItem[]> {
  const path = `users/${uid}/metrics`;
  try {
    const q = query(
      collection(db, 'users', uid, 'metrics'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(80)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HealthMetricItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteHealthMetric(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/metrics/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'metrics', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Appointments ---
export async function saveAppointment(
  uid: string,
  input: Omit<AppointmentItem, 'id' | 'userId' | 'status' | 'createdAt' | 'updatedAt'>
): Promise<string> {
  const id = makeSafeId('apt');
  const path = `users/${uid}/appointments/${id}`;
  const payload: Record<string, unknown> = {
    userId: uid,
    doctorName: clampString(input.doctorName, 140),
    specialty: clampString(input.specialty, 100),
    clinicName: clampString(input.clinicName, 160),
    city: clampString(input.city, 80),
    consultationType: input.consultationType,
    appointmentDate: clampString(input.appointmentDate, 20),
    appointmentTime: clampString(input.appointmentTime, 20),
    status: 'scheduled',
    isSampleDirectory: Boolean(input.isSampleDirectory),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.notes) payload.notes = clampString(input.notes, 1000);

  try {
    await setDoc(doc(db, 'users', uid, 'appointments', id), payload);
    await logAuditEvent('book_appointment', 'appointments', 'success', `Scheduled with ${input.doctorName}`);
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateAppointmentStatus(
  uid: string,
  id: string,
  status: 'completed' | 'cancelled'
): Promise<void> {
  const path = `users/${uid}/appointments/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'appointments', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listAppointments(uid: string): Promise<AppointmentItem[]> {
  const path = `users/${uid}/appointments`;
  try {
    const q = query(
      collection(db, 'users', uid, 'appointments'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AppointmentItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function deleteAppointment(uid: string, id: string): Promise<void> {
  const path = `users/${uid}/appointments/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'appointments', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

// --- Support Tickets ---
export async function createSupportTicket(
  uid: string,
  userName: string,
  subject: string,
  category: SupportTicketItem['category'],
  message: string
): Promise<string> {
  const id = makeSafeId('sup');
  const path = `supportTickets/${id}`;
  try {
    await setDoc(doc(db, 'supportTickets', id), {
      userId: uid,
      userName: clampString(userName || 'Patient', 120),
      subject: clampString(subject, 160),
      category,
      message: clampString(message, 2000),
      status: 'open',
      adminReply: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function listUserAuditLogs(uid: string): Promise<AuditLogItem[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, 'auditLogs'),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

// --- Admin Queries (Non-PII Operational Data Only) ---
export async function adminListUserDirectory(): Promise<UserDirectoryEntry[]> {
  const path = 'userDirectory';
  try {
    const q = query(collection(db, 'userDirectory'), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<UserDirectoryEntry, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminUpdateUserStatus(
  targetUid: string,
  accountStatus: 'active' | 'suspended'
): Promise<void> {
  const path = `userDirectory/${targetUid}`;
  try {
    await updateDoc(doc(db, 'userDirectory', targetUid), {
      accountStatus,
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent('admin_user_status', 'userDirectory', 'success', `Set ${targetUid} to ${accountStatus}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function adminListAIUsageEvents(): Promise<AIUsageEventItem[]> {
  const path = 'aiUsageEvents';
  try {
    const q = query(collection(db, 'aiUsageEvents'), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AIUsageEventItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminListAuditLogs(): Promise<AuditLogItem[]> {
  const path = 'auditLogs';
  try {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(60));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLogItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminListSupportTickets(): Promise<SupportTicketItem[]> {
  const path = 'supportTickets';
  try {
    const q = query(collection(db, 'supportTickets'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SupportTicketItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminReplySupportTicket(
  ticketId: string,
  status: SupportTicketItem['status'],
  adminReply: string
): Promise<void> {
  const path = `supportTickets/${ticketId}`;
  try {
    await updateDoc(doc(db, 'supportTickets', ticketId), {
      status,
      adminReply: clampString(adminReply, 2000),
      updatedAt: serverTimestamp(),
    });
    await logAuditEvent('admin_ticket_reply', 'supportTickets', 'success', `Updated ticket ${ticketId}`);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function listPublishedSystemContent(): Promise<SystemContentItem[]> {
  const path = 'systemContent';
  try {
    const q = query(
      collection(db, 'systemContent'),
      where('published', '==', true),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SystemContentItem, 'id'>) }));
  } catch {
    return [];
  }
}

export async function adminListSystemContent(): Promise<SystemContentItem[]> {
  const path = 'systemContent';
  try {
    const q = query(collection(db, 'systemContent'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SystemContentItem, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function adminSaveSystemContent(
  uid: string,
  input: { title: string; category: SystemContentItem['category']; body: string; published: boolean }
): Promise<string> {
  const id = makeSafeId('cnt');
  const path = `systemContent/${id}`;
  try {
    await setDoc(doc(db, 'systemContent', id), {
      title: clampString(input.title, 160),
      category: input.category,
      body: clampString(input.body, 4000),
      published: Boolean(input.published),
      updatedBy: uid,
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function adminDeleteSystemContent(id: string): Promise<void> {
  const path = `systemContent/${id}`;
  try {
    await deleteDoc(doc(db, 'systemContent', id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}
