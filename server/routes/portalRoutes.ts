import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import type { Express, RequestHandler } from 'express';
import type { AppConfig } from '../config.ts';
import type { JsonRepository } from '../storage/jsonRepository.ts';
import { detectSafeFileType, safeResolveChildPath } from '../core/security.ts';
import {
  calculateMonthlySummary,
  formatWorkDateInTimezone,
  isWeeklyHoliday,
  recomputeAttendanceTotals,
} from '../services/attendanceService.ts';
import type {
  ActivityLogRecord,
  AttendanceRecord,
  AttendanceSessionRecord,
  LeaveRequestRecord,
} from '../types.ts';

function calcLeaveDays(startDate: string, endDate: string, weeklyHolidays: number[]): number {
  const start = Date.parse(`${startDate}T00:00:00Z`);
  const end = Date.parse(`${endDate}T00:00:00Z`);
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  let count = 0;
  for (let ts = start; ts <= end; ts += 86_400_000) {
    const iso = new Date(ts).toISOString().slice(0, 10);
    if (!isWeeklyHoliday(iso, weeklyHolidays)) count += 1;
  }
  return Math.max(1, count);
}

export function registerPortalRoutes(
  app: Express,
  repo: JsonRepository,
  config: AppConfig,
  requireAuth: RequestHandler
): void {
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: config.maxUploadBytes },
  });

  // Authorized file serving — never exposes uploads directory publicly
  app.get('/api/uploads/profile/:filename', requireAuth, async (req, res, next) => {
    try {
      const filename = String(req.params.filename);
      const resolved = safeResolveChildPath(config.profilePhotosDir, filename);
      if (!fs.existsSync(resolved)) {
        res.status(404).json({ error: 'File not found' });
        return;
      }
      res.sendFile(resolved);
    } catch {
      res.status(400).json({ error: 'Invalid file request' });
    }
  });

  app.get('/api/uploads/certificate/:filename', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const filename = String(req.params.filename);
      const isAdmin =
        auth.role?.is_super_admin ||
        auth.permissions.has('achievements.manage') ||
        auth.permissions.has('employees.view');

      if (!isAdmin) {
        const awards = await repo.read('employee_achievements');
        const owns = awards.some(
          (a) => !a.deleted_at && a.employee_id === auth.profile?.id && a.certificate_filename === filename
        );
        if (!owns) {
          res.status(403).json({ error: 'You are not authorized to access this certificate.' });
          return;
        }
      }

      const resolved = safeResolveChildPath(config.certificatesDir, filename);
      if (!fs.existsSync(resolved)) {
        res.status(404).json({ error: 'Certificate not found' });
        return;
      }
      res.sendFile(resolved);
    } catch {
      res.status(400).json({ error: 'Invalid file request' });
    }
  });

  app.get('/api/dashboard/employee', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const [
        settingsList,
        departments,
        attendance,
        attSessions,
        leaves,
        empAchievements,
        achievements,
        activityLogs,
        notifications,
        announcements,
        roles,
      ] = await Promise.all([
        repo.read('company_settings'),
        repo.read('departments'),
        repo.read('attendance'),
        repo.read('attendance_sessions'),
        repo.read('leave_requests'),
        repo.read('employee_achievements'),
        repo.read('achievements'),
        repo.read('activity_logs'),
        repo.read('notifications'),
        repo.read('announcements'),
        repo.read('roles'),
      ]);

      const settings = settingsList[0];
      const tz = settings?.timezone || 'UTC';
      const today = formatWorkDateInTimezone(new Date(), tz);
      const currentMonth = today.slice(0, 7);
      const empId = auth.profile?.id || '';

      const todayRecord = attendance.find((a) => !a.deleted_at && a.employee_id === empId && a.work_date === today) || null;
      const openWorkSession =
        attSessions.find(
          (s) => !s.deleted_at && s.employee_id === empId && s.source === 'manual_clock' && s.logout_at === null
        ) || null;

      const monthly = settings
        ? calculateMonthlySummary(empId, currentMonth, attendance, leaves, settings, auth.profile?.date_of_joining)
        : null;

      const myAwards = empAchievements
        .filter((ea) => !ea.deleted_at && ea.employee_id === empId)
        .map((ea) => {
          const def = achievements.find((a) => a.id === ea.achievement_id);
          return {
            ...ea,
            title: def?.title || 'Achievement',
            category: def?.category || 'General',
            description: def?.description || '',
            badge_icon: def?.badge_icon || 'award',
            badge_color: def?.badge_color || '#8B9CFB',
          };
        })
        .sort((a, b) => b.award_date.localeCompare(a.award_date));

      const recentActivities = activityLogs
        .filter((l) => l.actor_user_id === auth.user.id || (empId && l.target_employee_id === empId))
        .slice(0, 12);

      const unreadCount = notifications.filter((n) => !n.deleted_at && n.user_id === auth.user.id && !n.is_read).length;
      const deptName = auth.profile?.department_id
        ? departments.find((d) => d.id === auth.profile!.department_id)?.name || null
        : null;
      const roleName = roles.find((r) => r.id === auth.user.role_id)?.name || 'Employee';

      const activeAnnouncements = announcements
        .filter((a) => !a.deleted_at && (!a.expires_at || a.expires_at >= today))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at))
        .slice(0, 5);

      res.json({
        today,
        timezone: tz,
        accountStatus: auth.user.status,
        departmentName: deptName,
        roleName,
        todayAttendance: todayRecord,
        isClockedIn: Boolean(openWorkSession),
        openWorkSession,
        monthlySummary: monthly,
        totalAchievements: myAwards.length,
        recentAchievements: myAwards.slice(0, 3),
        recentActivities,
        unreadNotifications: unreadCount,
        announcements: activeAnnouncements,
      });
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/profile', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const [profiles, departments, roles] = await Promise.all([
        repo.read('employee_profiles'),
        repo.read('departments'),
        repo.read('roles'),
      ]);
      const profile = auth.profile
        ? profiles.find((p) => p.id === auth.profile!.id && !p.deleted_at) || null
        : null;
      const deptName = profile?.department_id
        ? departments.find((d) => d.id === profile.department_id)?.name || null
        : null;
      const managerName = profile?.reporting_manager_id
        ? profiles.find((p) => p.id === profile.reporting_manager_id)?.full_name || null
        : null;
      const roleName = roles.find((r) => r.id === auth.user.role_id)?.name || 'Employee';

      res.json({
        user: {
          id: auth.user.id,
          email: auth.user.email,
          status: auth.user.status,
          role_name: roleName,
        },
        profile: profile
          ? { ...profile, department_name: deptName, reporting_manager_name: managerName }
          : null,
      });
    } catch (err) {
      next(err);
    }
  });

  // Employees may ONLY edit permitted personal fields; official employment fields stay server-protected
  app.patch('/api/profile', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.profile) {
        res.status(404).json({ error: 'Employee profile not linked to this account.' });
        return;
      }

      const body = req.body || {};
      const allowedText = (v: unknown, max = 200) =>
        v === undefined ? undefined : v === null ? null : String(v).trim().slice(0, max);
      const parseStringArray = (v: unknown) => {
        if (v === undefined) return undefined;
        if (Array.isArray(v)) {
          return v
            .map((x) => String(x).trim())
            .filter(Boolean)
            .slice(0, 20);
        }
        return String(v)
          .split(',')
          .map((x) => x.trim())
          .filter(Boolean)
          .slice(0, 20);
      };

      const nowIso = new Date().toISOString();
      const updated = await repo.transaction(['employee_profiles', 'activity_logs'], (ctx) => {
        const profiles = ctx.get('employee_profiles');
        const idx = profiles.findIndex((p) => p.id === auth.profile!.id && !p.deleted_at);
        if (idx === -1) return null;
        const curr = profiles[idx];

        const nextProfile = {
          ...curr,
          full_name: allowedText(body.full_name, 120) || curr.full_name,
          date_of_birth: allowedText(body.date_of_birth, 20) !== undefined ? allowedText(body.date_of_birth, 20) || null : curr.date_of_birth,
          gender: allowedText(body.gender, 40) !== undefined ? allowedText(body.gender, 40) || null : curr.gender,
          blood_group: allowedText(body.blood_group, 10) !== undefined ? allowedText(body.blood_group, 10) || null : curr.blood_group,
          phone: allowedText(body.phone, 40) !== undefined ? allowedText(body.phone, 40) || null : curr.phone,
          address: allowedText(body.address, 250) !== undefined ? allowedText(body.address, 250) || null : curr.address,
          city: allowedText(body.city, 80) !== undefined ? allowedText(body.city, 80) || null : curr.city,
          state: allowedText(body.state, 80) !== undefined ? allowedText(body.state, 80) || null : curr.state,
          country: allowedText(body.country, 80) !== undefined ? allowedText(body.country, 80) || null : curr.country,
          emergency_contact_name:
            allowedText(body.emergency_contact_name, 120) !== undefined
              ? allowedText(body.emergency_contact_name, 120) || null
              : curr.emergency_contact_name,
          emergency_contact_phone:
            allowedText(body.emergency_contact_phone, 40) !== undefined
              ? allowedText(body.emergency_contact_phone, 40) || null
              : curr.emergency_contact_phone,
          bio: allowedText(body.bio, 600) !== undefined ? allowedText(body.bio, 600) || '' : curr.bio,
          skills: parseStringArray(body.skills) ?? curr.skills,
          interests: parseStringArray(body.interests) ?? curr.interests,
          experience:
            allowedText(body.experience, 1000) !== undefined
              ? allowedText(body.experience, 1000) || ''
              : curr.experience,
          updated_at: nowIso,
        };

        const nextList = [...profiles];
        nextList[idx] = nextProfile;
        ctx.set('employee_profiles', nextList);
        ctx.set(
          'activity_logs',
          [
            {
              id: crypto.randomUUID(),
              actor_user_id: auth.user.id,
              actor_name: nextProfile.full_name,
              target_employee_id: nextProfile.id,
              action: 'Profile Updated',
              category: 'profile' as const,
              details: 'Updated permitted personal profile details.',
              ip_address: req.ip || '127.0.0.1',
              created_at: nowIso,
              updated_at: nowIso,
              deleted_at: null,
            },
            ...ctx.get('activity_logs'),
          ].slice(0, 2000)
        );
        return nextProfile;
      });

      res.json({ profile: updated });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/profile/avatar', requireAuth, upload.single('avatar'), async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.profile) {
        res.status(404).json({ error: 'Employee profile not found.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Please select an image file to upload.' });
        return;
      }
      const detected = detectSafeFileType(req.file.buffer, false);
      if (!detected) {
        res.status(400).json({ error: 'Only valid JPEG, PNG, or WEBP image files are accepted.' });
        return;
      }

      const newFilename = `${crypto.randomUUID()}${detected.ext}`;
      const targetPath = safeResolveChildPath(config.profilePhotosDir, newFilename);
      fs.writeFileSync(targetPath, req.file.buffer, { mode: 0o600 });

      const prevFile = auth.profile.avatar_filename;
      const nowIso = new Date().toISOString();
      await repo.mutate('employee_profiles', (list) => ({
        next: list.map((p) =>
          p.id === auth.profile!.id ? { ...p, avatar_filename: newFilename, updated_at: nowIso } : p
        ),
        result: undefined,
      }));

      if (prevFile) {
        try {
          const oldPath = safeResolveChildPath(config.profilePhotosDir, prevFile);
          if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
        } catch {
          // ignore
        }
      }

      res.json({ avatar_filename: newFilename });
    } catch (err) {
      next(err);
    }
  });

  // Employee self attendance history & verified work session clock-in / clock-out
  app.get('/api/attendance/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const empId = auth.profile?.id || '';
      const [settingsList, attendance, sessions, leaves] = await Promise.all([
        repo.read('company_settings'),
        repo.read('attendance'),
        repo.read('attendance_sessions'),
        repo.read('leave_requests'),
      ]);
      const settings = settingsList[0];
      const tz = settings?.timezone || 'UTC';
      const today = formatWorkDateInTimezone(new Date(), tz);
      const month = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
        ? String(req.query.month)
        : today.slice(0, 7);

      const records = attendance
        .filter((a) => !a.deleted_at && a.employee_id === empId && a.work_date.startsWith(month))
        .sort((a, b) => b.work_date.localeCompare(a.work_date));

      const daySessions = sessions
        .filter((s) => !s.deleted_at && s.employee_id === empId && s.work_date.startsWith(month))
        .sort((a, b) => b.login_at.localeCompare(a.login_at));

      const openWorkSession =
        sessions.find(
          (s) => !s.deleted_at && s.employee_id === empId && s.source === 'manual_clock' && s.logout_at === null
        ) || null;

      const summary = settings
        ? calculateMonthlySummary(empId, month, attendance, leaves, settings, auth.profile?.date_of_joining)
        : null;

      res.json({
        month,
        today,
        timezone: tz,
        summary,
        records,
        sessions: daySessions,
        isClockedIn: Boolean(openWorkSession),
        openWorkSession,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/attendance/clock-in', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.profile) {
        res.status(400).json({ error: 'Employee profile is required to clock in.' });
        return;
      }
      const now = new Date();
      const nowIso = now.toISOString();

      const result = await repo.transaction(
        ['attendance', 'attendance_sessions', 'company_settings', 'leave_requests', 'activity_logs'],
        (ctx) => {
          const settings = ctx.get('company_settings')[0];
          const workDate = formatWorkDateInTimezone(now, settings?.timezone || 'UTC');
          const sessions = ctx.get('attendance_sessions');
          const alreadyOpen = sessions.find(
            (s) => !s.deleted_at && s.employee_id === auth.profile!.id && s.source === 'manual_clock' && s.logout_at === null
          );
          if (alreadyOpen) {
            return { error: 'You already have an active verified work session.' };
          }

          const attList = ctx.get('attendance');
          let att = attList.find(
            (a) => !a.deleted_at && a.employee_id === auth.profile!.id && a.work_date === workDate
          );
          let isNew = false;
          if (!att) {
            isNew = true;
            att = {
              id: crypto.randomUUID(),
              employee_id: auth.profile!.id,
              user_id: auth.user.id,
              work_date: workDate,
              status: 'Present',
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

          const newSess: AttendanceSessionRecord = {
            id: crypto.randomUUID(),
            attendance_id: att.id,
            employee_id: auth.profile!.id,
            user_id: auth.user.id,
            session_id: `clock-${crypto.randomBytes(6).toString('hex')}`,
            work_date: workDate,
            login_at: nowIso,
            logout_at: null,
            duration_minutes: 0,
            source: 'manual_clock',
            is_verified_work: true,
            status: 'open',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };

          const nextSessions = [...sessions, newSess];
          const recomputed = recomputeAttendanceTotals(att, nextSessions, settings, ctx.get('leave_requests'));
          ctx.set('attendance_sessions', nextSessions);
          ctx.set(
            'attendance',
            isNew ? [...attList, recomputed] : attList.map((a) => (a.id === att!.id ? recomputed : a))
          );

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile!.full_name,
                target_employee_id: auth.profile!.id,
                action: 'Work Session Started',
                category: 'attendance' as const,
                details: `Clocked in for verified working time on ${workDate}.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );

          return { attendance: recomputed, session: newSess };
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

  app.post('/api/attendance/clock-out', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.profile) {
        res.status(400).json({ error: 'Employee profile is required.' });
        return;
      }
      const now = new Date();
      const nowIso = now.toISOString();

      const result = await repo.transaction(
        ['attendance', 'attendance_sessions', 'company_settings', 'leave_requests', 'activity_logs'],
        (ctx) => {
          const settings = ctx.get('company_settings')[0];
          const sessions = ctx.get('attendance_sessions');
          const open = sessions.find(
            (s) => !s.deleted_at && s.employee_id === auth.profile!.id && s.source === 'manual_clock' && s.logout_at === null
          );
          if (!open) {
            return { error: 'No active verified work session found.' };
          }
          const mins = Math.max(1, Math.round((now.getTime() - Date.parse(open.login_at)) / 60_000));
          const updatedSessions = sessions.map((s) =>
            s.id === open.id
              ? { ...s, logout_at: nowIso, duration_minutes: mins, status: 'closed' as const, updated_at: nowIso }
              : s
          );
          ctx.set('attendance_sessions', updatedSessions);

          const attList = ctx.get('attendance');
          const att = attList.find((a) => a.id === open.attendance_id);
          let updatedAtt: AttendanceRecord | null = null;
          if (att) {
            updatedAtt = recomputeAttendanceTotals(att, updatedSessions, settings, ctx.get('leave_requests'));
            ctx.set('attendance', attList.map((a) => (a.id === att.id ? updatedAtt! : a)));
          }

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile!.full_name,
                target_employee_id: auth.profile!.id,
                action: 'Work Session Ended',
                category: 'attendance' as const,
                details: `Clocked out after ${mins} minutes of verified working time.`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
          return { attendance: updatedAtt, duration_minutes: mins };
        }
      );

      if ('error' in result) {
        res.status(409).json(result);
        return;
      }
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  // Employee achievements
  app.get('/api/achievements/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const empId = auth.profile?.id || '';
      const [awards, catalog] = await Promise.all([
        repo.read('employee_achievements'),
        repo.read('achievements'),
      ]);
      const items = awards
        .filter((ea) => !ea.deleted_at && ea.employee_id === empId)
        .map((ea) => {
          const def = catalog.find((a) => a.id === ea.achievement_id);
          return {
            ...ea,
            title: def?.title || 'Achievement',
            category: def?.category || 'General',
            description: def?.description || '',
            badge_icon: def?.badge_icon || 'award',
            badge_color: def?.badge_color || '#8B9CFB',
          };
        })
        .sort((a, b) => b.award_date.localeCompare(a.award_date));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  // Notifications
  app.get('/api/notifications', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const all = await repo.read('notifications');
      const items = all
        .filter((n) => !n.deleted_at && n.user_id === auth.user.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({
        items,
        unreadCount: items.filter((n) => !n.is_read).length,
      });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/:id/read', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const nowIso = new Date().toISOString();
      await repo.mutate('notifications', (list) => ({
        next: list.map((n) =>
          n.id === req.params.id && n.user_id === auth.user.id
            ? { ...n, is_read: true, read_at: nowIso, updated_at: nowIso }
            : n
        ),
        result: undefined,
      }));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/notifications/read-all', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const nowIso = new Date().toISOString();
      await repo.mutate('notifications', (list) => ({
        next: list.map((n) =>
          n.user_id === auth.user.id && !n.is_read
            ? { ...n, is_read: true, read_at: nowIso, updated_at: nowIso }
            : n
        ),
        result: undefined,
      }));
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  // Employee activity timeline
  app.get('/api/activity/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const logs = await repo.read('activity_logs');
      const filtered = logs.filter(
        (l) => l.actor_user_id === auth.user.id || (auth.profile && l.target_employee_id === auth.profile.id)
      );
      const page = Number(req.query.page || 1);
      const pageSize = Number(req.query.pageSize || 25);
      res.json(repo.paginate(filtered, page, pageSize));
    } catch (err) {
      next(err);
    }
  });

  // Announcements read (all authenticated users)
  app.get('/api/announcements', requireAuth, async (_req, res, next) => {
    try {
      const all = await repo.read('announcements');
      const items = all
        .filter((a) => !a.deleted_at)
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  // Employee leave requests
  app.get('/api/leave/me', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const all = await repo.read('leave_requests');
      const items = all
        .filter((l) => !l.deleted_at && l.user_id === auth.user.id)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      res.json({ items });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/leave', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      if (!auth.profile) {
        res.status(400).json({ error: 'Employee profile is required to submit leave requests.' });
        return;
      }
      const { leave_type, start_date, end_date, reason } = req.body || {};
      const validTypes = ['Annual', 'Sick', 'Personal', 'Parental', 'Unpaid'];
      if (!validTypes.includes(leave_type)) {
        res.status(400).json({ error: 'Invalid leave type selected.' });
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(start_date)) || !/^\d{4}-\d{2}-\d{2}$/.test(String(end_date))) {
        res.status(400).json({ error: 'Valid start and end dates are required.' });
        return;
      }
      if (end_date < start_date) {
        res.status(400).json({ error: 'End date cannot be earlier than start date.' });
        return;
      }
      const reasonText = String(reason || '').trim().slice(0, 500);
      if (reasonText.length < 3) {
        res.status(400).json({ error: 'Please include a brief reason for the leave request.' });
        return;
      }

      const nowIso = new Date().toISOString();
      const created = await repo.transaction(
        ['leave_requests', 'company_settings', 'users', 'notifications', 'activity_logs'],
        (ctx) => {
          const settings = ctx.get('company_settings')[0];
          const daysCount = calcLeaveDays(start_date, end_date, settings?.weekly_holidays || [0, 6]);
          const record: LeaveRequestRecord = {
            id: crypto.randomUUID(),
            employee_id: auth.profile!.id,
            user_id: auth.user.id,
            leave_type,
            start_date,
            end_date,
            days_count: daysCount,
            reason: reasonText,
            status: 'Pending',
            reviewed_by_user_id: null,
            reviewed_by_name: null,
            reviewed_at: null,
            review_note: '',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          };
          ctx.set('leave_requests', [record, ...ctx.get('leave_requests')]);

          const admins = ctx.get('users').filter((u) => !u.deleted_at && u.status === 'active' && u.user_type === 'admin');
          const adminNotifs = admins.map((admin) => ({
            id: crypto.randomUUID(),
            user_id: admin.id,
            title: 'New Leave Request',
            message: `${auth.profile!.full_name} requested ${daysCount} day(s) of ${leave_type} leave (${start_date} to ${end_date}).`,
            category: 'leave' as const,
            is_read: false,
            read_at: null,
            link_section: 'leave',
            created_at: nowIso,
            updated_at: nowIso,
            deleted_at: null,
          }));
          ctx.set('notifications', [...adminNotifs, ...ctx.get('notifications')]);

          ctx.set(
            'activity_logs',
            [
              {
                id: crypto.randomUUID(),
                actor_user_id: auth.user.id,
                actor_name: auth.profile!.full_name,
                target_employee_id: auth.profile!.id,
                action: 'Leave Requested',
                category: 'leave' as const,
                details: `${leave_type} leave from ${start_date} to ${end_date} (${daysCount} day(s)).`,
                ip_address: req.ip || '127.0.0.1',
                created_at: nowIso,
                updated_at: nowIso,
                deleted_at: null,
              },
              ...ctx.get('activity_logs'),
            ].slice(0, 2000)
          );
          return record;
        }
      );

      res.status(201).json({ leave: created });
    } catch (err) {
      next(err);
    }
  });

  app.post('/api/leave/:id/cancel', requireAuth, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const nowIso = new Date().toISOString();
      const ok = await repo.mutate('leave_requests', (list) => {
        const target = list.find((l) => l.id === req.params.id && l.user_id === auth.user.id && !l.deleted_at);
        if (!target || target.status !== 'Pending') return { next: list, result: false };
        return {
          next: list.map((l) => (l.id === target.id ? { ...l, status: 'Cancelled' as const, updated_at: nowIso } : l)),
          result: true,
        };
      });
      if (!ok) {
        res.status(400).json({ error: 'Only your pending leave requests can be cancelled.' });
        return;
      }
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });
}
