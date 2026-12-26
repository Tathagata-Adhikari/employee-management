export type CollectionName =
  | 'users'
  | 'employee_profiles'
  | 'departments'
  | 'roles'
  | 'permissions'
  | 'role_permissions'
  | 'attendance'
  | 'attendance_sessions'
  | 'attendance_audit_logs'
  | 'achievements'
  | 'employee_achievements'
  | 'notifications'
  | 'activity_logs'
  | 'leave_requests'
  | 'announcements'
  | 'company_settings'
  | 'password_reset_tokens'
  | 'sessions'
  | 'chat_messages'
  | 'chat_rooms'
  | 'schema_version';

export interface BaseRecord {
  id: string;
  created_at: string;
  updated_at: string;
  deleted_at?: string | null;
}

export type UserType = 'admin' | 'employee';
export type AccountStatus = 'active' | 'inactive' | 'deactivated';

export interface UserRecord extends BaseRecord {
  email: string;
  password_hash: string;
  user_type: UserType;
  role_id: string;
  employee_id: string | null;
  status: AccountStatus;
  last_login_at: string | null;
  failed_login_attempts: number;
  locked_until: string | null;
  must_change_password: boolean;
  password_changed_at: string;
}

export interface EmployeeProfileRecord extends BaseRecord {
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
  date_of_joining: string;
  employment_type: 'Full-Time' | 'Part-Time' | 'Contract' | 'Intern';
  reporting_manager_id: string | null;
  work_location: string;
  bio: string;
  skills: string[];
  interests: string[];
  experience: string;
}

export interface DepartmentRecord extends BaseRecord {
  name: string;
  code: string;
  description: string;
  head_employee_id: string | null;
}

export interface RoleRecord extends BaseRecord {
  name: string;
  slug: string;
  description: string;
  is_system: boolean;
  is_super_admin: boolean;
}

export interface PermissionRecord extends BaseRecord {
  key: string;
  module: string;
  description: string;
}

export interface RolePermissionRecord extends BaseRecord {
  role_id: string;
  permission_key: string;
}

export type AttendanceStatus =
  | 'Present'
  | 'Late'
  | 'Half-day'
  | 'Absent'
  | 'Leave'
  | 'Holiday'
  | 'Incomplete';

export interface AttendanceRecord extends BaseRecord {
  employee_id: string;
  user_id: string;
  work_date: string; // YYYY-MM-DD in company timezone
  status: AttendanceStatus;
  first_login_at: string | null;
  last_logout_at: string | null;
  auth_duration_minutes: number;
  verified_work_minutes: number;
  is_incomplete: boolean;
  needs_review: boolean;
  remarks: string;
  modified_by: string | null;
}

export interface AttendanceSessionRecord extends BaseRecord {
  attendance_id: string;
  employee_id: string;
  user_id: string;
  session_id: string;
  work_date: string;
  login_at: string;
  logout_at: string | null;
  duration_minutes: number;
  source: 'auth' | 'manual_clock' | 'admin_correction';
  is_verified_work: boolean;
  status: 'open' | 'closed' | 'incomplete';
}

export interface AttendanceAuditLogRecord extends BaseRecord {
  attendance_id: string;
  employee_id: string;
  admin_user_id: string;
  admin_name: string;
  previous_value: Record<string, unknown>;
  updated_value: Record<string, unknown>;
  reason: string;
}

export interface AchievementRecord extends BaseRecord {
  title: string;
  category: string;
  description: string;
  badge_icon: string;
  badge_color: string;
}

export interface EmployeeAchievementRecord extends BaseRecord {
  employee_id: string;
  achievement_id: string;
  award_date: string;
  awarded_by_user_id: string;
  awarded_by_name: string;
  certificate_filename: string | null;
  notes: string;
}

export interface NotificationRecord extends BaseRecord {
  user_id: string;
  title: string;
  message: string;
  category: 'attendance' | 'leave' | 'achievement' | 'announcement' | 'security' | 'system';
  is_read: boolean;
  read_at: string | null;
  link_section: string | null;
}

