import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { adminAuth } from '../src/lib/firebase-admin.ts';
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
  getUserByEmailSql,
  getUserByUidSql,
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
  updateUserRowSql,
  upsertEmailAccountSql,
  upsertFirebaseUserSql,
  type DbUserRow,
} from '../src/db/repository.ts';
import type { StoredOtpJson } from '../src/db/schema.ts';

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const VERIFY_OTP_TTL_MS = 15 * 60 * 1000; // 15 minutes
const LOGIN_OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const RESET_OTP_TTL_MS = 15 * 60 * 1000; // 15 minutes
const OTP_RESEND_COOLDOWN_MS = 45 * 1000; // 45 seconds
const MAX_OTP_ATTEMPTS = 5;
const MAX_LOGIN_FAILURES = 6;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;

const SESSION_SIGNING_SECRET =
  process.env.AUTH_SESSION_SECRET?.trim() || crypto.randomBytes(32).toString('hex');

export interface AuthUserPublic {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: 'patient' | 'admin';
  authProvider: 'email' | 'firebase';
}

interface AuthedRequest extends Request {
  authUser?: AuthUserPublic & { jti?: string; dbUser: DbUserRow };
}

const revokedJtis = new Map<string, number>();

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashPassword(password: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const salt = crypto.randomBytes(16).toString('hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) reject(err);
      else resolve(`${salt}:${derivedKey.toString('hex')}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string | null): Promise<boolean> {
  return new Promise((resolve) => {
    if (!storedHash) {
      resolve(false);
      return;
    }
    const parts = storedHash.split(':');
    if (parts.length !== 2) {
      resolve(false);
      return;
    }
    const [salt, keyHex] = parts;
    const expected = Buffer.from(keyHex, 'hex');
    crypto.scrypt(password, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err || derivedKey.length !== expected.length) {
        resolve(false);
        return;
      }
      resolve(crypto.timingSafeEqual(derivedKey, expected));
    });
  });
}

function createOtpRecord(ttlMs: number): { code: string; record: StoredOtpJson } {
  const code = String(crypto.randomInt(100000, 1000000));
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.createHash('sha256').update(`${salt}:${code}`).digest('hex');
  const now = Date.now();
  return {
    code,
    record: {
      hash,
      salt,
      expiresAt: now + ttlMs,
      attempts: 0,
      sentAt: now,
    },
  };
}

function verifyOtpRecord(
  record: StoredOtpJson | null | undefined,
  candidate: string
): {
  ok: boolean;
  reason?: string;
  updatedRecord?: StoredOtpJson;
} {
  if (!record) {
    return { ok: false, reason: 'No active code found. Please request a new code.' };
  }
  if (Date.now() > record.expiresAt) {
    return { ok: false, reason: 'This verification code has expired. Please request a new code.' };
  }
  if (record.attempts >= MAX_OTP_ATTEMPTS) {
    return {
      ok: false,
      reason: 'Too many invalid attempts for this code. Please request a fresh code.',
    };
  }
  const updatedRecord: StoredOtpJson = { ...record, attempts: record.attempts + 1 };
  const candidateHash = crypto
    .createHash('sha256')
    .update(`${record.salt}:${candidate.trim()}`)
    .digest();
  const expectedHash = Buffer.from(record.hash, 'hex');
  if (candidateHash.length !== expectedHash.length) {
    return { ok: false, reason: 'Invalid verification code.', updatedRecord };
  }
  if (!crypto.timingSafeEqual(candidateHash, expectedHash)) {
    return {
      ok: false,
      reason: 'Invalid verification code. Please check your inbox and retry.',
      updatedRecord,
    };
  }
  return { ok: true };
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

function toPublicUser(acc: DbUserRow): AuthUserPublic {
  return {
    uid: acc.uid,
    email: acc.email,
    displayName: acc.displayName,
    emailVerified: acc.emailVerified,
    role: acc.role === 'admin' ? 'admin' : 'patient',
    authProvider: acc.authProvider === 'firebase' ? 'firebase' : 'email',
  };
}

function signSessionToken(acc: DbUserRow): string {
  const now = Date.now();
  const payload = {
    uid: acc.uid,
    email: acc.email,
    tv: acc.tokenVersion,
    jti: crypto.randomBytes(12).toString('hex'),
    iat: now,
    exp: now + SESSION_TTL_MS,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(encodedPayload)
    .digest();
  return `${encodedPayload}.${base64UrlEncode(sig)}`;
}

async function verifyEmailSessionToken(
  token: string
): Promise<(AuthUserPublic & { jti: string; dbUser: DbUserRow }) | null> {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  const expectedSig = base64UrlEncode(
    crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(encodedPayload).digest()
  );
  const sigBuf = Buffer.from(encodedSig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  let payload: { uid?: string; email?: string; tv?: number; jti?: string; exp?: number };
  try {
    payload = JSON.parse(base64UrlDecode(encodedPayload));
  } catch {
    return null;
  }

  if (!payload.uid || !payload.email || !payload.jti || !payload.exp) return null;
  if (Date.now() > payload.exp) return null;

  const revokedExp = revokedJtis.get(payload.jti);
  if (revokedExp && revokedExp > Date.now()) return null;

  const account = await getUserByUidSql(payload.uid);
  if (!account || account.email !== normalizeEmail(payload.email)) return null;
  if (account.tokenVersion !== payload.tv) return null;

  return {
    ...toPublicUser(account),
    jti: payload.jti,
    dbUser: account,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isResendConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

async function sendResendEmail(params: {
  to: string;
  subject: string;
  title: string;
  greetingName: string;
  bodyCopy: string;
  code: string;
  expiryMinutes: number;
}): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'RESEND_API_KEY is not configured on the server. Add RESEND_API_KEY to your environment secrets and restart the server.'
    );
  }

  const fromAddress = process.env.RESEND_FROM_EMAIL?.trim() || 'MediAI <onboarding@resend.dev>';
  const safeName = escapeHtml(params.greetingName || 'Patient');
  const safeTitle = escapeHtml(params.title);
  const safeBody = escapeHtml(params.bodyCopy);
  const safeCode = escapeHtml(params.code);

  const html = `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#F8FAFC;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0F172A;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:16px;overflow:hidden;">
            <tr>
              <td style="background:#0B1F3A;padding:24px 28px;">
                <span style="font-size:20px;font-weight:700;color:#FFFFFF;letter-spacing:-0.02em;">Medi<span style="color:#38BDF8;">AI</span></span>
                <p style="margin:4px 0 0;font-size:12px;color:#94A3B8;">Intelligent Healthcare Assistance Platform</p>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <h1 style="margin:0 0 12px;font-size:20px;font-weight:700;color:#0F172A;">${safeTitle}</h1>
                <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">Hello ${safeName},</p>
                <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#334155;">${safeBody}</p>
                <div style="background:#F0F9FF;border:1px solid #BAE6FD;border-radius:12px;padding:18px;text-align:center;margin:0 0 22px;">
                  <div style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.12em;color:#0369A1;margin-bottom:6px;">Your 6-Digit Security Code</div>
                  <div style="font-size:32px;font-weight:700;letter-spacing:0.22em;color:#0B1F3A;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">${safeCode}</div>
                </div>
                <p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#64748B;">
                  This code expires in ${params.expiryMinutes} minutes. If you did not request this email, you can safely ignore it.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background:#F8FAFC;border-top:1px solid #E2E8F0;padding:16px 28px;font-size:11px;color:#64748B;">
                MediAI provides AI-powered educational healthcare assistance and is not a replacement for licensed clinicians or emergency services.
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;

  const text = `MediAI - ${params.title}\n\nHello ${params.greetingName || 'Patient'},\n\n${params.bodyCopy}\n\nYour 6-digit code: ${params.code}\n\nThis code expires in ${params.expiryMinutes} minutes. If you did not request this, you can safely ignore this email.`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [params.to],
        subject: params.subject,
        html,
        text,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      let detail = `Resend rejected the email request (HTTP ${response.status}).`;
      try {
        const errJson = (await response.json()) as { message?: string };
        if (errJson?.message) {
          detail = errJson.message;
        }
      } catch {
        // Ignore parse failure
      }
      if (detail.toLowerCase().includes('testing emails')) {
        detail +=
          ' Verify a sender domain in Resend and set RESEND_FROM_EMAIL, or sign up with your Resend account email.';
      }
      throw new Error(detail);
    }
  } finally {
    clearTimeout(timeout);
  }
}

