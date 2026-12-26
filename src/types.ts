export interface SessionUser {
  id: string;
  email: string;
  user_type: 'admin' | 'employee';
  status: 'active' | 'inactive' | 'deactivated';
  role_id: string;
  role_name: string;
  role_slug: string;
  is_super_admin: boolean;
  permissions: string[];
  employee_id: string | null;
  must_change_password: boolean;
  last_login_at: string | null;
  profile: {
    id: string;
    employee_code: string;
    full_name: string;
    avatar_filename: string | null;
    designation: string;
    department_id: string | null;
    department_name: string | null;
    date_of_joining: string;
    employment_type: string;
    work_location: string;
  } | null;
}

export interface CompanyInfo {
  name: string;
  tagline: string;
  timezone: string;
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  message: string;
  color?: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  title: string;
  message: string;
  category: string;
  is_read: boolean;
  read_at: string | null;
  link_section: string | null;
  created_at: string;
}

export interface DepartmentItem {
  id: string;
  name: string;
  code: string;
  description: string;
  head_employee_id: string | null;
  head_name: string | null;
  employee_count: number;
  active_count: number;
}

export interface EmployeeItem {
  id: string;
  user_id: string;
  employee_code: string;
  full_name: string;
  avatar_filename: string | null;
  date_of_birth: string | null;
  gender: string | null;
  blood_group: string | null;
  phone: string | null;
  email: string;
  address: string | null;
  city: string | null;
  state: string | null;
  country: string | null;
  emergency_contact_name: string | null;
  emergency_contact_phone: string | null;
  designation: string;
  department_id: string | null;
  department_name: string;
  role_id: string;
  role_name: string;
  user_type: 'admin' | 'employee';
  account_status: 'active' | 'inactive' | 'deactivated';
  date_of_joining: string;
  employment_type: 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern';
  reporting_manager_id: string | null;
  reporting_manager_name: string | null;
  work_location: string;
  bio: string;
  skills: string[];
  interests: string[];
  experience: string;
  last_login_at: string | null;
}

export interface AttendanceItem {
  id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  avatar_filename?: string | null;
  department_id?: string | null;
  department_name?: string;
  work_date: string;
  status: 'Present' | 'Late' | 'Half-day' | 'Absent' | 'Leave' | 'Holiday' | 'Incomplete';
  first_login_at: string | null;
  last_logout_at: string | null;
  auth_duration_minutes: number;
  verified_work_minutes: number;
  is_incomplete: boolean;
  needs_review: boolean;
  remarks: string;
  modified_by: string | null;
  updated_at: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export function formatMinutes(mins: number): string {
  const safe = Math.max(0, Math.round(mins || 0));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

export function formatShortTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatRelativeTime(iso: string | null): string {
  if (!iso) return '—';
  const ms = Date.now() - Date.parse(iso);
  if (Number.isNaN(ms)) return iso.slice(0, 10);
  const mins = Math.floor(ms / 60_000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return iso.slice(0, 10);
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
