import crypto from 'crypto';
import fs from 'fs';
import multer from 'multer';
import type { Express, RequestHandler } from 'express';
import { getLanAddresses, type AppConfig } from '../config.ts';
import type { JsonRepository } from '../storage/jsonRepository.ts';
import type { BackupService } from '../storage/backupService.ts';
import { requireAdmin, requirePermission } from '../middleware.ts';
import {
  detectSafeFileType,
  generateOpaqueToken,
  generateTemporaryPassword,
  hashPassword,
  hashToken,
  safeResolveChildPath,
  validatePasswordStrength,
} from '../core/security.ts';
import {
  calculateMonthlySummary,
  formatDurationMinutes,
  formatWorkDateInTimezone,
} from '../services/attendanceService.ts';
import {
  renderReportCsv,
  renderReportPdf,
  renderReportXlsx,
  type ReportDataset,
} from '../services/reportService.ts';
import type {
  AchievementRecord,
  AnnouncementRecord,
  AttendanceAuditLogRecord,
  AttendanceRecord,
  AttendanceStatus,
  DepartmentRecord,
  EmployeeAchievementRecord,
  EmployeeProfileRecord,
  RoleRecord,
  UserRecord,
} from '../types.ts';

function getTodayReminders(profiles: EmployeeProfileRecord[], today: string) {
  const mmdd = today.slice(5, 10);
  const birthdays = profiles
    .filter((p) => !p.deleted_at && p.date_of_birth && p.date_of_birth.slice(5, 10) === mmdd)
    .map((p) => ({ id: p.id, name: p.full_name, date: p.date_of_birth!, type: 'birthday' as const }));
  const anniversaries = profiles
    .filter(
      (p) =>
        !p.deleted_at &&
        p.date_of_joining &&
        p.date_of_joining.slice(5, 10) === mmdd &&
        p.date_of_joining.slice(0, 4) < today.slice(0, 4)
    )
    .map((p) => ({ id: p.id, name: p.full_name, date: p.date_of_joining, type: 'anniversary' as const }));
  return { birthdays, anniversaries };
}