export interface ActivityLogRecord extends BaseRecord {
  actor_user_id: string | null;
  actor_name: string;
  target_employee_id: string | null;
  action: string;
  category: 'auth' | 'employee' | 'attendance' | 'role' | 'department' | 'leave' | 'achievement' | 'backup' | 'settings' | 'profile';
  details: string;
  ip_address: string | null;
}

export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled';

export interface LeaveRequestRecord extends BaseRecord {
  employee_id: string;
  user_id: string;
  leave_type: 'Annual' | 'Sick' | 'Personal' | 'Parental' | 'Unpaid';
  start_date: string;
  end_date: string;
  days_count: number;
  reason: string;
  status: LeaveStatus;
  reviewed_by_user_id: string | null;
  reviewed_by_name: string | null;
  reviewed_at: string | null;
  review_note: string;
}

export interface AnnouncementRecord extends BaseRecord {
  title: string;
  content: string;
  priority: 'normal' | 'important' | 'urgent';
  author_user_id: string;
  author_name: string;
  pinned: boolean;
  expires_at: string | null;
}

export interface CompanySettingsRecord extends BaseRecord {
  company_name: string;
  company_tagline: string;
  timezone: string;
  work_start_time: string; // HH:mm
  work_end_time: string;   // HH:mm
  late_grace_minutes: number;
  half_day_threshold_minutes: number;
  full_day_threshold_minutes: number;
  weekly_holidays: number[]; // 0 = Sun, 6 = Sat
  mark_present_on_login: boolean;
  require_logout_for_completion: boolean;
  session_idle_minutes: number;
  backup_retention_count: number;
  auto_backup_interval_hours: number;
  allow_overnight_shifts: boolean;
  last_reminder_run_date: string | null;
  last_auto_backup_at: string | null;
}

export interface PasswordResetTokenRecord extends BaseRecord {
  user_id: string;
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_by_user_id: string | null;
}

export interface SessionRecord extends BaseRecord {
  user_id: string;
  token_hash: string;
  csrf_token: string;
  expires_at: string;
  last_active_at: string;
  user_agent: string;
  ip_address: string;
  revoked_at: string | null;
}

export interface SchemaVersionRecord {
  version: number;
  updated_at: string;
  history: Array<{ version: number; applied_at: string; note: string }>;
}

export interface ChatMessageRecord extends BaseRecord {
  room_id: string;
  sender_id: string;
  sender_name: string;
  receiver_id: string | null;
  type: 'text' | 'file' | 'image';
  body: string;
  file_name: string | null;
  file_url: string | null;
  file_size: number | null;
  mime_type: string | null;
  mentions: string[]; // user_ids mentioned in the message body
  edited_at: string | null;
  deleted_at: string | null;
  read_by: string[]; // user_ids who have read the message
}

export interface ChatRoomRecord extends BaseRecord {
  name: string;
  type: 'org' | 'direct';
  created_by: string;
  deleted_at: string | null;
}

export interface CollectionMap {
  users: UserRecord[];
  employee_profiles: EmployeeProfileRecord[];
  departments: DepartmentRecord[];
  roles: RoleRecord[];
  permissions: PermissionRecord[];
  role_permissions: RolePermissionRecord[];
  attendance: AttendanceRecord[];
  attendance_sessions: AttendanceSessionRecord[];
  attendance_audit_logs: AttendanceAuditLogRecord[];
  achievements: AchievementRecord[];
  employee_achievements: EmployeeAchievementRecord[];
  notifications: NotificationRecord[];
  activity_logs: ActivityLogRecord[];
  leave_requests: LeaveRequestRecord[];
  announcements: AnnouncementRecord[];
  company_settings: CompanySettingsRecord[];
  password_reset_tokens: PasswordResetTokenRecord[];
  sessions: SessionRecord[];
  chat_messages: ChatMessageRecord[];
  chat_rooms: ChatRoomRecord[];
  schema_version: SchemaVersionRecord;
}

export interface StorageDiagnostic {
  collection: CollectionName;
  status: 'healthy' | 'corrupted';
  recordCount: number;
  fileSizeBytes: number;
  error?: string;
  quarantinedFile?: string;
}

export interface PaginationResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}
