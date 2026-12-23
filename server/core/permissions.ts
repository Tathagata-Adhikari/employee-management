import crypto from 'crypto';
import type { PermissionRecord, RolePermissionRecord, RoleRecord } from '../types.ts';

export const PERMISSION_CATALOGUE: Array<{ key: string; module: string; description: string }> = [
  { key: 'dashboard.admin.view', module: 'Dashboard', description: 'Access the organization admin overview and metrics' },
  { key: 'employees.view', module: 'Employees', description: 'View employee directory and profiles' },
  { key: 'employees.manage', module: 'Employees', description: 'Create, edit, import, and deactivate employee accounts' },
  { key: 'employees.reset_password', module: 'Employees', description: 'Perform admin-assisted offline password resets' },
  { key: 'attendance.view_all', module: 'Attendance', description: 'View attendance records for all employees' },
  { key: 'attendance.edit', module: 'Attendance', description: 'Modify attendance records with mandatory audit log reason' },
  { key: 'departments.manage', module: 'Departments', description: 'Create, update, and remove departments' },
  { key: 'roles.manage', module: 'Roles & Permissions', description: 'Create roles, change assignments, and edit permission matrices' },
  { key: 'achievements.manage', module: 'Achievements', description: 'Create achievements, assign awards, and upload certificates' },
  { key: 'leave.manage', module: 'Leave', description: 'Review, approve, or reject employee leave requests' },
  { key: 'announcements.manage', module: 'Announcements', description: 'Create, pin, edit, and delete company announcements' },
  { key: 'reports.view', module: 'Reports', description: 'Generate and export CSV, Excel, and PDF reports' },
  { key: 'activity.view_all', module: 'Audit Logs', description: 'Inspect organization-wide activity and attendance audit logs' },
  { key: 'settings.manage', module: 'Settings', description: 'Configure company rules, working hours, timezone, and attendance policy' },
  { key: 'backups.manage', module: 'Backups', description: 'Create, verify, download, delete, and restore local JSON backups' },
  { key: 'self.profile.edit', module: 'Employee Portal', description: 'Edit own permitted personal profile fields' },
  { key: 'self.attendance.view', module: 'Employee Portal', description: 'View own attendance history and record work sessions' },
  { key: 'self.leave.submit', module: 'Employee Portal', description: 'Submit and cancel own leave requests' },
];

export const ADMIN_CAPABILITY_KEYS = [
  'dashboard.admin.view',
  'employees.view',
  'employees.manage',
  'employees.reset_password',
  'attendance.view_all',
  'attendance.edit',
  'departments.manage',
  'roles.manage',
  'achievements.manage',
  'leave.manage',
  'announcements.manage',
  'reports.view',
  'activity.view_all',
  'settings.manage',
  'backups.manage',
];

export function buildDefaultRbacRecords(): {
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  rolePermissions: RolePermissionRecord[];
} {
  const now = new Date().toISOString();

  const permissions: PermissionRecord[] = PERMISSION_CATALOGUE.map((p) => ({
    id: crypto.randomUUID(),
    key: p.key,
    module: p.module,
    description: p.description,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  }));

  const superAdminRole: RoleRecord = {
    id: 'role-super-admin',
    name: 'Super Administrator',
    slug: 'super_admin',
    description: 'Full unrestricted access to employees, policies, roles, audit logs, and backups.',
    is_system: true,
    is_super_admin: true,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const hrAdminRole: RoleRecord = {
    id: 'role-hr-admin',
    name: 'HR Administrator',
    slug: 'hr_admin',
    description: 'Manages employees, attendance corrections, leave approvals, announcements, and reports.',
    is_system: true,
    is_super_admin: false,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const managerRole: RoleRecord = {
    id: 'role-manager',
    name: 'Team Manager',
    slug: 'manager',
    description: 'Standard employee portal plus team attendance viewing and leave review visibility.',
    is_system: true,
    is_super_admin: false,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const employeeRole: RoleRecord = {
    id: 'role-employee',
    name: 'Employee',
    slug: 'employee',
    description: 'Access to personal dashboard, profile, attendance history, achievements, and leave requests.',
    is_system: true,
    is_super_admin: false,
    created_at: now,
    updated_at: now,
    deleted_at: null,
  };

  const grant = (roleId: string, keys: string[]): RolePermissionRecord[] =>
    keys.map((permission_key) => ({
      id: crypto.randomUUID(),
      role_id: roleId,
      permission_key,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    }));

  const rolePermissions: RolePermissionRecord[] = [
    ...grant(
      superAdminRole.id,
      PERMISSION_CATALOGUE.map((p) => p.key)
    ),
    ...grant(hrAdminRole.id, [
      'dashboard.admin.view',
      'employees.view',
      'employees.manage',
      'employees.reset_password',
      'attendance.view_all',
      'attendance.edit',
      'departments.manage',
      'achievements.manage',
      'leave.manage',
      'announcements.manage',
      'reports.view',
      'activity.view_all',
      'self.profile.edit',
      'self.attendance.view',
      'self.leave.submit',
    ]),
    ...grant(managerRole.id, [
      'self.profile.edit',
      'self.attendance.view',
      'self.leave.submit',
    ]),
    ...grant(employeeRole.id, [
      'self.profile.edit',
      'self.attendance.view',
      'self.leave.submit',
    ]),
  ];

  return {
    roles: [superAdminRole, hrAdminRole, managerRole, employeeRole],
    permissions,
    rolePermissions,
  };
}
