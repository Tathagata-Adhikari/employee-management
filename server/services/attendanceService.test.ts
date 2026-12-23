import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMonthlySummary,
  calculateSessionMinutes,
  isLateArrival,
  isWeeklyHoliday,
  recomputeAttendanceTotals,
} from './attendanceService';
import type { AttendanceRecord, AttendanceSessionRecord, CompanySettingsRecord, LeaveRequestRecord } from '../types';

const baseSettings: CompanySettingsRecord = {
  id: 'set-1',
  company_name: 'Test Org',
  company_tagline: '',
  timezone: 'UTC',
  work_start_time: '09:00',
  work_end_time: '17:30',
  late_grace_minutes: 15,
  half_day_threshold_minutes: 240,
  full_day_threshold_minutes: 480,
  weekly_holidays: [0, 6],
  mark_present_on_login: true,
  require_logout_for_completion: true,
  session_idle_minutes: 60,
  backup_retention_count: 14,
  auto_backup_interval_hours: 24,
  allow_overnight_shifts: false,
  last_reminder_run_date: null,
  last_auto_backup_at: null,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  deleted_at: null,
};

test('isLateArrival respects grace period in company timezone', () => {
  assert.equal(isLateArrival(new Date('2026-12-23T09:10:00Z'), baseSettings), false);
  assert.equal(isLateArrival(new Date('2026-12-23T09:15:00Z'), baseSettings), false);
  assert.equal(isLateArrival(new Date('2026-12-23T09:16:00Z'), baseSettings), true);
});

test('calculateSessionMinutes handles null and reversed timestamps safely', () => {
  assert.equal(calculateSessionMinutes('2026-12-23T09:00:00Z', null), 0);
  assert.equal(calculateSessionMinutes('2026-12-23T10:00:00Z', '2026-12-23T09:00:00Z'), 0);
  assert.equal(calculateSessionMinutes('2026-12-23T09:00:00Z', '2026-12-23T17:00:00Z'), 480);
});

test('isWeeklyHoliday identifies Saturday and Sunday correctly', () => {
  assert.equal(isWeeklyHoliday('2026-12-26', [0, 6]), true); // Saturday
  assert.equal(isWeeklyHoliday('2026-12-27', [0, 6]), true); // Sunday
  assert.equal(isWeeklyHoliday('2026-12-23', [0, 6]), false); // Wednesday
});

test('recomputeAttendanceTotals distinguishes auth sessions from verified work sessions', () => {
  const att: AttendanceRecord = {
    id: 'att-1',
    employee_id: 'emp-1',
    user_id: 'u-1',
    work_date: '2026-12-22',
    status: 'Present',
    first_login_at: null,
    last_logout_at: null,
    auth_duration_minutes: 0,
    verified_work_minutes: 0,
    is_incomplete: false,
    needs_review: false,
    remarks: '',
    modified_by: null,
    created_at: '2026-12-22T09:00:00Z',
    updated_at: '2026-12-22T09:00:00Z',
    deleted_at: null,
  };

  const sessions: AttendanceSessionRecord[] = [
    {
      id: 's-auth',
      attendance_id: 'att-1',
      employee_id: 'emp-1',
      user_id: 'u-1',
      session_id: 'sess-1',
      work_date: '2026-12-22',
      login_at: '2026-12-22T09:00:00Z',
      logout_at: '2026-12-22T10:00:00Z',
      duration_minutes: 60,
      source: 'auth',
      is_verified_work: false,
      status: 'closed',
      created_at: '2026-12-22T09:00:00Z',
      updated_at: '2026-12-22T10:00:00Z',
      deleted_at: null,
    },
    {
      id: 's-work',
      attendance_id: 'att-1',
      employee_id: 'emp-1',
      user_id: 'u-1',
      session_id: 'clock-1',
      work_date: '2026-12-22',
      login_at: '2026-12-22T09:05:00Z',
      logout_at: '2026-12-22T17:05:00Z',
      duration_minutes: 480,
      source: 'manual_clock',
      is_verified_work: true,
      status: 'closed',
      created_at: '2026-12-22T09:05:00Z',
      updated_at: '2026-12-22T17:05:00Z',
      deleted_at: null,
    },
  ];

  const out = recomputeAttendanceTotals(att, sessions, baseSettings, []);
  assert.equal(out.auth_duration_minutes, 540);
  assert.equal(out.verified_work_minutes, 480);
  assert.equal(out.status, 'Present');
  assert.equal(out.is_incomplete, false);
});

test('recomputeAttendanceTotals flags past missing-logout sessions as Incomplete', () => {
  const att: AttendanceRecord = {
    id: 'att-2',
    employee_id: 'emp-1',
    user_id: 'u-1',
    work_date: '2026-01-05',
    status: 'Present',
    first_login_at: null,
    last_logout_at: null,
    auth_duration_minutes: 0,
    verified_work_minutes: 0,
    is_incomplete: false,
    needs_review: false,
    remarks: '',
    modified_by: null,
    created_at: '2026-01-05T09:00:00Z',
    updated_at: '2026-01-05T09:00:00Z',
    deleted_at: null,
  };
  const openSess: AttendanceSessionRecord[] = [
    {
      id: 's-open',
      attendance_id: 'att-2',
      employee_id: 'emp-1',
      user_id: 'u-1',
      session_id: 'sess-open',
      work_date: '2026-01-05',
      login_at: '2026-01-05T09:00:00Z',
      logout_at: null,
      duration_minutes: 0,
      source: 'auth',
      is_verified_work: false,
      status: 'open',
      created_at: '2026-01-05T09:00:00Z',
      updated_at: '2026-01-05T09:00:00Z',
      deleted_at: null,
    },
  ];
  const out = recomputeAttendanceTotals(att, openSess, baseSettings, []);
  assert.equal(out.status, 'Incomplete');
  assert.equal(out.is_incomplete, true);
  assert.equal(out.needs_review, true);
});

test('calculateMonthlySummary excludes approved leave days from denominator', () => {
  const leaves: LeaveRequestRecord[] = [
    {
      id: 'lv-1',
      employee_id: 'emp-1',
      user_id: 'u-1',
      leave_type: 'Annual',
      start_date: '2026-12-01',
      end_date: '2026-12-01',
      days_count: 1,
      reason: 'PTO',
      status: 'Approved',
      reviewed_by_user_id: 'adm',
      reviewed_by_name: 'Admin',
      reviewed_at: '2026-11-28T00:00:00Z',
      review_note: '',
      created_at: '2026-11-28T00:00:00Z',
      updated_at: '2026-11-28T00:00:00Z',
      deleted_at: null,
    },
  ];
  const summary = calculateMonthlySummary('emp-1', '2026-12', [], leaves, baseSettings, '2026-12-01');
  assert.equal(summary.leaveDays, 1);
  assert.ok(summary.workingDaysCount >= 1);
});
