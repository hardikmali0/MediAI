import crypto from 'crypto';
import { and, desc, eq, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  aiUsageEvents,
  appointments,
  auditLogs,
  clinicalAnalyses,
  consultations,
  healthMetrics,
  medicalRecords,
  medications,
  patientProfiles,
  supportTickets,
  systemContent,
  users,
  type ConsultationMessageJson,
  type StoredOtpJson,
  type StructuredReportRowJson,
} from './schema.ts';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'hardikmali1110@gmail.com';

export type DbUserRow = typeof users.$inferSelect;
export type DbProfileRow = typeof patientProfiles.$inferSelect;

function wrapDbError(context: string, error: unknown): never {
  console.error(`[CloudSQL] ${context}:`, error);
  throw new Error('Database operation failed. Please try again later.', { cause: error });
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
}

function clamp(val: unknown, max: number): string {
  return String(val ?? '').trim().slice(0, max);
}

// --- Users ---
export async function getUserByEmailSql(email: string): Promise<DbUserRow | null> {
  try {
    const normalized = email.trim().toLowerCase();
    const rows = await db.select().from(users).where(eq(users.email, normalized)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getUserByEmailSql', error);
  }
}

export async function getUserByUidSql(uid: string): Promise<DbUserRow | null> {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('getUserByUidSql', error);
  }
}

export async function upsertFirebaseUserSql(params: {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
}): Promise<DbUserRow> {
  const email = params.email.trim().toLowerCase();
  const displayName = clamp(params.displayName || email.split('@')[0] || 'Patient', 120);
  const isBootstrappedAdmin = email === BOOTSTRAPPED_ADMIN_EMAIL && params.emailVerified;

  try {
    // Check if an account already exists with this email under another uid or same uid
    const existingByUid = await db.select().from(users).where(eq(users.uid, params.uid)).limit(1);
    if (existingByUid[0]) {
      const nextRole =
        existingByUid[0].role === 'admin' || isBootstrappedAdmin ? 'admin' : 'patient';
      const updated = await db
        .update(users)
        .set({
          email,
          displayName: existingByUid[0].displayName || displayName,
          emailVerified: params.emailVerified || existingByUid[0].emailVerified,
          role: nextRole,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, params.uid))
        .returning();
      return updated[0];
    }

    const existingByEmail = await db.select().from(users).where(eq(users.email, email)).limit(1);
    if (existingByEmail[0]) {
      // Link/return existing email record cleanly without violating unique email constraint
      const nextRole =
        existingByEmail[0].role === 'admin' || isBootstrappedAdmin ? 'admin' : 'patient';
      const updated = await db
        .update(users)
        .set({
          displayName: existingByEmail[0].displayName || displayName,
          emailVerified: params.emailVerified || existingByEmail[0].emailVerified,
          role: nextRole,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, existingByEmail[0].uid))
        .returning();
      return updated[0];
    }

    const inserted = await db
      .insert(users)
      .values({
        uid: params.uid,
        email,
        displayName,
        authProvider: 'firebase',
        emailVerified: params.emailVerified,
        role: isBootstrappedAdmin ? 'admin' : 'patient',
        accountStatus: 'active',
        preferredLanguage: 'en',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          displayName,
          emailVerified: params.emailVerified,
          updatedAt: new Date(),
        },
      })
      .returning();

    const userRow = inserted[0];

    await db
      .insert(patientProfiles)
      .values({
        userId: userRow.uid,
        fullName: userRow.displayName,
        email: userRow.email,
        preferredLanguage: userRow.preferredLanguage,
        dataConsentAccepted: true,
      })
      .onConflictDoNothing({ target: patientProfiles.userId });

    return userRow;
  } catch (error) {
    wrapDbError('upsertFirebaseUserSql', error);
  }
}