export function registerAdminRoutes(
  app: Express,
  repo: JsonRepository,
  backupService: BackupService,
  config: AppConfig,
  requireAuth: RequestHandler
): void {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
  });

  // --- ADMIN OVERVIEW & LIVE CHARTS ---
  app.get(
    '/api/dashboard/admin',
    requireAuth,
    requirePermission('dashboard.admin.view'),
    async (req, res, next) => {
      try {
        const rangeDays = Math.min(31, Math.max(7, Number(req.query.days || 14) || 14));
        const [
          users,
          profiles,
          departments,
          attendance,
          attSessions,
          leaves,
          sessions,
          activityLogs,
          settingsList,
        ] = await Promise.all([
          repo.read('users'),
          repo.read('employee_profiles'),
          repo.read('departments'),
          repo.read('attendance'),
          repo.read('attendance_sessions'),
          repo.read('leave_requests'),
          repo.read('sessions'),
          repo.read('activity_logs'),
          repo.read('company_settings'),
        ]);

        const settings = settingsList[0];
        const tz = settings?.timezone || 'UTC';
        const today = formatWorkDateInTimezone(new Date(), tz);
        const currentMonth = today.slice(0, 7);

        const activeProfiles = profiles.filter((p) => !p.deleted_at);
        const employeeUsers = users.filter((u) => !u.deleted_at && u.user_type === 'employee');
        const activeEmpUsers = employeeUsers.filter((u) => u.status === 'active');
        const inactiveEmpUsers = employeeUsers.filter((u) => u.status !== 'active');

        const activeUserIds = new Set(activeEmpUsers.map((u) => u.id));
        const activeEmployeeProfiles = activeProfiles.filter((p) => activeUserIds.has(p.user_id));

        const todayAtt = attendance.filter((a) => !a.deleted_at && a.work_date === today);
        const presentToday = todayAtt.filter((a) => a.status === 'Present' || a.status === 'Late' || a.status === 'Half-day').length;
        const lateToday = todayAtt.filter((a) => a.status === 'Late').length;
        const onLeaveToday = leaves.filter(
          (l) => !l.deleted_at && l.status === 'Approved' && l.start_date <= today && l.end_date >= today
        ).length;
        const absentToday = Math.max(0, activeEmployeeProfiles.length - presentToday - onLeaveToday);

        const nowMs = Date.now();
        const currentlyLoggedInUserIds = new Set(
          sessions
            .filter((s) => !s.revoked_at && !s.deleted_at && Date.parse(s.expires_at) > nowMs)
            .map((s) => s.user_id)
        );
        const currentlyLoggedIn = activeEmpUsers.filter((u) => currentlyLoggedInUserIds.has(u.id)).length;

        const incompleteCount = attendance.filter((a) => !a.deleted_at && (a.is_incomplete || a.needs_review)).length;
        const pendingLeavesCount = leaves.filter((l) => !l.deleted_at && l.status === 'Pending').length;

        let totalPct = 0;
        if (settings && activeEmployeeProfiles.length > 0) {
          for (const emp of activeEmployeeProfiles) {
            const sum = calculateMonthlySummary(emp.id, currentMonth, attendance, leaves, settings, emp.date_of_joining);
            totalPct += sum.attendancePercentage;
          }
        }
        const avgAttendancePercentage =
          activeEmployeeProfiles.length > 0 ? Math.round((totalPct / activeEmployeeProfiles.length) * 10) / 10 : 0;

        // Attendance Trend Series
        const trendLabels: string[] = [];
        const trendPresent: number[] = [];
        const trendLate: number[] = [];
        const trendAbsent: number[] = [];

        const now = new Date();
        for (let i = rangeDays - 1; i >= 0; i--) {
          const d = new Date(now.getTime() - i * 86_400_000);
          const dateStr = formatWorkDateInTimezone(d, tz);
          const recs = attendance.filter((a) => !a.deleted_at && a.work_date === dateStr);
          if (recs.length === 0 && i > 0) continue; // skip weekends with zero logs for clean chart
          trendLabels.push(dateStr.slice(5));
          trendPresent.push(recs.filter((a) => a.status === 'Present').length);
          trendLate.push(recs.filter((a) => a.status === 'Late').length);
          trendAbsent.push(recs.filter((a) => a.status === 'Absent').length);
        }

        // Department distribution
        const deptDistribution = departments
          .filter((d) => !d.deleted_at)
          .map((d) => ({
            id: d.id,
            name: d.name,
            code: d.code,
            count: activeEmployeeProfiles.filter((p) => p.department_id === d.id).length,
          }));

        const recentlyAdded = [...activeEmployeeProfiles]
          .sort((a, b) => b.created_at.localeCompare(a.created_at))
          .slice(0, 5)
          .map((p) => ({
            id: p.id,
            employee_code: p.employee_code,
            full_name: p.full_name,
            designation: p.designation,
            avatar_filename: p.avatar_filename,
            department_name: departments.find((d) => d.id === p.department_id)?.name || 'Unassigned',
            date_of_joining: p.date_of_joining,
          }));

        const openSessionsCount = attSessions.filter((s) => !s.deleted_at && s.logout_at === null).length;
        const storageDiags = repo.getDiagnostics();
        const corruptedCollections = storageDiags.filter((d) => d.status === 'corrupted');
        const reminders = getTodayReminders(activeEmployeeProfiles, today);

        res.json({
          today,
          timezone: tz,
          metrics: {
            totalEmployees: employeeUsers.length,
            activeEmployees: activeEmpUsers.length,
            inactiveEmployees: inactiveEmpUsers.length,
            presentToday,
            absentToday,
            currentlyLoggedIn,
            lateToday,
            onLeaveToday,
            avgAttendancePercentage,
            incompleteRecords: incompleteCount,
            pendingLeaves: pendingLeavesCount,
            openSessions: openSessionsCount,
          },
          charts: {
            attendanceTrend: {
              labels: trendLabels,
              present: trendPresent,
              late: trendLate,
              absent: trendAbsent,
            },
            departmentDistribution: deptDistribution,
          },
          recentActivities: activityLogs.slice(0, 10),
          recentlyAdded,
          reminders,
          storageWarnings: corruptedCollections,
        });
      } catch (err) {
        next(err);
      }
    }
  );

  // --- EMPLOYEE MANAGEMENT ---
  app.get('/api/employees', requireAuth, requirePermission('employees.view'), async (req, res, next) => {
    try {
      const search = String(req.query.search || '').trim().toLowerCase();
      const deptFilter = String(req.query.department_id || '').trim();
      const designationFilter = String(req.query.designation || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || '').trim();
      const sortBy = String(req.query.sortBy || 'full_name');
      const sortDir = req.query.sortDir === 'desc' ? -1 : 1;
      const page = Number(req.query.page || 1);
      const pageSize = Number(req.query.pageSize || 12);

      const [users, profiles, departments, roles] = await Promise.all([
        repo.read('users'),
        repo.read('employee_profiles'),
        repo.read('departments'),
        repo.read('roles'),
      ]);

      let merged = profiles
        .filter((p) => !p.deleted_at)
        .map((p) => {
          const user = users.find((u) => u.id === p.user_id && !u.deleted_at);
          const dept = p.department_id ? departments.find((d) => d.id === p.department_id) : undefined;
          const role = user ? roles.find((r) => r.id === user.role_id) : undefined;
          const manager = p.reporting_manager_id
            ? profiles.find((m) => m.id === p.reporting_manager_id)
            : undefined;
          return {
            ...p,
            account_status: user?.status || 'inactive',
            user_type: user?.user_type || 'employee',
            role_id: user?.role_id || 'role-employee',
            role_name: role?.name || 'Employee',
            department_name: dept?.name || 'Unassigned',
            reporting_manager_name: manager?.full_name || null,
            last_login_at: user?.last_login_at || null,
          };
        });

      if (search) {
        merged = merged.filter(
          (e) =>
            e.full_name.toLowerCase().includes(search) ||
            e.email.toLowerCase().includes(search) ||
            e.employee_code.toLowerCase().includes(search) ||
            e.designation.toLowerCase().includes(search)
        );
      }
      if (deptFilter) merged = merged.filter((e) => e.department_id === deptFilter);
      if (designationFilter) merged = merged.filter((e) => e.designation.toLowerCase().includes(designationFilter));
      if (statusFilter) merged = merged.filter((e) => e.account_status === statusFilter);

      merged.sort((a, b) => {
        const av = String((a as Record<string, unknown>)[sortBy] ?? '');
        const bv = String((b as Record<string, unknown>)[sortBy] ?? '');
        return av.localeCompare(bv) * sortDir;
      });

      const designations = Array.from(new Set(profiles.filter((p) => !p.deleted_at).map((p) => p.designation))).sort();
      res.json({
        ...repo.paginate(merged, page, pageSize),
        designations,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/employees/:id', requireAuth, requirePermission('employees.view'), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const [users, profiles, departments, roles, attendance, awards, catalog, leaves, settingsList] = await Promise.all([
        repo.read('users'),
        repo.read('employee_profiles'),
        repo.read('departments'),
        repo.read('roles'),
        repo.read('attendance'),
        repo.read('employee_achievements'),
        repo.read('achievements'),
        repo.read('leave_requests'),
        repo.read('company_settings'),
      ]);

      const profile = profiles.find((p) => p.id === id && !p.deleted_at);
      if (!profile) {
        res.status(404).json({ error: 'Employee not found.' });
        return;
      }
      const user = users.find((u) => u.id === profile.user_id && !u.deleted_at);
      const dept = profile.department_id ? departments.find((d) => d.id === profile.department_id) : undefined;
      const role = user ? roles.find((r) => r.id === user.role_id) : undefined;
      const manager = profile.reporting_manager_id
        ? profiles.find((m) => m.id === profile.reporting_manager_id)
        : undefined;

      const settings = settingsList[0];
      const month = formatWorkDateInTimezone(new Date(), settings?.timezone || 'UTC').slice(0, 7);
      const monthlySummary = settings
        ? calculateMonthlySummary(profile.id, month, attendance, leaves, settings, profile.date_of_joining)
        : null;

      const recentAttendance = attendance
        .filter((a) => !a.deleted_at && a.employee_id === profile.id)
        .sort((a, b) => b.work_date.localeCompare(a.work_date))
        .slice(0, 15);

      const empAwards = awards
        .filter((ea) => !ea.deleted_at && ea.employee_id === profile.id)
        .map((ea) => {
          const def = catalog.find((c) => c.id === ea.achievement_id);
          return { ...ea, title: def?.title || 'Achievement', category: def?.category || 'General', badge_color: def?.badge_color || '#8B9CFB' };
        });

      res.json({
        employee: {
          ...profile,
          account_status: user?.status || 'inactive',
          user_type: user?.user_type || 'employee',
          role_id: user?.role_id || 'role-employee',
          role_name: role?.name || 'Employee',
          department_name: dept?.name || 'Unassigned',
          reporting_manager_name: manager?.full_name || null,
          last_login_at: user?.last_login_at || null,
        },
        monthlySummary,
        recentAttendance,
        achievements: empAwards,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/employees', requireAuth, requirePermission('employees.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const body = req.body || {};
      const fullName = String(body.full_name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const employeeCode = String(body.employee_code || '').trim().toUpperCase();
      const designation = String(body.designation || '').trim();
      const departmentId = body.department_id ? String(body.department_id) : null;
      const roleId = String(body.role_id || 'role-employee');
      const userType = body.user_type === 'admin' ? 'admin' : 'employee';
      const joiningDate = String(body.date_of_joining || new Date().toISOString().slice(0, 10));
      const employmentType = ['Full-Time', 'Part-Time', 'Contract', 'Intern'].includes(body.employment_type)
        ? body.employment_type
        : 'Full-Time';
      const workLocation = String(body.work_location || 'Headquarters').trim();
      const rawPassword = String(body.password || '').trim();

      if (!fullName || !designation || !employeeCode) {
        res.status(400).json({ error: 'Full name, employee ID, and designation are required.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Valid email address is required.' });
        return;
      }

      const initialPassword = rawPassword || generateTemporaryPassword();
      if (rawPassword) {
        const pwCheck = validatePasswordStrength(rawPassword);
        if (!pwCheck.valid) {
          res.status(400).json({ error: pwCheck.message });
          return;
        }
      }

      const nowIso = new Date().toISOString();
      const result = await repo.transaction(
        ['users', 'employee_profiles', 'departments', 'roles', 'activity_logs', 'notifications'],
        (ctx) => {
          const users = ctx.get('users');
          const profiles = ctx.get('employee_profiles');
          const depts = ctx.get('departments');
          const roles = ctx.get('roles');

          if (users.some((u) => !u.deleted_at && u.email.toLowerCase() === email)) {
            return { error: 'An account with this email already exists.' };
          }
          if (profiles.some((p) => !p.deleted_at && p.employee_code.toUpperCase() === employeeCode)) {
            return { error: `Employee ID "${employeeCode}" is already assigned.` };
          }
          if (departmentId && !depts.some((d) => !d.deleted_at && d.id === departmentId)) {
            return { error: 'Selected department does not exist.' };
          }
          const role = roles.find((r) => !r.deleted_at && r.id === roleId);
          if (!role) {
            return { error: 'Selected role does not exist.' };
          }

          const userId = crypto.randomUUID();
          const profileId = crypto.randomUUID();

          const newUser: UserRecord = {
            id: userId,
            email,
            password_hash: hashPassword(initialPassword),
            user_type: userType,
            role_id: roleId,
            employee_id: profileId,
            status: 'active',
            last_login_at: null,
            failed_login_attempts: 0,
            locked_until: null,
            must_change_password: !rawPassword,
            password_changed_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const newProfile: EmployeeProfileRecord = {
            id: profileId,
            user_id: userId,
            employee_code: employeeCode,
            full_name: fullName,
            avatar_filename: null,
            date_of_birth: body.date_of_birth ? String(body.date_of_birth) : null,
            gender: body.gender ? String(body.gender) : null,
            blood_group: body.blood_group ? String(body.blood_group) : null,
            phone: body.phone ? String(body.phone).trim() : null,
            email,
            address: body.address ? String(body.address).trim() : null,
            city: body.city ? String(body.city).trim() : null,
            state: body.state ? String(body.state).trim() : null,
            country: body.country ? String(body.country).trim() : null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
            designation,
            department_id: departmentId,
            date_of_joining: joiningDate,
            employment_type: employmentType,
            reporting_manager_id: body.reporting_manager_id ? String(body.reporting_manager_id) : null,
            work_location: workLocation,
            bio: String(body.bio || '').trim(),
            skills: Array.isArray(body.skills) ? body.skills.map(String) : [],
            interests: [],
            experience: '',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          ctx.set('users', [...users, newUser]);
          ctx.set('employee_profiles', [...profiles, newProfile]);
          ctx.set('notifications', [
            {
              id: crypto.randomUUID(),
              user_id: userId,
              title: 'Welcome to the Workspace',
              message: `Your account (${employeeCode}) is active. Please update your password and personal profile details.`,
              category: 'system',
              is_read: false,
              read_at: null,
              link_section: 'profile',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('notifications'),
          ]);
          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: profileId,
                action: 'Employee Created',
                category: 'employee' as const,
                details: `Created employee ${fullName} (${employeeCode}) · ${designation}.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );

          return { employee: newProfile, temporaryPassword: rawPassword ? null : initialPassword };
        }
      );

      if ('error' in result) {
        res.status(409).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/employees/:id', requireAuth, requirePermission('employees.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const body = req.body || {};
      const nowIso = new Date().toISOString();

      const result = await repo.transaction(
        ['users', 'employee_profiles', 'departments', 'roles', 'sessions', 'activity_logs'],
        (ctx) => {
          const profiles = ctx.get('employee_profiles');
          const users = ctx.get('users');
          const roles = ctx.get('roles');
          const pIdx = profiles.findIndex((p) => p.id === id && !p.deleted_at);
          if (pIdx === -1) return { status: 404, error: 'Employee not found.' };

          const currProfile = profiles[pIdx];
          const uIdx = users.findIndex((u) => u.id === currProfile.user_id && !u.deleted_at);
          if (uIdx === -1) return { status: 404, error: 'Linked user account not found.' };
          const currUser = users[uIdx];

          const nextCode = body.employee_code ? String(body.employee_code).trim().toUpperCase() : currProfile.employee_code;
          if (
            nextCode !== currProfile.employee_code &&
            profiles.some((p) => !p.deleted_at && p.id !== id && p.employee_code.toUpperCase() === nextCode)
          ) {
            return { status: 409, error: `Employee ID "${nextCode}" is already in use.` };
          }

          const nextRoleId = body.role_id ? String(body.role_id) : currUser.role_id;
          const nextStatus = ['active', 'inactive', 'deactivated'].includes(body.account_status)
            ? (body.account_status as UserRecord['status'])
            : currUser.status;
          const nextUserType = body.user_type === 'admin' || body.user_type === 'employee' ? body.user_type : currUser.user_type;

          // Prevent removing the last active super-administrator
          const superAdminRoleIds = new Set(roles.filter((r) => r.is_super_admin).map((r) => r.id));
          const wasSuper = superAdminRoleIds.has(currUser.role_id) && currUser.status === 'active';
          const willBeSuper = superAdminRoleIds.has(nextRoleId) && nextStatus === 'active';
          if (wasSuper && !willBeSuper) {
            const otherActiveSupers = users.filter(
              (u) => !u.deleted_at && u.id !== currUser.id && u.status === 'active' && superAdminRoleIds.has(u.role_id)
            );
            if (otherActiveSupers.length === 0) {
              return { status: 400, error: 'Cannot remove or deactivate the last active Super Administrator.' };
            }
          }

          const updatedProfile: EmployeeProfileRecord = {
            ...currProfile,
            full_name: body.full_name ? String(body.full_name).trim() : currProfile.full_name,
            employee_code: nextCode,
            designation: body.designation ? String(body.designation).trim() : currProfile.designation,
            department_id: body.department_id !== undefined ? (body.department_id || null) : currProfile.department_id,
            date_of_joining: body.date_of_joining ? String(body.date_of_joining) : currProfile.date_of_joining,
            employment_type: ['Full-Time', 'Part-Time', 'Contract', 'Intern'].includes(body.employment_type)
              ? body.employment_type
              : currProfile.employment_type,
            reporting_manager_id:
              body.reporting_manager_id !== undefined ? (body.reporting_manager_id || null) : currProfile.reporting_manager_id,
            work_location: body.work_location !== undefined ? String(body.work_location).trim() : currProfile.work_location,
            phone: body.phone !== undefined ? (body.phone ? String(body.phone).trim() : null) : currProfile.phone,
            updated_at: nowIso,
          };

          const updatedUser: UserRecord = {
            ...currUser,
            role_id: nextRoleId,
            status: nextStatus,
            user_type: nextUserType,
            updated_at: nowIso,
          };

          const nextProfiles = [...profiles];
          nextProfiles[pIdx] = updatedProfile;
          const nextUsers = [...users];
          nextUsers[uIdx] = updatedUser;
          ctx.set('employee_profiles', nextProfiles);
          ctx.set('users', nextUsers);

          // Invalidate sessions if role or active status changed
          if (nextRoleId !== currUser.role_id || nextStatus !== currUser.status) {
            ctx.set(
              'sessions',
              ctx.get('sessions').map((s) =>
                s.user_id === currUser.id && !s.revoked_at ? { ...s, revoked_at: nowIso, updated_at: nowIso } : s
              )
            );
          }

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: id,
                action: 'Employee Updated',
                category: nextRoleId !== currUser.role_id ? ('role' as const) : ('employee' as const),
                details: `Updated record for ${updatedProfile.full_name} (${updatedProfile.employee_code}) · status: ${nextStatus}.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );

          return { status: 200, employee: updatedProfile, account_status: nextStatus };
        }
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/employees/:id/reset-password', requireAuth, requirePermission('employees.reset_password'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const mode = req.body?.mode === 'token' ? 'token' : 'temporary';
      const nowIso = new Date().toISOString();

      const result = await repo.transaction(
        ['employee_profiles', 'users', 'password_reset_tokens', 'sessions', 'activity_logs'],
        (ctx) => {
          const profile = ctx.get('employee_profiles').find((p) => p.id === id && !p.deleted_at);
          if (!profile) return { error: 'Employee not found.' };
          const user = ctx.get('users').find((u) => u.id === profile.user_id && !u.deleted_at);
          if (!user) return { error: 'Account not found.' };

          if (mode === 'token') {
            const rawToken = generateOpaqueToken(18);
            ctx.set('password_reset_tokens', [
              {
                id: crypto.randomUUID(),
                user_id: user.id,
                token_hash: hashToken(rawToken),
                expires_at: new Date(Date.now() + 2 * 3600_000).toISOString(),
                used_at: null,
                created_by_user_id: auth.user.id,
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('password_reset_tokens'),
            ]);
            return { mode: 'token', resetToken: rawToken, expiresInHours: 2 };
          }

          const tempPassword = generateTemporaryPassword();
          ctx.set(
            'users',
            ctx.get('users').map((u) =>
              u.id === user.id
                ? {
                    ...u,
                    password_hash: hashPassword(tempPassword),
                    must_change_password: true,
                    failed_login_attempts: 0,
                    locked_until: null,
                    password_changed_at: nowIso,
                    updated_at: nowIso,
                  }
                : u
            )
          );
          ctx.set(
            'sessions',
            ctx.get('sessions').map((s) =>
              s.user_id === user.id && !s.revoked_at ? { ...s, revoked_at: nowIso, updated_at: nowIso } : s
            )
          );
          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: id,
                action: 'Admin Password Reset',
                category: 'employee' as const,
                details: `Issued offline temporary password for ${profile.full_name} and revoked active sessions.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
          return { mode: 'temporary', temporaryPassword: tempPassword };
        }
      );

      if ('error' in result) {
        res.status(404).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/employees/:id/avatar', requireAuth, requirePermission('employees.manage'), upload.single('avatar'), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      if (!req.file) {
        res.status(400).json({ error: 'Please select an image file.' });
        return;
      }
      const detected = detectSafeFileType(req.file.buffer, false);
      if (!detected) {
        res.status(400).json({ error: 'Only valid JPEG, PNG, or WEBP images are allowed.' });
        return;
      }
      const filename = `${crypto.randomUUID()}${detected.ext}`;
      const dst = safeResolveChildPath(config.profilePhotosDir, filename);
      fs.writeFileSync(dst, req.file.buffer, { mode: 0o600 });

      const prevFile = await repo.mutate('employee_profiles', (list) => {
        const target = list.find((p) => p.id === id && !p.deleted_at);
        if (!target) throw new Error('Employee not found');
        return {
          next: list.map((p) => (p.id === id ? { ...p, avatar_filename: filename, updated_at: new Date().toISOString() } : p)),
          result: target.avatar_filename,
        };
      });
      if (prevFile) {
        try {
          const oldPath = safeResolveChildPath(config.profilePhotosDir, prevFile);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // ignore
        }
      }
      res.json({ avatar_filename: filename });
    } catch (err) {
      next(err);
    }
  });

  // Bulk CSV employee import
  app.post('/api/employees/import', requireAuth, requirePermission('employees.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const csvText = String(req.body?.csv || '').trim();
      if (!csvText) {
        res.status(400).json({ error: 'CSV content is empty.' });
        return;
      }
      const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) {
        res.status(400).json({ error: 'Provide a header row and at least one employee row.' });
        return;
      }

      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      const reqCols = ['employee_code', 'full_name', 'email', 'designation'];
      const missing = reqCols.filter((c) => !headers.includes(c));
      if (missing.length > 0) {
        res.status(400).json({ error: `Missing required CSV columns: ${missing.join(', ')}` });
        return;
      }

      const nowIso = new Date().toISOString();
      const summary = await repo.transaction(['users', 'employee_profiles', 'departments', 'activity_logs'], (ctx) => {
        const users = [...ctx.get('users')];
        const profiles = [...ctx.get('employee_profiles')];
        const depts = ctx.get('departments');
        const created: Array<{ email: string; employee_code: string; temporaryPassword: string }> = [];
        const errors: string[] = [];

        for (let i = 1; i < lines.length; i++) {
          const vals = lines[i].split(',').map((v) => v.trim());
          const row: Record<string, string> = {};
          headers.forEach((h, idx) => {
            row[h] = vals[idx] || '';
          });

          const code = row.employee_code.toUpperCase();
          const email = row.email.toLowerCase();
          if (!code || !row.full_name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            errors.push(`Row ${i + 1}: invalid employee_code, full_name, or email.`);
            continue;
          }
          if (users.some((u) => !u.deleted_at && u.email.toLowerCase() === email)) {
            errors.push(`Row ${i + 1}: email ${email} already exists.`);
            continue;
          }
          if (profiles.some((p) => !p.deleted_at && p.employee_code.toUpperCase() === code)) {
            errors.push(`Row ${i + 1}: employee ID ${code} already exists.`);
            continue;
          }

          const deptMatch = row.department
            ? depts.find((d) => !d.deleted_at && (d.name.toLowerCase() === row.department.toLowerCase() || d.code.toLowerCase() === row.department.toLowerCase()))
            : undefined;

          const tempPw = generateTemporaryPassword();
          const userId = crypto.randomUUID();
          const profileId = crypto.randomUUID();
          users.push({
            id: userId,
            email,
            password_hash: hashPassword(tempPw),
            user_type: 'employee',
            role_id: 'role-employee',
            employee_id: profileId,
            status: 'active',
            last_login_at: null,
            failed_login_attempts: 0,
            locked_until: null,
            must_change_password: true,
            password_changed_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          });
          profiles.push({
            id: profileId,
            user_id: userId,
            employee_code: code,
            full_name: row.full_name,
            avatar_filename: null,
            date_of_birth: null,
            gender: null,
            blood_group: null,
            phone: row.phone || null,
            email,
            address: null,
            city: null,
            state: null,
            country: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
            designation: row.designation || 'Employee',
            department_id: deptMatch?.id || null,
            date_of_joining: /^\d{4}-\d{2}-\d{2}$/.test(row.date_of_joining || '') ? row.date_of_joining : nowIso.slice(0, 10),
            employment_type: 'Full-Time',
            reporting_manager_id: null,
            work_location: row.work_location || 'Headquarters',
            bio: '',
            skills: [],
            interests: [],
            experience: '',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          });
          created.push({ email, employee_code: code, temporaryPassword: tempPw });
        }

        ctx.set('users', users);
        ctx.set('employee_profiles', profiles);
        if (created.length > 0) {
          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: null,
                action: 'Bulk CSV Import',
                category: 'employee' as const,
                details: `Imported ${created.length} employee record(s); ${errors.length} skipped.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
        }
        return { importedCount: created.length, created, errors };
      });

      res.json(summary);
    } catch (err) {
      next(err);
    }
  });

  // --- ATTENDANCE MANAGEMENT & AUDIT LOGS ---
  app.get('/api/attendance', requireAuth, requirePermission('attendance.view_all'), async (req, res, next) => {
    try {
      const search = String(req.query.search || '').trim().toLowerCase();
      const date = String(req.query.date || '').trim();
      const month = String(req.query.month || '').trim();
      const deptId = String(req.query.department_id || '').trim();
      const status = String(req.query.status || '').trim();
      const page = Number(req.query.page || 1);
      const pageSize = Number(req.query.pageSize || 25);

      const [attendance, profiles, departments] = await Promise.all([
        repo.read('attendance'),
        repo.read('employee_profiles'),
        repo.read('departments'),
      ]);

      let merged = attendance
        .filter((a) => !a.deleted_at)
        .map((a) => {
          const emp = profiles.find((p) => p.id === a.employee_id);
          const dept = emp?.department_id ? departments.find((d) => d.id === emp.department_id) : undefined;
          return {
            ...a,
            employee_name: emp?.full_name || 'Unknown',
            employee_code: emp?.employee_code || '—',
            avatar_filename: emp?.avatar_filename || null,
            department_id: emp?.department_id || null,
            department_name: dept?.name || 'Unassigned',
          };
        });

      if (search) {
        merged = merged.filter(
          (r) =>
            r.employee_name.toLowerCase().includes(search) || r.employee_code.toLowerCase().includes(search)
        );
      }
      if (date) merged = merged.filter((r) => r.work_date === date);
      if (month) merged = merged.filter((r) => r.work_date.startsWith(month));
      if (deptId) merged = merged.filter((r) => r.department_id === deptId);
      if (status) {
        if (status === 'needs_review') merged = merged.filter((r) => r.needs_review || r.is_incomplete);
        else merged = merged.filter((r) => r.status === status);
      }

      merged.sort((a, b) => b.work_date.localeCompare(a.work_date) || a.employee_name.localeCompare(b.employee_name));
      res.json(repo.paginate(merged, page, pageSize));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/attendance/audit', requireAuth, requirePermission('activity.view_all'), async (req, res, next) => {
    try {
      const [audits, profiles] = await Promise.all([
        repo.read('attendance_audit_logs'),
        repo.read('employee_profiles'),
      ]);
      const items = audits
        .map((a) => {
          const emp = profiles.find((p) => p.id === a.employee_id);
          return {
            ...a,
            employee_name: emp?.full_name || 'Unknown',
            employee_code: emp?.employee_code || '—',
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json(repo.paginate(items, Number(req.query.page || 1), Number(req.query.pageSize || 25)));
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/attendance/:id', requireAuth, requirePermission('attendance.edit'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const body = req.body || {};
      const reason = String(body.reason || '').trim();
      if (reason.length < 4) {
        res.status(400).json({ error: 'A clear reason for modification is required for the audit log.' });
        return;
      }

      const validStatuses: AttendanceStatus[] = ['Present', 'Late', 'Half-day', 'Absent', 'Leave', 'Holiday', 'Incomplete'];
      if (body.status && !validStatuses.includes(body.status)) {
        res.status(400).json({ error: 'Invalid attendance status.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const updated = await repo.transaction(
        ['attendance', 'attendance_audit_logs', 'activity_logs', 'notifications'],
        (ctx) => {
          const list = ctx.get('attendance');
          const idx = list.findIndex((a) => a.id === id && !a.deleted_at);
          if (idx === -1) return null;
          const prev = list[idx];

          const nextRec: AttendanceRecord = {
            ...prev,
            status: body.status || prev.status,
            first_login_at: body.first_login_at !== undefined ? body.first_login_at || null : prev.first_login_at,
            last_logout_at: body.last_logout_at !== undefined ? body.last_logout_at || null : prev.last_logout_at,
            verified_work_minutes:
              body.verified_work_minutes !== undefined
                ? Math.max(0, Math.round(Number(body.verified_work_minutes) || 0))
                : prev.verified_work_minutes,
            remarks: body.remarks !== undefined ? String(body.remarks).trim().slice(0, 400) : prev.remarks,
            is_incomplete: body.approve_correction ? false : body.status === 'Incomplete',
            needs_review: body.approve_correction ? false : prev.needs_review,
            modified_by: auth.user.id,
            updated_at: nowIso,
          };

          const auditEntry: AttendanceAuditLogRecord = {
            id: crypto.randomUUID(),
            attendance_id: prev.id,
            employee_id: prev.employee_id,
            admin_user_id: auth.user.id,
            admin_name: auth.profile?.full_name || auth.user.email,
            previous_value: {
              status: prev.status,
              first_login_at: prev.first_login_at,
              last_logout_at: prev.last_logout_at,
              verified_work_minutes: prev.verified_work_minutes,
              remarks: prev.remarks,
            },
            updated_value: {
              status: nextRec.status,
              first_login_at: nextRec.first_login_at,
              last_logout_at: nextRec.last_logout_at,
              verified_work_minutes: nextRec.verified_work_minutes,
              remarks: nextRec.remarks,
            },
            reason,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const nextList = [...list];
          nextList[idx] = nextRec;
          ctx.set('attendance', nextList);
          ctx.set('attendance_audit_logs', [auditEntry, ...ctx.get('attendance_audit_logs')]);
          ctx.set('notifications', [
            {
              id: crypto.randomUUID(),
              user_id: prev.user_id,
              title: 'Attendance Record Updated',
              message: `Your attendance for ${prev.work_date} was updated to ${nextRec.status}. Reason: ${reason}`,
              category: 'attendance',
              is_read: false,
              read_at: null,
              link_section: 'attendance',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('notifications'),
          ]);
          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: prev.employee_id,
                action: 'Attendance Corrected',
                category: 'attendance' as const,
                details: `${prev.work_date}: ${prev.status} → ${nextRec.status} (${reason})`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
          return nextRec;
        }
      );

      if (!updated) {
        res.status(404).json({ error: 'Attendance record not found.' });
        return;
      }
      res.json({ attendance: updated });
    } catch (err) {
      next(err);
    }
  });

  // --- DEPARTMENTS ---
  app.get('/api/departments', requireAuth, async (_req, res, next) => {
    try {
      const [depts, profiles, users] = await Promise.all([
        repo.read('departments'),
        repo.read('employee_profiles'),
        repo.read('users'),
      ]);
      const activeUserIds = new Set(users.filter((u) => !u.deleted_at && u.status === 'active').map((u) => u.id));
      const items = depts
        .filter((d) => !d.deleted_at)
        .map((d) => {
          const members = profiles.filter((p) => !p.deleted_at && p.department_id === d.id);
          const head = d.head_employee_id ? profiles.find((p) => p.id === d.head_employee_id) : null;
          return {
            ...d,
            head_name: head?.full_name || null,
            employee_count: members.length,
            active_count: members.filter((m) => activeUserIds.has(m.user_id)).length,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/departments', requireAuth, requirePermission('departments.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const name = String(req.body?.name || '').trim();
      const code = String(req.body?.code || '').trim().toUpperCase();
      const description = String(req.body?.description || '').trim();
      const headEmployeeId = req.body?.head_employee_id ? String(req.body.head_employee_id) : null;

      if (!name || !code) {
        res.status(400).json({ error: 'Department name and code are required.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const result = await repo.transaction(['departments', 'activity_logs'], (ctx) => {
        const list = ctx.get('departments');
        if (list.some((d) => !d.deleted_at && (d.name.toLowerCase() === name.toLowerCase() || d.code === code))) {
          return { error: 'A department with that name or code already exists.' };
        }
        const record: DepartmentRecord = {
          id: crypto.randomUUID(),
          name,
          code,
          description,
          head_employee_id: headEmployeeId,
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        };
        ctx.set('departments', [...list, record]);
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: auth.profile?.full_name || auth.user.email,
              target_employee_id: null,
              action: 'Department Created',
              category: 'department' as const,
              details: `Created department ${name} (${code}).`,
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return { department: record };
      });
      if ('error' in result) {
        res.status(409).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.patch('/api/departments/:id', requireAuth, requirePermission('departments.manage'), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const body = req.body || {};
      const nowIso = new Date().toISOString();
      const updated = await repo.mutate('departments', (list) => {
        const target = list.find((d) => d.id === id && !d.deleted_at);
        if (!target) return { next: list, result: null };
        const nextDept: DepartmentRecord = {
          ...target,
          name: body.name ? String(body.name).trim() : target.name,
          code: body.code ? String(body.code).trim().toUpperCase() : target.code,
          description: body.description !== undefined ? String(body.description).trim() : target.description,
          head_employee_id:
            body.head_employee_id !== undefined ? body.head_employee_id || null : target.head_employee_id,
          updated_at: nowIso,
        };
        return { next: list.map((d) => (d.id === id ? nextDept : d)), result: nextDept };
      });
      if (!updated) {
        res.status(404).json({ error: 'Department not found.' });
        return;
      }
      res.json({ department: updated });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/departments/:id', requireAuth, requirePermission('departments.manage'), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const nowIso = new Date().toISOString();
      const result = await repo.transaction(['departments', 'employee_profiles'], (ctx) => {
        const assigned = ctx.get('employee_profiles').filter((p) => !p.deleted_at && p.department_id === id);
        if (assigned.length > 0) {
          return {
            error: `Cannot delete department while ${assigned.length} employee(s) remain assigned. Reassign them first.`,
          };
        }
        const depts = ctx.get('departments');
        if (!depts.some((d) => d.id === id && !d.deleted_at)) {
          return { error: 'Department not found.', status: 404 };
        }
        ctx.set('departments', depts.map((d) => (d.id === id ? { ...d, deleted_at: nowIso, updated_at: nowIso } : d)));
        return { ok: true };
      });
      if ('error' in result) {
        res.status(result.status || 409).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- ROLES & PERMISSIONS ---
  app.get('/api/roles', requireAuth, requirePermission('roles.manage'), async (_req, res, next) => {
    try {
      const [roles, permissions, rolePermissions, users] = await Promise.all([
        repo.read('roles'),
        repo.read('permissions'),
        repo.read('role_permissions'),
        repo.read('users'),
      ]);
      const items = roles
        .filter((r) => !r.deleted_at)
        .map((r) => ({
          ...r,
          permissions: rolePermissions
            .filter((rp) => rp.role_id === r.id && !rp.deleted_at)
            .map((rp) => rp.permission_key),
          user_count: users.filter((u) => !u.deleted_at && u.role_id === r.id).length,
        }));
      res.json({ roles: items, permissions });
    } catch (err) {
      next(err);
    }
  });

  // Lightweight role list for employee assignment dropdowns
  app.get('/api/roles/options', requireAuth, requirePermission('employees.view'), async (_req, res, next) => {
    try {
      const roles = await repo.read('roles');
      res.json({
        roles: roles.filter((r) => !r.deleted_at).map((r) => ({ id: r.id, name: r.name, slug: r.slug })),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/roles', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const name = String(req.body?.name || '').trim();
      const description = String(req.body?.description || '').trim();
      const permissionKeys: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions.map(String) : [];

      if (!name || name.length < 2) {
        res.status(400).json({ error: 'Role name is required.' });
        return;
      }
      const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
      const nowIso = new Date().toISOString();

      const result = await repo.transaction(['roles', 'permissions', 'role_permissions', 'activity_logs'], (ctx) => {
        const roles = ctx.get('roles');
        if (roles.some((r) => !r.deleted_at && (r.name.toLowerCase() === name.toLowerCase() || r.slug === slug))) {
          return { error: 'A role with this name already exists.' };
        }
        const validKeys = new Set(ctx.get('permissions').map((p) => p.key));
        const filteredKeys = permissionKeys.filter((k) => validKeys.has(k));

        const role: RoleRecord = {
          id: crypto.randomUUID(),
          name,
          slug,
          description,
          is_system: false,
          is_super_admin: false,
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        };
        ctx.set('roles', [...roles, role]);
        ctx.set('role_permissions', [
          ...ctx.get('role_permissions'),
          ...filteredKeys.map((permission_key) => ({
            id: crypto.randomUUID(),
            role_id: role.id,
            permission_key,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          })),
        ]);
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: auth.profile?.full_name || auth.user.email,
              target_employee_id: null,
              action: 'Role Created',
              category: 'role' as const,
              details: `Created custom role "${name}" with ${filteredKeys.length} permission(s).`,
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return { role: { ...role, permissions: filteredKeys } };
      });
      if ('error' in result) {
        res.status(409).json(result);
        return;
      }
      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/roles/:id/permissions', requireAuth, requirePermission('roles.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const id = String(req.params.id);
      const keys: string[] = Array.isArray(req.body?.permissions) ? req.body.permissions.map(String) : [];
      const nowIso = new Date().toISOString();

      const result = await repo.transaction(
        ['roles', 'permissions', 'role_permissions', 'users', 'sessions', 'activity_logs'],
        (ctx) => {
          const role = ctx.get('roles').find((r) => r.id === id && !r.deleted_at);
          if (!role) return { status: 404, error: 'Role not found.' };
          if (role.is_super_admin) {
            return { status: 400, error: 'Super Administrator retains all system permissions and cannot be restricted.' };
          }
          const validKeys = new Set(ctx.get('permissions').map((p) => p.key));
          const uniqueKeys = Array.from(new Set(keys.filter((k) => validKeys.has(k))));

          const remaining = ctx.get('role_permissions').filter((rp) => rp.role_id !== id);
          ctx.set('role_permissions', [
            ...remaining,
            ...uniqueKeys.map((permission_key) => ({
              id: crypto.randomUUID(),
              role_id: id,
              permission_key,
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            })),
          ]);

          // Invalidate sessions for users on this role so new permissions apply immediately
          const affectedUserIds = new Set(ctx.get('users').filter((u) => u.role_id === id).map((u) => u.id));
          ctx.set(
            'sessions',
            ctx.get('sessions').map((s) =>
              affectedUserIds.has(s.user_id) && s.id !== auth.session.id && !s.revoked_at
                ? { ...s, revoked_at: nowIso, updated_at: nowIso }
                : s
            )
          );

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: null,
                action: 'Role Permissions Updated',
                category: 'role' as const,
                details: `Updated "${role.name}" to ${uniqueKeys.length} permission(s).`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );

          return { status: 200, permissions: uniqueKeys };
        }
      );

      if ('error' in result) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- ACHIEVEMENTS ---
  app.get('/api/achievements', requireAuth, requirePermission('achievements.manage'), async (_req, res, next) => {
    try {
      const [catalog, awards, profiles] = await Promise.all([
        repo.read('achievements'),
        repo.read('employee_achievements'),
        repo.read('employee_profiles'),
      ]);
      const activeCatalog = catalog.filter((c) => !c.deleted_at);
      const history = awards
        .filter((ea) => !ea.deleted_at)
        .map((ea) => {
          const emp = profiles.find((p) => p.id === ea.employee_id);
          const def = catalog.find((c) => c.id === ea.achievement_id);
          return {
            ...ea,
            employee_name: emp?.full_name || 'Unknown',
            employee_code: emp?.employee_code || '—',
            title: def?.title || 'Achievement',
            category: def?.category || 'General',
            badge_color: def?.badge_color || '#8B9CFB',
          };
        })
        .sort((a, b) => b.award_date.localeCompare(a.award_date));

      res.json({ catalog: activeCatalog, awards: history });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/achievements', requireAuth, requirePermission('achievements.manage'), async (req, res, next) => {
    try {
      const title = String(req.body?.title || '').trim();
      const category = String(req.body?.category || 'General').trim();
      const description = String(req.body?.description || '').trim();
      const badgeColor = /^#[0-9a-fA-F]{6}$/.test(String(req.body?.badge_color || ''))
        ? String(req.body.badge_color)
        : '#8B9CFB';

      if (!title) {
        res.status(400).json({ error: 'Achievement title is required.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const record: AchievementRecord = {
        id: crypto.randomUUID(),
        title,
        category,
        description,
        badge_icon: String(req.body?.badge_icon || 'award'),
        badge_color: badgeColor,
        created_at: nowIso,
        updated_at: nowIso,
        deleted_at: null,
      };
      await repo.mutate('achievements', (list) => ({ next: [record, ...list], result: record }));
      res.status(201).json({ achievement: record });
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/achievements/assign',
    requireAuth,
    requirePermission('achievements.manage'),
    upload.single('certificate'),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        const employeeId = String(req.body?.employee_id || '').trim();
        const achievementId = String(req.body?.achievement_id || '').trim();
        const awardDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.body?.award_date || ''))
          ? String(req.body.award_date)
          : new Date().toISOString().slice(0, 10);
        const notes = String(req.body?.notes || '').trim();

        let certFilename: string | null = null;
        if (req.file) {
          const detected = detectSafeFileType(req.file.buffer, true);
          if (!detected) {
            res.status(400).json({ error: 'Certificates must be valid PDF, JPEG, PNG, or WEBP files.' });
            return;
          }
          certFilename = `${crypto.randomUUID()}${detected.ext}`;
          const dst = safeResolveChildPath(config.certificatesDir, certFilename);
          fs.writeFileSync(dst, req.file.buffer, { mode: 0o600 });
        }

        const nowIso = new Date().toISOString();
        const result = await repo.transaction(
          ['employee_profiles', 'achievements', 'employee_achievements', 'notifications', 'activity_logs'],
          (ctx) => {
            const emp = ctx.get('employee_profiles').find((p) => p.id === employeeId && !p.deleted_at);
            const ach = ctx.get('achievements').find((a) => a.id === achievementId && !a.deleted_at);
            if (!emp || !ach) return { error: 'Valid employee and achievement are required.' };

            const award: EmployeeAchievementRecord = {
              id: crypto.randomUUID(),
              employee_id: employeeId,
              achievement_id: achievementId,
              award_date: awardDate,
              awarded_by_user_id: auth.user.id,
              awarded_by_name: auth.profile?.full_name || auth.user.email,
              certificate_filename: certFilename,
              notes,
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            };
            ctx.set('employee_achievements', [award, ...ctx.get('employee_achievements')]);
            ctx.set('notifications', [
              {
                id: crypto.randomUUID(),
                user_id: emp.user_id,
                title: 'New Achievement Received',
                message: `You were awarded "${ach.title}" (${ach.category}) on ${awardDate}.`,
                category: 'achievement',
                is_read: false,
                read_at: null,
                link_section: 'achievements',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('notifications'),
            ]);
            ctx.set(
              'activity_logs',
              [
                {
                  id: crypto.randomUUID(),
                  actor_user_id: auth.user.id,
                  actor_name: auth.profile?.full_name || auth.user.email,
                  target_employee_id: emp.id,
                  action: 'Achievement Assigned',
                  category: 'achievement' as const,
                  details: `Awarded "${ach.title}" to ${emp.full_name}.`,
                  ip_address: req.ip || '127.0.0.1',
                  created_at: nowIso,
                  updated_at: nowIso,
                  deleted_at: null,
                },
                ...ctx.get('activity_logs'),
              ].slice(0, 2000)
            );
            return { award };
          }
        );

        if ('error' in result) {
          res.status(400).json(result);
          return;
        }
        res.status(201).json(result);
      } catch (err) {
        next(err);
      }
    }
  );

  app.delete('/api/achievements/awards/:id', requireAuth, requirePermission('achievements.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const nowIso = new Date().toISOString();
      const ok = await repo.transaction(['employee_achievements', 'activity_logs'], (ctx) => {
        const list = ctx.get('employee_achievements');
        const target = list.find((a) => a.id === req.params.id && !a.deleted_at);
        if (!target) return false;
        ctx.set('employee_achievements', list.map((a) => (a.id === target.id ? { ...a, deleted_at: nowIso, updated_at: nowIso } : a)));
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: auth.profile?.full_name || auth.user.email,
              target_employee_id: target.employee_id,
              action: 'Achievement Removed',
              category: 'achievement' as const,
              details: `Soft-deleted award record ${target.id} (preserved in audit history).`,
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return true;
      });
      if (!ok) {
        res.status(404).json({ error: 'Award record not found.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- LEAVE MANAGEMENT ---
  app.get('/api/leave', requireAuth, requirePermission('leave.manage'), async (req, res, next) => {
    try {
      const statusFilter = String(req.query.status || '').trim();
      const [leaves, profiles, departments] = await Promise.all([
        repo.read('leave_requests'),
        repo.read('employee_profiles'),
        repo.read('departments'),
      ]);
      let items = leaves
        .filter((l) => !l.deleted_at)
        .map((l) => {
          const emp = profiles.find((p) => p.id === l.employee_id);
          const dept = emp?.department_id ? departments.find((d) => d.id === emp.department_id) : null;
          return {
            ...l,
            employee_name: emp?.full_name || 'Unknown',
            employee_code: emp?.employee_code || '—',
            department_name: dept?.name || 'Unassigned',
          };
        });
      if (statusFilter) items = items.filter((l) => l.status === statusFilter);
      items.sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/leave/:id/review', requireAuth, requirePermission('leave.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const decision = req.body?.decision === 'Approved' ? 'Approved' : req.body?.decision === 'Rejected' ? 'Rejected' : null;
      const reviewNote = String(req.body?.review_note || '').trim().slice(0, 400);
      if (!decision) {
        res.status(400).json({ error: 'Decision must be Approved or Rejected.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const result = await repo.transaction(['leave_requests', 'notifications', 'activity_logs'], (ctx) => {
        const list = ctx.get('leave_requests');
        const target = list.find((l) => l.id === req.params.id && !l.deleted_at);
        if (!target) return { error: 'Leave request not found.', status: 404 };
        if (target.status !== 'Pending') return { error: 'Only pending leave requests can be reviewed.', status: 409 };

        const updated = {
          ...target,
          status: decision as 'Approved' | 'Rejected',
          reviewed_by_user_id: auth.user.id,
          reviewed_by_name: auth.profile?.full_name || auth.user.email,
          reviewed_at: nowIso,
          review_note: reviewNote,
          updated_at: nowIso,
        };
        ctx.set('leave_requests', list.map((l) => (l.id === target.id ? updated : l)));
        ctx.set('notifications', [
          {
            id: crypto.randomUUID(),
            user_id: target.user_id,
            title: `Leave Request ${decision}`,
            message: `Your ${target.leave_type} leave (${target.start_date} to ${target.end_date}) was ${decision.toLowerCase()}.${reviewNote ? ` Note: ${reviewNote}` : ''}`,
            category: 'leave',
            is_read: false,
            read_at: null,
            link_section: 'leave',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          },
          ...ctx.get('notifications'),
        ]);
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: auth.profile?.full_name || auth.user.email,
              target_employee_id: target.employee_id,
              action: `Leave ${decision}`,
              category: 'leave' as const,
              details: `${target.leave_type} leave (${target.start_date} to ${target.end_date}) marked ${decision}.`,
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return { leave: updated };
      });
      if ('error' in result) {
        res.status(result.status || 400).json({ error: result.error });
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // --- ANNOUNCEMENTS ---
  app.post('/api/announcements', requireAuth, requirePermission('announcements.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const title = String(req.body?.title || '').trim();
      const content = String(req.body?.content || '').trim();
      const priority = ['normal', 'important', 'urgent'].includes(req.body?.priority) ? req.body.priority : 'normal';
      const pinned = Boolean(req.body?.pinned);
      if (!title || !content) {
        res.status(400).json({ error: 'Title and announcement content are required.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const record: AnnouncementRecord = {
        id: crypto.randomUUID(),
        title,
        content,
        priority,
        author_user_id: auth.user.id,
        author_name: auth.profile?.full_name || auth.user.email,
        pinned,
        expires_at: req.body?.expires_at ? String(req.body.expires_at) : null,
        created_at: nowIso,
        updated_at: nowIso,
        deleted_at: null,
      };
      await repo.transaction(['announcements', 'users', 'notifications', 'activity_logs'], (ctx) => {
        ctx.set('announcements', [record, ...ctx.get('announcements')]);
        const activeUsers = ctx.get('users').filter((u) => !u.deleted_at && u.status === 'active' && u.id !== auth.user.id);
        const notifs = activeUsers.map((u) => ({
          id: crypto.randomUUID(),
          user_id: u.id,
          title: `Announcement: ${title}`,
          message: content.slice(0, 140),
          category: 'announcement' as const,
          is_read: false,
          read_at: null,
          link_section: 'overview',
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        }));
        ctx.set('notifications', [...notifs, ...ctx.get('notifications')]);
      });
      res.status(201).json({ announcement: record });
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/announcements/:id', requireAuth, requirePermission('announcements.manage'), async (req, res, next) => {
    try {
      const nowIso = new Date().toISOString();
      await repo.mutate('announcements', (list) => ({
        next: list.map((a) => (a.id === req.params.id ? { ...a, deleted_at: nowIso, updated_at: nowIso } : a)),
        result: undefined,
      }));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // --- ACTIVITY LOGS ---
  app.get('/api/activity', requireAuth, requirePermission('activity.view_all'), async (req, res, next) => {
    try {
      const category = String(req.query.category || '').trim();
      const search = String(req.query.search || '').trim().toLowerCase();
      let logs = await repo.read('activity_logs');
      if (category) logs = logs.filter((l) => l.category === category);
      if (search) {
        logs = logs.filter(
          (l) =>
            l.actor_name.toLowerCase().includes(search) ||
            l.action.toLowerCase().includes(search) ||
            l.details.toLowerCase().includes(search)
        );
      }
      res.json(repo.paginate(logs, Number(req.query.page || 1), Number(req.query.pageSize || 30)));
    } catch (err) {
      next(err);
    }
  });

  // --- REPORTS & EXPORTS (CSV / XLSX / PDF) ---
  app.get('/api/reports/:type', requireAuth, requirePermission('reports.view'), async (req, res, next) => {
    try {
      const type = String(req.params.type);
      const format = String(req.query.format || 'json').toLowerCase();
      const deptId = String(req.query.department_id || '').trim();
      const employeeId = String(req.query.employee_id || '').trim();

      const [settingsList, profiles, departments, attendance, leaves, awards, catalog] = await Promise.all([
        repo.read('company_settings'),
        repo.read('employee_profiles'),
        repo.read('departments'),
        repo.read('attendance'),
        repo.read('leave_requests'),
        repo.read('employee_achievements'),
        repo.read('achievements'),
      ]);
      const settings = settingsList[0];
      const tz = settings?.timezone || 'UTC';
      const today = formatWorkDateInTimezone(new Date(), tz);
      const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.start_date || ''))
        ? String(req.query.start_date)
        : `${today.slice(0, 7)}-01`;
      const endDate = /^\d{4}-\d{2}-\d{2}$/.test(String(req.query.end_date || ''))
        ? String(req.query.end_date)
        : today;

      const empMap = new Map(profiles.map((p) => [p.id, p]));
      const deptMap = new Map(departments.map((d) => [d.id, d]));

      const filterAtt = (extra?: (a: AttendanceRecord) => boolean) =>
        attendance
          .filter((a) => !a.deleted_at && a.work_date >= startDate && a.work_date <= endDate)
          .filter((a) => {
            if (employeeId && a.employee_id !== employeeId) return false;
            if (deptId && empMap.get(a.employee_id)?.department_id !== deptId) return false;
            return extra ? extra(a) : true;
          })
          .sort((a, b) => b.work_date.localeCompare(a.work_date));

      let dataset: ReportDataset;
      const generatedAt = new Date().toISOString();

      if (type === 'achievements') {
        const filtered = awards
          .filter((ea) => !ea.deleted_at && ea.award_date >= startDate && ea.award_date <= endDate)
          .filter((ea) => !deptId || empMap.get(ea.employee_id)?.department_id === deptId);
        dataset = {
          title: 'Achievement & Recognition Report',
          subtitle: `Period: ${startDate} to ${endDate}`,
          generatedAt,
          columns: [
            { key: 'award_date', label: 'Award Date', width: 14 },
            { key: 'employee_code', label: 'Employee ID', width: 14 },
            { key: 'employee_name', label: 'Employee', width: 24 },
            { key: 'department', label: 'Department', width: 20 },
            { key: 'title', label: 'Achievement', width: 26 },
            { key: 'category', label: 'Category', width: 16 },
            { key: 'awarded_by', label: 'Awarded By', width: 20 },
          ],
          rows: filtered.map((ea) => {
            const emp = empMap.get(ea.employee_id);
            const def = catalog.find((c) => c.id === ea.achievement_id);
            return {
              award_date: ea.award_date,
              employee_code: emp?.employee_code || '—',
              employee_name: emp?.full_name || 'Unknown',
              department: emp?.department_id ? deptMap.get(emp.department_id)?.name || '—' : 'Unassigned',
              title: def?.title || 'Achievement',
              category: def?.category || 'General',
              awarded_by: ea.awarded_by_name,
            };
          }),
        };
      } else if (type === 'department') {
        const monthStr = startDate.slice(0, 7);
        const rows = departments
          .filter((d) => !d.deleted_at)
          .filter((d) => !deptId || d.id === deptId)
          .map((d) => {
            const members = profiles.filter((p) => !p.deleted_at && p.department_id === d.id);
            let sumPct = 0;
            let totalMins = 0;
            let late = 0;
            let absent = 0;
            for (const m of members) {
              if (!settings) continue;
              const s = calculateMonthlySummary(m.id, monthStr, attendance, leaves, settings, m.date_of_joining);
              sumPct += s.attendancePercentage;
              totalMins += s.totalVerifiedMinutes;
              late += s.lateDays;
              absent += s.absentDays;
            }
            return {
              department: d.name,
              code: d.code,
              employees: members.length,
              avg_attendance: members.length ? `${(sumPct / members.length).toFixed(1)}%` : '0.0%',
              late_days: late,
              absent_days: absent,
              total_hours: formatDurationMinutes(totalMins),
            };
          });
        dataset = {
          title: 'Department Attendance Summary',
          subtitle: `Month: ${monthStr}`,
          generatedAt,
          columns: [
            { key: 'code', label: 'Code', width: 10 },
            { key: 'department', label: 'Department', width: 26 },
            { key: 'employees', label: 'Employees', width: 14 },
            { key: 'avg_attendance', label: 'Avg Attendance', width: 16 },
            { key: 'late_days', label: 'Late Days', width: 14 },
            { key: 'absent_days', label: 'Absent Days', width: 14 },
            { key: 'total_hours', label: 'Verified Hours', width: 18 },
          ],
          rows,
        };
      } else {
        const filterFn =
          type === 'late'
            ? (a: AttendanceRecord) => a.status === 'Late'
            : type === 'absence'
            ? (a: AttendanceRecord) => a.status === 'Absent'
            : undefined;
        const rows = filterAtt(filterFn).map((a) => {
          const emp = empMap.get(a.employee_id);
          return {
            work_date: a.work_date,
            employee_code: emp?.employee_code || '—',
            employee_name: emp?.full_name || 'Unknown',
            department: emp?.department_id ? deptMap.get(emp.department_id)?.name || '—' : 'Unassigned',
            status: a.status,
            first_login: a.first_login_at ? a.first_login_at.slice(11, 16) : '—',
            last_logout: a.last_logout_at ? a.last_logout_at.slice(11, 16) : '—',
            verified_hours: formatDurationMinutes(a.verified_work_minutes),
            auth_hours: formatDurationMinutes(a.auth_duration_minutes),
            remarks: a.remarks,
          };
        });
        const labelMap: Record<string, string> = {
          daily: 'Daily Attendance Report',
          weekly: 'Weekly Attendance Report',
          monthly: 'Monthly Attendance Report',
          individual: 'Individual Attendance Report',
          late: 'Late Arrival Report',
          absence: 'Absence Report',
          hours: 'Working Hours Report',
        };
        dataset = {
          title: labelMap[type] || 'Attendance Report',
          subtitle: `Period: ${startDate} to ${endDate} · Timezone: ${tz}`,
          generatedAt,
          columns: [
            { key: 'work_date', label: 'Date', width: 14 },
            { key: 'employee_code', label: 'Employee ID', width: 14 },
            { key: 'employee_name', label: 'Employee', width: 22 },
            { key: 'department', label: 'Department', width: 18 },
            { key: 'status', label: 'Status', width: 14 },
            { key: 'first_login', label: 'First Login', width: 13 },
            { key: 'last_logout', label: 'Last Logout', width: 13 },
            { key: 'verified_hours', label: 'Verified Time', width: 15 },
            { key: 'remarks', label: 'Remarks', width: 26 },
          ],
          rows,
        };
      }

      if (format === 'csv') {
        const buf = renderReportCsv(dataset);
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="meridian-${type}-${startDate}.csv"`);
        res.send(buf);
        return;
      }
      if (format === 'xlsx') {
        const buf = await renderReportXlsx(dataset);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="meridian-${type}-${startDate}.xlsx"`);
        res.send(buf);
        return;
      }
      if (format === 'pdf') {
        const buf = await renderReportPdf(dataset);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="meridian-${type}-${startDate}.pdf"`);
        res.send(buf);
        return;
      }
      res.json(dataset);
    } catch (err) {
      next(err);
    }
  });

  // --- SETTINGS & DIAGNOSTICS ---
  app.get('/api/settings', requireAuth, requireAdmin, async (_req, res, next) => {
    try {
      const settingsList = await repo.read('company_settings');
      const schemaVersion = await repo.read('schema_version');
      res.json({
        settings: settingsList[0] || null,
        schemaVersion,
        storageDiagnostics: repo.getDiagnostics(),
        server: {
          host: config.host,
          port: config.port,
          appBaseUrl: config.appBaseUrl,
          lanAddresses: getLanAddresses(),
          dataDir: config.dataDir,
          uploadsDir: config.uploadsDir,
          backupsDir: config.backupsDir,
          nodeVersion: process.version,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  app.put('/api/settings', requireAuth, requirePermission('settings.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const body = req.body || {};
      const tz = String(body.timezone || 'UTC').trim();
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
      } catch {
        res.status(400).json({ error: 'Invalid IANA timezone identifier.' });
        return;
      }
      const nowIso = new Date().toISOString();
      const updated = await repo.transaction(['company_settings', 'activity_logs'], (ctx) => {
        const list = ctx.get('company_settings');
        const curr = list[0];
        if (!curr) return null;
        const nextRec = {
          ...curr,
          company_name: body.company_name ? String(body.company_name).trim() : curr.company_name,
          company_tagline: body.company_tagline !== undefined ? String(body.company_tagline).trim() : curr.company_tagline,
          timezone: tz,
          work_start_time: /^\d{2}:\d{2}$/.test(String(body.work_start_time || '')) ? String(body.work_start_time) : curr.work_start_time,
          work_end_time: /^\d{2}:\d{2}$/.test(String(body.work_end_time || '')) ? String(body.work_end_time) : curr.work_end_time,
          late_grace_minutes: Math.max(0, Math.min(180, Number(body.late_grace_minutes ?? curr.late_grace_minutes))),
          half_day_threshold_minutes: Math.max(60, Math.min(600, Number(body.half_day_threshold_minutes ?? curr.half_day_threshold_minutes))),
          full_day_threshold_minutes: Math.max(120, Math.min(900, Number(body.full_day_threshold_minutes ?? curr.full_day_threshold_minutes))),
          weekly_holidays: Array.isArray(body.weekly_holidays)
            ? body.weekly_holidays.map(Number).filter((d: number) => d >= 0 && d <= 6)
            : curr.weekly_holidays,
          mark_present_on_login:
            body.mark_present_on_login !== undefined ? Boolean(body.mark_present_on_login) : curr.mark_present_on_login,
          require_logout_for_completion:
            body.require_logout_for_completion !== undefined
              ? Boolean(body.require_logout_for_completion)
              : curr.require_logout_for_completion,
          allow_overnight_shifts:
            body.allow_overnight_shifts !== undefined ? Boolean(body.allow_overnight_shifts) : curr.allow_overnight_shifts,
          session_idle_minutes: Math.max(5, Math.min(1440, Number(body.session_idle_minutes ?? curr.session_idle_minutes))),
          backup_retention_count: Math.max(1, Math.min(90, Number(body.backup_retention_count ?? curr.backup_retention_count))),
          auto_backup_interval_hours: Math.max(1, Math.min(168, Number(body.auto_backup_interval_hours ?? curr.auto_backup_interval_hours))),
          updated_at: nowIso,
        };
        ctx.set('company_settings', [nextRec]);
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: auth.profile?.full_name || auth.user.email,
              target_employee_id: null,
              action: 'Company Settings Updated',
              category: 'settings' as const,
              details: `Updated policy (${nextRec.timezone}, ${nextRec.work_start_time}–${nextRec.work_end_time}, grace ${nextRec.late_grace_minutes}m).`,
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return nextRec;
      });
      res.json({ settings: updated });
    } catch (err) {
      next(err);
    }
  });

  // --- BACKUP & RESTORE ---
  app.get('/api/backups', requireAuth, requirePermission('backups.manage'), async (_req, res, next) => {
    try {
      res.json({ items: backupService.listBackups() });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/backups', requireAuth, requirePermission('backups.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      const label = String(req.body?.label || 'Manual Administrator Backup').trim().slice(0, 120);
      const manifest = await backupService.createBackup(label, 'manual', auth.profile?.full_name || auth.user.email);
      await repo.mutate('activity_logs', (logs) => ({
        next: [
          {
            id: crypto.randomUUID(),
            actor_user_id: auth.user.id,
            actor_name: auth.profile?.full_name || auth.user.email,
            target_employee_id: null,
            action: 'Backup Created',
            category: 'backup' as const,
            details: `Created snapshot ${manifest.id} (${Object.keys(manifest.collections).length} JSON files, ${manifest.uploads_count} upload(s)).`,
            ip_address: req.ip || '127.0.0.1',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            deleted_at: null,
          },
          ...logs,
        ].slice(0, 2000),
        result: undefined,
      }));
      res.status(201).json({ backup: manifest });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/backups/:id/verify', requireAuth, requirePermission('backups.manage'), async (req, res, next) => {
    try {
      res.json(backupService.verifyBackup(String(req.params.id)));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/backups/:id/download', requireAuth, requirePermission('backups.manage'), async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const bundle = backupService.getBackupExportData(id);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${id}.json"`);
      res.send(JSON.stringify(bundle, null, 2));
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/backups/:id/restore', requireAuth, requirePermission('backups.manage'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (req.body?.confirm !== true) {
        res.status(400).json({ error: 'Explicit restore confirmation is required.' });
        return;
      }
      const result = await backupService.restoreBackup(
        String(req.params.id),
        auth.profile?.full_name || auth.user.email
      );
      await repo.mutate('activity_logs', (logs) => ({
        next: [
          {
            id: crypto.randomUUID(),
            actor_user_id: auth.user.id,
            actor_name: auth.profile?.full_name || auth.user.email,
            target_employee_id: null,
            action: 'Backup Restored',
            category: 'backup' as const,
            details: `Restored ${req.params.id} (pre-restore safety snapshot: ${result.preRestoreBackupId}).`,
            ip_address: req.ip || '127.0.0.1',
            created_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            deleted_at: null,
          },
          ...logs,
        ].slice(0, 2000),
        result: undefined,
      }));
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.delete('/api/backups/:id', requireAuth, requirePermission('backups.manage'), async (req, res, next) => {
    try {
      backupService.deleteBackup(String(req.params.id));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
}
