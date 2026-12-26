import crypto from 'crypto';
import type { Express, RequestHandler } from 'express';
import type { AppConfig } from '../config.ts';
import type { JsonRepository } from '../storage/jsonRepository.ts';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  RateLimiter,
  validatePasswordStrength,
  verifyPassword,
} from '../core/security.ts';
import { buildDefaultRbacRecords } from '../core/permissions.ts';
import {
  formatWorkDateInTimezone,
  isLateArrival,
  isWeeklyHoliday,
  recomputeAttendanceTotals,
} from '../services/attendanceService.ts';
import { buildSampleOrganization } from '../services/seedService.ts';
import { clearSessionCookie, setSessionCookie } from '../middleware.ts';
import type {
  ActivityLogRecord,
  AttendanceRecord,
  AttendanceSessionRecord,
  ChatRoomRecord,
  CompanySettingsRecord,
  EmployeeProfileRecord,
  SessionRecord,
  UserRecord,
} from '../types.ts';

function sanitizeUserResponse(
  user: UserRecord,
  profile: EmployeeProfileRecord | null,
  roleName: string,
  roleSlug: string,
  isSuperAdmin: boolean,
  permissions: string[],
  departmentName: string | null
) {
  return {
    id: user.id,
    email: user.email,
    user_type: user.user_type,
    status: user.status,
    role_id: user.role_id,
    role_name: roleName,
    role_slug: roleSlug,
    is_super_admin: isSuperAdmin,
    permissions,
    employee_id: user.employee_id,
    must_change_password: user.must_change_password,
    last_login_at: user.last_login_at,
    profile: profile
      ? {
          id: profile.id,
          employee_code: profile.employee_code,
          full_name: profile.full_name,
          avatar_filename: profile.avatar_filename,
          designation: profile.designation,
          department_id: profile.department_id,
          department_name: departmentName,
          date_of_joining: profile.date_of_joining,
          employment_type: profile.employment_type,
          work_location: profile.work_location,
        }
      : null,
  };
}

