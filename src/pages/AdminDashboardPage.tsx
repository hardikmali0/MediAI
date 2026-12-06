import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  FileText,
  LifeBuoy,
  Lock,
  RefreshCw,
  Server,
  ShieldCheck,
  Trash2,
  Users,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useAuth } from '../context/AuthContext';
import { fetchServerHealth, type ServerHealthStatus } from '../lib/api';
import {
  adminDeleteSystemContent,
  adminListAIUsageEvents,
  adminListAuditLogs,
  adminListSupportTickets,
  adminListSystemContent,
  adminListUserDirectory,
  adminReplySupportTicket,
  adminSaveSystemContent,
  adminUpdateUserStatus,
  formatFirestoreDate,
} from '../lib/firestore';
import type {
  AIUsageEventItem,
  AuditLogItem,
  SupportTicketItem,
  SystemContentItem,
  UserDirectoryEntry,
} from '../types/medical';

type AdminTab = 'overview' | 'users' | 'content' | 'support' | 'security';

export const AdminDashboardPage: React.FC = () => {
  const { user, isAdmin } = useAuth();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<ServerHealthStatus | null>(null);
  const [users, setUsers] = useState<UserDirectoryEntry[]>([]);
  const [events, setEvents] = useState<AIUsageEventItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [tickets, setTickets] = useState<SupportTicketItem[]>([]);
  const [contents, setContents] = useState<SystemContentItem[]>([]);

  // Content management form
  const [cTitle, setCTitle] = useState('');
  const [cCategory, setCCategory] = useState<SystemContentItem['category']>('safety_notice');
  const [cBody, setCBody] = useState('');
  const [cPublished, setCPublished] = useState(true);

  // Support reply draft
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadAdminData = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const [h, u, ev, au, tk, cnt] = await Promise.all([
        fetchServerHealth().catch(() => null),
        adminListUserDirectory().catch(() => []),
        adminListAIUsageEvents().catch(() => []),
        adminListAuditLogs().catch(() => []),
        adminListSupportTickets().catch(() => []),
        adminListSystemContent().catch(() => []),
      ]);
      setHealth(h);
      setUsers(u);
      setEvents(ev);
      setAuditLogs(au);
      setTickets(tk);
      setContents(cnt);
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const featureChartData = useMemo(() => {
    const counts: Record<string, { feature: string; success: number; error: number; emergency: number }> = {};
    for (const ev of events) {
      if (!counts[ev.feature]) {
        counts[ev.feature] = { feature: ev.feature, success: 0, error: 0, emergency: 0 };
      }
      if (ev.status === 'success') counts[ev.feature].success += 1;
      else if (ev.status === 'error') counts[ev.feature].error += 1;
      else counts[ev.feature].emergency += 1;
    }
    return Object.values(counts);
  }, [events]);

  if (!isAdmin) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-lg mx-auto my-8">
        <Lock className="w-8 h-8 text-red-600 mx-auto mb-3" />
        <h2 className="text-lg font-bold text-slate-950">Administrator Access Required</h2>
        <p className="text-sm text-slate-600 mt-1">
          This console is protected by strict role-based access control (RBAC) in Firestore security rules.
        </p>
      </div>
    );
  }

  const errorCount = events.filter((e) => e.status === 'error').length;
  const emergencyCount = events.filter((e) => e.status === 'emergency_triggered').length;

  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#0E7490] mb-1">
            Role-Based Access Control · Private Patient PHI Strictly Isolated
          </p>
          <h2 className="text-xl font-bold text-slate-950">MediAI Administration Console</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Monitor platform operations, non-PII AI usage statistics, safety notices, security audit logs, and support tickets. Private patient medical records are never exposed here.
          </p>
        </div>

        <button
          type="button"
          onClick={loadAdminData}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Telemetry
        </button>
      </div>

      {/* Admin Sub-Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-slate-100 rounded-xl border border-slate-200 w-fit">
        {(
          [
            ['overview', 'System & AI Stats', Activity],
            ['users', 'User Directory', Users],
            ['content', 'Clinical Notices', FileText],
            ['support', 'Support Tickets', LifeBuoy],
            ['security', 'Security Logs', ShieldCheck],
          ] as Array<[AdminTab, string, React.ComponentType<{ className?: string }>]>
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              tab === id ? 'bg-white text-[#0B1F3A] shadow-xs' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Registered Accounts</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">{users.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Logged AI Requests</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-950 mt-1">{events.length}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">Emergency Red-Flag Intercepts</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-red-700 mt-1">{emergencyCount}</p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5">
              <p className="text-xs text-slate-500">AI Error Events</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-amber-700 mt-1">{errorCount}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
              <h3 className="text-sm font-semibold text-slate-950 mb-4">
                AI Usage Breakdown by Clinical Module
              </h3>
              {featureChartData.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={featureChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                      <XAxis dataKey="feature" tick={{ fontSize: 11 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Bar dataKey="success" name="Success" fill="#0891B2" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="emergency" name="Emergency Intercept" fill="#DC2626" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="error" name="Error" fill="#D97706" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-12 text-center">
                  AI usage events will populate automatically as patients run analyses.
                </p>
              )}
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-[#0891B2]" />
                <h3 className="text-sm font-semibold text-slate-950">Backend System Health & API Config</h3>
              </div>
              {health ? (
                <dl className="space-y-2.5 text-xs">
                  <div className="flex justify-between py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Server Status</dt>
                    <dd className="font-semibold text-emerald-700 uppercase">{health.status}</dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Gemini Server Key</dt>
                    <dd className={`font-semibold ${health.geminiConfigured ? 'text-emerald-700' : 'text-red-700'}`}>
                      {health.geminiConfigured ? 'Configured (Server-Only)' : 'Missing in Environment'}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Primary Multimodal Model</dt>
                    <dd className="font-mono text-slate-900">{health.primaryModel}</dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">Speech / TTS Models</dt>
                    <dd className="font-mono text-slate-900 text-right">
                      {health.ttsModel} / {health.transcribeModel}
                    </dd>
                  </div>
                  <div className="flex justify-between py-1.5 border-b border-slate-100">
                    <dt className="text-slate-500">AI Rate Limit</dt>
                    <dd className="font-mono tabular-nums text-slate-900">{health.rateLimitPer15Min} req / 15m</dd>
                  </div>
                  <div className="flex justify-between py-1.5">
                    <dt className="text-slate-500">Uptime</dt>
                    <dd className="font-mono tabular-nums text-slate-900">{health.uptimeSeconds}s</dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-red-700">Unable to reach /api/health endpoint.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-950">Sanitized User Directory (No Private PHI)</h3>
            <span className="text-xs font-mono text-slate-500">{users.length} accounts</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Display Name</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Language</th>
                  <th className="py-3 px-4">AI Requests</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900">{u.displayName}</td>
                    <td className="py-3 px-4 uppercase text-slate-600">{u.role}</td>
                    <td className="py-3 px-4 uppercase text-slate-600">{u.preferredLanguage}</td>
                    <td className="py-3 px-4 font-mono tabular-nums">{u.aiRequestCount}</td>
                    <td className={`py-3 px-4 font-semibold ${u.accountStatus === 'active' ? 'text-emerald-700' : 'text-red-700'}`}>
                      {u.accountStatus}
                    </td>
                    <td className="py-3 px-4">
                      {u.userId !== user?.uid && (
                        <button
                          type="button"
                          onClick={async () => {
                            await adminUpdateUserStatus(
                              u.userId,
                              u.accountStatus === 'active' ? 'suspended' : 'active'
                            );
                            await loadAdminData();
                          }}
                          className="text-xs font-semibold text-[#0E7490] hover:underline"
                        >
                          {u.accountStatus === 'active' ? 'Suspend' : 'Reactivate'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'content' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!user) return;
              await adminSaveSystemContent(user.uid, {
                title: cTitle,
                category: cCategory,
                body: cBody,
                published: cPublished,
              });
              setCTitle('');
              setCBody('');
              await loadAdminData();
            }}
            className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4"
          >
            <h3 className="text-sm font-semibold text-slate-950">Publish Clinical Safety Notice or Guide</h3>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cm-title">
                Title
              </label>
              <input
                id="cm-title"
                type="text"
                required
                value={cTitle}
                onChange={(e) => setCTitle(e.target.value)}
                placeholder="e.g., Monsoon Dengue Warning Signs"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cm-cat">
                Category
              </label>
              <select
                id="cm-cat"
                value={cCategory}
                onChange={(e) => setCCategory(e.target.value as SystemContentItem['category'])}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="safety_notice">Safety Notice</option>
                <option value="health_guide">Health Guide</option>
                <option value="policy_update">Policy Update</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="cm-body">
                Content
              </label>
              <textarea
                id="cm-body"
                rows={4}
                required
                value={cBody}
                onChange={(e) => setCBody(e.target.value)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>
            <label className="inline-flex items-center gap-2 text-xs text-slate-700">
              <input
                type="checkbox"
                checked={cPublished}
                onChange={(e) => setCPublished(e.target.checked)}
              />
              Publish immediately to Patient Dashboards
            </label>
            <button
              type="submit"
              className="w-full py-2 px-4 bg-[#0B1F3A] hover:bg-[#13315C] text-white text-xs font-semibold rounded-lg"
            >
              Save & Publish Content
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
            <div className="px-6 py-4 bg-slate-50 text-sm font-semibold text-slate-950">
              Managed Content ({contents.length})
            </div>
            {contents.length === 0 ? (
              <div className="p-8 text-xs text-slate-500 text-center">No notices published yet.</div>
            ) : (
              contents.map((item) => (
                <div key={item.id} className="p-5 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-slate-500">
                      {item.category} · {item.published ? 'Published' : 'Draft'}
                    </p>
                    <h4 className="text-sm font-bold text-slate-950 mt-0.5">{item.title}</h4>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">{item.body}</p>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      await adminDeleteSystemContent(item.id);
                      await loadAdminData();
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                    aria-label="Delete content"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'support' && (
        <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-200">
          <div className="px-6 py-4 bg-slate-50 text-sm font-semibold text-slate-950">
            User Support Queue ({tickets.length})
          </div>
          {tickets.length === 0 ? (
            <div className="p-10 text-xs text-slate-500 text-center">No support tickets submitted yet.</div>
          ) : (
            tickets.map((tk) => (
              <div key={tk.id} className="p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>
                    <strong className="text-slate-900">{tk.userName}</strong> · {tk.category} · {formatFirestoreDate(tk.createdAt)}
                  </span>
                  <span className="font-semibold uppercase text-[#0E7490]">{tk.status}</span>
                </div>
                <h4 className="text-sm font-bold text-slate-950">{tk.subject}</h4>
                <p className="text-xs text-slate-700 leading-relaxed">{tk.message}</p>
                {tk.adminReply && (
                  <p className="text-xs bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-700">
                    <strong>Admin Reply:</strong> {tk.adminReply}
                  </p>
                )}
                <div className="flex flex-col sm:flex-row gap-2 pt-1">
                  <input
                    type="text"
                    value={replyDrafts[tk.id] ?? tk.adminReply ?? ''}
                    onChange={(e) => setReplyDrafts({ ...replyDrafts, [tk.id]: e.target.value })}
                    placeholder="Write administrator response..."
                    className="flex-1 px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      await adminReplySupportTicket(tk.id, 'resolved', replyDrafts[tk.id] || 'Resolved by support.');
                      await loadAdminData();
                    }}
                    className="px-4 py-1.5 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] rounded-lg whitespace-nowrap"
                  >
                    Reply & Resolve
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {tab === 'security' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-950">Platform Security & Access Audit Logs</h3>
            <span className="text-xs font-mono text-slate-500">{auditLogs.length} recent events</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Timestamp</th>
                  <th className="py-3 px-4">Actor UID</th>
                  <th className="py-3 px-4">Action</th>
                  <th className="py-3 px-4">Resource</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatFirestoreDate(log.createdAt)}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-500">{log.userId.slice(0, 10)}…</td>
                    <td className="py-2.5 px-4 font-medium text-slate-900">{log.action}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.resourceType}</td>
                    <td className="py-2.5 px-4 font-semibold text-emerald-700">{log.status}</td>
                    <td className="py-2.5 px-4 text-slate-600">{log.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