// Unified auth middleware: accepts either Resend Email Auth session token OR Firebase ID token
async function requireAuthenticatedUser(
  req: AuthedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const token = header.slice(7).trim();
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  try {
    // 1. Check Resend Email Auth HMAC token (2 dot-separated segments)
    if (token.split('.').length === 2) {
      const verified = await verifyEmailSessionToken(token);
      if (!verified) {
        res.status(401).json({ error: 'Your session has expired. Please sign in again.' });
        return;
      }
      req.authUser = verified;
      next();
      return;
    }

    // 2. Otherwise verify Firebase ID token (JWT with 3 segments) and sync user to PostgreSQL
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email || `${decoded.uid}@firebase.local`;
    const displayName =
      typeof decoded.name === 'string' && decoded.name.trim()
        ? decoded.name.trim()
        : email.split('@')[0] || 'Patient';
    const dbUser = await upsertFirebaseUserSql({
      uid: decoded.uid,
      email,
      displayName,
      emailVerified: Boolean(decoded.email_verified),
    });
    req.authUser = {
      ...toPublicUser(dbUser),
      dbUser,
    };
    next();
  } catch (err) {
    console.error('[AuthMiddleware] Token verification failed:', err);
    res.status(401).json({ error: 'Invalid or expired authentication token. Please sign in again.' });
  }
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser || req.authUser.role !== 'admin') {
    res.status(403).json({ error: 'Administrator access is required for this action.' });
    return;
  }
  next();
}