export function registerAuthAndSetupRoutes(
  app: Express,
  repo: JsonRepository,
  config: AppConfig,
  requireAuth: RequestHandler
): void {
  const loginLimiter = new RateLimiter(10, 5 * 60_000);
  const resetLimiter = new RateLimiter(6, 15 * 60_000);

  app.get('/api/setup/status', async (_req, res, next) => {
    try {
      const [users, settings] = await Promise.all([repo.read('users'), repo.read('company_settings')]);
      const hasAdmin = users.some((u) => !u.deleted_at && u.user_type === 'admin');
      res.json({
        setupRequired: !hasAdmin,
        companyName: settings[0]?.company_name || 'Meridian EMS',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/setup/initialize', async (req, res, next) => {
    try {
      const {
        company_name,
        company_tagline,
        timezone,
        admin_name,
        admin_email,
        admin_password,
        load_sample_data,
        sample_employee_password,
      } = req.body || {};

      const companyName = String(company_name || '').trim();
      const tz = String(timezone || config.defaultTimezone || 'UTC').trim();
      const fullName = String(admin_name || '').trim();
      const email = String(admin_email || '').trim().toLowerCase();
      const password = String(admin_password || '');
      const wantSample = Boolean(load_sample_data);
      const samplePass = wantSample ? String(sample_employee_password || '') : '';

      if (!companyName || companyName.length < 2) {
        res.status(400).json({ error: 'Company name is required.' });
        return;
      }
      if (!fullName || fullName.length < 2) {
        res.status(400).json({ error: 'Administrator full name is required.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ error: 'Please provide a valid administrator email address.' });
        return;
      }
      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.message });
        return;
      }
      if (wantSample) {
        const spCheck = validatePasswordStrength(samplePass);
        if (!spCheck.valid) {
          res.status(400).json({
            error: `Sample employee password error: ${spCheck.message}`,
          });
          return;
        }
      }

      // Validate timezone string
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
      } catch {
        res.status(400).json({ error: 'Invalid IANA timezone identifier.' });
        return;
      }

      const sessionToken = generateOpaqueToken(32);
      const csrfToken = generateOpaqueToken(24);

      const outcome = await repo.transaction(
        [
          'users',
          'employee_profiles',
          'departments',
          'roles',
          'permissions',
          'role_permissions',
          'attendance',
          'attendance_sessions',
          'achievements',
          'employee_achievements',
          'leave_requests',
          'announcements',
          'notifications',
          'activity_logs',
          'company_settings',
          'sessions',
          'chat_rooms',
        ],
        (ctx) => {
          const existingUsers = ctx.get('users');
          if (existingUsers.some((u) => !u.deleted_at && u.user_type === 'admin')) {
            return { alreadyInitialized: true as const };
          }

          const nowIso = new Date().toISOString();
          const rbac = buildDefaultRbacRecords();
          const adminUserId = crypto.randomUUID();
          const adminProfileId = crypto.randomUUID();

          const settingsRecord: CompanySettingsRecord = {
            id: crypto.randomUUID(),
            company_name: companyName,
            company_tagline: String(company_tagline || 'Local Employee Management Workspace').trim(),
            timezone: tz,
            work_start_time: '09:00',
            work_end_time: '17:30',
            late_grace_minutes: 15,
            half_day_threshold_minutes: 240,
            full_day_threshold_minutes: 480,
            weekly_holidays: [0, 6],
            mark_present_on_login: true,
            require_logout_for_completion: true,
            session_idle_minutes: config.sessionIdleMinutes,
            backup_retention_count: config.backupRetentionCount,
            auto_backup_interval_hours: config.autoBackupIntervalHours,
            allow_overnight_shifts: false,
            last_reminder_run_date: null,
            last_auto_backup_at: null,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const adminUser: UserRecord = {
            id: adminUserId,
            email,
            password_hash: hashPassword(password),
            user_type: 'admin',
            role_id: 'role-super-admin',
            employee_id: adminProfileId,
            status: 'active',
            last_login_at: nowIso,
            failed_login_attempts: 0,
            locked_until: null,
            must_change_password: false,
            password_changed_at: nowIso,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const adminProfile: EmployeeProfileRecord = {
            id: adminProfileId,
            user_id: adminUserId,
            employee_code: 'ADM-0001',
            full_name: fullName,
            avatar_filename: null,
            date_of_birth: null,
            gender: null,
            blood_group: null,
            phone: null,
            email,
            address: null,
            city: null,
            state: null,
            country: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
            designation: 'System Administrator',
            department_id: null,
            date_of_joining: formatWorkDateInTimezone(new Date(), tz),
            employment_type: 'Full-Time',
            reporting_manager_id: null,
            work_location: 'Headquarters',
            bio: 'Primary local system administrator.',
            skills: ['Administration', 'Security', 'Operations'],
            interests: [],
            experience: '',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const users: UserRecord[] = [adminUser];
          const profiles: EmployeeProfileRecord[] = [adminProfile];
          let demoEmployees: Array<{ email: string; name: string; designation: string; employeeCode: string }> = [];

          if (wantSample) {
            const sample = buildSampleOrganization(
              adminUserId,
              fullName,
              tz,
              settingsRecord.weekly_holidays,
              samplePass,
              config.profilePhotosDir
            );
            ctx.set('departments', sample.departments);
            users.push(...sample.users);
            profiles.push(...sample.profiles);
            ctx.set('attendance', sample.attendance);
            ctx.set('attendance_sessions', sample.sessions);
            ctx.set('achievements', sample.achievements);
            ctx.set('employee_achievements', sample.employeeAchievements);
            ctx.set('leave_requests', sample.leaves);
            ctx.set('announcements', sample.announcements);
            ctx.set('notifications', sample.notifications);
            ctx.set('activity_logs', sample.activityLogs);
            demoEmployees = sample.demoEmployees;
          } else {
            ctx.set('activity_logs', [
              {
                id: crypto.randomUUID(),
                actor_user_id: adminUserId,
                actor_name: fullName,
                target_employee_id: null,
                action: 'First-Run Setup Completed',
                category: 'settings',
                details: `Initialized "${companyName}" with administrator ${email}.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
            ]);
          }

          ctx.set('roles', rbac.roles);
          ctx.set('permissions', rbac.permissions);
          ctx.set('role_permissions', rbac.rolePermissions);
          ctx.set('company_settings', [settingsRecord]);
          ctx.set('users', users);
          ctx.set('employee_profiles', profiles);

          const expiresAt = new Date(Date.now() + config.sessionTtlHours * 3600_000).toISOString();
          const newSession: SessionRecord = {
            id: crypto.randomUUID(),
            user_id: adminUserId,
            token_hash: hashToken(sessionToken),
            csrf_token: csrfToken,
            expires_at: expiresAt,
            last_active_at: nowIso,
            user_agent: String(req.headers['user-agent'] || '').slice(0, 200),
            ip_address: req.ip || '127.0.0.1',
            revoked_at: null,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };
          ctx.set('sessions', [...ctx.get('sessions'), newSession]);

          const orgRoom: ChatRoomRecord = {
            id: crypto.randomUUID(),
            name: 'Organization',
            type: 'org',
            created_by: adminUserId,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };
          ctx.set('chat_rooms', [orgRoom]);

          return {
            alreadyInitialized: false as const,
            adminUser,
            adminProfile,
            permissions: rbac.permissions.map((p) => p.key),
            demoEmployees,
            company: {
              name: settingsRecord.company_name,
              tagline: settingsRecord.company_tagline,
              timezone: settingsRecord.timezone,
            },
          };
        }
      );

      if (outcome.alreadyInitialized) {
        res.status(403).json({ error: 'First-run setup has already been completed.' });
        return;
      }

      setSessionCookie(req, res, sessionToken, config, config.sessionTtlHours * 3600);
      res.status(201).json({
        csrfToken,
        company: outcome.company,
        user: sanitizeUserResponse(
          outcome.adminUser,
          outcome.adminProfile,
          'Super Administrator',
          'super_admin',
          true,
          outcome.permissions,
          null
        ),
        sampleCredentialsInfo: wantSample
          ? {
              note: 'Sample employee accounts use the sample password you just configured.',
              accounts: outcome.demoEmployees,
            }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const ipKey = req.ip || 'unknown';
      const rl = loginLimiter.check(ipKey);
      if (!rl.allowed) {
        res.status(429).json({
          error: `Too many sign-in attempts. Please wait ${rl.retryAfterSec} seconds.`,
        });
        return;
      }

      const email = String(req.body?.email || '').trim().toLowerCase();
      const password = String(req.body?.password || '');
      if (!email || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const sessionToken = generateOpaqueToken(32);
      const csrfToken = generateOpaqueToken(24);
      const now = new Date();
      const nowIso = now.toISOString();

      const authResult = await repo.transaction(
        [
          'users',
          'employee_profiles',
          'departments',
          'roles',
          'role_permissions',
          'sessions',
          'company_settings',
          'attendance',
          'attendance_sessions',
          'leave_requests',
          'activity_logs',
        ],
        (ctx) => {
          const users = ctx.get('users');
          const user = users.find((u) => !u.deleted_at && u.email.toLowerCase() === email);
          if (!user) {
            return { ok: false as const, error: 'Invalid email or password.' };
          }
          if (user.status !== 'active') {
            return { ok: false as const, error: 'Invalid email or password.' };
          }
          if (user.locked_until && Date.parse(user.locked_until) > now.getTime()) {
            return { ok: false as const, error: 'Account temporarily locked due to failed attempts. Try again shortly.' };
          }

          if (!verifyPassword(password, user.password_hash)) {
            const attempts = (user.failed_login_attempts || 0) + 1;
            const lockedUntil = attempts >= 5 ? new Date(now.getTime() + 10 * 60_000).toISOString() : null;
            ctx.set(
              'users',
              users.map((u) =>
                u.id === user.id ? { ...u, failed_login_attempts: attempts, locked_until: lockedUntil, updated_at: nowIso } : u
              )
            );
            return { ok: false as const, error: 'Invalid email or password.' };
          }

          const updatedUser: UserRecord = {
            ...user,
            last_login_at: nowIso,
            failed_login_attempts: 0,
            locked_until: null,
            updated_at: nowIso,
          };
          ctx.set(
            'users',
            users.map((u) => (u.id === user.id ? updatedUser : u))
          );

          const sessionId = crypto.randomUUID();
          const newSession: SessionRecord = {
            id: sessionId,
            user_id: user.id,
            token_hash: hashToken(sessionToken),
            csrf_token: csrfToken,
            expires_at: new Date(now.getTime() + config.sessionTtlHours * 3600_000).toISOString(),
            last_active_at: nowIso,
            user_agent: String(req.headers['user-agent'] || '').slice(0, 200),
            ip_address: ipKey,
            revoked_at: null,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };
          ctx.set('sessions', [...ctx.get('sessions'), newSession]);

          const profiles = ctx.get('employee_profiles');
          const profile = user.employee_id ? profiles.find((p) => p.id === user.employee_id && !p.deleted_at) || null : null;
          const settings = ctx.get('company_settings')[0];

          // Record authentication login inside attendance_sessions without duplicating workday attendance rows
          if (profile && settings && user.user_type === 'employee') {
            const workDate = formatWorkDateInTimezone(now, settings.timezone);
            const attendanceList = ctx.get('attendance');
            const sessList = ctx.get('attendance_sessions');
            const leaves = ctx.get('leave_requests');

            let att = attendanceList.find(
              (a) => !a.deleted_at && a.employee_id === profile.id && a.work_date === workDate
            );
            let isNewAtt = false;
            if (!att) {
              isNewAtt = true;
              const isHoliday = isWeeklyHoliday(workDate, settings.weekly_holidays);
              const late = isLateArrival(now, settings);
              att = {
                id: crypto.randomUUID(),
                employee_id: profile.id,
                user_id: user.id,
                work_date: workDate,
                status: isHoliday ? 'Holiday' : late ? 'Late' : settings.mark_present_on_login ? 'Present' : 'Incomplete',
                first_login_at: nowIso,
                last_logout_at: null,
                auth_duration_minutes: 0,
                verified_work_minutes: 0,
                is_incomplete: false,
                needs_review: false,
                remarks: '',
                modified_by: null,
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              };
            }

            const newAttSession: AttendanceSessionRecord = {
              id: crypto.randomUUID(),
              attendance_id: att.id,
              employee_id: profile.id,
              user_id: user.id,
              session_id: sessionId,
              work_date: workDate,
              login_at: nowIso,
              logout_at: null,
              duration_minutes: 0,
              source: 'auth',
              is_verified_work: false, // Distinguishes auth login from verified working time!
              status: 'open',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            };

            const nextSess = [...sessList, newAttSession];
            const recomputed = recomputeAttendanceTotals(att, nextSess, settings, leaves);
            const nextAtt = isNewAtt
              ? [...attendanceList, recomputed]
              : attendanceList.map((a) => (a.id === att!.id ? recomputed : a));

            ctx.set('attendance_sessions', nextSess);
            ctx.set('attendance', nextAtt);
          }

          const roles = ctx.get('roles');
          const role = roles.find((r) => r.id === user.role_id && !r.deleted_at) || null;
          const rps = ctx.get('role_permissions');
          const permKeys = role
            ? rps.filter((rp) => rp.role_id === role.id && !rp.deleted_at).map((rp) => rp.permission_key)
            : [];
          const depts = ctx.get('departments');
          const deptName = profile?.department_id
            ? depts.find((d) => d.id === profile.department_id)?.name || null
            : null;

          const log: ActivityLogRecord = {
            id: crypto.randomUUID(),
            actor_user_id: user.id,
            actor_name: profile?.full_name || user.email,
            target_employee_id: profile?.id || null,
            action: 'Signed In',
            category: 'auth',
            details: `Authenticated session started for ${user.email}.`,
            ip_address: ipKey,
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };
          ctx.set('activity_logs', [log, ...ctx.get('activity_logs')].slice(0, 2000));

          return {
            ok: true as const,
            user: sanitizeUserResponse(
              updatedUser,
              profile,
              role?.name || 'Employee',
              role?.slug || 'employee',
              Boolean(role?.is_super_admin),
              permKeys,
              deptName
            ),
          };
        }
      );

      if (!authResult.ok) {
        res.status(401).json({ error: authResult.error });
        return;
      }

      loginLimiter.reset(ipKey);
      setSessionCookie(req, res, sessionToken, config, config.sessionTtlHours * 3600);
      res.json({ csrfToken, user: authResult.user });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const now = new Date();
      const nowIso = now.toISOString();

      await repo.transaction(
        ['sessions', 'attendance', 'attendance_sessions', 'company_settings', 'leave_requests', 'activity_logs'],
        (ctx) => {
          ctx.set(
            'sessions',
            ctx.get('sessions').map((s) =>
              s.id === auth.session.id ? { ...s, revoked_at: nowIso, updated_at: nowIso } : s
            )
          );

          const settings = ctx.get('company_settings')[0];
          const attSessions = ctx.get('attendance_sessions');
          const openForSession = attSessions.find(
            (s) => s.session_id === auth.session.id && s.logout_at === null && !s.deleted_at
          );
          if (openForSession && settings) {
            const dur = Math.max(0, Math.round((now.getTime() - Date.parse(openForSession.login_at)) / 60_000));
            const updatedSessions = attSessions.map((s) =>
              s.id === openForSession.id
                ? { ...s, logout_at: nowIso, duration_minutes: dur, status: 'closed' as const, updated_at: nowIso }
                : s
            );
            ctx.set('attendance_sessions', updatedSessions);

            const attList = ctx.get('attendance');
            const targetAtt = attList.find((a) => a.id === openForSession.attendance_id);
            if (targetAtt) {
              const recomputed = recomputeAttendanceTotals(
                targetAtt,
                updatedSessions,
                settings,
                ctx.get('leave_requests')
              );
              ctx.set(
                'attendance',
                attList.map((a) => (a.id === targetAtt.id ? { ...recomputed, updated_at: nowIso } : a))
              );
            }
          }

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile?.full_name || auth.user.email,
                target_employee_id: auth.profile?.id || null,
                action: 'Signed Out',
                category: 'auth' as const,
                details: `Session closed cleanly for ${auth.user.email}.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
        }
      );

      clearSessionCookie(req, res, config);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/auth/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const depts = await repo.read('departments');
      const deptName = auth.profile?.department_id
        ? depts.find((d) => d.id === auth.profile!.department_id)?.name || null
        : null;
      const settings = (await repo.read('company_settings'))[0];

      res.json({
        csrfToken: auth.session.csrf_token,
        company: {
          name: settings?.company_name || 'Meridian EMS',
          tagline: settings?.company_tagline || '',
          timezone: settings?.timezone || 'UTC',
        },
        user: sanitizeUserResponse(
          auth.user,
          auth.profile,
          auth.role?.name || 'Employee',
          auth.role?.slug || 'employee',
          Boolean(auth.role?.is_super_admin),
          Array.from(auth.permissions),
          deptName
        ),
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/change-password', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const currentPassword = String(req.body?.current_password || '');
      const newPassword = String(req.body?.new_password || '');

      if (!verifyPassword(currentPassword, auth.user.password_hash)) {
        res.status(400).json({ error: 'Current password is incorrect.' });
        return;
      }
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.message });
        return;
      }

      const nowIso = new Date().toISOString();
      await repo.transaction(['users', 'sessions', 'activity_logs'], (ctx) => {
        ctx.set(
          'users',
          ctx.get('users').map((u) =>
            u.id === auth.user.id
              ? {
                  ...u,
                  password_hash: hashPassword(newPassword),
                  must_change_password: false,
                  password_changed_at: nowIso,
                  updated_at: nowIso,
                }
              : u
          )
        );
        // Invalidate all other sessions after password change
        ctx.set(
          'sessions',
          ctx.get('sessions').map((s) =>
            s.user_id === auth.user.id && s.id !== auth.session.id && !s.revoked_at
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
              target_employee_id: auth.profile?.id || null,
              action: 'Password Changed',
              category: 'auth' as const,
              details: 'Account password updated and other active sessions invalidated.',
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Offline password reset request logs a local notification for administrators instead of pretending email was sent
  app.post('/api/auth/request-reset', async (req, res, next) => {
    try {
      const rl = resetLimiter.check(req.ip || 'unknown');
      if (!rl.allowed) {
        res.status(429).json({ error: 'Too many reset requests. Please try again later.' });
        return;
      }
      const email = String(req.body?.email || '').trim().toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'Email address is required.' });
        return;
      }
      const nowIso = new Date().toISOString();
      await repo.transaction(['users', 'notifications', 'roles'], (ctx) => {
        const users = ctx.get('users');
        const target = users.find((u) => !u.deleted_at && u.email.toLowerCase() === email);
        if (!target) return;
        const admins = users.filter((u) => !u.deleted_at && u.status === 'active' && u.user_type === 'admin');
        const notifs = ctx.get('notifications');
        const added = admins.map((admin) => ({
          id: crypto.randomUUID(),
          user_id: admin.id,
          title: 'Password Reset Assistance Requested',
          message: `${email} requested a local offline password reset. Use Employee Management to issue a temporary reset code.`,
          category: 'security' as const,
          is_read: false,
          read_at: null,
          link_section: 'employees',
          created_at: nowIso,
          updated_at: nowIso,
          deleted_at: null,
        }));
        ctx.set('notifications', [...added, ...notifs]);
      });

      // Generic message so existence of email is never disclosed
      res.json({
        ok: true,
        message:
          'If an active account matches that email, local administrators have been notified for an assisted reset. No external email server is configured in offline mode.',
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      const rl = resetLimiter.check(req.ip || 'unknown');
      if (!rl.allowed) {
        res.status(429).json({ error: 'Too many attempts. Please try again later.' });
        return;
      }
      const token = String(req.body?.token || '').trim();
      const newPassword = String(req.body?.new_password || '');
      if (!token) {
        res.status(400).json({ error: 'Reset token is required.' });
        return;
      }
      const pwCheck = validatePasswordStrength(newPassword);
      if (!pwCheck.valid) {
        res.status(400).json({ error: pwCheck.message });
        return;
      }

      const tokenHash = hashToken(token);
      const nowIso = new Date().toISOString();

      const ok = await repo.transaction(['password_reset_tokens', 'users', 'sessions'], (ctx) => {
        const tokens = ctx.get('password_reset_tokens');
        const match = tokens.find(
          (t) => t.token_hash === tokenHash && !t.used_at && Date.parse(t.expires_at) > Date.now()
        );
        if (!match) return false;

        ctx.set(
          'password_reset_tokens',
          tokens.map((t) => (t.id === match.id ? { ...t, used_at: nowIso, updated_at: nowIso } : t))
        );
        ctx.set(
          'users',
          ctx.get('users').map((u) =>
            u.id === match.user_id
              ? {
                  ...u,
                  password_hash: hashPassword(newPassword),
                  must_change_password: false,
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
            s.user_id === match.user_id && !s.revoked_at ? { ...s, revoked_at: nowIso, updated_at: nowIso } : s
          )
        );
        return true;
      });

      if (!ok) {
        res.status(400).json({ error: 'Invalid or expired reset token.' });
        return;
      }
      res.json({ ok: true, message: 'Password updated successfully. You may now sign in.' });
    } catch (err) {
      next(err);
    }
  });
}