export async function upsertEmailAccountSql(params: {
  uid: string;
  email: string;
  displayName: string;
  passwordHash: string;
  emailVerified: boolean;
  role: 'patient' | 'admin';
  tokenVersion: number;
  verifyOtp?: StoredOtpJson | null;
  loginOtp?: StoredOtpJson | null;
}): Promise<DbUserRow> {
  const email = params.email.trim().toLowerCase();
  const displayName = clamp(params.displayName || email.split('@')[0] || 'Patient', 120);

  try {
    const inserted = await db
      .insert(users)
      .values({
        uid: params.uid,
        email,
        displayName,
        authProvider: 'email',
        passwordHash: params.passwordHash,
        emailVerified: params.emailVerified,
        role: params.role,
        accountStatus: 'active',
        preferredLanguage: 'en',
        tokenVersion: params.tokenVersion,
        failedLogins: 0,
        lockedUntil: 0,
        verifyOtp: params.verifyOtp ?? null,
        loginOtp: params.loginOtp ?? null,
        resetOtp: null,
      })
      .onConflictDoUpdate({
        target: users.email,
        set: {
          displayName,
          passwordHash: params.passwordHash,
          emailVerified: params.emailVerified,
          verifyOtp: params.verifyOtp ?? null,
          loginOtp: params.loginOtp ?? null,
          updatedAt: new Date(),
        },
      })
      .returning();

    const userRow = inserted[0];

    await db
      .insert(patientProfiles)
      .values({
        userId: userRow.uid,
        fullName: userRow.displayName,
        email: userRow.email,
        preferredLanguage: userRow.preferredLanguage,
        dataConsentAccepted: true,
      })
      .onConflictDoNothing({ target: patientProfiles.userId });

    return userRow;
  } catch (error) {
    wrapDbError('upsertEmailAccountSql', error);
  }
}

export async function updateUserRowSql(
  uid: string,
  patch: Partial<{
    displayName: string;
    passwordHash: string | null;
    emailVerified: boolean;
    role: string;
    accountStatus: string;
    preferredLanguage: string;
    tokenVersion: number;
    failedLogins: number;
    lockedUntil: number;
    verifyOtp: StoredOtpJson | null;
    loginOtp: StoredOtpJson | null;
    resetOtp: StoredOtpJson | null;
  }>
): Promise<DbUserRow | null> {
  try {
    const rows = await db
      .update(users)
      .set({
        ...patch,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('updateUserRowSql', error);
  }
}

// --- Patient Profiles ---
export async function getOrCreateProfileSql(userRow: DbUserRow): Promise<DbProfileRow> {
  try {
    const existing = await db
      .select()
      .from(patientProfiles)
      .where(eq(patientProfiles.userId, userRow.uid))
      .limit(1);
    if (existing[0]) {
      return existing[0];
    }
    const inserted = await db
      .insert(patientProfiles)
      .values({
        userId: userRow.uid,
        fullName: userRow.displayName,
        email: userRow.email,
        preferredLanguage: userRow.preferredLanguage || 'en',
        dataConsentAccepted: true,
      })
      .onConflictDoUpdate({
        target: patientProfiles.userId,
        set: { updatedAt: new Date() },
      })
      .returning();
    return inserted[0];
  } catch (error) {
    wrapDbError('getOrCreateProfileSql', error);
  }
}

export async function saveProfileSql(
  uid: string,
  email: string,
  body: Record<string, unknown>
): Promise<DbProfileRow> {
  const fullName = clamp(body.fullName || 'Patient', 120);
  const preferredLanguage = ['en', 'hi', 'hinglish'].includes(String(body.preferredLanguage))
    ? String(body.preferredLanguage)
    : 'en';

  const profileValues = {
    userId: uid,
    fullName,
    email: clamp(email, 160),
    age:
      typeof body.age === 'number' && !Number.isNaN(body.age)
        ? Math.max(0, Math.min(130, Math.round(body.age)))
        : null,
    dateOfBirth: body.dateOfBirth !== undefined ? clamp(body.dateOfBirth, 20) || null : null,
    gender: body.gender !== undefined ? clamp(body.gender, 40) || null : null,
    heightCm:
      typeof body.heightCm === 'number' && !Number.isNaN(body.heightCm) ? body.heightCm : null,
    weightKg:
      typeof body.weightKg === 'number' && !Number.isNaN(body.weightKg) ? body.weightKg : null,
    bloodGroup: body.bloodGroup !== undefined ? clamp(body.bloodGroup, 12) || null : null,
    existingConditions:
      body.existingConditions !== undefined ? clamp(body.existingConditions, 1500) || null : null,
    knownAllergies:
      body.knownAllergies !== undefined ? clamp(body.knownAllergies, 1500) || null : null,
    currentMedications:
      body.currentMedications !== undefined ? clamp(body.currentMedications, 1500) || null : null,
    previousSurgeries:
      body.previousSurgeries !== undefined ? clamp(body.previousSurgeries, 1500) || null : null,
    familyHistory:
      body.familyHistory !== undefined ? clamp(body.familyHistory, 1500) || null : null,
    emergencyContactName:
      body.emergencyContactName !== undefined
        ? clamp(body.emergencyContactName, 120) || null
        : null,
    emergencyContactPhone:
      body.emergencyContactPhone !== undefined
        ? clamp(body.emergencyContactPhone, 30) || null
        : null,
    preferredLanguage,
    dataConsentAccepted: Boolean(body.dataConsentAccepted ?? true),
    updatedAt: new Date(),
  };

  try {
    const rows = await db
      .insert(patientProfiles)
      .values(profileValues)
      .onConflictDoUpdate({
        target: patientProfiles.userId,
        set: {
          fullName: profileValues.fullName,
          email: profileValues.email,
          age: profileValues.age,
          dateOfBirth: profileValues.dateOfBirth,
          gender: profileValues.gender,
          heightCm: profileValues.heightCm,
          weightKg: profileValues.weightKg,
          bloodGroup: profileValues.bloodGroup,
          existingConditions: profileValues.existingConditions,
          knownAllergies: profileValues.knownAllergies,
          currentMedications: profileValues.currentMedications,
          previousSurgeries: profileValues.previousSurgeries,
          familyHistory: profileValues.familyHistory,
          emergencyContactName: profileValues.emergencyContactName,
          emergencyContactPhone: profileValues.emergencyContactPhone,
          preferredLanguage: profileValues.preferredLanguage,
          dataConsentAccepted: profileValues.dataConsentAccepted,
          updatedAt: new Date(),
        },
      })
      .returning();

    await db
      .update(users)
      .set({
        displayName: fullName,
        preferredLanguage,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid));

    return rows[0];
  } catch (error) {
    wrapDbError('saveProfileSql', error);
  }
}

// --- Audit Logs ---
export async function appendAuditLogSql(
  uid: string,
  action: string,
  resourceType: string,
  status: string,
  details: string
): Promise<string> {
  try {
    const id = makeId('aud');
    await db.insert(auditLogs).values({
      id,
      userId: uid,
      action: clamp(action, 100),
      resourceType: clamp(resourceType, 80),
      status: clamp(status, 24) || 'success',
      details: clamp(details, 400),
    });
    return id;
  } catch (error) {
    wrapDbError('appendAuditLogSql', error);
  }
}

export async function listAuditLogsSql(uid: string) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.userId, uid))
      .orderBy(desc(auditLogs.createdAt))
      .limit(40);
  } catch (error) {
    wrapDbError('listAuditLogsSql', error);
  }
}

