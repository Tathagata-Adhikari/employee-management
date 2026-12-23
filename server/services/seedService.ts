import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type {
  AchievementRecord,
  ActivityLogRecord,
  AnnouncementRecord,
  AttendanceRecord,
  AttendanceSessionRecord,
  DepartmentRecord,
  EmployeeAchievementRecord,
  EmployeeProfileRecord,
  LeaveRequestRecord,
  NotificationRecord,
  UserRecord,
} from '../types.ts';
import { hashPassword } from '../core/security.ts';
import {
  formatWorkDateInTimezone,
  isWeeklyHoliday,
} from './attendanceService.ts';

function copySampleAvatar(sourcePrefix: string, profilePhotosDir: string): string | null {
  try {
    const imgDir = path.resolve(process.cwd(), 'src/assets/images');
    if (!fs.existsSync(imgDir)) return null;
    const match = fs.readdirSync(imgDir).find((f) => f.startsWith(sourcePrefix) && /\.(jpg|jpeg|png)$/i.test(f));
    if (!match) return null;
    const ext = path.extname(match).toLowerCase();
    const generatedName = `${crypto.randomUUID()}${ext}`;
    fs.mkdirSync(profilePhotosDir, { recursive: true, mode: 0o700 });
    fs.copyFileSync(path.join(imgDir, match), path.join(profilePhotosDir, generatedName));
    try {
      fs.chmodSync(path.join(profilePhotosDir, generatedName), 0o600);
    } catch {
      // ignore
    }
    return generatedName;
  } catch {
    return null;
  }
}

export interface SampleSeedBundle {
  departments: DepartmentRecord[];
  users: UserRecord[];
  profiles: EmployeeProfileRecord[];
  attendance: AttendanceRecord[];
  sessions: AttendanceSessionRecord[];
  achievements: AchievementRecord[];
  employeeAchievements: EmployeeAchievementRecord[];
  leaves: LeaveRequestRecord[];
  announcements: AnnouncementRecord[];
  notifications: NotificationRecord[];
  activityLogs: ActivityLogRecord[];
  demoEmployees: Array<{ email: string; name: string; designation: string; employeeCode: string }>;
}

/**
 * Generates realistic sample organization data ONLY when explicitly requested
 * by the operator during first-run setup. Uses the operator-supplied initial
 * sample password hash rather than hardcoding credentials in source code.
 */
