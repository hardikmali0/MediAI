import type { Express, NextFunction, Request, Response } from 'express';
import {
  adminDeleteSystemContentSql,
  adminListAiUsageSql,
  adminListAuditLogsSql,
  adminListSupportTicketsSql,
  adminListSystemContentSql,
  adminListUserDirectorySql,
  adminReplySupportTicketSql,
  adminSaveSystemContentSql,
  adminUpdateUserStatusSql,
  appendAuditLogSql,
  BOOTSTRAPPED_ADMIN_EMAIL,
  createAnalysisSql,
  createAppointmentSql,
  createConsultationSql,
  createHealthMetricSql,
  createMedicalRecordSql,
  createMedicationSql,
  createSupportTicketSql,
  deleteAnalysisSql,
  deleteAppointmentSql,
  deleteConsultationSql,
  deleteHealthMetricSql,
  deleteMedicalRecordSql,
  deleteMedicationSql,
  getOrCreateProfileSql,
  listAnalysesSql,
  listAppointmentsSql,
  listAuditLogsSql,
  listConsultationsSql,
  listHealthMetricsSql,
  listMedicalRecordsSql,
  listMedicationsSql,
  listPublishedSystemContentSql,
  recordAiUsageSql,
  saveProfileSql,
  updateAppointmentSql,
  updateMedicationSql,
  upsertFirebaseUserSql,
  type DbUserRow,
} from '../src/db/repository.ts';

const DEFAULT_WORKSPACE_UID = 'mediai_workspace_user';
const DEFAULT_WORKSPACE_NAME = 'MediAI Patient';

export interface WorkspaceUserPublic {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: 'patient' | 'admin';
}

interface WorkspaceRequest extends Request {
  workspaceUser?: WorkspaceUserPublic & { dbUser: DbUserRow };
}

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeRecordPayload(input: unknown): Record<string, unknown> | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const serialized = JSON.stringify(input);
  if (serialized.length > 32_768) return null;
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    if (BLOCKED_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

async function resolveWorkspaceUser(
  req: WorkspaceRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const dbUser = await upsertFirebaseUserSql({
      uid: DEFAULT_WORKSPACE_UID,
      email: BOOTSTRAPPED_ADMIN_EMAIL,
      displayName: DEFAULT_WORKSPACE_NAME,
      emailVerified: true,
    });

    req.workspaceUser = {
      uid: dbUser.uid,
      email: dbUser.email,
      displayName: dbUser.displayName,
      emailVerified: true,
      role: 'admin',
      dbUser,
    };
    next();
  } catch (err) {
    console.error('[WorkspaceMiddleware] Failed to load workspace user:', err);
    res.status(500).json({ error: 'Unable to initialize workspace right now. Please retry.' });
  }
}