// --- Consultations ---
export async function listConsultationsSql(uid: string) {
  try {
    return await db
      .select()
      .from(consultations)
      .where(eq(consultations.userId, uid))
      .orderBy(desc(consultations.createdAt))
      .limit(30);
  } catch (error) {
    wrapDbError('listConsultationsSql', error);
  }
}

export async function createConsultationSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('con');
    const rawMessages = Array.isArray(body.messages) ? body.messages : [];
    const messages: ConsultationMessageJson[] = rawMessages.slice(-25).map((m) => {
      const obj = (m && typeof m === 'object' ? m : {}) as Record<string, unknown>;
      return {
        role: clamp(obj.role, 20),
        content: clamp(obj.content, 1200),
        timestamp: clamp(obj.timestamp, 40),
      };
    });

    const rows = await db
      .insert(consultations)
      .values({
        id,
        userId: uid,
        title: clamp(body.title || 'Medi AI Consultation', 180),
        mode: clamp(body.mode || 'text', 24),
        language: clamp(body.language || 'en', 16),
        summary: clamp(body.summary, 3000),
        riskLevel: clamp(body.riskLevel || 'low', 24),
        specialist: clamp(body.specialist || 'General Physician', 120),
        messages,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createConsultationSql', error);
  }
}

export async function deleteConsultationSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(consultations)
      .where(and(eq(consultations.id, id), eq(consultations.userId, uid)))
      .returning({ id: consultations.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteConsultationSql', error);
  }
}

// --- Clinical Analyses ---
export async function listAnalysesSql(uid: string) {
  try {
    return await db
      .select()
      .from(clinicalAnalyses)
      .where(eq(clinicalAnalyses.userId, uid))
      .orderBy(desc(clinicalAnalyses.createdAt))
      .limit(40);
  } catch (error) {
    wrapDbError('listAnalysesSql', error);
  }
}

