import { relations } from 'drizzle-orm';
import {
  bigint,
  boolean,
  doublePrecision,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface StoredOtpJson {
  hash: string;
  salt: string;
  expiresAt: number;
  attempts: number;
  sentAt: number;
}

export interface ConsultationMessageJson {
  role: string;
  content: string;
  timestamp: string;
}

export interface StructuredReportRowJson {
  testName: string;
  patientValue: string;
  referenceRange: string;
  reportStatus: string;
  explanation: string;
}

// 1. Core Users Table (supports both Firebase/Google Auth and Resend Email Auth)
export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull().default('Patient'),
  authProvider: text('auth_provider').notNull().default('email'),
  passwordHash: text('password_hash'),
  emailVerified: boolean('email_verified').notNull().default(false),
  role: text('role').notNull().default('patient'),
  accountStatus: text('account_status').notNull().default('active'),
  preferredLanguage: text('preferred_language').notNull().default('en'),
  aiRequestCount: integer('ai_request_count').notNull().default(0),
  tokenVersion: integer('token_version').notNull().default(1),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: bigint('locked_until', { mode: 'number' }).notNull().default(0),
  verifyOtp: jsonb('verify_otp').$type<StoredOtpJson | null>(),
  loginOtp: jsonb('login_otp').$type<StoredOtpJson | null>(),
  resetOtp: jsonb('reset_otp').$type<StoredOtpJson | null>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 2. Patient Profiles (1:1 with users)
export const patientProfiles = pgTable('patient_profiles', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.uid, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  email: text('email'),
  age: integer('age'),
  dateOfBirth: text('date_of_birth'),
  gender: text('gender'),
  heightCm: doublePrecision('height_cm'),
  weightKg: doublePrecision('weight_kg'),
  bloodGroup: text('blood_group'),
  existingConditions: text('existing_conditions'),
  knownAllergies: text('known_allergies'),
  currentMedications: text('current_medications'),
  previousSurgeries: text('previous_surgeries'),
  familyHistory: text('family_history'),
  emergencyContactName: text('emergency_contact_name'),
  emergencyContactPhone: text('emergency_contact_phone'),
  preferredLanguage: text('preferred_language').notNull().default('en'),
  dataConsentAccepted: boolean('data_consent_accepted').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 3. Consultations (Medi AI Chatbot & Voice Assistant)
export const consultations = pgTable('consultations', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  mode: text('mode').notNull().default('text'),
  language: text('language').notNull().default('en'),
  summary: text('summary').notNull(),
  riskLevel: text('risk_level').notNull().default('low'),
  specialist: text('specialist').notNull().default('General Physician'),
  messages: jsonb('messages').$type<ConsultationMessageJson[]>().notNull().default([]),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 4. Clinical Analyses (Image, Video, Report, Symptom)
export const clinicalAnalyses = pgTable('clinical_analyses', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  analysisType: text('analysis_type').notNull(),
  category: text('category').notNull(),
  title: text('title').notNull(),
  language: text('language').notNull().default('en'),
  userNotes: text('user_notes'),
  fileName: text('file_name'),
  mimeType: text('mime_type'),
  summary: text('summary').notNull(),
  observations: text('observations').notNull(),
  possibleExplanations: text('possible_explanations').notNull(),
  warningSigns: text('warning_signs').notNull(),
  nextSteps: text('next_steps').notNull(),
  specialist: text('specialist').notNull().default('General Physician'),
  riskLevel: text('risk_level').notNull().default('low'),
  limitations: text('limitations').notNull(),
  structuredRows: jsonb('structured_rows').$type<StructuredReportRowJson[] | null>(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Medical Records Vault
export const medicalRecords = pgTable('medical_records', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  recordType: text('record_type').notNull(),
  category: text('category').notNull(),
  recordDate: text('record_date').notNull(),
  providerName: text('provider_name'),
  notes: text('notes').notNull(),
  attachmentName: text('attachment_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 6. Medications
export const medications = pgTable('medications', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  dosage: text('dosage').notNull(),
  frequency: text('frequency').notNull(),
  reminderTime: text('reminder_time'),
  startDate: text('start_date'),
  endDate: text('end_date'),
  prescribingDoctor: text('prescribing_doctor'),
  status: text('status').notNull().default('active'),
  aiEducationSummary: text('ai_education_summary'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 7. Health Metrics
export const healthMetrics = pgTable('health_metrics', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  metricType: text('metric_type').notNull(),
  valuePrimary: doublePrecision('value_primary').notNull(),
  valueSecondary: doublePrecision('value_secondary'),
  unit: text('unit').notNull(),
  recordedAt: text('recorded_at').notNull(),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 8. Appointments
export const appointments = pgTable('appointments', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  doctorName: text('doctor_name').notNull(),
  specialty: text('specialty').notNull(),
  clinicName: text('clinic_name').notNull(),
  city: text('city').notNull(),
  consultationType: text('consultation_type').notNull(),
  appointmentDate: text('appointment_date').notNull(),
  appointmentTime: text('appointment_time').notNull(),
  status: text('status').notNull().default('scheduled'),
  notes: text('notes'),
  isSampleDirectory: boolean('is_sample_directory').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 9. Audit Logs
export const auditLogs = pgTable('audit_logs', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  resourceType: text('resource_type').notNull(),
  status: text('status').notNull().default('success'),
  details: text('details').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Support Tickets
export const supportTickets = pgTable('support_tickets', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  userName: text('user_name').notNull(),
  subject: text('subject').notNull(),
  category: text('category').notNull(),
  message: text('message').notNull(),
  status: text('status').notNull().default('open'),
  adminReply: text('admin_reply').notNull().default(''),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// 11. AI Usage Events (aggregate operational telemetry)
export const aiUsageEvents = pgTable('ai_usage_events', {
  id: text('id').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.uid, { onDelete: 'cascade' }),
  feature: text('feature').notNull(),
  language: text('language').notNull().default('en'),
  status: text('status').notNull().default('success'),
  latencyMs: integer('latency_ms').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 12. System Content (Admin published guidance & announcements)
export const systemContent = pgTable('system_content', {
  id: text('id').primaryKey(),
  title: text('title').notNull(),
  category: text('category').notNull(),
  body: text('body').notNull(),
  published: boolean('published').notNull().default(true),
  updatedBy: text('updated_by').notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

// Relations
export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(patientProfiles, {
    fields: [users.uid],
    references: [patientProfiles.userId],
  }),
  consultations: many(consultations),
  analyses: many(clinicalAnalyses),
  records: many(medicalRecords),
  medications: many(medications),
  metrics: many(healthMetrics),
  appointments: many(appointments),
  auditLogs: many(auditLogs),
  supportTickets: many(supportTickets),
  aiUsageEvents: many(aiUsageEvents),
}));

export const patientProfilesRelations = relations(patientProfiles, ({ one }) => ({
  user: one(users, {
    fields: [patientProfiles.userId],
    references: [users.uid],
  }),
}));

export const consultationsRelations = relations(consultations, ({ one }) => ({
  user: one(users, { fields: [consultations.userId], references: [users.uid] }),
}));

export const clinicalAnalysesRelations = relations(clinicalAnalyses, ({ one }) => ({
  user: one(users, { fields: [clinicalAnalyses.userId], references: [users.uid] }),
}));

export const medicalRecordsRelations = relations(medicalRecords, ({ one }) => ({
  user: one(users, { fields: [medicalRecords.userId], references: [users.uid] }),
}));

export const medicationsRelations = relations(medications, ({ one }) => ({
  user: one(users, { fields: [medications.userId], references: [users.uid] }),
}));

export const healthMetricsRelations = relations(healthMetrics, ({ one }) => ({
  user: one(users, { fields: [healthMetrics.userId], references: [users.uid] }),
}));

export const appointmentsRelations = relations(appointments, ({ one }) => ({
  user: one(users, { fields: [appointments.userId], references: [users.uid] }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  user: one(users, { fields: [auditLogs.userId], references: [users.uid] }),
}));

export const supportTicketsRelations = relations(supportTickets, ({ one }) => ({
  user: one(users, { fields: [supportTickets.userId], references: [users.uid] }),
}));

export const aiUsageEventsRelations = relations(aiUsageEvents, ({ one }) => ({
  user: one(users, { fields: [aiUsageEvents.userId], references: [users.uid] }),
}));
