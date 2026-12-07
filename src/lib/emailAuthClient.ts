export interface WorkspaceUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  role: 'patient' | 'admin';
}

async function apiRequest<T>(
  url: string,
  options: { method?: string; body?: unknown } = {}
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  let res: Response;
  try {
    res = await fetch(url, {
      method: options.method || 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new Error('Unable to reach the MediAI server. Please check your connection and try again.');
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
    throw new Error(`Server returned HTTP ${res.status}.`);
  }

  if (!res.ok) {
    throw new Error(
      typeof data.error === 'string' ? data.error : `Request failed (HTTP ${res.status}).`
    );
  }

  return data as T;
}

export async function apiFetchWorkspaceSession(): Promise<{ user: WorkspaceUser }> {
  return apiRequest('/api/auth/session');
}

export async function apiFetchSqlUserProfile<T = Record<string, unknown>>(): Promise<{
  profile: T;
  isAdmin: boolean;
}> {
  return apiRequest('/api/user-data/profile');
}

export async function apiSaveSqlUserProfile(profile: Record<string, unknown>): Promise<void> {
  await apiRequest('/api/user-data/profile', {
    method: 'PUT',
    body: profile,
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
  });
}

export async function apiListSqlCollection<T>(collection: string): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>(`/api/user-data/${encodeURIComponent(collection)}`);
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
    }
  );
}

export async function apiListPublishedSystemContent<T>(): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>('/api/system-content/published');
  return Array.isArray(res.items) ? res.items : [];
}

export async function apiAdminGet<T>(path: string): Promise<T[]> {
  const res = await apiRequest<{ items: T[] }>(`/api/admin/${path}`);
  return Array.isArray(res.items) ? res.items : [];
}

export async function apiAdminPatch(path: string, body: Record<string, unknown>): Promise<void> {
  await apiRequest(`/api/admin/${path}`, { method: 'PATCH', body });
}

export async function apiAdminPost(
  path: string,
  body: Record<string, unknown>
): Promise<{ id: string }> {
  return apiRequest(`/api/admin/${path}`, { method: 'POST', body });
}

export async function apiAdminDelete(path: string): Promise<void> {
  await apiRequest(`/api/admin/${path}`, { method: 'DELETE' });
}