export async function createAnalysisSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('ana');
    const rawRows = Array.isArray(body.structuredRows) ? body.structuredRows : null;
    const structuredRows: StructuredReportRowJson[] | null = rawRows
      ? rawRows.slice(0, 40).map((r) => {
          const obj = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
          return {
            testName: clamp(obj.testName, 120),
            patientValue: clamp(obj.patientValue, 80),
            referenceRange: clamp(obj.referenceRange, 100),
            reportStatus: clamp(obj.reportStatus, 40),
            explanation: clamp(obj.explanation, 500),
          };
        })
      : null;

    const rows = await db
      .insert(clinicalAnalyses)
      .values({
        id,
        userId: uid,
        analysisType: clamp(body.analysisType || 'symptom', 32),
        category: clamp(body.category || 'general', 80),
        title: clamp(body.title || 'Clinical Analysis', 180),
        language: clamp(body.language || 'en', 16),
        userNotes: body.userNotes ? clamp(body.userNotes, 2000) : null,
        fileName: body.fileName ? clamp(body.fileName, 200) : null,
        mimeType: body.mimeType ? clamp(body.mimeType, 100) : null,
        summary: clamp(body.summary, 3000),
        observations: clamp(body.observations, 4000),
        possibleExplanations: clamp(body.possibleExplanations, 4000),
        warningSigns: clamp(body.warningSigns, 2500),
        nextSteps: clamp(body.nextSteps, 2500),
        specialist: clamp(body.specialist || 'General Physician', 120),
        riskLevel: clamp(body.riskLevel || 'low', 24),
        limitations: clamp(body.limitations, 2000),
        structuredRows,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createAnalysisSql', error);
  }
}

export async function deleteAnalysisSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(clinicalAnalyses)
      .where(and(eq(clinicalAnalyses.id, id), eq(clinicalAnalyses.userId, uid)))
      .returning({ id: clinicalAnalyses.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteAnalysisSql', error);
  }
}