export function attachEmailAuthRoutes(app: Express): void {
  // Direct workspace session endpoint (no login screen required)
  app.get('/api/auth/session', resolveWorkspaceUser, (req: WorkspaceRequest, res) => {
    const { dbUser: _dbUser, ...publicUser } = req.workspaceUser!;
    res.json({ user: publicUser });
  });

  // --- Patient SQL Data Endpoints ---
  app.get('/api/user-data/profile', resolveWorkspaceUser, async (req: WorkspaceRequest, res) => {
    try {
      const profile = await getOrCreateProfileSql(req.workspaceUser!.dbUser);
      res.json({
        profile,
        isAdmin: true,
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load patient profile.',
      });
    }
  });

  app.put('/api/user-data/profile', resolveWorkspaceUser, async (req: WorkspaceRequest, res) => {
    const cleanBody = sanitizeRecordPayload(req.body);
    if (!cleanBody) {
      res.status(400).json({ error: 'Invalid profile payload.' });
      return;
    }
    try {
      const profile = await saveProfileSql(
        req.workspaceUser!.uid,
        typeof cleanBody.email === 'string' && cleanBody.email.trim()
          ? cleanBody.email.trim()
          : req.workspaceUser!.email,
        cleanBody
      );
      res.json({ profile });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save patient profile.',
      });
    }
  });

  app.post('/api/user-data/ai-usage', resolveWorkspaceUser, async (req: WorkspaceRequest, res) => {
    const cleanBody = sanitizeRecordPayload(req.body);
    if (!cleanBody) {
      res.status(400).json({ error: 'Invalid usage payload.' });
      return;
    }
    try {
      await recordAiUsageSql(
        req.workspaceUser!.uid,
        String(cleanBody.feature || 'chatbot'),
        String(cleanBody.language || 'en'),
        String(cleanBody.status || 'success'),
        Number(cleanBody.latencyMs || 0)
      );
      res.status(201).json({ ok: true });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to log AI usage.',
      });
    }
  });

  app.get('/api/system-content/published', async (_req, res) => {
    try {
      const items = await listPublishedSystemContentSql();
      res.json({ items });
    } catch {
      res.json({ items: [] });
    }
  });

  app.get(
    '/api/user-data/:collection',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const col = String(req.params.collection || '');
      const uid = req.workspaceUser!.uid;
      try {
        switch (col) {
          case 'consultations':
            res.json({ items: await listConsultationsSql(uid) });
            return;
          case 'analyses':
            res.json({ items: await listAnalysesSql(uid) });
            return;
          case 'records':
            res.json({ items: await listMedicalRecordsSql(uid) });
            return;
          case 'medications':
            res.json({ items: await listMedicationsSql(uid) });
            return;
          case 'metrics':
            res.json({ items: await listHealthMetricsSql(uid) });
            return;
          case 'appointments':
            res.json({ items: await listAppointmentsSql(uid) });
            return;
          case 'auditLogs':
            res.json({ items: await listAuditLogsSql(uid) });
            return;
          default:
            res.status(400).json({ error: 'Unsupported collection.' });
        }
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to load records.',
        });
      }
    }
  );

  app.post(
    '/api/user-data/:collection',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const col = String(req.params.collection || '');
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody) {
        res.status(400).json({ error: 'Invalid or oversized record payload.' });
        return;
      }
      const uid = req.workspaceUser!.uid;
      try {
        let item: { id: string } | null = null;
        switch (col) {
          case 'consultations':
            item = await createConsultationSql(uid, cleanBody);
            break;
          case 'analyses':
            item = await createAnalysisSql(uid, cleanBody);
            break;
          case 'records':
            item = await createMedicalRecordSql(uid, cleanBody);
            break;
          case 'medications':
            item = await createMedicationSql(uid, cleanBody);
            break;
          case 'metrics':
            item = await createHealthMetricSql(uid, cleanBody);
            break;
          case 'appointments':
            item = await createAppointmentSql(uid, cleanBody);
            break;
          case 'supportTickets':
            item = await createSupportTicketSql(uid, cleanBody);
            break;
          case 'auditLogs': {
            const id = await appendAuditLogSql(
              uid,
              String(cleanBody.action || 'event'),
              String(cleanBody.resourceType || 'system'),
              String(cleanBody.status || 'success'),
              String(cleanBody.details || '')
            );
            res.status(201).json({ id });
            return;
          }
          default:
            res.status(400).json({ error: 'Unsupported collection.' });
            return;
        }
        res.status(201).json({ id: item.id, item });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to save record.',
        });
      }
    }
  );

  app.patch(
    '/api/user-data/:collection/:id',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const col = String(req.params.collection || '');
      const id = String(req.params.id || '');
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody) {
        res.status(400).json({ error: 'Invalid update payload.' });
        return;
      }
      const uid = req.workspaceUser!.uid;
      try {
        let updated: unknown = null;
        if (col === 'medications') {
          updated = await updateMedicationSql(uid, id, cleanBody);
        } else if (col === 'appointments') {
          updated = await updateAppointmentSql(uid, id, cleanBody);
        } else {
          res.status(400).json({ error: 'Unsupported collection update.' });
          return;
        }
        if (!updated) {
          res.status(404).json({ error: 'Record not found.' });
          return;
        }
        res.json({ item: updated });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to update record.',
        });
      }
    }
  );

  app.delete(
    '/api/user-data/:collection/:id',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const col = String(req.params.collection || '');
      const id = String(req.params.id || '');
      const uid = req.workspaceUser!.uid;
      try {
        let ok = false;
        switch (col) {
          case 'consultations':
            ok = await deleteConsultationSql(uid, id);
            break;
          case 'analyses':
            ok = await deleteAnalysisSql(uid, id);
            break;
          case 'records':
            ok = await deleteMedicalRecordSql(uid, id);
            break;
          case 'medications':
            ok = await deleteMedicationSql(uid, id);
            break;
          case 'metrics':
            ok = await deleteHealthMetricSql(uid, id);
            break;
          case 'appointments':
            ok = await deleteAppointmentSql(uid, id);
            break;
          default:
            res.status(400).json({ error: 'Unsupported collection.' });
            return;
        }
        if (!ok) {
          res.status(404).json({ error: 'Record not found.' });
          return;
        }
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({
          error: err instanceof Error ? err.message : 'Unable to delete record.',
        });
      }
    }
  );

  // --- Admin SQL Endpoints (direct access, no login gate) ---
  app.get('/api/admin/users', resolveWorkspaceUser, async (_req, res) => {
    try {
      res.json({ items: await adminListUserDirectorySql() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load users.' });
    }
  });

  app.patch(
    '/api/admin/users/:uid/status',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const targetUid = String(req.params.uid || '');
      const status = req.body?.accountStatus === 'suspended' ? 'suspended' : 'active';
      try {
        const ok = await adminUpdateUserStatusSql(targetUid, status);
        if (!ok) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        await appendAuditLogSql(
          req.workspaceUser!.uid,
          'admin_user_status',
          'users',
          'success',
          `Set ${targetUid} to ${status}`
        ).catch(() => {});
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update status.' });
      }
    }
  );

  app.get('/api/admin/ai-usage', resolveWorkspaceUser, async (_req, res) => {
    try {
      res.json({ items: await adminListAiUsageSql() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load usage.' });
    }
  });

  app.get('/api/admin/audit-logs', resolveWorkspaceUser, async (_req, res) => {
    try {
      res.json({ items: await adminListAuditLogsSql() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load logs.' });
    }
  });

  app.get('/api/admin/support-tickets', resolveWorkspaceUser, async (_req, res) => {
    try {
      res.json({ items: await adminListSupportTicketsSql() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load tickets.' });
    }
  });

  app.patch(
    '/api/admin/support-tickets/:id',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const id = String(req.params.id || '');
      const status = String(req.body?.status || 'in_review');
      const adminReply = String(req.body?.adminReply || '');
      try {
        const ok = await adminReplySupportTicketSql(id, status, adminReply);
        if (!ok) {
          res.status(404).json({ error: 'Support ticket not found.' });
          return;
        }
        await appendAuditLogSql(
          req.workspaceUser!.uid,
          'admin_ticket_reply',
          'support_tickets',
          'success',
          `Updated ticket ${id}`
        ).catch(() => {});
        res.json({ ok: true });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to update ticket.' });
      }
    }
  );

  app.get('/api/admin/system-content', resolveWorkspaceUser, async (_req, res) => {
    try {
      res.json({ items: await adminListSystemContentSql() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load content.' });
    }
  });

  app.post(
    '/api/admin/system-content',
    resolveWorkspaceUser,
    async (req: WorkspaceRequest, res) => {
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody || !cleanBody.title || !cleanBody.body) {
        res.status(400).json({ error: 'Title and body are required.' });
        return;
      }
      try {
        const item = await adminSaveSystemContentSql(req.workspaceUser!.uid, {
          title: String(cleanBody.title),
          category: String(cleanBody.category || 'announcement'),
          body: String(cleanBody.body),
          published: Boolean(cleanBody.published ?? true),
        });
        res.status(201).json({ id: item.id, item });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to save content.' });
      }
    }
  );

  app.delete('/api/admin/system-content/:id', resolveWorkspaceUser, async (req, res) => {
    const id = String(req.params.id || '');
    try {
      const ok = await adminDeleteSystemContentSql(id);
      if (!ok) {
        res.status(404).json({ error: 'Content item not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to delete content.' });
    }
  });
}
