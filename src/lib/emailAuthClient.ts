import { auth } from './firebase';

export interface EmailAuthUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: 'patient' | 'admin';
  authProvider: 'email';
}

export class EmailAuthError extends Error {
  code?: string;
  email?: string;
  status?: number;

  constructor(message: string, opts?: { code?: string; email?: string; status?: number }) {
    super(message);
    this.name = 'EmailAuthError';
    this.code = opts?.code;
    this.email = opts?.email;
    this.status = opts?.status;
  }
}

// Keep session token strictly in JS memory (never persisted to localStorage/sessionStorage)
let inMemoryAuthToken: string | null = null;

export function setEmailAuthToken(token: string | null): void {
  inMemoryAuthToken = token;
}

export function getEmailAuthToken(): string | null {
  return inMemoryAuthToken;
}

export function hasEmailAuthSession(): boolean {
  return Boolean(inMemoryAuthToken);
}

async function resolveActiveBearerToken(): Promise<string | null> {
  if (inMemoryAuthToken) {
    return inMemoryAuthToken;
  }
  if (auth.currentUser) {
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }
  return null;
}

async function apiRequest<T>(
  url: string,
  options: { method?: string; body?: unknown; auth?: boolean } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.auth) {
    const token = await resolveActiveBearerToken();
    if (!token) {
      throw new EmailAuthError('Session expired. Please sign in again.', { status: 401 });
    }
    headers.Authorization = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new EmailAuthError(
      'Unable to reach the MediAI server. Please check your connection and try again.'
    );
  }

  const contentType = res.headers.get('content-type') || '';
  let data: Record<string, unknown> = {};
  if (contentType.includes('application/json')) {
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      data = {};
    }
  } else if (!res.ok) {
    throw new EmailAuthError(
      res.status === 404
        ? 'MediAI backend API is not reachable on this host.'
        : `Server returned HTTP ${res.status}.`,
      { status: res.status }
    );
  }

  if (!res.ok) {
    throw new EmailAuthError(
      typeof data.error === 'string' ? data.error : `Request failed (HTTP ${res.status}).`,
      {
        code: typeof data.code === 'string' ? data.code : undefined,
        email: typeof data.email === 'string' ? data.email : undefined,
        status: res.status,
      }
    );
  }

  return data as T;
}

export async function apiRegisterEmail(
  fullName: string,
  email: string,
  password: string
): Promise<{ ok: boolean; requiresVerification: boolean; email: string; message: string }> {
  return apiRequest('/api/auth/register', {
    method: 'POST',
    body: { fullName, email, password },
  });
}

export async function apiVerifyEmailCode(
  email: string,
  code: string
): Promise<{ token: string; user: EmailAuthUser }> {
  return apiRequest('/api/auth/verify-email', {
    method: 'POST',
    body: { email, code },
  });
}

export async function apiResendVerificationCode(
  email: string
): Promise<{ ok: boolean; alreadyVerified?: boolean; message: string }> {
  return apiRequest('/api/auth/resend-verification', {
    method: 'POST',
    body: { email },
  });
}

export async function apiLoginEmailPassword(
  email: string,
  password: string
): Promise<{ token: string; user: EmailAuthUser }> {
  return apiRequest('/api/auth/login', {
    method: 'POST',
    body: { email, password },
  });
}

export async function apiRequestEmailLoginCode(
  email: string
): Promise<{ ok: boolean; email: string; message: string }> {
  return apiRequest('/api/auth/login-code/request', {
    method: 'POST',
    body: { email },
  });
}

export async function apiVerifyEmailLoginCode(
  email: string,
  code: string
): Promise<{ token: string; user: EmailAuthUser }> {
  return apiRequest('/api/auth/login-code/verify', {
    method: 'POST',
    body: { email, code },
  });
}

export async function apiForgotPassword(
  email: string
): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/auth/forgot-password', {
    method: 'POST',
    body: { email },
  });
}

export async function apiResetPassword(
  email: string,
  code: string,
  newPassword: string
): Promise<{ ok: boolean; message: string }> {
  return apiRequest('/api/auth/reset-password', {
    method: 'POST',
    body: { email, code, newPassword },
  });
}

export async function apiLogoutEmail(): Promise<void> {
  if (!inMemoryAuthToken) return;
  try {
    await apiRequest('/api/auth/logout', { method: 'POST', auth: true });
  } catch {
    // Clear local memory token regardless
  } finally {
    inMemoryAuthToken = null;
  }
}

export async function apiFetchSqlUserProfile<T = Record<string, unknown>>(): Promise<{
  profile: T;
  isAdmin: boolean;
}> {
  return apiRequest('/api/user-data/profile', { auth: true });
}

export async function apiSaveSqlUserProfile(profile: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/user-data/profile', {
    method: 'PUT',
    body: profile,
    auth: true,
  });
}

export async function apiRecordSqlAiUsage(payload: {
  feature: string;
  language: string;
  status: string;
  latencyMs: number;
}): Promise<void> {
  await apiRequest('/api/user-data/ai-usage', {
    method: 'POST',
    body: payload,
    auth: true,
  });
}

export async function apiListSqlCollection<T>(collection: string): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>(`/api/user-data/${encodeURIComponent(collection)}`, {
    auth: true,
  });
  return Array.isArray(res.items) ? res.items : [];
}

export async function apiCreateSqlCollectionItem(
  collection: string,
  payload: Record<string, unknown>
): Promise<string> {
  const res = await apiRequest<{ id: string }>(
    `/api/user-data/${encodeURIComponent(collection)}`,
    {
      method: 'POST',
      body: payload,
      auth: true,
    }
  );
  return res.id;
}

export async function apiPatchSqlCollectionItem(
  collection: string,
  id: string,
  payload: Record<string, unknown>
): Promise<void> {
  await apiRequest(
    `/api/user-data/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: payload,
      auth: true,
    }
  );
}

export async function apiDeleteSqlCollectionItem(
  collection: string,
  id: string
): Promise<void> {
  await apiRequest(
    `/api/user-data/${encodeURIComponent(collection)}/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
      auth: true,
    }
  );
}

export async function apiListPublishedSystemContent<T>(): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>('/api/system-content/published');
  return Array.isArray(res.items) ? res.items : [];
}

export async function apiAdminGet<T>(path: string): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>(`/api/admin/${path}`, { auth: true });
  return Array.isArray(res.items) ? res.items : [];
}

export async function apiAdminPatch(path: string, body: Record<string, unknown>): Promise<void> {
  await apiRequest(`/api/admin/${path}`, { method: 'PATCH', body, auth: true });
}

export async function apiAdminPost(
  path: string,
  body: Record<string, unknown>
): Promise<{ id: string }> {
  return apiRequest(`/api/admin/${path}`, { method: 'POST', body, auth: true });
}

export async function apiAdminDelete(path: string): Promise<void> {
  await apiRequest(`/api/admin/${path}`, { method: 'DELETE', auth: true });
}
