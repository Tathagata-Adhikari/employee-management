import React, { useEffect, useState } from 'react';
import {
  Plus,
  Upload,
  KeyRound,
  UserX,
  UserCheck,
  Edit3,
  Eye,
  ChevronLeft,
  ChevronRight,
  Copy,
} from 'lucide-react';
import { apiFetch } from '../../lib/api';
import type { DepartmentItem, EmployeeItem, Paginated } from '../../types';
import {
  Avatar,
  ConfirmDialog,
  EmptyState,
  Modal,
  SectionHeader,
  SkeletonRows,
  StatusLabel,
} from '../ui/Controls';

interface RoleOption {
  id: string;
  name: string;
  slug: string;
}

export const AdminEmployees: React.FC<{
  globalSearch: string;
  notify: (kind: 'success' | 'error' | 'info', msg: string) => void;
}> = ({ globalSearch, notify }) => {
  const [data, setData] = useState<Paginated<EmployeeItem> & { designations: string[] } | null>(null);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState(globalSearch);
  const [deptFilter, setDeptFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sortBy, setSortBy] = useState('full_name');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<EmployeeItem | null>(null);
  const [detailEmp, setDetailEmp] = useState<EmployeeItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [csvText, setCsvText] = useState('employee_code,full_name,email,designation,department,work_location\nEMP-2001,Nina Patel,nina.patel@company.local,Analyst,Operations,Headquarters');
  const [toggleTarget, setToggleTarget] = useState<EmployeeItem | null>(null);
  const [resetResult, setResetResult] = useState<{ name: string; value: string; mode: string } | null>(null);

  const [form, setForm] = useState({
    employee_code: '',
    full_name: '',
    email: '',
    designation: '',
    department_id: '',
    role_id: 'role-employee',
    user_type: 'employee',
    date_of_joining: new Date().toISOString().slice(0, 10),
    employment_type: 'Full-Time',
    work_location: 'Headquarters',
    phone: '',
    password: '',
  });
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setSearch(globalSearch);
    setPage(1);
  }, [globalSearch]);

  const loadMeta = async () => {
    try {
      const [dRes, rRes] = await Promise.all([
        apiFetch<{ items: DepartmentItem[] }>('/api/departments'),
        apiFetch<{ roles: RoleOption[] }>('/api/roles/options'),
      ]);
      setDepartments(dRes.items);
      setRoles(rRes.roles);
    } catch {
      // non-fatal
    }
  };

  const loadEmployees = async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        sortBy,
      });
      if (search.trim()) params.set('search', search.trim());
      if (deptFilter) params.set('department_id', deptFilter);
      if (statusFilter) params.set('status', statusFilter);
      const res = await apiFetch<Paginated<EmployeeItem> & { designations: string[] }>(`/api/employees?${params.toString()}`);
      setData(res);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load employees.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadMeta();
  }, []);

  useEffect(() => {
    void loadEmployees();
  }, [page, search, deptFilter, statusFilter, sortBy]);

  const openCreate = () => {
    setEditing(null);
    setForm({
      employee_code: `EMP-${Math.floor(1100 + Math.random() * 8000)}`,
      full_name: '',
      email: '',
      designation: '',
      department_id: departments[0]?.id || '',
      role_id: 'role-employee',
      user_type: 'employee',
      date_of_joining: new Date().toISOString().slice(0, 10),
      employment_type: 'Full-Time',
      work_location: 'Headquarters',
      phone: '',
      password: '',
    });
    setFormOpen(true);
  };

  const openEdit = (emp: EmployeeItem) => {
    setEditing(emp);
    setForm({
      employee_code: emp.employee_code,
      full_name: emp.full_name,
      email: emp.email,
      designation: emp.designation,
      department_id: emp.department_id || '',
      role_id: emp.role_id,
      user_type: emp.user_type,
      date_of_joining: emp.date_of_joining,
      employment_type: emp.employment_type,
      work_location: emp.work_location,
      phone: emp.phone || '',
      password: '',
    });
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (editing) {
        await apiFetch(`/api/employees/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            employee_code: form.employee_code,
            full_name: form.full_name,
            designation: form.designation,
            department_id: form.department_id || null,
            role_id: form.role_id,
            user_type: form.user_type,
            date_of_joining: form.date_of_joining,
            employment_type: form.employment_type,
            work_location: form.work_location,
            phone: form.phone,
          }),
        });
        notify('success', `Updated ${form.full_name}.`);
      } else {
        const res = await apiFetch<{ temporaryPassword: string | null }>('/api/employees', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        notify('success', `Added ${form.full_name} to the directory.`);
        if (res.temporaryPassword) {
          setResetResult({
            name: form.full_name,
            value: res.temporaryPassword,
            mode: 'Temporary Initial Password (shown once)',
          });
        }
      }
      setFormOpen(false);
      await loadEmployees();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save employee.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleActive = async () => {
    if (!toggleTarget) return;
    const nextStatus = toggleTarget.account_status === 'active' ? 'deactivated' : 'active';
    try {
      await apiFetch(`/api/employees/${toggleTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ account_status: nextStatus }),
      });
      notify('success', `${toggleTarget.full_name} marked ${nextStatus}.`);
      setToggleTarget(null);
      await loadEmployees();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update status.');
    }
  };

  const handleResetPassword = async (emp: EmployeeItem, mode: 'temporary' | 'token') => {
    try {
      const res = await apiFetch<{ temporaryPassword?: string; resetToken?: string }>(
        `/api/employees/${emp.id}/reset-password`,
        { method: 'POST', body: JSON.stringify({ mode }) }
      );
      setResetResult({
        name: emp.full_name,
        value: res.temporaryPassword || res.resetToken || '',
        mode: mode === 'token' ? 'One-Time Reset Token (expires in 2h)' : 'Temporary Password (share privately)',
      });
      notify('success', `Generated offline reset credential for ${emp.full_name}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to reset password.');
    }
  };

  const handleAvatarUpload = async (empId: string, file: File) => {
    const fd = new FormData();
    fd.append('avatar', file);
    try {
      await apiFetch(`/api/employees/${empId}/avatar`, { method: 'POST', body: fd });
      notify('success', 'Profile picture updated.');
      await loadEmployees();
      if (detailEmp?.id === empId) {
        const refreshed = await apiFetch<{ employee: EmployeeItem }>(`/api/employees/${empId}`);
        setDetailEmp(refreshed.employee);
      }
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Avatar upload failed.');
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ importedCount: number; errors: string[] }>('/api/employees/import', {
        method: 'POST',
        body: JSON.stringify({ csv: csvText }),
      });
      notify(
        res.importedCount > 0 ? 'success' : 'info',
        `Imported ${res.importedCount} employee(s).${res.errors.length ? ` ${res.errors.length} skipped.` : ''}`
      );
      setImportOpen(false);
      await loadEmployees();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'CSV import failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Employee Directory"
        subtitle={data ? `${data.total} total record(s) stored in local JSON.` : 'Manage employee accounts and employment details.'}
        actions={
          <>
            <button type="button" onClick={() => setImportOpen(true)} className="btn-secondary px-4 py-2 text-sm inline-flex items-center gap-2 whitespace-nowrap">
              <Upload className="w-4 h-4" /> Import CSV
            </button>
            <button type="button" onClick={openCreate} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2 whitespace-nowrap">
              <Plus className="w-4 h-4" /> Add Employee
            </button>
          </>
        }
      />

      {/* Filter Bar */}
      <div className="surface-card p-4 flex flex-wrap items-center gap-3">
        <input
          type="search"
          aria-label="Filter employees by name, ID, or email"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder="Search name, ID, or email..."
          className="input-field px-3.5 py-2 text-sm flex-1 min-w-[200px]"
        />
        <select
          aria-label="Filter by department"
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
          aria-label="Filter by account status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="input-field px-3 py-2 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="inactive">Inactive</option>
          <option value="deactivated">Deactivated</option>
        </select>
        <select
          aria-label="Sort employees"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
          className="input-field px-3 py-2 text-sm"
        >
          <option value="full_name">Sort: Name</option>
          <option value="employee_code">Sort: Employee ID</option>
          <option value="date_of_joining">Sort: Join Date</option>
          <option value="designation">Sort: Designation</option>
        </select>
      </div>

      {/* Directory Table */}
      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : !data || data.items.length === 0 ? (
          <EmptyState
            title="No matching employees"
            description="Adjust your search filters or add a new employee account."
            action={
              <button type="button" onClick={openCreate} className="btn-primary px-4 py-2 text-sm">
                Add Employee
              </button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
                  <th className="py-3 px-5">Employee</th>
                  <th className="py-3 px-4">ID</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Role</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
                {data.items.map((emp) => (
                  <tr key={emp.id} className="hover:bg-[var(--bg-inset)]/50 transition-colors">
                    <td className="py-3.5 px-5">
                      <div className="flex items-center gap-3 min-w-[200px]">
                        <Avatar name={emp.full_name} filename={emp.avatar_filename} size="sm" />
                        <div className="min-w-0">
                          <p className="font-medium text-[var(--text-main)] truncate">{emp.full_name}</p>
                          <p className="text-xs text-[var(--text-secondary)] truncate">{emp.designation}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-4 font-mono-data text-xs text-[var(--text-secondary)] whitespace-nowrap">
                      {emp.employee_code}
                    </td>
                    <td className="py-3.5 px-4 text-xs text-[var(--text-main)] whitespace-nowrap">{emp.department_name}</td>
                    <td className="py-3.5 px-4 text-xs text-[var(--text-secondary)] whitespace-nowrap">{emp.role_name}</td>
                    <td className="py-3.5 px-4">
                      <StatusLabel status={emp.account_status === 'active' ? 'Active' : 'Deactivated'} />
                    </td>
                    <td className="py-3.5 px-5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setDetailEmp(emp)}
                          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)]"
                          aria-label={`View profile for ${emp.full_name}`}
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(emp)}
                          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-main)] hover:bg-[var(--bg-card)]"
                          aria-label={`Edit ${emp.full_name}`}
                        >
                          <Edit3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetPassword(emp, 'temporary')}
                          className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--accent-primary)] hover:bg-[var(--bg-card)]"
                          aria-label={`Reset password for ${emp.full_name}`}
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setToggleTarget(emp)}
                          className={`p-2 rounded-lg hover:bg-[var(--bg-card)] ${
                            emp.account_status === 'active'
                              ? 'text-[var(--text-secondary)] hover:text-[var(--status-danger)]'
                              : 'text-[var(--status-success)]'
                          }`}
                          aria-label={
                            emp.account_status === 'active'
                              ? `Deactivate ${emp.full_name}`
                              : `Reactivate ${emp.full_name}`
                          }
                        >
                          {emp.account_status === 'active' ? (
                            <UserX className="w-4 h-4" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                        </button>
                      </div>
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
              Page {data.page} of {data.totalPages} · {data.total} employees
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

      {/* Add / Edit Employee Modal */}
      <Modal
        open={formOpen}
        title={editing ? `Edit ${editing.full_name}` : 'Add Employee Account'}
        subtitle="Official employment attributes are validated and persisted on the local server."
        onClose={() => setFormOpen(false)}
        widthClass="max-w-xl"
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="emp-code" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Employee ID
              </label>
              <input
                id="emp-code"
                required
                value={form.employee_code}
                onChange={(e) => setForm({ ...form, employee_code: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="emp-name" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Full Name
              </label>
              <input
                id="emp-name"
                required
                value={form.full_name}
                onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="emp-email" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Work Email
              </label>
              <input
                id="emp-email"
                type="email"
                required
                disabled={Boolean(editing)}
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="emp-designation" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Designation
              </label>
              <input
                id="emp-designation"
                required
                value={form.designation}
                onChange={(e) => setForm({ ...form, designation: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="emp-dept" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Department
              </label>
              <select
                id="emp-dept"
                value={form.department_id}
                onChange={(e) => setForm({ ...form, department_id: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              >
                <option value="">Unassigned</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="emp-role" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Assigned Role
              </label>
              <select
                id="emp-role"
                value={form.role_id}
                onChange={(e) => setForm({ ...form, role_id: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              >
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="emp-type" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Account Type
              </label>
              <select
                id="emp-type"
                value={form.user_type}
                onChange={(e) => setForm({ ...form, user_type: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              >
                <option value="employee">Employee</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
            <div>
              <label htmlFor="emp-joined" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Date of Joining
              </label>
              <input
                id="emp-joined"
                type="date"
                value={form.date_of_joining}
                onChange={(e) => setForm({ ...form, date_of_joining: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="emp-emp-type" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Employment
              </label>
              <select
                id="emp-emp-type"
                value={form.employment_type}
                onChange={(e) => setForm({ ...form, employment_type: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              >
                <option value="Full-Time">Full-Time</option>
                <option value="Part-Time">Part-Time</option>
                <option value="Contract">Contract</option>
                <option value="Intern">Intern</option>
              </select>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="emp-location" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Work Location
              </label>
              <input
                id="emp-location"
                value={form.work_location}
                onChange={(e) => setForm({ ...form, work_location: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="emp-phone" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Phone
              </label>
              <input
                id="emp-phone"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          {!editing && (
            <div>
              <label htmlFor="emp-pw" className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Initial Password (optional — leave blank to auto-generate)
              </label>
              <input
                id="emp-pw"
                type="password"
                value={form.password}
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                placeholder="10+ chars, upper, lower, digit, symbol"
                className="input-field w-full px-3 py-2 text-sm"
              />
            </div>
          )}

          <div className="flex justify-end gap-2.5 pt-3">
            <button type="button" onClick={() => setFormOpen(false)} className="btn-secondary px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary px-5 py-2 text-sm">
              {submitting ? 'Saving...' : editing ? 'Save Changes' : 'Create Account'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Employee Profile Detail Modal */}
      <Modal
        open={Boolean(detailEmp)}
        title={detailEmp?.full_name || 'Employee Profile'}
        subtitle={detailEmp ? `${detailEmp.employee_code} · ${detailEmp.designation}` : undefined}
        onClose={() => setDetailEmp(null)}
        widthClass="max-w-xl"
      >
        {detailEmp && (
          <div className="space-y-5">
            <div className="flex items-center gap-4">
              <Avatar name={detailEmp.full_name} filename={detailEmp.avatar_filename} size="xl" />
              <div className="space-y-1.5">
                <StatusLabel status={detailEmp.account_status === 'active' ? 'Active' : 'Deactivated'} />
                <p className="text-sm text-[var(--text-main)]">{detailEmp.email}</p>
                <label className="inline-block text-xs font-medium text-[var(--accent-primary)] hover:underline cursor-pointer">
                  Upload new profile photo
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleAvatarUpload(detailEmp.id, f);
                    }}
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4 text-sm pt-4 border-t border-[var(--border-subtle)]">
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Department</span>
                <span className="text-[var(--text-main)]">{detailEmp.department_name}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Role</span>
                <span className="text-[var(--text-main)]">{detailEmp.role_name}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Joined</span>
                <span className="text-[var(--text-main)] tabular-nums">{detailEmp.date_of_joining}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Location</span>
                <span className="text-[var(--text-main)]">{detailEmp.work_location}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Phone</span>
                <span className="text-[var(--text-main)]">{detailEmp.phone || '—'}</span>
              </div>
              <div>
                <span className="text-xs text-[var(--text-muted)] block">Employment</span>
                <span className="text-[var(--text-main)]">{detailEmp.employment_type}</span>
              </div>
            </div>

            {detailEmp.bio && (
              <div className="pt-4 border-t border-[var(--border-subtle)]">
                <span className="text-xs text-[var(--text-muted)] block mb-1">Biography</span>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">{detailEmp.bio}</p>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-3 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={() => handleResetPassword(detailEmp, 'token')}
                className="btn-secondary px-3.5 py-2 text-xs"
              >
                Issue One-Time Reset Token
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = detailEmp;
                  setDetailEmp(null);
                  openEdit(target);
                }}
                className="btn-primary px-4 py-2 text-xs"
              >
                Edit Employee
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Bulk CSV Import Modal */}
      <Modal
        open={importOpen}
        title="Bulk Import Employees (CSV)"
        subtitle="Required headers: employee_code, full_name, email, designation"
        onClose={() => setImportOpen(false)}
      >
        <form onSubmit={handleBulkImport} className="space-y-4">
          <textarea
            rows={7}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            className="input-field w-full p-3 text-xs font-mono-data"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setImportOpen(false)} className="btn-secondary px-4 py-2 text-sm">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="btn-primary px-4 py-2 text-sm">
              {submitting ? 'Importing...' : 'Run Import'}
            </button>
          </div>
        </form>
      </Modal>

      {/* One-time Reset Credential Reveal Modal */}
      <Modal
        open={Boolean(resetResult)}
        title={resetResult?.mode || 'Credential Issued'}
        subtitle={resetResult ? `Account: ${resetResult.name}` : undefined}
        onClose={() => setResetResult(null)}
        widthClass="max-w-md"
      >
        {resetResult && (
          <div className="space-y-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Copy this credential now and share it directly with the employee over a trusted local channel. Active sessions have been revoked.
            </p>
            <div className="surface-inset p-3.5 flex items-center justify-between gap-2">
              <code className="text-sm font-mono-data text-[var(--accent-primary)] break-all">{resetResult.value}</code>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(resetResult.value);
                  notify('info', 'Copied to clipboard.');
                }}
                className="btn-secondary p-2 shrink-0"
                aria-label="Copy credential"
              >
                <Copy className="w-4 h-4" />
              </button>
            </div>
            <button type="button" onClick={() => setResetResult(null)} className="btn-primary w-full py-2 text-sm">
              Done
            </button>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.account_status === 'active' ? 'Deactivate Employee Account' : 'Reactivate Employee Account'}
        description={
          toggleTarget?.account_status === 'active'
            ? `Deactivating ${toggleTarget?.full_name} immediately revokes their active sessions while preserving all attendance and audit records.`
            : `Reactivating ${toggleTarget?.full_name} allows them to sign in again.`
        }
        confirmLabel={toggleTarget?.account_status === 'active' ? 'Deactivate' : 'Reactivate'}
        danger={toggleTarget?.account_status === 'active'}
        onConfirm={handleToggleActive}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
};
