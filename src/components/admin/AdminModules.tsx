import React, { useEffect, useState } from 'react';
import {
  Plus,
  Trash2,
  Award,
  FileDown,
  FileSpreadsheet,
  FileText,
  Check,
  X,
  Edit3,
  Upload,
} from 'lucide-react';
import { apiFetch, downloadProtectedFile } from '../../lib/api';
import type { DepartmentItem, EmployeeItem, Paginated } from '../../types';
import { ConfirmDialog, EmptyState, Modal, SectionHeader, SkeletonRows, StatusLabel } from '../ui/Controls';

type Notify = (kind: 'success' | 'error' | 'info', msg: string) => void;

// --- DEPARTMENTS ---
export const AdminDepartments: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DepartmentItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DepartmentItem | null>(null);
  const [form, setForm] = useState({ name: '', code: '', description: '', head_employee_id: '' });

  const load = async () => {
    setLoading(true);
    try {
      const [dRes, eRes] = await Promise.all([
        apiFetch<{ items: DepartmentItem[] }>('/api/departments'),
        apiFetch<Paginated<EmployeeItem>>('/api/employees?page=1&pageSize=200'),
      ]);
      setDepartments(dRes.items);
      setEmployees(eRes.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load departments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiFetch(`/api/departments/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify({ ...form, head_employee_id: form.head_employee_id || null }),
        });
        notify('success', `Updated ${form.name}.`);
      } else {
        await apiFetch('/api/departments', {
          method: 'POST',
          body: JSON.stringify({ ...form, head_employee_id: form.head_employee_id || null }),
        });
        notify('success', `Created department ${form.name}.`);
      }
      setModalOpen(false);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to save department.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/departments/${deleteTarget.id}`, { method: 'DELETE' });
      notify('success', `Deleted department ${deleteTarget.name}.`);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cannot delete department.');
      setDeleteTarget(null);
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Departments"
        subtitle="Organize teams, assign department heads, and track unit headcount."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditing(null);
              setForm({ name: '', code: '', description: '', head_employee_id: '' });
              setModalOpen(true);
            }}
            className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" /> New Department
          </button>
        }
      />

      {loading ? (
        <div className="surface-card">
          <SkeletonRows rows={4} />
        </div>
      ) : departments.length === 0 ? (
        <div className="surface-card">
          <EmptyState title="No departments configured" description="Create your first department to organize employee records." />
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {departments.map((d) => (
            <div key={d.id} className="surface-card p-5 flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-xs font-mono-data text-[var(--accent-primary)]">{d.code}</span>
                    <h3 className="text-base font-semibold text-[var(--text-main)] mt-0.5">{d.name}</h3>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(d);
                        setForm({
                          name: d.name,
                          code: d.code,
                          description: d.description,
                          head_employee_id: d.head_employee_id || '',
                        });
                        setModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:bg-[var(--bg-inset)]"
                      aria-label={`Edit ${d.name}`}
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(d)}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--status-danger)] hover:bg-[var(--bg-inset)]"
                      aria-label={`Delete ${d.name}`}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-2 leading-relaxed">{d.description || 'No description provided.'}</p>
              </div>
              <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs text-[var(--text-secondary)]">
                <span>Head: {d.head_name || 'Unassigned'}</span>
                <span className="font-mono-data text-[var(--text-main)]">{d.employee_count} member(s)</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={modalOpen} title={editing ? 'Edit Department' : 'Create Department'} onClose={() => setModalOpen(false)} widthClass="max-w-md">
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="dept-name" className="block text-xs text-[var(--text-secondary)] mb-1">Name</label>
              <input id="dept-name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
            </div>
            <div>
              <label htmlFor="dept-code" className="block text-xs text-[var(--text-secondary)] mb-1">Code</label>
              <input id="dept-code" required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className="input-field w-full px-3 py-2 text-sm font-mono-data" />
            </div>
          </div>
          <div>
            <label htmlFor="dept-head" className="block text-xs text-[var(--text-secondary)] mb-1">Department Head</label>
            <select id="dept-head" value={form.head_employee_id} onChange={(e) => setForm({ ...form, head_employee_id: e.target.value })} className="input-field w-full px-3 py-2 text-sm">
              <option value="">Unassigned</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dept-desc" className="block text-xs text-[var(--text-secondary)] mb-1">Description</label>
            <textarea id="dept-desc" rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field w-full p-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Save</button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete Department"
        description={`Remove "${deleteTarget?.name}"? Departments with active employees cannot be deleted until members are reassigned.`}
        confirmLabel="Delete"
        danger
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

// --- ROLES & PERMISSIONS ---
interface RoleDetail {
  id: string;
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  is_super_admin: boolean;
  permissions: string[];
  user_count: number;
}
interface PermissionDef {
  id: string;
  key: string;
  module: string;
  description: string;
}

export const AdminRoles: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [roles, setRoles] = useState<RoleDetail[]>([]);
  const [permissions, setPermissions] = useState<PermissionDef[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newRole, setNewRole] = useState({ name: '', description: '' });

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ roles: RoleDetail[]; permissions: PermissionDef[] }>('/api/roles');
      setRoles(res.roles);
      setPermissions(res.permissions);
      if (!selectedId && res.roles.length > 0) setSelectedId(res.roles[0].id);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load roles.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const selected = roles.find((r) => r.id === selectedId);

  const togglePerm = async (permKey: string) => {
    if (!selected || selected.is_super_admin) return;
    const has = selected.permissions.includes(permKey);
    const next = has ? selected.permissions.filter((k) => k !== permKey) : [...selected.permissions, permKey];
    try {
      await apiFetch(`/api/roles/${selected.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: next }),
      });
      setRoles((prev) => prev.map((r) => (r.id === selected.id ? { ...r, permissions: next } : r)));
      notify('success', `Updated permissions for ${selected.name}.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update permission.');
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ role: RoleDetail }>('/api/roles', {
        method: 'POST',
        body: JSON.stringify({ ...newRole, permissions: ['self.profile.edit', 'self.attendance.view', 'self.leave.submit'] }),
      });
      notify('success', `Created role "${newRole.name}".`);
      setCreateOpen(false);
      setNewRole({ name: '', description: '' });
      setSelectedId(res.role.id);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create role.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Roles & Access Control"
        subtitle="Server-enforced permissions checked on every protected API endpoint."
        actions={
          <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2">
            <Plus className="w-4 h-4" /> Create Role
          </button>
        }
      />

      {loading ? (
        <div className="surface-card"><SkeletonRows rows={5} /></div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="surface-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)]">
              Defined Roles ({roles.length})
            </div>
            <ul className="divide-y divide-[var(--border-subtle)]">
              {roles.map((r) => (
                <li key={r.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedId(r.id)}
                    className={`w-full text-left px-5 py-4 transition-colors ${
                      selectedId === r.id ? 'bg-[var(--accent-soft)]' : 'hover:bg-[var(--bg-inset)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-[var(--text-main)]">{r.name}</span>
                      <span className="text-xs font-mono-data text-[var(--text-muted)]">{r.user_count} user(s)</span>
                    </div>
                    <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-2">{r.description}</p>
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="lg:col-span-2 surface-card p-6">
            {!selected ? (
              <EmptyState title="Select a role" description="Choose a role from the left panel to review its permissions." />
            ) : (
              <div>
                <div className="flex items-center justify-between gap-4 pb-4 border-b border-[var(--border-subtle)]">
                  <div>
                    <h2 className="text-lg font-semibold text-[var(--text-main)]">{selected.name}</h2>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                      {selected.is_super_admin
                        ? 'Super Administrator always retains all capabilities to prevent lockout.'
                        : 'Permission updates take effect immediately and revoke active sessions for affected users.'}
                    </p>
                  </div>
                </div>
                <div className="divide-y divide-[var(--border-subtle)] mt-2">
                  {permissions.map((p) => {
                    const checked = selected.is_super_admin || selected.permissions.includes(p.key);
                    return (
                      <label
                        key={p.key}
                        className={`flex items-start justify-between gap-4 py-3 ${selected.is_super_admin ? 'opacity-75' : 'cursor-pointer'}`}
                      >
                        <div>
                          <span className="text-sm font-medium text-[var(--text-main)] block">
                            {p.module} <span className="text-xs font-mono-data text-[var(--text-muted)]">· {p.key}</span>
                          </span>
                          <span className="text-xs text-[var(--text-secondary)]">{p.description}</span>
                        </div>
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={selected.is_super_admin}
                          onChange={() => void togglePerm(p.key)}
                          className="mt-1 accent-[#8B9CFB] w-4 h-4 shrink-0"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <Modal open={createOpen} title="Create Custom Role" onClose={() => setCreateOpen(false)} widthClass="max-w-md">
        <form onSubmit={handleCreateRole} className="space-y-4">
          <div>
            <label htmlFor="role-name" className="block text-xs text-[var(--text-secondary)] mb-1">Role Name</label>
            <input id="role-name" required value={newRole.name} onChange={(e) => setNewRole({ ...newRole, name: e.target.value })} className="input-field w-full px-3 py-2 text-sm" placeholder="Payroll Reviewer" />
          </div>
          <div>
            <label htmlFor="role-desc" className="block text-xs text-[var(--text-secondary)] mb-1">Description</label>
            <textarea id="role-desc" rows={3} value={newRole.description} onChange={(e) => setNewRole({ ...newRole, description: e.target.value })} className="input-field w-full p-3 text-sm" />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Create Role</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// --- ACHIEVEMENTS ---
interface AchDef {
  id: string;
  title: string;
  category: string;
  description: string;
  badge_color: string;
}
interface AwardItem {
  id: string;
  employee_name: string;
  employee_code: string;
  title: string;
  category: string;
  award_date: string;
  awarded_by_name: string;
  certificate_filename: string | null;
  notes: string;
  badge_color: string;
}

export const AdminAchievements: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [catalog, setCatalog] = useState<AchDef[]>([]);
  const [awards, setAwards] = useState<AwardItem[]>([]);
  const [employees, setEmployees] = useState<EmployeeItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [assignOpen, setAssignOpen] = useState(false);
  const [achForm, setAchForm] = useState({ title: '', category: 'Excellence', description: '', badge_color: '#8B9CFB' });
  const [assignForm, setAssignForm] = useState({ employee_id: '', achievement_id: '', award_date: new Date().toISOString().slice(0, 10), notes: '' });
  const [certFile, setCertFile] = useState<File | null>(null);

  const load = async () => {
    setLoading(true);
    try {
      const [aRes, eRes] = await Promise.all([
        apiFetch<{ catalog: AchDef[]; awards: AwardItem[] }>('/api/achievements'),
        apiFetch<Paginated<EmployeeItem>>('/api/employees?page=1&pageSize=200'),
      ]);
      setCatalog(aRes.catalog);
      setAwards(aRes.awards);
      setEmployees(eRes.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load achievements.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/achievements', { method: 'POST', body: JSON.stringify(achForm) });
      notify('success', `Created achievement "${achForm.title}".`);
      setCreateOpen(false);
      setAchForm({ title: '', category: 'Excellence', description: '', badge_color: '#8B9CFB' });
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to create achievement.');
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    fd.append('employee_id', assignForm.employee_id);
    fd.append('achievement_id', assignForm.achievement_id);
    fd.append('award_date', assignForm.award_date);
    fd.append('notes', assignForm.notes);
    if (certFile) fd.append('certificate', certFile);
    try {
      await apiFetch('/api/achievements/assign', { method: 'POST', body: fd });
      notify('success', 'Achievement assigned and employee notified.');
      setAssignOpen(false);
      setCertFile(null);
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to assign achievement.');
    }
  };

  const handleSoftDelete = async (id: string) => {
    try {
      await apiFetch(`/api/achievements/awards/${id}`, { method: 'DELETE' });
      notify('success', 'Award soft-deleted and logged.');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to remove award.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Achievements & Recognition"
        subtitle="Manage badge definitions, assign awards, and attach local certificates."
        actions={
          <>
            <button type="button" onClick={() => setCreateOpen(true)} className="btn-secondary px-4 py-2 text-sm inline-flex items-center gap-2">
              <Plus className="w-4 h-4" /> New Badge
            </button>
            <button
              type="button"
              onClick={() => {
                setAssignForm({
                  employee_id: employees[0]?.id || '',
                  achievement_id: catalog[0]?.id || '',
                  award_date: new Date().toISOString().slice(0, 10),
                  notes: '',
                });
                setAssignOpen(true);
              }}
              className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2"
            >
              <Award className="w-4 h-4" /> Assign Award
            </button>
          </>
        }
      />

      {loading ? (
        <div className="surface-card"><SkeletonRows rows={5} /></div>
      ) : (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {catalog.map((c) => (
              <div key={c.id} className="surface-card p-5">
                <div className="flex items-center gap-3 mb-2">
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center bg-[var(--bg-inset)]" style={{ color: c.badge_color }}>
                    <Award className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--text-main)]">{c.title}</h3>
                    <span className="text-xs text-[var(--text-muted)]">{c.category}</span>
                  </div>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{c.description}</p>
              </div>
            ))}
          </div>

          <div className="surface-card overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--border-subtle)] text-sm font-semibold text-[var(--text-main)]">
              Award History ({awards.length})
            </div>
            {awards.length === 0 ? (
              <EmptyState title="No awards assigned yet" description="Assign an achievement to recognize employee contributions." />
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {awards.map((a) => (
                  <li key={a.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-sm font-medium text-[var(--text-main)]">
                        {a.title} <span className="text-xs text-[var(--text-secondary)]">→ {a.employee_name} ({a.employee_code})</span>
                      </p>
                      <p className="text-xs text-[var(--text-muted)] mt-0.5">
                        {a.award_date} · {a.category} · Awarded by {a.awarded_by_name}
                        {a.notes ? ` · ${a.notes}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {a.certificate_filename && (
                        <button
                          type="button"
                          onClick={() => void downloadProtectedFile(`/api/uploads/certificate/${a.certificate_filename}`, a.certificate_filename!)}
                          className="btn-secondary px-3 py-1.5 text-xs"
                        >
                          Certificate
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void handleSoftDelete(a.id)}
                        className="p-2 rounded-lg text-[var(--text-secondary)] hover:text-[var(--status-danger)]"
                        aria-label={`Remove ${a.title} from ${a.employee_name}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      <Modal open={createOpen} title="Create Achievement Definition" onClose={() => setCreateOpen(false)} widthClass="max-w-md">
        <form onSubmit={handleCreate} className="space-y-4">
          <input required placeholder="Achievement title" value={achForm.title} onChange={(e) => setAchForm({ ...achForm, title: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
          <div className="grid grid-cols-2 gap-3">
            <input required placeholder="Category" value={achForm.category} onChange={(e) => setAchForm({ ...achForm, category: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
            <input type="color" aria-label="Badge accent color" value={achForm.badge_color} onChange={(e) => setAchForm({ ...achForm, badge_color: e.target.value })} className="input-field w-full h-10 p-1" />
          </div>
          <textarea rows={3} placeholder="Description" value={achForm.description} onChange={(e) => setAchForm({ ...achForm, description: e.target.value })} className="input-field w-full p-3 text-sm" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Create</button>
          </div>
        </form>
      </Modal>

      <Modal open={assignOpen} title="Assign Achievement" onClose={() => setAssignOpen(false)} widthClass="max-w-md">
        <form onSubmit={handleAssign} className="space-y-4">
          <div>
            <label htmlFor="assign-emp" className="block text-xs text-[var(--text-secondary)] mb-1">Employee</label>
            <select id="assign-emp" required value={assignForm.employee_id} onChange={(e) => setAssignForm({ ...assignForm, employee_id: e.target.value })} className="input-field w-full px-3 py-2 text-sm">
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name} ({e.employee_code})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="assign-ach" className="block text-xs text-[var(--text-secondary)] mb-1">Achievement</label>
            <select id="assign-ach" required value={assignForm.achievement_id} onChange={(e) => setAssignForm({ ...assignForm, achievement_id: e.target.value })} className="input-field w-full px-3 py-2 text-sm">
              {catalog.map((c) => (
                <option key={c.id} value={c.id}>{c.title} ({c.category})</option>
              ))}
            </select>
          </div>
          <input type="date" value={assignForm.award_date} onChange={(e) => setAssignForm({ ...assignForm, award_date: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
          <input placeholder="Optional citation note" value={assignForm.notes} onChange={(e) => setAssignForm({ ...assignForm, notes: e.target.value })} className="input-field w-full px-3 py-2 text-sm" />
          <label className="surface-inset p-3 flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
            <Upload className="w-4 h-4 shrink-0" />
            <span className="truncate">{certFile ? certFile.name : 'Attach certificate (PDF, PNG, JPG — optional)'}</span>
            <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setCertFile(e.target.files?.[0] || null)} />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setAssignOpen(false)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Assign Award</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// --- LEAVE MANAGEMENT ---
interface LeaveItem {
  id: string;
  employee_name: string;
  employee_code: string;
  department_name: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: string;
  review_note: string;
  reviewed_by_name: string | null;
}

export const AdminLeave: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [items, setItems] = useState<LeaveItem[]>([]);
  const [filter, setFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState<{ item: LeaveItem; decision: 'Approved' | 'Rejected' } | null>(null);
  const [note, setNote] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ items: LeaveItem[] }>(`/api/leave${filter ? `?status=${filter}` : ''}`);
      setItems(res.items);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to load leave requests.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [filter]);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewing) return;
    try {
      await apiFetch(`/api/leave/${reviewing.item.id}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision: reviewing.decision, review_note: note }),
      });
      notify('success', `Marked request ${reviewing.decision}.`);
      setReviewing(null);
      setNote('');
      await load();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to update leave request.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Leave Management"
        subtitle="Review, approve, or reject employee time-off requests."
        actions={
          <div className="flex items-center gap-1 p-1 surface-inset rounded-xl">
            {['', 'Pending', 'Approved', 'Rejected'].map((st) => (
              <button
                key={st || 'all'}
                type="button"
                onClick={() => setFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap ${
                  filter === st ? 'bg-[var(--bg-card)] text-[var(--text-main)] shadow-sm' : 'text-[var(--text-secondary)]'
                }`}
              >
                {st || 'All'}
              </button>
            ))}
          </div>
        }
      />

      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={5} />
        ) : items.length === 0 ? (
          <EmptyState title="No leave requests" description="Employee time-off submissions will appear here." />
        ) : (
          <ul className="divide-y divide-[var(--border-subtle)]">
            {items.map((l) => (
              <li key={l.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-[var(--text-main)]">{l.employee_name}</span>
                    <span className="text-xs text-[var(--text-muted)]">· {l.department_name}</span>
                    <StatusLabel status={l.status} />
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] font-mono-data">
                    {l.leave_type} · {l.start_date} → {l.end_date} ({l.days_count} day(s))
                  </p>
                  <p className="text-xs text-[var(--text-muted)]">{l.reason}</p>
                </div>
                {l.status === 'Pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setReviewing({ item: l, decision: 'Approved' })}
                      className="btn-primary px-3.5 py-1.5 text-xs inline-flex items-center gap-1"
                    >
                      <Check className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => setReviewing({ item: l, decision: 'Rejected' })}
                      className="btn-secondary px-3.5 py-1.5 text-xs inline-flex items-center gap-1 text-[var(--status-danger)]"
                    >
                      <X className="w-3.5 h-3.5" /> Reject
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal
        open={Boolean(reviewing)}
        title={`${reviewing?.decision || ''} Leave Request`}
        subtitle={reviewing ? `${reviewing.item.employee_name} · ${reviewing.item.start_date} to ${reviewing.item.end_date}` : undefined}
        onClose={() => setReviewing(null)}
        widthClass="max-w-md"
      >
        <form onSubmit={submitReview} className="space-y-4">
          <textarea
            rows={3}
            placeholder="Optional review note sent to employee..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="input-field w-full p-3 text-sm"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setReviewing(null)} className="btn-secondary px-4 py-2 text-sm">Cancel</button>
            <button type="submit" className="btn-primary px-4 py-2 text-sm">Confirm {reviewing?.decision}</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

// --- REPORTS & EXPORTS ---
interface ReportData {
  title: string;
  subtitle: string;
  generatedAt: string;
  columns: Array<{ key: string; label: string }>;
  rows: Array<Record<string, string | number | null>>;
}

export const AdminReports: React.FC<{ notify: Notify }> = ({ notify }) => {
  const [reportType, setReportType] = useState('monthly');
  const [startDate, setStartDate] = useState(() => `${new Date().toISOString().slice(0, 7)}-01`);
  const [endDate, setEndDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [deptId, setDeptId] = useState('');
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);

  const buildUrl = (format: string) => {
    const p = new URLSearchParams({ format, start_date: startDate, end_date: endDate });
    if (deptId) p.set('department_id', deptId);
    return `/api/reports/${reportType}?${p.toString()}`;
  };

  const loadPreview = async () => {
    setLoading(true);
    try {
      const data = await apiFetch<ReportData>(buildUrl('json'));
      setReport(data);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to build report.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void apiFetch<{ items: DepartmentItem[] }>('/api/departments').then((r) => setDepartments(r.items)).catch(() => {});
  }, []);

  useEffect(() => {
    void loadPreview();
  }, [reportType, startDate, endDate, deptId]);

  const handleExport = async (fmt: 'csv' | 'xlsx' | 'pdf') => {
    try {
      await downloadProtectedFile(buildUrl(fmt), `meridian-${reportType}-${startDate}.${fmt}`);
      notify('success', `Downloaded ${fmt.toUpperCase()} report.`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Export failed.');
    }
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        title="Reports & Analytics"
        subtitle="Generate authorized server-side exports in CSV, Excel (.xlsx), or PDF."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <button type="button" onClick={() => void handleExport('csv')} className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5">
              <FileDown className="w-4 h-4" /> CSV
            </button>
            <button type="button" onClick={() => void handleExport('xlsx')} className="btn-secondary px-3.5 py-2 text-xs inline-flex items-center gap-1.5">
              <FileSpreadsheet className="w-4 h-4" /> Excel (.xlsx)
            </button>
            <button type="button" onClick={() => void handleExport('pdf')} className="btn-primary px-3.5 py-2 text-xs inline-flex items-center gap-1.5">
              <FileText className="w-4 h-4" /> PDF
            </button>
          </div>
        }
      />

      <div className="surface-card p-4 flex flex-wrap items-center gap-3">
        <select aria-label="Report type" value={reportType} onChange={(e) => setReportType(e.target.value)} className="input-field px-3 py-2 text-sm">
          <option value="daily">Daily Attendance</option>
          <option value="weekly">Weekly Attendance</option>
          <option value="monthly">Monthly Attendance</option>
          <option value="department">Department Summary</option>
          <option value="late">Late Arrivals</option>
          <option value="absence">Absence Report</option>
          <option value="hours">Working Hours</option>
          <option value="achievements">Achievements & Recognition</option>
        </select>
        <input type="date" aria-label="Start date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="input-field px-3 py-2 text-sm" />
        <input type="date" aria-label="End date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="input-field px-3 py-2 text-sm" />
        <select aria-label="Filter report department" value={deptId} onChange={(e) => setDeptId(e.target.value)} className="input-field px-3 py-2 text-sm">
          <option value="">All Departments</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>{d.name}</option>
          ))}
        </select>
      </div>

      <div className="surface-card overflow-hidden">
        {loading ? (
          <SkeletonRows rows={6} />
        ) : !report || report.rows.length === 0 ? (
          <EmptyState title="No records match this report" description="Broaden your date range or clear department filters." />
        ) : (
          <>
            <div className="px-6 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-4">
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-main)]">{report.title}</h2>
                <p className="text-xs text-[var(--text-secondary)]">{report.subtitle} · {report.rows.length} row(s)</p>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                    {report.columns.map((c) => (
                      <th key={c.key} className="py-3 px-4 whitespace-nowrap font-medium">{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {report.rows.slice(0, 100).map((row, idx) => (
                    <tr key={idx} className="hover:bg-[var(--bg-inset)]/40">
                      {report.columns.map((c) => (
                        <td key={c.key} className="py-2.5 px-4 whitespace-nowrap font-mono-data text-[var(--text-main)]">
                          {String(row[c.key] ?? '—')}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
