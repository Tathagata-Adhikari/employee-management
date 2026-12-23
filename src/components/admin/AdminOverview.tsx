import React, { useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, Gift } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import { formatRelativeTime } from '../../types';
import { Avatar, EmptyState, SectionHeader, SkeletonRows } from '../ui/Controls';
import { AttendanceTrendChart, DepartmentDistributionChart } from '../ui/Charts';

interface AdminDashboardData {
  today: string;
  timezone: string;
  metrics: {
    totalEmployees: number;
    activeEmployees: number;
    inactiveEmployees: number;
    presentToday: number;
    absentToday: number;
    currentlyLoggedIn: number;
    lateToday: number;
    onLeaveToday: number;
    avgAttendancePercentage: number;
    incompleteRecords: number;
    pendingLeaves: number;
    openSessions: number;
  };
  charts: {
    attendanceTrend: { labels: string[]; present: number[]; late: number[]; absent: number[] };
    departmentDistribution: Array<{ id: string; name: string; code: string; count: number }>;
  };
  recentActivities: Array<{
    id: string;
    actor_name: string;
    action: string;
    details: string;
    category: string;
    created_at: string;
  }>;
  recentlyAdded: Array<{
    id: string;
    employee_code: string;
    full_name: string;
    designation: string;
    avatar_filename: string | null;
    department_name: string;
    date_of_joining: string;
  }>;
  reminders: {
    birthdays: Array<{ id: string; name: string; date: string }>;
    anniversaries: Array<{ id: string; name: string; date: string }>;
  };
  storageWarnings: Array<{ collection: string; error?: string; quarantinedFile?: string }>;
}