export function buildSampleOrganization(
  adminUserId: string,
  adminName: string,
  timezone: string,
  weeklyHolidays: number[],
  samplePassword: string,
  profilePhotosDir: string
): SampleSeedBundle {
  const now = new Date();
  const nowIso = now.toISOString();
  const sampleHash = hashPassword(samplePassword);

  const deptEng: DepartmentRecord = {
    id: crypto.randomUUID(),
    name: 'Engineering',
    code: 'ENG',
    description: 'Core platform architecture, backend systems, and internal infrastructure.',
    head_employee_id: null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const deptDesign: DepartmentRecord = {
    id: crypto.randomUUID(),
    name: 'Product Design',
    code: 'DES',
    description: 'User experience, visual systems, and interactive prototyping.',
    head_employee_id: null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const deptOps: DepartmentRecord = {
    id: crypto.randomUUID(),
    name: 'Operations',
    code: 'OPS',
    description: 'Workplace operations, security compliance, and vendor coordination.',
    head_employee_id: null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const deptPeople: DepartmentRecord = {
    id: crypto.randomUUID(),
    name: 'People & Culture',
    code: 'PPL',
    description: 'Talent development, onboarding, and employee recognition programs.',
    head_employee_id: null,
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const departments = [deptEng, deptDesign, deptOps, deptPeople];

  const roster = [
    {
      code: 'EMP-1002',
      name: 'Ananya Nair',
      email: 'ananya.nair@company.local',
      designation: 'Director of Engineering',
      dept: deptEng.id,
      joined: '2023-03-14',
      location: 'Headquarters · Floor 4',
      avatarPrefix: 'avatar_lead_woman',
      dob: '1989-12-27',
      phone: '+1 (415) 555-0142',
      city: 'San Francisco',
      state: 'CA',
      country: 'United States',
      skills: ['System Architecture', 'Python', 'FastAPI', 'Distributed Teams'],
      interests: ['Open Source', 'Mentorship', 'Alpine Hiking'],
      bio: 'Leads platform reliability and local-first enterprise engineering standards.',
      isDeptHead: true,
    },
    {
      code: 'EMP-1003',
      name: 'Daniel Chen',
      email: 'daniel.chen@company.local',
      designation: 'Senior Software Engineer',
      dept: deptEng.id,
      joined: '2024-01-08',
      location: 'Headquarters · Floor 4',
      avatarPrefix: 'avatar_engineer_man',
      dob: '1993-07-19',
      phone: '+1 (415) 555-0198',
      city: 'San Jose',
      state: 'CA',
      country: 'United States',
      skills: ['Python', 'Security Hardening', 'Testing', 'Performance Tuning'],
      interests: ['Mechanical Keyboards', 'Cycling'],
      bio: 'Focused on deterministic storage systems and zero-downtime local deployments.',
      isDeptHead: false,
    },
    {
      code: 'EMP-1004',
      name: 'Clara Lindqvist',
      email: 'clara.lindqvist@company.local',
      designation: 'Lead Product Designer',
      dept: deptDesign.id,
      joined: '2023-08-21',
      location: 'Headquarters · Floor 3',
      avatarPrefix: 'avatar_designer_woman',
      dob: '1992-04-11',
      phone: '+1 (415) 555-0167',
      city: 'Oakland',
      state: 'CA',
      country: 'United States',
      skills: ['Design Systems', 'Typography', 'Accessibility', 'Prototyping'],
      interests: ['Industrial Design', 'Ceramics'],
      bio: 'Crafts serene, accessible desktop interfaces inspired by native productivity tools.',
      isDeptHead: true,
    },
    {
      code: 'EMP-1005',
      name: 'Marcus Brooks',
      email: 'marcus.brooks@company.local',
      designation: 'Operations Manager',
      dept: deptOps.id,
      joined: '2022-12-23',
      location: 'Headquarters · Floor 2',
      avatarPrefix: 'avatar_ops_man',
      dob: '1990-09-05',
      phone: '+1 (415) 555-0123',
      city: 'Berkeley',
      state: 'CA',
      country: 'United States',
      skills: ['Operations Planning', 'LAN Infrastructure', 'Risk Audits'],
      interests: ['Jazz Vinyl', 'Woodworking'],
      bio: 'Oversees internal network readiness, backup drills, and workplace logistics.',
      isDeptHead: true,
    },
    {
      code: 'EMP-1006',
      name: 'Priya Menon',
      email: 'priya.menon@company.local',
      designation: 'People Operations Specialist',
      dept: deptPeople.id,
      joined: '2024-06-03',
      location: 'Headquarters · Floor 2',
      avatarPrefix: null,
      dob: '1995-02-14',
      phone: '+1 (415) 555-0181',
      city: 'San Francisco',
      state: 'CA',
      country: 'United States',
      skills: ['Onboarding', 'Policy Design', 'Employee Recognition'],
      interests: ['Photography', 'Running'],
      bio: 'Coordinates onboarding milestones and quarterly recognition awards.',
      isDeptHead: true,
    },
    {
      code: 'EMP-1007',
      name: 'Tomasz Zielinski',
      email: 'tomasz.zielinski@company.local',
      designation: 'QA Automation Engineer',
      dept: deptEng.id,
      joined: '2025-02-10',
      location: 'Hybrid · Remote North',
      avatarPrefix: null,
      dob: '1994-11-30',
      phone: '+1 (415) 555-0134',
      city: 'Seattle',
      state: 'WA',
      country: 'United States',
      skills: ['pytest', 'End-to-End QA', 'Concurrency Testing'],
      interests: ['Board Games', 'Chess'],
      bio: 'Builds automated regression suites for API security and storage recovery.',
      isDeptHead: false,
    },
  ];

  const users: UserRecord[] = [];
  const profiles: EmployeeProfileRecord[] = [];

  for (const r of roster) {
    const userId = crypto.randomUUID();
    const profileId = crypto.randomUUID();
    const avatarFile = r.avatarPrefix ? copySampleAvatar(r.avatarPrefix, profilePhotosDir) : null;

    users.push({
      id: userId,
      email: r.email,
      password_hash: sampleHash,
      user_type: 'employee',
      role_id: r.isDeptHead ? 'role-manager' : 'role-employee',
      employee_id: profileId,
      status: 'active',
      last_login_at: nowIso,
      failed_login_attempts: 0,
      locked_until: null,
      must_change_password: false,
      password_changed_at: nowIso,
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    });

    profiles.push({
      id: profileId,
      user_id: userId,
      employee_code: r.code,
      full_name: r.name,
      avatar_filename: avatarFile,
      date_of_birth: r.dob,
      gender: null,
      blood_group: null,
      phone: r.phone,
      email: r.email,
      address: null,
      city: r.city,
      state: r.state,
      country: r.country,
      emergency_contact_name: 'Primary Family Contact',
      emergency_contact_phone: '+1 (415) 555-0100',
      designation: r.designation,
      department_id: r.dept,
      date_of_joining: r.joined,
      employment_type: 'Full-Time',
      reporting_manager_id: null,
      work_location: r.location,
      bio: r.bio,
      skills: r.skills,
      interests: r.interests,
      experience: '6+ years in modern software and operational teams.',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    });

    if (r.isDeptHead) {
      const dept = departments.find((d) => d.id === r.dept);
      if (dept) dept.head_employee_id = profileId;
    }
  }

  // Wire reporting managers
  const engHead = profiles[0].id;
  profiles[1].reporting_manager_id = engHead;
  profiles[5].reporting_manager_id = engHead;

  // Generate 21 days of realistic attendance history ending today
  const attendance: AttendanceRecord[] = [];
  const sessions: AttendanceSessionRecord[] = [];
  const todayStr = formatWorkDateInTimezone(now, timezone);

  for (let offset = 20; offset >= 0; offset--) {
    const dayDate = new Date(now.getTime() - offset * 86_400_000);
    const workDate = formatWorkDateInTimezone(dayDate, timezone);
    if (isWeeklyHoliday(workDate, weeklyHolidays)) continue;

    profiles.forEach((emp, idx) => {
      const seedVal = (offset * 7 + idx * 13) % 20;
      const isToday = workDate === todayStr;

      // Deterministic variety across roster — keep Priya Menon's approved leave for today consistent
      if (isToday && idx === 4) {
        attendance.push({
          id: crypto.randomUUID(),
          employee_id: emp.id,
          user_id: emp.user_id,
          work_date: workDate,
          status: 'Leave',
          first_login_at: null,
          last_logout_at: null,
          auth_duration_minutes: 0,
          verified_work_minutes: 0,
          is_incomplete: false,
          needs_review: false,
          remarks: 'Approved personal leave',
          modified_by: null,
          created_at: dayDate.toISOString(),
          updated_at: dayDate.toISOString(),
          deleted_at: null,
        });
        return;
      }

      if (!isToday && seedVal === 19) {
        attendance.push({
          id: crypto.randomUUID(),
          employee_id: emp.id,
          user_id: emp.user_id,
          work_date: workDate,
          status: 'Absent',
          first_login_at: null,
          last_logout_at: null,
          auth_duration_minutes: 0,
          verified_work_minutes: 0,
          is_incomplete: false,
          needs_review: false,
          remarks: 'Unlogged workday',
          modified_by: null,
          created_at: dayDate.toISOString(),
          updated_at: dayDate.toISOString(),
          deleted_at: null,
        });
        return;
      }

      const late = seedVal === 3 || seedVal === 11;
      const halfDay = !isToday && seedVal === 15;
      const incomplete = !isToday && seedVal === 17;

      const loginHour = late ? 9 : 8;
      const loginMin = late ? 20 + ((idx * 5) % 28) : 45 + ((idx * 3) % 12);
      const loginAt = new Date(`${workDate}T${String(loginHour).padStart(2, '0')}:${String(loginMin).padStart(2, '0')}:00.000Z`);

      const durationMins = halfDay ? 225 : 495 + ((idx * 11 + offset * 3) % 45);
      const logoutAt = isToday || incomplete ? null : new Date(loginAt.getTime() + durationMins * 60_000);

      const attId = crypto.randomUUID();
      const status = incomplete ? 'Incomplete' : halfDay ? 'Half-day' : late ? 'Late' : 'Present';

      attendance.push({
        id: attId,
        employee_id: emp.id,
        user_id: emp.user_id,
        work_date: workDate,
        status,
        first_login_at: loginAt.toISOString(),
        last_logout_at: logoutAt ? logoutAt.toISOString() : null,
        auth_duration_minutes: logoutAt ? durationMins : 0,
        verified_work_minutes: logoutAt ? durationMins : 0,
        is_incomplete: incomplete,
        needs_review: incomplete,
        remarks: incomplete ? 'Missing logout — flagged for review' : halfDay ? 'Approved afternoon half-day' : '',
        modified_by: null,
        created_at: loginAt.toISOString(),
        updated_at: (logoutAt || loginAt).toISOString(),
        deleted_at: null,
      });

      sessions.push({
        id: crypto.randomUUID(),
        attendance_id: attId,
        employee_id: emp.id,
        user_id: emp.user_id,
        session_id: `sess-${attId.slice(0, 8)}`,
        work_date: workDate,
        login_at: loginAt.toISOString(),
        logout_at: logoutAt ? logoutAt.toISOString() : null,
        duration_minutes: logoutAt ? durationMins : 0,
        source: 'manual_clock',
        is_verified_work: true,
        status: incomplete ? 'incomplete' : logoutAt ? 'closed' : 'open',
        created_at: loginAt.toISOString(),
        updated_at: (logoutAt || loginAt).toISOString(),
        deleted_at: null,
      });
    });
  }

  // Achievements
  const ach1: AchievementRecord = {
    id: crypto.randomUUID(),
    title: 'Reliability Steward',
    category: 'Engineering',
    description: 'Maintained zero unplanned downtime across core local systems for an entire quarter.',
    badge_icon: 'shield',
    badge_color: '#8B9CFB',
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const ach2: AchievementRecord = {
    id: crypto.randomUUID(),
    title: 'Craft Excellence',
    category: 'Design',
    description: 'Delivered an accessible, cohesive interface upgrade praised across every department.',
    badge_icon: 'award',
    badge_color: '#A78BFA',
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const ach3: AchievementRecord = {
    id: crypto.randomUUID(),
    title: 'Quarter Punctuality Honor',
    category: 'Attendance',
    description: 'Recognized for 98%+ verified monthly attendance and consistent shift handoffs.',
    badge_icon: 'clock',
    badge_color: '#4ADE80',
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  };
  const achievements = [ach1, ach2, ach3];

  const employeeAchievements: EmployeeAchievementRecord[] = [
    {
      id: crypto.randomUUID(),
      employee_id: profiles[0].id,
      achievement_id: ach1.id,
      award_date: formatWorkDateInTimezone(new Date(now.getTime() - 12 * 86_400_000), timezone),
      awarded_by_user_id: adminUserId,
      awarded_by_name: adminName,
      certificate_filename: null,
      notes: 'Led the zero-downtime local backup drill.',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      employee_id: profiles[1].id,
      achievement_id: ach3.id,
      award_date: formatWorkDateInTimezone(new Date(now.getTime() - 6 * 86_400_000), timezone),
      awarded_by_user_id: adminUserId,
      awarded_by_name: adminName,
      certificate_filename: null,
      notes: 'Outstanding consistency throughout Q4.',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      employee_id: profiles[2].id,
      achievement_id: ach2.id,
      award_date: formatWorkDateInTimezone(new Date(now.getTime() - 4 * 86_400_000), timezone),
      awarded_by_user_id: adminUserId,
      awarded_by_name: adminName,
      certificate_filename: null,
      notes: 'Completed the dark-theme design language specification.',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
  ];

  const tomorrow = formatWorkDateInTimezone(new Date(now.getTime() + 86_400_000), timezone);
  const plus3 = formatWorkDateInTimezone(new Date(now.getTime() + 3 * 86_400_000), timezone);

  const leaves: LeaveRequestRecord[] = [
    {
      id: crypto.randomUUID(),
      employee_id: profiles[1].id,
      user_id: profiles[1].user_id,
      leave_type: 'Annual',
      start_date: tomorrow,
      end_date: plus3,
      days_count: 3,
      reason: 'Scheduled family travel.',
      status: 'Pending',
      reviewed_by_user_id: null,
      reviewed_by_name: null,
      reviewed_at: null,
      review_note: '',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      employee_id: profiles[4].id,
      user_id: profiles[4].user_id,
      leave_type: 'Personal',
      start_date: todayStr,
      end_date: todayStr,
      days_count: 1,
      reason: 'Personal errand.',
      status: 'Approved',
      reviewed_by_user_id: adminUserId,
      reviewed_by_name: adminName,
      reviewed_at: nowIso,
      review_note: 'Approved — handoff confirmed.',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
  ];

  const announcements: AnnouncementRecord[] = [
    {
      id: crypto.randomUUID(),
      title: 'Quarterly Local Backup Drill Scheduled',
      content:
        'Operations will perform a checksum-verified snapshot restore test this Friday at 17:00 local time. Please ensure pending attendance corrections are submitted beforehand.',
      priority: 'important',
      author_user_id: adminUserId,
      author_name: adminName,
      pinned: true,
      expires_at: null,
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      title: 'Year-End Recognition Nominations Open',
      content:
        'Team leads may submit achievement nominations inside People & Culture before the end of the month. Certificates will be attached directly to each employee profile.',
      priority: 'normal',
      author_user_id: adminUserId,
      author_name: adminName,
      pinned: false,
      expires_at: null,
      created_at: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      updated_at: new Date(now.getTime() - 2 * 86_400_000).toISOString(),
      deleted_at: null,
    },
  ];

  const notifications: NotificationRecord[] = profiles.map((p, idx) => ({
    id: crypto.randomUUID(),
    user_id: p.user_id,
    title: idx === 1 ? 'Achievement Awarded' : 'Quarterly Backup Drill',
    message:
      idx === 1
        ? 'You received the Quarter Punctuality Honor badge from administration.'
        : 'A local backup verification drill is scheduled for Friday at 17:00.',
    category: idx === 1 ? 'achievement' : 'announcement',
    is_read: false,
    read_at: null,
    link_section: idx === 1 ? 'achievements' : 'overview',
    created_at: nowIso,
    updated_at: nowIso,
    deleted_at: null,
  }));

  const activityLogs: ActivityLogRecord[] = [
    {
      id: crypto.randomUUID(),
      actor_user_id: adminUserId,
      actor_name: adminName,
      target_employee_id: null,
      action: 'Organization Initialized',
      category: 'settings',
      details: 'Sample organization data loaded locally into ./data JSON collections.',
      ip_address: '127.0.0.1',
      created_at: nowIso,
      updated_at: nowIso,
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      actor_user_id: adminUserId,
      actor_name: adminName,
      target_employee_id: profiles[1].id,
      action: 'Achievement Assigned',
      category: 'achievement',
      details: 'Assigned "Quarter Punctuality Honor" to Daniel Chen (EMP-1003).',
      ip_address: '127.0.0.1',
      created_at: new Date(now.getTime() - 3 * 3600_000).toISOString(),
      updated_at: new Date(now.getTime() - 3 * 3600_000).toISOString(),
      deleted_at: null,
    },
    {
      id: crypto.randomUUID(),
      actor_user_id: profiles[1].user_id,
      actor_name: profiles[1].full_name,
      target_employee_id: profiles[1].id,
      action: 'Leave Requested',
      category: 'leave',
      details: `Submitted Annual leave request (${tomorrow} to ${plus3}).`,
      ip_address: '127.0.0.1',
      created_at: new Date(now.getTime() - 90 * 60_000).toISOString(),
      updated_at: new Date(now.getTime() - 90 * 60_000).toISOString(),
      deleted_at: null,
    },
  ];

  return {
    departments,
    users,
    profiles,
    attendance,
    sessions,
    achievements,
    employeeAchievements,
    leaves,
    announcements,
    notifications,
    activityLogs,
    demoEmployees: profiles.slice(0, 3).map((p) => ({
      email: p.email,
      name: p.full_name,
      designation: p.designation,
      employeeCode: p.employee_code,
    })),
  };
}
