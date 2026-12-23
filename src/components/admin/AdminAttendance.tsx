import React, { useEffect, useState } from 'react';
import { Edit3, ChevronLeft, ChevronRight, History } from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { AttendanceItem, DepartmentItem, Paginated } from '../../types';
import { formatMinutes, formatShortTime } from '../../types';
import { Avatar, EmptyState, Modal, SectionHeader, SkeletonRows, StatusLabel } from '../ui/Controls';

interface AuditEntry {
  id: string;
  employee_name: string;
  employee_code: string;
  admin_name: string;
  previous_value: { status?: string; verified_work_minutes?: number; remarks?: string };
  updated_value: { status?: string; verified_work_minutes?: number; remarks?: string };
  reason: string;
  created_at: string;
}

export const AdminAttendance: React.FC<{
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}> = ({ notify }) => {
  const [tab, setTab] = useState<'records' | 'audit'>('records');
  const [data, setData] = useState<Paginated<AttendanceItem> | null>(null);
  const [auditData, setAuditData] = useState<Paginated<AuditEntry> | null>(null);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [monthFilter, setMonthFilter] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const [editing, setEditing] = useState<AttendanceItem | null>(null);
  const [editForm, setEditForm] = useState({
    status: 'Present',
    verified_work_minutes: 0,
    remarks: '',
    reason: '',
    approve_correction: true,
  });
  const [saving, setSaving] = useState(false);

  const loadRecords = async () => {
    setLoading(true);
    try {
      const p = new URLSearchParams({ page: String(page), pageSize: '15' });
      if (search.trim()) p.set('search', search.trim());
      if (dateFilter) p.set('date', dateFilter);
      if (monthFilter) p.set('month', monthFilter);
      if (deptFilter) p.set('department_id', deptFilter);
      if (statusFilter) p.set('status', statusFilter);
      const res = await apiFetch<Paginated<AttendanceItem>>(`/api/attendance?${p.toString()}`);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load attendance.');
    } finally {
      setLoading(false);
    }
  };

  const loadAudit = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<Paginated<AuditEntry>>('/api/attendance/audit?page=1&pageSize=30');
      setAuditData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load audit logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void apiFetch<{ items: DepartmentItem[] }>('/api/departments').then((r) => setDepartments(r.items)).catch(() => {});
  }, []);

  useEffect(() => {
    if (tab === 'records') void loadRecords();
    else void loadAudit();
  }, [tab, page, search, dateFilter, monthFilter, deptFilter, statusFilter]);

  const openEdit = (rec: AttendanceItem) => {
    setEditing(rec);
    setEditForm({
      status: rec.status,
      verified_work_minutes: rec.verified_work_minutes,
      remarks: rec.remarks || '',
      reason: '',
      approve_correction: true,
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setSaving(true);
    try {
      await apiFetch(`/api/attendance/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify(editForm),
      });
      notify('success', `Attendance updated and logged for ${editing.employee_name}.`);
      setEditing(null);
      await loadRecords();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update attendance.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Attendance Management"
        subtitle="Track authentication sessions, verified work hours, and immutable correction history."
        actions={
          <div className="flex items-center gap-1 p-1 surface-inset rounded-xl">
            <button
              type="button"
              onClick={() => setTab('records')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                tab === 'records' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-secondary)]'
              }`}
            >
              Daily Records
            </button>
            <button
              type="button"
              onClick={() => setTab('audit')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors inline-flex items-center gap-1.5 whitespace-nowrap ${
                tab === 'audit' ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-secondary)]'
              }`}
            >
              <History className="w-3.5 h-3.5" /> Audit History
            </button>
          </div>
        }
      />

      {tab === 'records' ? (
        <>
          <div className="surface-card p-4 flex flex-wrap items-center gap-3">
            <input
              type="search"
              aria-label="Search attendance by employee"
              placeholder="Search employee or ID..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="input-field px-3.5 py-2 text-sm flex-1 min-w-[180px]"
            />
            <input
              type="date"
              aria-label="Filter by exact date"
              value={dateFilter}
              onChange={(e) => {
                setDateFilter(e.target.value);
                setMonthFilter('');
                setPage(1);
              }}
              className="input-field px-3 py-2 text-sm"
            />
            <input
              type="month"
              aria-label="Filter by month"
              value={monthFilter}
              onChange={(e) => {
                setMonthFilter(e.target.value);
                setDateFilter('');
                setPage(1);
              }}
              className="input-field px-3 py-2 text-sm"
            />
            <select
              aria-label="Filter attendance by department"
              value={deptFilter}
              onChange={(e) => {
                setDeptFilter(e.target.value);
                setPage(1);
              }}
              className="input-field px-3 py-2 text-sm"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter attendance by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="input-field px-3 py-2 text-sm"
            >
              <option value="">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Late">Late</option>
              <option value="Half-day">Half-day</option>
              <option value="Absent">Absent</option>
              <option value="Leave">Leave</option>
              <option value="Incomplete">Incomplete</option>
              <option value="needs_review">Flagged for Review</option>
            </select>
          </div>

          <div className="surface-card overflow-hidden">
            {loading ? (
              <SkeletonRows rows={6} />
            ) : !data || data.items.length === 0 ? (
              <EmptyState title="No attendance records found" description="Try clearing filters or wait for employees to log in." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                      <th className="py-3 px-5">Date</th>
                      <th className="py-3 px-4">Employee</th>
                      <th className="py-3 px-4">First Login</th>
                      <th className="py-3 px-4">Last Logout</th>
                      <th className="py-3 px-4">Verified Time</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-5 text-right">Edit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
                    {data.items.map((rec) => (
                      <tr key={rec.id} className="hover:bg-[var(--bg-inset)]/50 transition-colors">
                        <td className="py-3 px-5 font-mono-data text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {rec.work_date}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2.5 min-w-[160px]">
                            <Avatar name={rec.employee_name || '?'} filename={rec.avatar_filename} size="sm" />
                            <div>
                              <p className="text-xs font-medium text-[var(--text-main)]">{rec.employee_name}</p>
                              <p className="text-[11px] text-[var(--text-muted)]">{rec.department_name}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono-data text-xs text-[var(--text-main)] whitespace-nowrap">
                          {formatShortTime(rec.first_login_at)}
                        </td>
                        <td className="py-3 px-4 font-mono-data text-xs text-[var(--text-secondary)] whitespace-nowrap">
                          {formatShortTime(rec.last_logout_at)}
                        </td>
                        <td className="py-3 px-4 font-mono-data text-xs text-[var(--text-main)] whitespace-nowrap">
                          {formatMinutes(rec.verified_work_minutes)}
                        </td>
                        <td className="py-3 px-4">
                          <StatusLabel status={rec.status} />
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => openEdit(rec)}
                            className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-1.5"
                            aria-label={`Correct attendance for ${rec.employee_name} on ${rec.work_date}`}
                          >
                            <Edit3 className="w-3.5 h-3.5" /> Correct
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {data && data.totalPages > 1 && (
              <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span className="tabular-nums">
                  Page {data.page} of {data.totalPages} · {data.total} entries
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => p - 1)}
                    className="btn-secondary p-1.5 disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    disabled={page >= data.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                    className="btn-secondary p-1.5 disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="surface-card overflow-hidden">
          {loading ? (
            <SkeletonRows rows={5} />
          ) : !auditData || auditData.items.length === 0 ? (
            <EmptyState
              title="No attendance corrections logged"
              description="Every administrator attendance update is permanently recorded here with before/after values and reason."
            />
          ) : (
            <ul className="divide-y divide-[var(--border-subtle)]">
              {auditData.items.map((a) => (
                <li key={a.id} className="px-6 py-4 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium text-[var(--text-main)]">
                      {a.employee_name} <span className="text-xs font-mono-data text-[var(--text-muted)]">({a.employee_code})</span>
                    </p>
                    <span className="text-xs font-mono-data text-[var(--text-muted)]">
                      {a.created_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    Changed by <strong className="text-[var(--text-main)]">{a.admin_name}</strong> ·{' '}
                    {String(a.previous_value.status || '—')} ({formatMinutes(Number(a.previous_value.verified_work_minutes || 0))}) →{' '}
                    <span className="text-[var(--accent-primary)]">
                      {String(a.updated_value.status || '—')} ({formatMinutes(Number(a.updated_value.verified_work_minutes || 0))})
                    </span>
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">Reason: {a.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <Modal
        open={Boolean(editing)}
        title="Correct Attendance Record"
        subtitle={editing ? `${editing.employee_name} · ${editing.work_date}` : undefined}
        onClose={() => setEditing(null)}
        widthClass="max-w-md"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="att-status" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Status
              </label>
              <select
                id="att-status"
                value={editForm.status}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              >
                {['Present', 'Late', 'Half-day', 'Absent', 'Leave', 'Holiday', 'Incomplete'].map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="att-mins" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Verified Minutes
              </label>
              <input
                id="att-mins"
                type="number"
                min={0}
                max={1440}
                value={editForm.verified_work_minutes}
                onChange={(e) => setEditForm({ ...editForm, verified_work_minutes: Number(e.target.value) })}
                className="input-field w-full px-3 py-2 text-sm font-mono-data"
              />
            </div>
          </div>

          <div>
            <label htmlFor="att-remarks" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Remarks
            </label>
            <input
              id="att-remarks"
              value={editForm.remarks}
              onChange={(e) => setEditForm({ ...editForm, remarks: e.target.value })}
              className="input-field w-full px-3 py-2 text-sm"
              placeholder="Optional note visible on record"
            />
          </div>

          <div>
            <label htmlFor="att-reason" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
              Audit Reason (required)
            </label>
            <textarea
              id="att-reason"
              required
              minLength={4}
              rows={3}
              value={editForm.reason}
              onChange={(e) => setEditForm({ ...editForm, reason: e.target.value })}
              className="input-field w-full p-3 text-sm"
              placeholder="Explain why this historical record is being modified..."
            />
          </div>

          <label className="flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <input
              type="checkbox"
              checked={editForm.approve_correction}
              onChange={(e) => setEditForm({ ...editForm, approve_correction: e.target.checked })}
              className="accent-[#8B9CFB]"
            />
            Clear review flag and approve correction
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="btn-secondary px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={saving} className="btn-primary px-4 py-2 text-sm">
              {saving ? 'Logging...' : 'Save & Record Audit'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