export const AdminOverview: React.FC<{
  isDark: boolean;
  onNavigate: (section: string) => void;
}> = ({ isDark, onNavigate }) => {
  const [rangeDays, setRangeDays] = useState(14);
  const [data, setData] = useState<AdminDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async (days: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<AdminDashboardData>(`/api/dashboard/admin?days=${days}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(rangeDays);
  }, [rangeDays]);

  if (loading && !data) {
    return (
      <div>
        <SectionHeader title="Organization Overview" subtitle="Live metrics calculated from local JSON records." />
        <div className="surface-card">
          <SkeletonRows rows={6} />
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="surface-card p-8 text-center">
        <p className="text-sm text-[var(--status-danger)]">{error || 'Unable to load dashboard.'}</p>
        <button type="button" onClick={() => void load(rangeDays)} className="btn-secondary px-4 py-2 text-sm mt-4">
          Retry
        </button>
      </div>
    );
  }

  const m = data.metrics;
  const kpis = [
    { label: 'Active Employees', value: `${m.activeEmployees}`, note: `${m.totalEmployees} total · ${m.inactiveEmployees} inactive` },
    { label: 'Present Today', value: `${m.presentToday}`, note: `${m.lateToday} late · ${m.onLeaveToday} on leave` },
    { label: 'Absent Today', value: `${m.absentToday}`, note: `${m.currentlyLoggedIn} active session(s)` },
    { label: 'Avg Attendance', value: `${m.avgAttendancePercentage}%`, note: `${m.incompleteRecords} flagged for review` },
  ];

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Organization Overview"
        subtitle={`${data.today} · ${data.timezone} · ${m.pendingLeaves} pending leave request(s)`}
        actions={
          <div className="flex items-center gap-1 p-1 surface-inset rounded-xl">
            {[7, 14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setRangeDays(d)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  rangeDays === d
                    ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-main)]'
                }`}
              >
                {d} Days
              </button>
            ))}
          </div>
        }
      />

      {data.storageWarnings.length > 0 && (
        <div role="alert" className="surface-card p-4 border border-[var(--status-danger)]/40 flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-[var(--status-danger)] shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold text-[var(--status-danger)]">Storage Integrity Alert</p>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Quarantined collection(s): {data.storageWarnings.map((w) => w.collection).join(', ')}. Writes are blocked to protect data. Inspect Settings or restore a verified backup.
            </p>
          </div>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpis.map((k) => (
          <div key={k.label} className="surface-card p-5">
            <span className="text-xs font-medium text-[var(--text-secondary)]">{k.label}</span>
            <p className="text-3xl font-semibold tracking-tight text-[var(--text-main)] mt-2 tabular-nums">
              {k.value}
            </p>
            <p className="text-xs text-[var(--text-muted)] mt-1.5">{k.note}</p>
          </div>
        ))}
      </div>

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 surface-card p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-main)]">Attendance Trend</h2>
              <p className="text-xs text-[var(--text-secondary)]">Daily presence, late arrivals, and absences</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              className="text-xs font-medium text-[var(--accent-primary)] inline-flex items-center gap-1 hover:underline"
            >
              Manage <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          {data.charts.attendanceTrend.labels.length === 0 ? (
            <EmptyState title="No attendance recorded yet" description="Daily chart points appear as employees sign in or attendance entries are added." />
          ) : (
            <AttendanceTrendChart
              labels={data.charts.attendanceTrend.labels}
              present={data.charts.attendanceTrend.present}
              late={data.charts.attendanceTrend.late}
              absent={data.charts.attendanceTrend.absent}
              isDark={isDark}
            />
          )}
        </div>

        <div className="surface-card p-6">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-base font-semibold text-[var(--text-main)]">Department Headcount</h2>
              <p className="text-xs text-[var(--text-secondary)]">Active employees by unit</p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('departments')}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              View
            </button>
          </div>
          {data.charts.departmentDistribution.every((d) => d.count === 0) ? (
            <EmptyState title="No department members" description="Create departments and assign employees to see headcount distribution." />
          ) : (
            <DepartmentDistributionChart items={data.charts.departmentDistribution} isDark={isDark} />
          )}
        </div>
      </div>

      {/* Reminders Banner */}
      {(data.reminders.birthdays.length > 0 || data.reminders.anniversaries.length > 0) && (
        <div className="surface-card p-4 flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-[var(--accent-secondary)]">
            <Gift className="w-4 h-4" />
            Today&apos;s Milestones
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--text-secondary)]">
            {data.reminders.birthdays.map((b) => (
              <span key={b.id}>{b.name} · Birthday</span>
            ))}
            {data.reminders.anniversaries.map((a) => (
              <span key={a.id}>{a.name} · Work Anniversary</span>
            ))}
          </div>
        </div>
      )}

      {/* Recent Activity & New Employees */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="surface-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-main)]">Recent Activity</h2>
            <button
              type="button"
              onClick={() => onNavigate('activity')}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              Full Audit Log
            </button>
          </div>
          {data.recentActivities.length === 0 ? (
            <EmptyState title="No activity yet" description="Authentication and management actions will appear here." />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.recentActivities.slice(0, 6).map((act) => (
                <li key={act.id} className="px-6 py-3.5 flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[var(--text-main)] truncate">{act.action}</p>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                      {act.actor_name} · {act.details}
                    </p>
                  </div>
                  <span className="text-xs text-[var(--text-muted)] shrink-0 tabular-nums">
                    {formatRelativeTime(act.created_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="surface-card overflow-hidden">
          <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between">
            <h2 className="text-base font-semibold text-[var(--text-main)]">Recently Added Employees</h2>
            <button
              type="button"
              onClick={() => onNavigate('employees')}
              className="text-xs font-medium text-[var(--accent-primary)] hover:underline"
            >
              Directory
            </button>
          </div>
          {data.recentlyAdded.length === 0 ? (
            <EmptyState title="No employees yet" description="Add your first employee account from the Employees directory." />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {data.recentlyAdded.map((emp) => (
                <li key={emp.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar name={emp.full_name} filename={emp.avatar_filename} size="sm" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[var(--text-main)] truncate">{emp.full_name}</p>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {emp.designation} · {emp.department_name}
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono-data text-[var(--text-muted)] shrink-0">
                    {emp.employee_code}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};
