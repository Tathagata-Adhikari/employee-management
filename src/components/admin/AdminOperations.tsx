import React, { useEffect, useState } from 'react';
import {
  DatabaseBackup,
  RotateCcw,
  Download,
  Trash2,
  ShieldCheck,
  Plus,
  HardDrive,
  Network,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api';
import { formatBytes, formatRelativeTime, type Paginated } from '../../types';
import { ConfirmDialog, EmptyState, Modal, SectionHeader, SkeletonRows, StatusLabel } from '../ui/Controls';

type Notify = (kind: 'success' | 'error' | 'info', msg: string) => void;

// --- ACTIVITY LOGS ---
interface ActivityItem {
  id: string;
  actor_name: string;
  action: string;
  category: string;
  details: string;
  ip_address: string | null;
  created_at: string;
}

export const AdminActivityLogs: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [data, setData] = useState<Paginated<ActivityItem> | null>(null);
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: '1', pageSize: '50' });
      if (category) p.set('category', category);
      if (search.trim()) p.set('search', search.trim());
      const res = await apiFetch<Paginated<ActivityItem>>(`/api/activity?${p.toString()}`);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [category, search]);

  return (
    <div className="space-y-6">
      <SectionHeader title="Activity & Audit Logs" subtitle="Chronological record of authentication, CRUD, role, attendance, and backup events." />
      <div className="surface-card p-4 flex flex-wrap gap-3">
        <input type="search" placeholder="Search actor, action, or details..." value={search} onChange={(e) => setSearch(e.target.value)} className="input-field px-3.5 py-2 text-sm flex-1 min-w-[200px]" />
        <select aria-label="Filter log category" value={category} onChange={(e) => setCategory(e.target.value)} className="input-field px-3 py-2 text-sm">
          <option value="">All Categories</option>
          {['auth', 'employee', 'attendance', 'role', 'department', 'leave', 'achievement', 'backup', 'settings', 'profile'].map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
      </div>
      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState title="No matching events" description="Adjust filters to inspect historical events." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {data.items.map((l) => (
              <li key={l.id} className="px-6 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-main)]">
                    {l.action} <span className="text-xs text-[var(--text-muted)]">· {l.category}</span>
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{l.actor_name} · {l.details}</p>
                </div>
                <span className="text-xs font-mono-data text-[var(--text-muted)] shrink-0">
                  {formatRelativeTime(l.created_at)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

// --- ANNOUNCEMENTS ---
interface AnnouncementItem {
  id: string;
  title: string;
  content: string;
  priority: 'normal' | 'important' | 'urgent';
  author_name: string;
  pinned: boolean;
  created_at: string;
}

export const AdminAnnouncements: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ title: '', content: '', priority: 'normal', pinned: false });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: AnnouncementItem[] }>('/api/announcements');
      setItems(res.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load announcements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/announcements', { method: 'POST', body: JSON.stringify(form) });
      notify('success', 'Announcement published and employees notified.');
      setOpen(false);
      setForm({ title: '', content: '', priority: 'normal', pinned: false });
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to publish announcement.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/announcements/${id}`, { method: 'DELETE' });
      notify('success', 'Announcement removed.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Company Announcements"
        subtitle="Broadcast updates directly to every active employee dashboard and notification center."
        actions={
          <button type="button" onClick={() => setOpen(true)} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> New Announcement
          </button>
        }
      />
      {loading ? (
        <div className="surface-card"><SkeletonRows rows={4} /></div>
      ) : items.length === 0 ? (
        <div className="surface-card"><EmptyState title="No announcements" description="Publish company-wide notices for your local team." /></div>
      ) : (
        <div className="space-y-4">
          {items.map((a) => (
            <div key={a.id} className="surface-card p-6 flex items-start justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                  {a.pinned && <span className="text-[var(--accent-primary)] font-medium">Pinned</span>}
                  <StatusLabel status={a.priority === 'normal' ? 'Standard' : a.priority.charAt(0).toUpperCase() + a.priority.slice(1)} />
                  <span>· {a.author_name}</span>
                  <span>· {a.created_at.slice(0, 10)}</span>
                </div>
                <h3 className="text-base font-semibold text-[var(--text-main)]">{a.title}</h3>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{a.content}</p>
              </div>
              <button
                type="button"
                onClick={() => void handleDelete(a.id)}
                className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                aria-label={`Delete announcement ${a.title}`}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} title="Publish Announcement" onClose={() => setOpen(false)} widthClass="max-w-md">
        <form onSubmit={handlePublish} className="space-y-4">
          <input required placeholder="Headline" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
          <textarea required rows={4} placeholder="Message for all active employees..." value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} className="input-field w-full p-3 text-sm" />
          <div className="flex items-center justify-between gap-4">
            <select aria-label="Announcement priority" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="input-field px-3 py-2 text-sm">
              <option value="normal">Standard</option>
              <option value="important">Important</option>
              <option value="urgent">Urgent</option>
            </select>
            <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
              <input type="checkbox" checked={form.pinned} onChange={(e) => setForm({ ...form, pinned: e.target.checked })} className="accent-[#8B9CFB]" />
              Pin to top
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Publish</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// --- BACKUP & RESTORE ---
interface BackupItem {
  id: string;
  label: string;
  reason: string;
  created_at: string;
  created_by: string;
  collections_count: number;
  uploads_count: number;
  total_bytes: number;
  verified: boolean;
}

export const AdminBackups: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<BackupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [label, setLabel] = useState('');
  const [restoreTarget, setRestoreTarget] = useState<BackupItem | null>(null);
  const [restoring, setRestoring] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: BackupItem[] }>('/api/backups');
      setItems(res.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load backups.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      await apiFetch('/api/backups', {
        method: 'POST',
        body: JSON.stringify({ label: label.trim() || 'Manual Administrator Snapshot' }),
      });
      setLabel('');
      notify('success', 'Checksum-verified local backup created.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Backup failed.');
    } finally {
      setCreating(false);
    }
  };

  const handleVerify = async (id: string) => {
    try {
      const res = await apiFetch<{ valid: boolean; errors: string[] }>(`/api/backups/${id}/verify`, { method: 'POST' });
      notify(res.valid ? 'success' : 'error', res.valid ? 'SHA-256 integrity verified.' : `Corrupt: ${res.errors.join(', ')}`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Verification failed.');
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    setRestoring(true);
    try {
      const res = await apiFetch<{ preRestoreBackupId: string; restoredCollections: number }>(
        `/api/backups/${restoreTarget.id}/restore`,
        { method: 'POST', body: JSON.stringify({ confirm: true }) }
      );
      notify('success', `Restored ${res.restoredCollections} JSON files. Safety backup: ${res.preRestoreBackupId}`);
      setRestoreTarget(null);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setRestoring(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/backups/${id}`, { method: 'DELETE' });
      notify('success', 'Backup removed.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Backup & Restore"
        subtitle="Local SHA-256 verified snapshots including all JSON collections and uploaded files."
      />

      <form onSubmit={handleCreate} className="surface-card p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Snapshot label (e.g. Before year-end review)"
          className="input-field px-3.5 py-2.5 text-sm flex-1"
        />
        <button type="submit" disabled={creating} className="btn-primary px-5 py-2.5 text-sm inline-flex items-center justify-center gap-2 whitespace-nowrap">
          <DatabaseBackup className="w-4 h-4" />
          {creating ? 'Creating...' : 'Create Backup Now'}
        </button>
      </form>

      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={4} />
        ) : items.length === 0 ? (
          <EmptyState title="No local backups yet" description="Create your first verified snapshot above before making bulk changes." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {items.map((b) => (
              <li key={b.id} className="px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-main)]">{b.label}</span>
                    <StatusLabel status={b.verified ? 'Verified' : 'Corrupted'} />
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-data">
                    {b.created_at.slice(0, 19).replace('T', ' ')} · {b.collections_count} JSON files · {b.uploads_count} upload(s) · {formatBytes(b.total_bytes)}
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">Reason: {b.reason} · Created by {b.created_by}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button type="button" onClick={() => void handleVerify(b.id)} className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verify
                  </button>
                  <button
                    type="button"
                    onClick={() => void downloadProtectedFile(`/api/backups/${b.id}/download`, `${b.id}.json`)}
                    className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" /> Export
                  </button>
                  <button
                    type="button"
                    onClick={() => setRestoreTarget(b)}
                    disabled={!b.verified}
                    className="btn-primary px-3 py-1.5 text-xs inline-flex items-center gap-1 disabled:opacity-40"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDelete(b.id)}
                    className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                    aria-label={`Delete backup ${b.label}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        title="Restore Verified Backup"
        description={`A safety pre-restore backup will be created automatically before restoring "${restoreTarget?.label}". Active data will be replaced with the snapshot contents.`}
        confirmLabel="Restore Snapshot"
        danger
        loading={restoring}
        onConfirm={handleRestore}
        onCancel={() => setRestoreTarget(null)}
      />
    </div>
  );
};

// --- SETTINGS & DIAGNOSTICS ---
interface SettingsPayload {
  settings: {
    company_name: string;
    company_tagline: string;
    timezone: string;
    work_start_time: string;
    work_end_time: string;
    late_grace_minutes: number;
    half_day_threshold_minutes: number;
    full_day_threshold_minutes: number;
    weekly_holidays: number[];
    mark_present_on_login: boolean;
    require_logout_for_completion: boolean;
    session_idle_minutes: number;
    backup_retention_count: number;
    auto_backup_interval_hours: number;
  };
  schemaVersion: { version: number; updated_at: string };
  storageDiagnostics: Array<{
    collection: string;
    status: string;
    recordCount: number;
    fileSizeBytes: number;
  }>;
  server: {
    host: string;
    port: number;
    lanAddresses: string[];
    dataDir: string;
    uploadsDir: string;
    backupsDir: string;
  };
}

export const AdminSettings: React.FC<{
  notify: Notify;
  onCompanyUpdated: (name: string) => void;
}> = ({ notify, onCompanyUpdated }) => {
  const [payload, setPayload] = useState<SettingsPayload | null>(null);
  const [form, setForm] = useState<SettingsPayload['settings'] | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<SettingsPayload>('/api/settings');
      setPayload(res);
      setForm(res.settings);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    try {
      const res = await apiFetch<{ settings: SettingsPayload['settings'] }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      setForm(res.settings);
      onCompanyUpdated(res.settings.company_name);
      notify('success', 'Organization settings persisted to local JSON.');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const toggleHoliday = (dayIdx: number) => {
    if (!form) return;
    const exists = form.weekly_holidays.includes(dayIdx);
    const next = exists ? form.weekly_holidays.filter((d) => d !== dayIdx) : [...form.weekly_holidays, dayIdx].sort();
    setForm({ ...form, weekly_holidays: next });
  };

  if (loading || !form || !payload) {
    return (
      <div>
        <SectionHeader title="Settings & Diagnostics" />
        <div className="surface-card"><SkeletonRows rows={6} /></div>
      </div>
    );
  }

  const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  return (
    <div className="space-y-6">
      <SectionHeader title="Settings & Storage Diagnostics" subtitle="Configure working hours, attendance rules, backups, and inspect local JSON health." />

      <form onSubmit={handleSave} className="surface-card p-6 space-y-5">
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs text-[var(--text-secondary)] mb-1">Company Name</label>
            <input id="set-name" value={form.company_name} onChange={(e) => setForm({ ...form, company_name: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="set-tz" className="block text-xs text-[var(--text-secondary)] mb-1">Company Timezone (IANA)</label>
            <input id="set-tz" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
        </div>

        <div className="grid sm:grid-cols-4 gap-4">
          <div>
            <label htmlFor="set-start" className="block text-xs text-[var(--text-secondary)] mb-1">Shift Start</label>
            <input id="set-start" type="time" value={form.work_start_time} onChange={(e) => setForm({ ...form, work_start_time: e.target.value })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
          <div>
            <label htmlFor="set-end" className="block text-xs text-[var(--text-secondary)] mb-1">Shift End</label>
            <input id="set-end" type="time" value={form.work_end_time} onChange={(e) => setForm({ ...form, work_end_time: e.target.value })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
          <div>
            <label htmlFor="set-grace" className="block text-xs text-[var(--text-secondary)] mb-1">Late Grace (min)</label>
            <input id="set-grace" type="number" min={0} max={180} value={form.late_grace_minutes} onChange={(e) => setForm({ ...form, late_grace_minutes: Number(e.target.value) })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
          <div>
            <label htmlFor="set-half" className="block text-xs text-[var(--text-secondary)] mb-1">Half-day Min (min)</label>
            <input id="set-half" type="number" min={60} max={600} value={form.half_day_threshold_minutes} onChange={(e) => setForm({ ...form, half_day_threshold_minutes: Number(e.target.value) })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
        </div>

        <div>
          <span className="block text-xs text-[var(--text-secondary)] mb-2">Weekly Holidays</span>
          <div className="flex flex-wrap gap-2">
            {days.map((d, idx) => (
              <button
                key={d}
                type="button"
                onClick={() => toggleHoliday(idx)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-xl border transition-colors ${
                  form.weekly_holidays.includes(idx)
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)] text-[var(--accent-primary)]'
                    : 'bg-[var(--bg-inset)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-idle" className="block text-xs text-[var(--text-secondary)] mb-1">Idle Timeout (min)</label>
            <input id="set-idle" type="number" min={5} max={1440} value={form.session_idle_minutes} onChange={(e) => setForm({ ...form, session_idle_minutes: Number(e.target.value) })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
          <div>
            <label htmlFor="set-ret" className="block text-xs text-[var(--text-secondary)] mb-1">Backup Retention</label>
            <input id="set-ret" type="number" min={1} max={90} value={form.backup_retention_count} onChange={(e) => setForm({ ...form, backup_retention_count: Number(e.target.value) })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
          <div>
            <label htmlFor="set-int" className="block text-xs text-[var(--text-secondary)] mb-1">Auto-Backup (hours)</label>
            <input id="set-int" type="number" min={1} max={168} value={form.auto_backup_interval_hours} onChange={(e) => setForm({ ...form, auto_backup_interval_hours: Number(e.target.value) })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
          </div>
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-xs text-[var(--text-secondary)]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.mark_present_on_login} onChange={(e) => setForm({ ...form, mark_present_on_login: e.target.checked })} className="accent-[#8B9CFB]" />
            Mark present on workday login
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={form.require_logout_for_completion} onChange={(e) => setForm({ ...form, require_logout_for_completion: e.target.checked })} className="accent-[#8B9CFB]" />
            Flag missing logout sessions for review
          </label>
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary px-5 py-2 text-sm">
            {saving ? 'Saving...' : 'Save Organization Policy'}
          </button>
        </div>
      </form>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="surface-card p-6 space-y-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]">
            <Network className="w-4 h-4 text-[var(--accent-primary)]" /> Local Network Access
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            Bound to <code className="font-mono-data">{payload.server.host}:{payload.server.port}</code>. Employees on the same LAN can connect using:
          </p>
          <ul className="space-y-1 text-xs font-mono-data text-[var(--accent-primary)]">
            <li>http://localhost:{payload.server.port}</li>
            {payload.server.lanAddresses.map((ip) => (
              <li key={ip}>http://{ip}:{payload.server.port}</li>
            ))}
          </ul>
          <p className="text-xs text-[var(--text-muted)] pt-2">
            Note: Enable HTTPS when credentials travel across untrusted LAN segments. JSON schema version: {payload.schemaVersion.version}.
          </p>
        </div>

        <div className="surface-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]">
            <HardDrive className="w-4 h-4 text-[var(--accent-secondary)]" /> Local JSON Files ({payload.storageDiagnostics.length})
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-[var(--border-subtle)] text-xs">
            {payload.storageDiagnostics.map((d) => (
              <div key={d.collection} className="px-6 py-2.5 flex items-center justify-between gap-2">
                <span className="font-mono-data text-[var(--text-main)]">{d.collection}.json</span>
                <div className="flex items-center gap-4">
                  <span className="font-mono-data text-[var(--text-muted)]">{d.recordCount} rec · {formatBytes(d.fileSizeBytes)}</span>
                  <StatusLabel status={d.status === 'healthy' ? 'Healthy' : 'Corrupted'} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