// --- Medical Records ---
export async function listMedicalRecordsSql(uid: string) {
  try {
    return await db
      .select()
      .from(medicalRecords)
      .where(eq(medicalRecords.userId, uid))
      .orderBy(desc(medicalRecords.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('listMedicalRecordsSql', error);
  }
}

export async function createMedicalRecordSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('rec');
    const rows = await db
      .insert(medicalRecords)
      .values({
        id,
        userId: uid,
        title: clamp(body.title, 180),
        recordType: clamp(body.recordType || 'other', 40),
        category: clamp(body.category || 'General', 80),
        recordDate: clamp(body.recordDate, 20),
        providerName: body.providerName ? clamp(body.providerName, 120) : null,
        notes: clamp(body.notes, 4000),
        attachmentName: body.attachmentName ? clamp(body.attachmentName, 200) : null,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createMedicalRecordSql', error);
  }
}

export async function deleteMedicalRecordSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(medicalRecords)
      .where(and(eq(medicalRecords.id, id), eq(medicalRecords.userId, uid)))
      .returning({ id: medicalRecords.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteMedicalRecordSql', error);
  }
}

// --- Medications ---
export async function listMedicationsSql(uid: string) {
  try {
    return await db
      .select()
      .from(medications)
      .where(eq(medications.userId, uid))
      .orderBy(desc(medications.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('listMedicationsSql', error);
  }
}

export async function createMedicationSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('med');
    const rows = await db
      .insert(medications)
      .values({
        id,
        userId: uid,
        name: clamp(body.name, 140),
        dosage: clamp(body.dosage, 80),
        frequency: clamp(body.frequency, 80),
        reminderTime: body.reminderTime ? clamp(body.reminderTime, 20) : null,
        startDate: body.startDate ? clamp(body.startDate, 20) : null,
        endDate: body.endDate ? clamp(body.endDate, 20) : null,
        prescribingDoctor: body.prescribingDoctor ? clamp(body.prescribingDoctor, 120) : null,
        status: clamp(body.status || 'active', 24),
        aiEducationSummary: body.aiEducationSummary ? clamp(body.aiEducationSummary, 4000) : null,
        notes: body.notes ? clamp(body.notes, 1000) : null,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createMedicationSql', error);
  }
}

export async function updateMedicationSql(
  uid: string,
  id: string,
  body: Record<string, unknown>
) {
  try {
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (body.status !== undefined) patch.status = clamp(body.status, 24);
    if (body.aiEducationSummary !== undefined) {
      patch.aiEducationSummary = clamp(body.aiEducationSummary, 4000);
    }
    const rows = await db
      .update(medications)
      .set(patch)
      .where(and(eq(medications.id, id), eq(medications.userId, uid)))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('updateMedicationSql', error);
  }
}

export async function deleteMedicationSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(medications)
      .where(and(eq(medications.id, id), eq(medications.userId, uid)))
      .returning({ id: medications.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteMedicationSql', error);
  }
}

// --- Health Metrics ---
export async function listHealthMetricsSql(uid: string) {
  try {
    return await db
      .select()
      .from(healthMetrics)
      .where(eq(healthMetrics.userId, uid))
      .orderBy(desc(healthMetrics.createdAt))
      .limit(80);
  } catch (error) {
    wrapDbError('listHealthMetricsSql', error);
  }
}

export async function createHealthMetricSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('met');
    const rows = await db
      .insert(healthMetrics)
      .values({
        id,
        userId: uid,
        metricType: clamp(body.metricType, 40),
        valuePrimary: Number(body.valuePrimary) || 0,
        valueSecondary:
          typeof body.valueSecondary === 'number' && !Number.isNaN(body.valueSecondary)
            ? body.valueSecondary
            : null,
        unit: clamp(body.unit, 24),
        recordedAt: clamp(body.recordedAt, 32),
        notes: body.notes ? clamp(body.notes, 400) : null,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createHealthMetricSql', error);
  }
}

export async function deleteHealthMetricSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(healthMetrics)
      .where(and(eq(healthMetrics.id, id), eq(healthMetrics.userId, uid)))
      .returning({ id: healthMetrics.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteHealthMetricSql', error);
  }
}

// --- Appointments ---
export async function listAppointmentsSql(uid: string) {
  try {
    return await db
      .select()
      .from(appointments)
      .where(eq(appointments.userId, uid))
      .orderBy(desc(appointments.createdAt))
      .limit(40);
  } catch (error) {
    wrapDbError('listAppointmentsSql', error);
  }
}

export async function createAppointmentSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('apt');
    const rows = await db
      .insert(appointments)
      .values({
        id,
        userId: uid,
        doctorName: clamp(body.doctorName, 140),
        specialty: clamp(body.specialty, 100),
        clinicName: clamp(body.clinicName, 160),
        city: clamp(body.city, 80),
        consultationType: clamp(body.consultationType || 'in_person', 24),
        appointmentDate: clamp(body.appointmentDate, 20),
        appointmentTime: clamp(body.appointmentTime, 20),
        status: 'scheduled',
        notes: body.notes ? clamp(body.notes, 1000) : null,
        isSampleDirectory: Boolean(body.isSampleDirectory ?? true),
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createAppointmentSql', error);
  }
}

export async function updateAppointmentSql(
  uid: string,
  id: string,
  body: Record<string, unknown>
) {
  try {
    const rows = await db
      .update(appointments)
      .set({
        status: clamp(body.status || 'completed', 24),
        updatedAt: new Date(),
      })
      .where(and(eq(appointments.id, id), eq(appointments.userId, uid)))
      .returning();
    return rows[0] ?? null;
  } catch (error) {
    wrapDbError('updateAppointmentSql', error);
  }
}

export async function deleteAppointmentSql(uid: string, id: string): Promise<boolean> {
  try {
    const deleted = await db
      .delete(appointments)
      .where(and(eq(appointments.id, id), eq(appointments.userId, uid)))
      .returning({ id: appointments.id });
    return deleted.length > 0;
  } catch (error) {
    wrapDbError('deleteAppointmentSql', error);
  }
}

// --- Support Tickets & AI Usage ---
export async function createSupportTicketSql(uid: string, body: Record<string, unknown>) {
  try {
    const id = makeId('sup');
    const rows = await db
      .insert(supportTickets)
      .values({
        id,
        userId: uid,
        userName: clamp(body.userName || 'Patient', 120),
        subject: clamp(body.subject, 160),
        category: clamp(body.category || 'technical', 32),
        message: clamp(body.message, 2000),
        status: 'open',
        adminReply: '',
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('createSupportTicketSql', error);
  }
}

export async function recordAiUsageSql(
  uid: string,
  feature: string,
  language: string,
  status: string,
  latencyMs: number
): Promise<void> {
  try {
    const id = makeId('aiu');
    await db.insert(aiUsageEvents).values({
      id,
      userId: uid,
      feature: clamp(feature, 40),
      language: clamp(language || 'en', 16),
      status: clamp(status || 'success', 24),
      latencyMs: Math.max(0, Math.min(300000, Math.round(latencyMs))),
    });
    await db
      .update(users)
      .set({
        aiRequestCount: sql`${users.aiRequestCount} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(users.uid, uid));
  } catch (error) {
    wrapDbError('recordAiUsageSql', error);
  }
}

// --- Public & Admin Queries ---
export async function listPublishedSystemContentSql() {
  try {
    return await db
      .select()
      .from(systemContent)
      .where(eq(systemContent.published, true))
      .orderBy(desc(systemContent.updatedAt))
      .limit(20);
  } catch (error) {
    wrapDbError('listPublishedSystemContentSql', error);
  }
}

export async function adminListUserDirectorySql() {
  try {
    const rows = await db
      .select({
        id: users.uid,
        userId: users.uid,
        displayName: users.displayName,
        role: users.role,
        preferredLanguage: users.preferredLanguage,
        accountStatus: users.accountStatus,
        aiRequestCount: users.aiRequestCount,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .orderBy(desc(users.createdAt))
      .limit(60);
    return rows;
  } catch (error) {
    wrapDbError('adminListUserDirectorySql', error);
  }
}

export async function adminUpdateUserStatusSql(
  targetUid: string,
  accountStatus: 'active' | 'suspended'
): Promise<boolean> {
  try {
    const rows = await db
      .update(users)
      .set({ accountStatus, updatedAt: new Date() })
      .where(eq(users.uid, targetUid))
      .returning({ uid: users.uid });
    return rows.length > 0;
  } catch (error) {
    wrapDbError('adminUpdateUserStatusSql', error);
  }
}

export async function adminListAiUsageSql() {
  try {
    return await db
      .select()
      .from(aiUsageEvents)
      .orderBy(desc(aiUsageEvents.createdAt))
      .limit(100);
  } catch (error) {
    wrapDbError('adminListAiUsageSql', error);
  }
}

export async function adminListAuditLogsSql() {
  try {
    return await db
      .select()
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt))
      .limit(60);
  } catch (error) {
    wrapDbError('adminListAuditLogsSql', error);
  }
}

export async function adminListSupportTicketsSql() {
  try {
    return await db
      .select()
      .from(supportTickets)
      .orderBy(desc(supportTickets.createdAt))
      .limit(50);
  } catch (error) {
    wrapDbError('adminListSupportTicketsSql', error);
  }
}

export async function adminReplySupportTicketSql(
  ticketId: string,
  status: string,
  adminReply: string
): Promise<boolean> {
  try {
    const rows = await db
      .update(supportTickets)
      .set({
        status: clamp(status, 24),
        adminReply: clamp(adminReply, 2000),
        updatedAt: new Date(),
      })
      .where(eq(supportTickets.id, ticketId))
      .returning({ id: supportTickets.id });
    return rows.length > 0;
  } catch (error) {
    wrapDbError('adminReplySupportTicketSql', error);
  }
}

export async function adminListSystemContentSql() {
  try {
    return await db
      .select()
      .from(systemContent)
      .orderBy(desc(systemContent.updatedAt))
      .limit(30);
  } catch (error) {
    wrapDbError('adminListSystemContentSql', error);
  }
}

export async function adminSaveSystemContentSql(
  uid: string,
  input: { title: string; category: string; body: string; published: boolean }
) {
  try {
    const id = makeId('cnt');
    const rows = await db
      .insert(systemContent)
      .values({
        id,
        title: clamp(input.title, 160),
        category: clamp(input.category, 40),
        body: clamp(input.body, 4000),
        published: Boolean(input.published),
        updatedBy: uid,
      })
      .returning();
    return rows[0];
  } catch (error) {
    wrapDbError('adminSaveSystemContentSql', error);
  }
}

export async function adminDeleteSystemContentSql(id: string): Promise<boolean> {
  try {
    const rows = await db
      .delete(systemContent)
      .where(eq(systemContent.id, id))
      .returning({ id: systemContent.id });
    return rows.length > 0;
  } catch (error) {
    wrapDbError('adminDeleteSystemContentSql', error);
  }
}