const registerSchema = z.object({
  fullName: z.string().trim().min(1, 'Full name is required').max(120),
  email: z.string().trim().email('Please enter a valid email address').max(160),
  password: z
    .string()
    .min(6, 'Password must be at least 6 characters long')
    .max(128, 'Password is too long'),
});

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').max(160),
  password: z.string().min(1, 'Password is required').max(128),
});

const emailOnlySchema = z.object({
  email: z.string().trim().email('Please enter a valid email address').max(160),
});

const verifyOtpSchema = z.object({
  email: z.string().trim().email().max(160),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code sent to your email'),
});

const resetPasswordSchema = z.object({
  email: z.string().trim().email().max(160),
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit reset code sent to your email'),
  newPassword: z
    .string()
    .min(6, 'New password must be at least 6 characters long')
    .max(128),
});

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

export function attachEmailAuthRoutes(app: Express): void {
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'Too many authentication attempts. Please wait a few minutes before retrying.',
    },
  });

  app.get('/api/auth/config', (_req, res) => {
    res.json({
      emailAuthEnabled: true,
      resendConfigured: isResendConfigured(),
    });
  });

  // 1. Register new email/password account + send 6-digit Resend verification email
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please check your registration details.',
      });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    const fullName = parsed.data.fullName.trim();

    try {
      const existing = await getUserByEmailSql(email);
      if (existing && existing.emailVerified) {
        res.status(409).json({
          error: 'An account with this email already exists. Please sign in instead.',
        });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const { code, record } = createOtpRecord(VERIFY_OTP_TTL_MS);

      await sendResendEmail({
        to: email,
        subject: 'Verify your MediAI account',
        title: 'Verify your email address',
        greetingName: fullName,
        bodyCopy:
          'Welcome to MediAI. Enter the 6-digit verification code below to activate your secure patient account.',
        code,
        expiryMinutes: 15,
      });

      const uid = existing?.uid || `email_${crypto.randomBytes(12).toString('hex')}`;
      await upsertEmailAccountSql({
        uid,
        email,
        displayName: fullName,
        passwordHash,
        emailVerified: false,
        role: email === BOOTSTRAPPED_ADMIN_EMAIL ? 'admin' : 'patient',
        tokenVersion: existing?.tokenVersion ?? 1,
        verifyOtp: record,
      });

      res.status(201).json({
        ok: true,
        requiresVerification: true,
        email,
        message: `We sent a 6-digit verification code to ${email}. Enter it below to complete signup.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send verification email.';
      const status = msg.includes('RESEND_API_KEY')
        ? 503
        : msg.includes('Database operation failed')
        ? 500
        : 502;
      res.status(status).json({ error: msg });
    }
  });

  // 2. Verify email with 6-digit Resend code and immediately sign the user in
  app.post('/api/auth/verify-email', authLimiter, async (req, res) => {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please enter a valid 6-digit code.',
      });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        res.status(404).json({ error: 'Account not found. Please register first.' });
        return;
      }

      const check = verifyOtpRecord(account.verifyOtp, parsed.data.code);
      if (!check.ok) {
        if (check.updatedRecord) {
          await updateUserRowSql(account.uid, { verifyOtp: check.updatedRecord });
        }
        res.status(400).json({ error: check.reason });
        return;
      }

      const updated = await updateUserRowSql(account.uid, {
        emailVerified: true,
        verifyOtp: null,
      });
      const finalAcc = updated || account;
      await appendAuditLogSql(
        finalAcc.uid,
        'verify_email',
        'auth',
        'success',
        'Verified email address via Resend OTP'
      ).catch(() => {});

      const token = signSessionToken(finalAcc);
      res.json({
        token,
        user: toPublicUser(finalAcc),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to verify email.';
      res.status(500).json({ error: msg });
    }
  });

  // 3. Resend email verification code
  app.post('/api/auth/resend-verification', authLimiter, async (req, res) => {
    const parsed = emailOnlySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        res.status(404).json({ error: 'No pending account found for that email address.' });
        return;
      }
      if (account.emailVerified) {
        res.json({
          ok: true,
          alreadyVerified: true,
          message: 'This email is already verified. You can sign in now.',
        });
        return;
      }
      if (account.verifyOtp && Date.now() - account.verifyOtp.sentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - (Date.now() - account.verifyOtp.sentAt)) / 1000
        );
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another verification code.`,
        });
        return;
      }

      const { code, record } = createOtpRecord(VERIFY_OTP_TTL_MS);
      await sendResendEmail({
        to: email,
        subject: 'Your new MediAI verification code',
        title: 'Verify your email address',
        greetingName: account.displayName,
        bodyCopy: 'Use the 6-digit verification code below to activate your MediAI account.',
        code,
        expiryMinutes: 15,
      });

      await updateUserRowSql(account.uid, { verifyOtp: record });

      res.json({
        ok: true,
        message: `A new 6-digit verification code has been sent to ${email}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to resend verification email.';
      const status = msg.includes('RESEND_API_KEY')
        ? 503
        : msg.includes('Database operation failed')
        ? 500
        : 502;
      res.status(status).json({ error: msg });
    }
  });

  // 4. Sign in with Email & Password
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please enter your email and password.',
      });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        res.status(401).json({
          error: 'Incorrect email or password. Please verify your credentials or create an account.',
        });
        return;
      }

      if (account.lockedUntil && Date.now() < account.lockedUntil) {
        const waitMin = Math.ceil((account.lockedUntil - Date.now()) / 60000);
        res.status(429).json({
          error: `Too many failed sign-in attempts. Please try again in ${waitMin} minute(s) or reset your password.`,
        });
        return;
      }

      const valid = await verifyPassword(parsed.data.password, account.passwordHash);
      if (!valid) {
        const nextFails = (account.failedLogins || 0) + 1;
        if (nextFails >= MAX_LOGIN_FAILURES) {
          await updateUserRowSql(account.uid, {
            failedLogins: 0,
            lockedUntil: Date.now() + LOGIN_LOCKOUT_MS,
          });
        } else {
          await updateUserRowSql(account.uid, { failedLogins: nextFails });
        }
        res.status(401).json({
          error: 'Incorrect email or password. Please verify your credentials or reset your password.',
        });
        return;
      }

      await updateUserRowSql(account.uid, { failedLogins: 0, lockedUntil: 0 });

      if (!account.emailVerified) {
        res.status(403).json({
          code: 'EMAIL_NOT_VERIFIED',
          email: account.email,
          error:
            'Your email is not verified yet. Enter the 6-digit verification code sent to your inbox or request a new code.',
        });
        return;
      }

      await appendAuditLogSql(
        account.uid,
        'login_email',
        'auth',
        'success',
        'User authenticated via email & password'
      ).catch(() => {});

      const token = signSessionToken(account);
      res.json({
        token,
        user: toPublicUser(account),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in right now.';
      res.status(500).json({ error: msg });
    }
  });

  // 5. Passwordless Email OTP Sign-In: Request 6-digit code via Resend
  app.post('/api/auth/login-code/request', authLimiter, async (req, res) => {
    const parsed = emailOnlySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (account?.loginOtp && Date.now() - account.loginOtp.sentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - (Date.now() - account.loginOtp.sentAt)) / 1000
        );
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another sign-in code.`,
        });
        return;
      }

      const { code, record } = createOtpRecord(LOGIN_OTP_TTL_MS);
      const greeting = account?.displayName || email.split('@')[0] || 'Patient';

      await sendResendEmail({
        to: email,
        subject: 'Your MediAI sign-in code',
        title: 'Sign in to MediAI',
        greetingName: greeting,
        bodyCopy: 'Enter the 6-digit one-time sign-in code below to access your MediAI account.',
        code,
        expiryMinutes: 10,
      });

      if (!account) {
        const uid = `email_${crypto.randomBytes(12).toString('hex')}`;
        const placeholderHash = await hashPassword(crypto.randomBytes(32).toString('hex'));
        await upsertEmailAccountSql({
          uid,
          email,
          displayName: greeting,
          passwordHash: placeholderHash,
          emailVerified: false,
          role: email === BOOTSTRAPPED_ADMIN_EMAIL ? 'admin' : 'patient',
          tokenVersion: 1,
          loginOtp: record,
        });
      } else {
        await updateUserRowSql(account.uid, { loginOtp: record });
      }

      res.json({
        ok: true,
        email,
        message: `We sent a 6-digit sign-in code to ${email}. Enter it below to sign in.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send sign-in code.';
      const status = msg.includes('RESEND_API_KEY')
        ? 503
        : msg.includes('Database operation failed')
        ? 500
        : 502;
      res.status(status).json({ error: msg });
    }
  });

  // 6. Passwordless Email OTP Sign-In: Verify 6-digit code
  app.post('/api/auth/login-code/verify', authLimiter, async (req, res) => {
    const parsed = verifyOtpSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please enter a valid 6-digit code.',
      });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        res.status(400).json({ error: 'Invalid or expired sign-in code.' });
        return;
      }

      const check = verifyOtpRecord(account.loginOtp, parsed.data.code);
      if (!check.ok) {
        if (check.updatedRecord) {
          await updateUserRowSql(account.uid, { loginOtp: check.updatedRecord });
        }
        res.status(400).json({ error: check.reason });
        return;
      }

      const updated = await updateUserRowSql(account.uid, {
        emailVerified: true,
        loginOtp: null,
        failedLogins: 0,
        lockedUntil: 0,
      });
      const finalAcc = updated || account;
      await appendAuditLogSql(
        finalAcc.uid,
        'login_email_otp',
        'auth',
        'success',
        'User authenticated via Resend email code'
      ).catch(() => {});

      const token = signSessionToken(finalAcc);
      res.json({
        token,
        user: toPublicUser(finalAcc),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to verify sign-in code.';
      res.status(500).json({ error: msg });
    }
  });

  // 7. Forgot Password -> sends 6-digit reset code via Resend
  app.post('/api/auth/forgot-password', authLimiter, async (req, res) => {
    const parsed = emailOnlySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        if (!isResendConfigured()) {
          res.status(503).json({
            error:
              'RESEND_API_KEY is not configured on the server. Add RESEND_API_KEY to your environment secrets and restart.',
          });
          return;
        }
        res.json({
          ok: true,
          message:
            'If an account exists for that email address, a 6-digit password reset code has been sent.',
        });
        return;
      }

      if (account.resetOtp && Date.now() - account.resetOtp.sentAt < OTP_RESEND_COOLDOWN_MS) {
        const waitSec = Math.ceil(
          (OTP_RESEND_COOLDOWN_MS - (Date.now() - account.resetOtp.sentAt)) / 1000
        );
        res.status(429).json({
          error: `Please wait ${waitSec} seconds before requesting another password reset code.`,
        });
        return;
      }

      const { code, record } = createOtpRecord(RESET_OTP_TTL_MS);
      await sendResendEmail({
        to: email,
        subject: 'Reset your MediAI password',
        title: 'Password reset request',
        greetingName: account.displayName,
        bodyCopy:
          'We received a request to reset your MediAI password. Enter the 6-digit code below along with your new password.',
        code,
        expiryMinutes: 15,
      });

      await updateUserRowSql(account.uid, { resetOtp: record });

      res.json({
        ok: true,
        message: `A 6-digit password reset code has been sent to ${email}.`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send password reset email.';
      const status = msg.includes('RESEND_API_KEY')
        ? 503
        : msg.includes('Database operation failed')
        ? 500
        : 502;
      res.status(status).json({ error: msg });
    }
  });

  // 8. Complete Password Reset with 6-digit code
  app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
    const parsed = resetPasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Please check your reset code and new password.',
      });
      return;
    }

    const email = normalizeEmail(parsed.data.email);
    try {
      const account = await getUserByEmailSql(email);
      if (!account) {
        res.status(400).json({ error: 'Invalid or expired password reset code.' });
        return;
      }

      const check = verifyOtpRecord(account.resetOtp, parsed.data.code);
      if (!check.ok) {
        if (check.updatedRecord) {
          await updateUserRowSql(account.uid, { resetOtp: check.updatedRecord });
        }
        res.status(400).json({ error: check.reason });
        return;
      }

      const passwordHash = await hashPassword(parsed.data.newPassword);
      await updateUserRowSql(account.uid, {
        passwordHash,
        emailVerified: true,
        resetOtp: null,
        failedLogins: 0,
        lockedUntil: 0,
        tokenVersion: account.tokenVersion + 1,
      });

      await appendAuditLogSql(
        account.uid,
        'reset_password',
        'auth',
        'success',
        'Password reset via Resend OTP'
      ).catch(() => {});

      res.json({
        ok: true,
        message: 'Your password has been updated. You can now sign in with your new password.',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to reset password.';
      res.status(500).json({ error: msg });
    }
  });

  // 9. Verify active session (works for both Email Auth & Firebase Auth)
  app.get('/api/auth/me', requireAuthenticatedUser, (req: AuthedRequest, res) => {
    const { dbUser: _dbUser, jti: _jti, ...publicUser } = req.authUser!;
    res.json({ user: publicUser });
  });

  // 10. Logout & revoke email session token
  app.post('/api/auth/logout', requireAuthenticatedUser, async (req: AuthedRequest, res) => {
    try {
      if (req.authUser?.jti) {
        revokedJtis.set(req.authUser.jti, Date.now() + SESSION_TTL_MS);
      }
      if (req.authUser?.uid) {
        await appendAuditLogSql(req.authUser.uid, 'logout', 'auth', 'success', 'User signed out').catch(
          () => {}
        );
      }
      res.json({ ok: true });
    } catch {
      res.json({ ok: true });
    }
  });

  // --- Authenticated SQL Patient Data Endpoints (for ALL users: Google + Email) ---
  app.get('/api/user-data/profile', requireAuthenticatedUser, async (req: AuthedRequest, res) => {
    try {
      const profile = await getOrCreateProfileSql(req.authUser!.dbUser);
      res.json({
        profile,
        isAdmin: req.authUser!.role === 'admin',
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to load patient profile.',
      });
    }
  });

  app.put('/api/user-data/profile', requireAuthenticatedUser, async (req: AuthedRequest, res) => {
    const cleanBody = sanitizeRecordPayload(req.body);
    if (!cleanBody) {
      res.status(400).json({ error: 'Invalid profile payload.' });
      return;
    }
    try {
      const profile = await saveProfileSql(req.authUser!.uid, req.authUser!.email, cleanBody);
      res.json({ profile });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Unable to save patient profile.',
      });
    }
  });

  app.post('/api/user-data/ai-usage', requireAuthenticatedUser, async (req: AuthedRequest, res) => {
    const cleanBody = sanitizeRecordPayload(req.body);
    if (!cleanBody) {
      res.status(400).json({ error: 'Invalid usage payload.' });
      return;
    }
    try {
      await recordAiUsageSql(
        req.authUser!.uid,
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
    requireAuthenticatedUser,
    async (req: AuthedRequest, res) => {
      const col = String(req.params.collection || '');
      const uid = req.authUser!.uid;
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
    requireAuthenticatedUser,
    async (req: AuthedRequest, res) => {
      const col = String(req.params.collection || '');
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody) {
        res.status(400).json({ error: 'Invalid or oversized record payload.' });
        return;
      }
      const uid = req.authUser!.uid;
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
    requireAuthenticatedUser,
    async (req: AuthedRequest, res) => {
      const col = String(req.params.collection || '');
      const id = String(req.params.id || '');
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody) {
        res.status(400).json({ error: 'Invalid update payload.' });
        return;
      }
      const uid = req.authUser!.uid;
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
    requireAuthenticatedUser,
    async (req: AuthedRequest, res) => {
      const col = String(req.params.collection || '');
      const id = String(req.params.id || '');
      const uid = req.authUser!.uid;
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

  // --- Admin SQL Endpoints (strictly guarded by requireAuthenticatedUser + requireAdmin) ---
  app.get(
    '/api/admin/users',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req, res) => {
      try {
        res.json({ items: await adminListUserDirectorySql() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load users.' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:uid/status',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthedRequest, res) => {
      const targetUid = String(req.params.uid || '');
      const status = req.body?.accountStatus === 'suspended' ? 'suspended' : 'active';
      try {
        const ok = await adminUpdateUserStatusSql(targetUid, status);
        if (!ok) {
          res.status(404).json({ error: 'User not found.' });
          return;
        }
        await appendAuditLogSql(
          req.authUser!.uid,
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

  app.get(
    '/api/admin/ai-usage',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req, res) => {
      try {
        res.json({ items: await adminListAiUsageSql() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load usage.' });
      }
    }
  );

  app.get(
    '/api/admin/audit-logs',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req, res) => {
      try {
        res.json({ items: await adminListAuditLogsSql() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load logs.' });
      }
    }
  );

  app.get(
    '/api/admin/support-tickets',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req, res) => {
      try {
        res.json({ items: await adminListSupportTicketsSql() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load tickets.' });
      }
    }
  );

  app.patch(
    '/api/admin/support-tickets/:id',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthedRequest, res) => {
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
          req.authUser!.uid,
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

  app.get(
    '/api/admin/system-content',
    requireAuthenticatedUser,
    requireAdmin,
    async (_req, res) => {
      try {
        res.json({ items: await adminListSystemContentSql() });
      } catch (err) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load content.' });
      }
    }
  );

  app.post(
    '/api/admin/system-content',
    requireAuthenticatedUser,
    requireAdmin,
    async (req: AuthedRequest, res) => {
      const cleanBody = sanitizeRecordPayload(req.body);
      if (!cleanBody || !cleanBody.title || !cleanBody.body) {
        res.status(400).json({ error: 'Title and body are required.' });
        return;
      }
      try {
        const item = await adminSaveSystemContentSql(req.authUser!.uid, {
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

  app.delete(
    '/api/admin/system-content/:id',
    requireAuthenticatedUser,
    requireAdmin,
    async (req, res) => {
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
    }
  );
}
