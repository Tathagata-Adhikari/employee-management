import React, { useEffect, useState } from 'react';
import {
  Play,
  Square,
  Award,
  CheckCheck,
  Calendar,
  List,
  Plus,
  Lock,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api';
import { formatMinutes, formatRelativeTime, formatShortTime, type AttendanceItem, type NotificationItem, type Paginated } from '../../types';
import { Avatar, EmptyState, Modal, SectionHeader, SkeletonRows, StatusLabel } from '../ui/Controls';
import { MonthlyBreakdownBarChart } from '../ui/Charts';

type Notify = (kind: 'success' | 'error' | 'info', msg: string) => void;

interface EmployeeDashboardData {
  today: string;
  timezone: string;
  accountStatus: string;
  departmentName: string | null;
  roleName: string;
  todayAttendance: AttendanceItem | null;
  isClockedIn: boolean;
  monthlySummary: {
    month: string;
    workingDaysCount: number;
    presentDays: number;
    lateDays: number;
    halfDays: number;
    leaveDays: number;
    absentDays: number;
    totalVerifiedMinutes: number;
    totalAuthMinutes: number;
    attendancePercentage: number;
  } | null;
  totalAchievements: number;
  recentAchievements: Array<{
    id: string;
    title: string;
    category: string;
    award_date: string;
    badge_color: string;
  }>;
  recentActivities: Array<{
    id: string;
    action: string;
    details: string;
    created_at: string;
  }>;
  unreadNotifications: number;
  announcements: Array<{ id: string; title: string; content: string; created_at: string; pinned: boolean }>;
}

export const EmployeeOverview: React.FC<{
  fullName: string;
  employeeCode: string;
  designation: string;
  avatarFilename: string | null;
  isDark: boolean;
  notify: Notify;
  onNavigate: (section: string) => void;
}> = ({ fullName, employeeCode, designation, avatarFilename, isDark, notify, onNavigate }) => {
  const [data, setData] = useState<EmployeeDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [clockBusy, setClockBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<EmployeeDashboardData>('/api/dashboard/employee');
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleClock = async () => {
    if (!data) return;
    setClockBusy(true);
    try {
      if (data.isClockedIn) {
        const res = await apiFetch<{ duration_minutes: number }>('/api/attendance/clock-out', { method: 'POST' });
        notify('success', `Work session ended (${res.duration_minutes} min verified).`);
      } else {
        await apiFetch('/api/attendance/clock-in', { method: 'POST' });
        notify('success', 'Verified work session started.');
      }
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Clock action failed.');
    } finally {
      setClockBusy(false);
    }
  };

  if (loading || !data) {
    return <div className="surface-card"><SkeletonRows rows={6} /></div>;
  }

  const m = data.monthlySummary;

  return (
    <div className="space-y-6">
      {/* Welcome Banner */}
      <div className="surface-card p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-4">
          <Avatar name={fullName} filename={avatarFilename} size="lg" />
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-main)]">
              Welcome back, {fullName.split(' ')[0]}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              <span className="font-mono-data">{employeeCode}</span> · {designation} · {data.departmentName || 'Unassigned'} · {data.today}
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={clockBusy}
          onClick={() => void handleClock()}
          className={`px-5 py-2.5 text-sm font-semibold rounded-xl inline-flex items-center gap-2 shrink-0 whitespace-nowrap transition-opacity disabled:opacity-50 ${
            data.isClockedIn ? 'bg-[var(--status-danger)] text-[#0B0D12]' : 'btn-primary'
          }`}
        >
          {data.isClockedIn ? <Square className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          {clockBusy ? 'Updating...' : data.isClockedIn ? 'End Work Session' : 'Start Work Session'}
        </button>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="surface-card p-5">
          <span className="text-xs text-[var(--text-secondary)]">Today&apos;s Status</span>
          <div className="mt-2.5">
            <StatusLabel status={data.todayAttendance?.status || 'Not logged'} />
          </div>
          <p className="text-xs text-[var(--text-muted)] mt-2 font-mono-data">
            Login: {formatShortTime(data.todayAttendance?.first_login_at || null)}
          </p>
        </div>
        <div className="surface-card p-5">
          <span className="text-xs text-[var(--text-secondary)]">Monthly Attendance</span>
          <p className="text-3xl font-semibold text-[var(--text-main)] mt-2 tabular-nums">
            {m ? `${m.attendancePercentage}%` : '0%'}
          </p>
          <p className="text-xs text-[var(--text-muted)] mt-1">{m?.workingDaysCount ?? 0} working day(s)</p>
        </div>
        <div className="surface-card p-5">
          <span className="text-xs text-[var(--text-secondary)]">Verified Time (Month)</span>
          <p className="text-3xl font-semibold text-[var(--text-main)] mt-2 font-mono-data">
            {formatMinutes(m?.totalVerifiedMinutes || 0)}
          </p>
          <p className="text-xs text-[var(--text-muted)] mt-1">Auth session: {formatMinutes(m?.totalAuthMinutes || 0)}</p>
        </div>
        <div className="surface-card p-5">
          <span className="text-xs text-[var(--text-secondary)]">Achievements</span>
          <p className="text-3xl font-semibold text-[var(--text-main)] mt-2 tabular-nums">{data.totalAchievements}</p>
          <button type="button" onClick={() => onNavigate('achievements')} className="text-xs text-[var(--accent-primary)] hover:underline mt-1">
            View badges
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 surface-card p-6">
          <h2 className="text-base font-semibold text-[var(--text-main)] mb-1">Monthly Attendance Breakdown</h2>
          <p className="text-xs text-[var(--text-secondary)] mb-4">Calculated live from local JSON records ({m?.month})</p>
          {m && (
            <MonthlyBreakdownBarChart
              present={m.presentDays}
              late={m.lateDays}
              halfDays={m.halfDays}
              leave={m.leaveDays}
              absent={m.absentDays}
              isDark={isDark}
            />
          )}
        </div>

        <div className="surface-card p-6 flex flex-col">
          <h2 className="text-base font-semibold text-[var(--text-main)] mb-3">Company Announcements</h2>
          {data.announcements.length === 0 ? (
            <EmptyState title="All caught up" description="No active company announcements." />
          ) : (
            <ul className="space-y-3 flex-1">
              {data.announcements.slice(0, 3).map((a) => (
                <li key={a.id} className="surface-inset p-3.5">
                  <p className="text-xs font-semibold text-[var(--text-main)]">{a.title}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">{a.content}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className="surface-card overflow-hidden">
        <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <h2 className="text-base font-semibold text-[var(--text-main)]">Recent Activity</h2>
          <button type="button" onClick={() => onNavigate('activity')} className="text-xs text-[var(--accent-primary)] hover:underline">
            View all
          </button>
        </div>
        {data.recentActivities.length === 0 ? (
          <EmptyState title="No activity yet" description="Sign-ins, profile updates, and leave changes appear here." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {data.recentActivities.slice(0, 5).map((a) => (
              <li key={a.id} className="px-6 py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--text-main)] truncate">{a.action}</p>
                  <p className="text-xs text-[var(--text-secondary)] truncate">{a.details}</p>
                </div>
                <span className="text-xs font-mono-data text-[var(--text-muted)] shrink-0">{formatRelativeTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

// --- EMPLOYEE PROFILE ---
export const EmployeeProfileView: React.FC<{
  notify: Notify;
  onAvatarUpdated: (filename: string) => void;
}> = ({ notify, onAvatarUpdated }) => {
  const [profile, setProfile] = useState<Record<string, unknown> | null>(null);
  const [userMeta, setUserMeta] = useState<{ email: string; role_name: string; status: string } | null>(null);
  const [form, setForm] = useState({
    full_name: '',
    date_of_birth: '',
    gender: '',
    blood_group: '',
    phone: '',
    address: '',
    city: '',
    state: '',
    country: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    bio: '',
    skills: '',
    interests: '',
    experience: '',
  });
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const res = await apiFetch<{ user: { email: string; role_name: string; status: string }; profile: Record<string, unknown> }>('/api/profile');
      setUserMeta(res.user);
      setProfile(res.profile);
      if (res.profile) {
        setForm({
          full_name: String(res.profile.full_name || ''),
          date_of_birth: String(res.profile.date_of_birth || ''),
          gender: String(res.profile.gender || ''),
          blood_group: String(res.profile.blood_group || ''),
          phone: String(res.profile.phone || ''),
          address: String(res.profile.address || ''),
          city: String(res.profile.city || ''),
          state: String(res.profile.state || ''),
          country: String(res.profile.country || ''),
          emergency_contact_name: String(res.profile.emergency_contact_name || ''),
          emergency_contact_phone: String(res.profile.emergency_contact_phone || ''),
          bio: String(res.profile.bio || ''),
          skills: Array.isArray(res.profile.skills) ? res.profile.skills.join(', ') : '',
          interests: Array.isArray(res.profile.interests) ? res.profile.interests.join(', ') : '',
          experience: String(res.profile.experience || ''),
        });
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load profile.');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiFetch('/api/profile', { method: 'PATCH', body: JSON.stringify(form) });
      notify('success', 'Personal profile saved.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleAvatar = async (file: File) => {
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      const res = await apiFetch<{ avatar_filename: string }>('/api/profile/avatar', { method: 'POST', body: fd });
      onAvatarUpdated(res.avatar_filename);
      notify('success', 'Profile picture updated.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  if (!profile || !userMeta) return <div className="surface-card"><SkeletonRows rows={6} /></div>;

  return (
    <div className="space-y-6">
      <SectionHeader title="My Profile" subtitle="Update personal details while official employment records remain administrator-controlled." />

      <div className="surface-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Avatar name={String(profile.full_name)} filename={profile.avatar_filename as string | null} size="xl" />
          <div>
            <h2 className="text-lg font-semibold text-[var(--text-main)]">{String(profile.full_name)}</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              <span className="font-mono-data">{String(profile.employee_code)}</span> · {String(profile.designation)} · {String(profile.department_name || 'Unassigned')}
            </p>
            <label className="inline-block mt-2 text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer">
              Change profile photo
              <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; if (f) void handleAvatar(f); }} />
            </label>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-xs">
          <div><span className="text-[var(--text-muted)] block">Role</span><span className="text-[var(--text-main)]">{userMeta.role_name}</span></div>
          <div><span className="text-[var(--text-muted)] block">Joined</span><span className="font-mono-data text-[var(--text-main)]">{String(profile.date_of_joining)}</span></div>
          <div><span className="text-[var(--text-muted)] block">Type</span><span className="text-[var(--text-main)]">{String(profile.employment_type)}</span></div>
          <div><span className="text-[var(--text-muted)] block">Location</span><span className="text-[var(--text-main)]">{String(profile.work_location)}</span></div>
        </div>
      </div>

      <form onSubmit={handleSave} className="surface-card p-6 space-y-5">
        <h3 className="text-sm font-semibold text-[var(--text-main)]">Personal Information</h3>
        <div className="grid sm:grid-cols-3 gap-4">
          <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} placeholder="Full name" className="input-field px-3 py-2 text-sm" />
          <input type="date" aria-label="Date of birth" value={form.date_of_birth} onChange={(e) => setForm({ ...form, date_of_birth: e.target.value })} className="input-field px-3 py-2 text-sm" />
          <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone number" className="input-field px-3 py-2 text-sm" />
          <input value={form.gender} onChange={(e) => setForm({ ...form, gender: e.target.value })} placeholder="Gender (optional)" className="input-field px-3 py-2 text-sm" />
          <input value={form.blood_group} onChange={(e) => setForm({ ...form, blood_group: e.target.value })} placeholder="Blood group (optional)" className="input-field px-3 py-2 text-sm" />
          <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} placeholder="City" className="input-field px-3 py-2 text-sm" />
          <input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} placeholder="State" className="input-field px-3 py-2 text-sm" />
          <input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} placeholder="Country" className="input-field px-3 py-2 text-sm" />
          <input value={form.emergency_contact_phone} onChange={(e) => setForm({ ...form, emergency_contact_phone: e.target.value })} placeholder="Emergency phone" className="input-field px-3 py-2 text-sm" />
        </div>
        <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Residential address" className="input-field w-full px-3 py-2 text-sm" />
        <textarea rows={3} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} placeholder="Short biography" className="input-field w-full p-3 text-sm" />
        <div className="grid sm:grid-cols-2 gap-4">
          <input value={form.skills} onChange={(e) => setForm({ ...form, skills: e.target.value })} placeholder="Skills (comma separated)" className="input-field px-3 py-2 text-sm" />
          <input value={form.interests} onChange={(e) => setForm({ ...form, interests: e.target.value })} placeholder="Interests (comma separated)" className="input-field px-3 py-2 text-sm" />
        </div>
        <div className="flex justify-end">
          <button type="submit" disabled={saving} className="btn-primary px-5 py-2 text-sm">
            {saving ? 'Saving...' : 'Save Personal Profile'}
          </button>
        </div>
      </form>
    </div>
  );
};

// --- EMPLOYEE ATTENDANCE ---
export const EmployeeAttendanceView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [view, setView] = useState<'table' | 'calendar'>('table');
  const [data, setData] = useState<{
    records: AttendanceItem[];
    isClockedIn: boolean;
    summary: {
      presentDays: number;
      lateDays: number;
      halfDays: number;
      leaveDays: number;
      absentDays: number;
      totalVerifiedMinutes: number;
      attendancePercentage: number;
    } | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<typeof data>(`/api/attendance/me?month=${month}`);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [month]);

  const byDate = new Map((data?.records || []).map((r) => [r.work_date, r]));
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();

  return (
    <div className="space-y-6">
      <SectionHeader
        title="My Attendance"
        subtitle="Verified work time is tracked separately from authentication sessions."
        actions={
          <div className="flex items-center gap-2">
            <input type="month" aria-label="Select attendance month" value={month} onChange={(e) => setMonth(e.target.value)} className="input-field px-3 py-1.5 text-sm" />
            <div className="flex items-center gap-1 p-1 surface-inset rounded-xl">
              <button type="button" onClick={() => setView('table')} className={`p-1.5 rounded-lg ${view === 'table' ? 'bg-[var(--bg-card)] text-[var(--text-main)]' : 'text-[var(--text-secondary)]'}`} aria-label="Table view">
                <List className="w-4 h-4" />
              </button>
              <button type="button" onClick={() => setView('calendar')} className={`p-1.5 rounded-lg ${view === 'calendar' ? 'bg-[var(--bg-card)] text-[var(--text-main)]' : 'text-[var(--text-secondary)]'}`} aria-label="Calendar view">
                <Calendar className="w-4 h-4" />
              </button>
            </div>
          </div>
        }
      />

      {data?.summary && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {[
            ['Rate', `${data.summary.attendancePercentage}%`],
            ['Present', data.summary.presentDays],
            ['Late', data.summary.lateDays],
            ['Leave', data.summary.leaveDays],
            ['Verified', formatMinutes(data.summary.totalVerifiedMinutes)],
          ].map(([k, v]) => (
            <div key={String(k)} className="surface-card p-4">
              <span className="text-xs text-[var(--text-secondary)]">{k}</span>
              <p className="text-xl font-semibold text-[var(--text-main)] mt-1 font-mono-data">{v}</p>
            </div>
          ))}
        </div>
      )}

      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : view === 'calendar' ? (
          <div className="p-5 grid grid-cols-2 sm:grid-cols-4 md:grid-cols-7 gap-2.5">
            {Array.from({ length: daysInMonth }).map((_, idx) => {
              const day = idx + 1;
              const iso = `${month}-${String(day).padStart(2, '0')}`;
              const rec = byDate.get(iso);
              return (
                <div key={iso} className="surface-inset p-3 min-h-[76px] flex flex-col justify-between">
                  <span className="text-xs font-mono-data text-[var(--text-muted)]">{day}</span>
                  {rec ? (
                    <StatusLabel status={rec.status} />
                  ) : (
                    <span className="text-[11px] text-[var(--text-muted)]">—</span>
                  )}
                </div>
              );
            })}
          </div>
        ) : !data || data.records.length === 0 ? (
          <EmptyState title="No attendance entries for this month" description="Records are created automatically when you log in or start a work session." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs text-[var(--text-secondary)]">
                  <th className="py-3 px-5">Date</th>
                  <th className="py-3 px-4">First Login</th>
                  <th className="py-3 px-4">Last Logout</th>
                  <th className="py-3 px-4">Verified Time</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5">Remarks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {data.records.map((r) => (
                  <tr key={r.id}>
                    <td className="py-3 px-5 font-mono-data text-xs">{r.work_date}</td>
                    <td className="py-3 px-4 font-mono-data text-xs">{formatShortTime(r.first_login_at)}</td>
                    <td className="py-3 px-4 font-mono-data text-xs text-[var(--text-secondary)]">{formatShortTime(r.last_logout_at)}</td>
                    <td className="py-3 px-4 font-mono-data text-xs">{formatMinutes(r.verified_work_minutes)}</td>
                    <td className="py-3 px-4"><StatusLabel status={r.status} /></td>
                    <td className="py-3 px-5 text-xs text-[var(--text-muted)]">{r.remarks || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

// --- EMPLOYEE ACHIEVEMENTS ---
export const EmployeeAchievementsView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<Array<{
    id: string;
    title: string;
    category: string;
    description: string;
    award_date: string;
    awarded_by_name: string;
    certificate_filename: string | null;
    badge_color: string;
    notes: string;
  }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<{ items: typeof items }>('/api/achievements/me')
      .then((r) => setItems(r.items))
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <SectionHeader title="Achievements & Recognition" subtitle="Badges and certificates awarded by your organization." />
      {loading ? (
        <div className="surface-card"><SkeletonRows rows={3} /></div>
      ) : items.length === 0 ? (
        <div className="surface-card"><EmptyState title="No achievements yet" description="Recognitions assigned by administration will appear here." /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((a) => (
            <div key={a.id} className="surface-card p-6 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-[var(--bg-inset)] flex items-center justify-center" style={{ color: a.badge_color }}>
                  <Award className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-[var(--text-main)]">{a.title}</h3>
                  <span className="text-xs text-[var(--text-muted)]">{a.category} · {a.award_date}</span>
                </div>
              </div>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{a.description}</p>
              {a.notes && <p className="text-xs text-[var(--text-muted)]">{a.notes}</p>}
              <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs text-[var(--text-muted)]">
                <span>By {a.awarded_by_name}</span>
                {a.certificate_filename && (
                  <button
                    type="button"
                    onClick={() => void downloadProtectedFile(`/api/uploads/certificate/${a.certificate_filename}`, a.certificate_filename!)}
                    className="text-[var(--accent-primary)] hover:underline"
                  >
                    Download Cert
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// --- EMPLOYEE LEAVE ---
export const EmployeeLeaveView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<Array<{
    id: string;
    leave_type: string;
    start_date: string;
    end_date: string;
    days_count: number;
    reason: string;
    status: string;
    review_note: string;
  }>>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ leave_type: 'Annual', start_date: new Date().toISOString().slice(0, 10), end_date: new Date().toISOString().slice(0, 10), reason: '' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: typeof items }>('/api/leave/me');
      setItems(res.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load leave history.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/leave', { method: 'POST', body: JSON.stringify(form) });
      notify('success', 'Leave request submitted for review.');
      setOpen(false);
      setForm({ ...form, reason: '' });
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to submit request.');
    }
  };

  const cancel = async (id: string) => {
    try {
      await apiFetch(`/api/leave/${id}/cancel`, { method: 'POST' });
      notify('info', 'Leave request cancelled.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to cancel request.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Leave Requests"
        subtitle="Submit time off requests and track approval status."
        actions={
          <button type="button" onClick={() => setOpen(true)} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> Request Leave
          </button>
        }
      />
      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={4} />
        ) : items.length === 0 ? (
          <EmptyState title="No leave requests submitted" description="Click Request Leave to submit your first request." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {items.map((l) => (
              <li key={l.id} className="px-6 py-4 flex items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5">
                    <span className="text-sm font-medium text-[var(--text-main)]">{l.leave_type}</span>
                    <StatusLabel status={l.status} />
                  </div>
                  <p className="text-xs font-mono-data text-[var(--text-secondary)] mt-0.5">
                    {l.start_date} → {l.end_date} ({l.days_count} day(s))
                  </p>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">{l.reason}{l.review_note ? ` · Note: ${l.review_note}` : ''}</p>
                </div>
                {l.status === 'Pending' && (
                  <button type="button" onClick={() => void cancel(l.id)} className="btn-secondary px-3 py-1.5 text-xs">
                    Cancel
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal open={open} title="Submit Leave Request" onClose={() => setOpen(false)} widthClass="max-w-md">
        <form onSubmit={submit} className="space-y-4">
          <select value={form.leave_type} onChange={(e) => setForm({ ...form, leave_type: e.target.value })} className="input-field w-full px-3 py-2 text-sm">
            {['Annual', 'Sick', 'Personal', 'Parental', 'Unpaid'].map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" required value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} className="input-field px-3 py-2 text-sm" />
            <input type="date" required value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} className="input-field px-3 py-2 text-sm" />
          </div>
          <textarea required rows={3} placeholder="Reason for leave..." value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className="input-field w-full p-3 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Submit</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// --- EMPLOYEE ACTIVITY, NOTIFICATIONS & SETTINGS ---
export const EmployeeActivityView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<Array<{ id: string; action: string; details: string; created_at: string; category: string }>>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiFetch<Paginated<typeof items[number]>>('/api/activity/me?page=1&pageSize=40')
      .then((r) => setItems(r.items))
      .catch((e) => notify('error', e.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6">
      <SectionHeader title="Activity History" subtitle="Timeline of your logins, attendance actions, profile changes, and updates." />
      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={5} />
        ) : items.length === 0 ? (
          <EmptyState title="No recorded activity" description="Your recent events will show here." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {items.map((a) => (
              <li key={a.id} className="px-6 py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[var(--text-main)]">{a.action}</p>
                  <p className="text-xs text-[var(--text-secondary)]">{a.details}</p>
                </div>
                <span className="text-xs font-mono-data text-[var(--text-muted)] shrink-0">{formatRelativeTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export const EmployeeNotificationsView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: NotificationItem[] }>('/api/notifications');
      setItems(res.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load notifications.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const markAll = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'POST' });
    notify('success', 'All notifications marked read.');
    await load();
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Notifications"
        subtitle="Stay informed on attendance corrections, leave decisions, awards, and announcements."
        actions={
          items.some((i) => !i.is_read) && (
            <button type="button" onClick={() => void markAll()} className="btn-secondary px-4 py-2 text-sm inline-flex items-center gap-1.5">
              <CheckCheck className="w-4 h-4" /> Mark All Read
            </button>
          )
        }
      />
      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={4} />
        ) : items.length === 0 ? (
          <EmptyState title="Inbox empty" description="No notifications at this time." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {items.map((n) => (
              <li key={n.id} className={`px-6 py-4 flex items-start justify-between gap-4 ${!n.is_read ? 'bg-[var(--accent-soft)]/35' : ''}`}>
                <div>
                  <p className="text-sm font-semibold text-[var(--text-main)]">{n.title}</p>
                  <p className="text-xs text-[var(--text-secondary)] mt-0.5">{n.message}</p>
                </div>
                <span className="text-xs font-mono-data text-[var(--text-muted)] shrink-0">{formatRelativeTime(n.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};

export const EmployeeSettingsView: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [form, setForm] = useState({ current_password: '', new_password: '', confirm_password: '' });
  const [saving, setSaving] = useState(false);

  const handleChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.new_password !== form.confirm_password) {
      notify('error', 'New passwords do not match.');
      return;
    }
    setSaving(true);
    try {
      await apiFetch('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: form.current_password,
          new_password: form.new_password,
        }),
      });
      notify('success', 'Password updated. All other sessions were revoked.');
      setForm({ current_password: '', new_password: '', confirm_password: '' });
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update password.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader title="Account Settings" subtitle="Update your password and invalidate any other active browser sessions." />
      <form onSubmit={handleChange} className="surface-card p-6 max-w-md space-y-4">
        <div className="flex items-center gap-2 text-sm font-semibold text-[var(--text-main)]">
          <Lock className="w-4 h-4 text-[var(--accent-primary)]" /> Change Password
        </div>
        <input type="password" required placeholder="Current password" value={form.current_password} onChange={(e) => setForm({ ...form, current_password: e.target.value })} className="input-field w-full px-3.5 py-2.5 text-sm" />
        <input type="password" required placeholder="New strong password (10+ chars)" value={form.new_password} onChange={(e) => setForm({ ...form, new_password: e.target.value })} className="input-field w-full px-3.5 py-2.5 text-sm" />
        <input type="password" required placeholder="Confirm new password" value={form.confirm_password} onChange={(e) => setForm({ ...form, confirm_password: e.target.value })} className="input-field w-full px-3.5 py-2.5 text-sm" />
        <button type="submit" disabled={saving} className="btn-primary px-5 py-2.5 text-sm w-full">
          {saving ? 'Updating...' : 'Update Password'}
        </button>
      </form>
    </div>
  );
};
