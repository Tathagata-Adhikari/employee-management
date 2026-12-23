import type {
  AttendanceRecord,
  AttendanceSessionRecord,
  AttendanceStatus,
  CompanySettingsRecord,
  LeaveRequestRecord,
} from '../types.ts';

/**
 * Pure, deterministic attendance calculation utilities.
 * Decoupled from HTTP and filesystem layers for fast unit testing.
 */

export function formatWorkDateInTimezone(date: Date, timeZone: string): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const y = parts.find((p) => p.type === 'year')?.value || '1970';
    const m = parts.find((p) => p.type === 'month')?.value || '01';
    const d = parts.find((p) => p.type === 'day')?.value || '01';
    return `${y}-${m}-${d}`;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function getMinutesOfDayInTimezone(date: Date, timeZone: string): number {
  try {
    const formatter = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const hh = Number(parts.find((p) => p.type === 'hour')?.value || '0');
    const mm = Number(parts.find((p) => p.type === 'minute')?.value || '0');
    return (hh === 24 ? 0 : hh) * 60 + mm;
  } catch {
    return date.getUTCHours() * 60 + date.getUTCMinutes();
  }
}

export function parseTimeToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return 9 * 60;
  const h = Math.min(23, Math.max(0, Number(match[1])));
  const m = Math.min(59, Math.max(0, Number(match[2])));
  return h * 60 + m;
}

export function getDayOfWeekForWorkDate(workDate: string): number {
  const [y, m, d] = workDate.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
}

export function isWeeklyHoliday(workDate: string, weeklyHolidays: number[]): boolean {
  const dow = getDayOfWeekForWorkDate(workDate);
  return weeklyHolidays.includes(dow);
}

export function isEmployeeOnApprovedLeave(
  employeeId: string,
  workDate: string,
  leaves: LeaveRequestRecord[]
): boolean {
  return leaves.some(
    (l) =>
      !l.deleted_at &&
      l.employee_id === employeeId &&
      l.status === 'Approved' &&
      l.start_date <= workDate &&
      l.end_date >= workDate
  );
}

export function isLateArrival(loginAt: Date, settings: CompanySettingsRecord): boolean {
  const startMinutes = parseTimeToMinutes(settings.work_start_time);
  const actualMinutes = getMinutesOfDayInTimezone(loginAt, settings.timezone);
  const grace = Math.max(0, settings.late_grace_minutes);
  return actualMinutes > startMinutes + grace;
}

export function calculateSessionMinutes(loginIso: string, logoutIso: string | null): number {
  if (!logoutIso) return 0;
  const start = Date.parse(loginIso);
  const end = Date.parse(logoutIso);
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 0;
  return Math.round((end - start) / 60_000);
}

/**
 * Recompute an attendance record strictly from its underlying sessions.
 * Distinguishes authentication session time from verified working time.
 */
export function recomputeAttendanceTotals(
  record: AttendanceRecord,
  sessions: AttendanceSessionRecord[],
  settings: CompanySettingsRecord,
  leaves: LeaveRequestRecord[]
): AttendanceRecord {
  const daySessions = sessions
    .filter((s) => !s.deleted_at && s.attendance_id === record.id)
    .sort((a, b) => a.login_at.localeCompare(b.login_at));

  if (daySessions.length === 0) {
    if (isEmployeeOnApprovedLeave(record.employee_id, record.work_date, leaves)) {
      return { ...record, status: 'Leave', auth_duration_minutes: 0, verified_work_minutes: 0, is_incomplete: false };
    }
    if (isWeeklyHoliday(record.work_date, settings.weekly_holidays)) {
      return { ...record, status: 'Holiday', auth_duration_minutes: 0, verified_work_minutes: 0, is_incomplete: false };
    }
    return record;
  }

  const firstLoginAt = daySessions[0].login_at;
  const closedSessions = daySessions.filter((s) => s.logout_at !== null);
  const lastLogoutAt =
    closedSessions.length > 0
      ? closedSessions.reduce((max, s) => (s.logout_at! > max ? s.logout_at! : max), closedSessions[0].logout_at!)
      : null;

  const hasOpenOrIncomplete = daySessions.some((s) => s.status === 'incomplete' || s.logout_at === null);

  let authMinutes = 0;
  let verifiedMinutes = 0;
  for (const s of daySessions) {
    const mins = s.logout_at ? calculateSessionMinutes(s.login_at, s.logout_at) : 0;
    authMinutes += mins;
    if (s.is_verified_work) {
      verifiedMinutes += mins;
    }
  }

  const todayInTz = formatWorkDateInTimezone(new Date(), settings.timezone);
  const isPastDay = record.work_date < todayInTz;

  let status: AttendanceStatus = record.status;
  let isIncomplete = false;
  let needsReview = record.needs_review;

  if (isEmployeeOnApprovedLeave(record.employee_id, record.work_date, leaves)) {
    status = 'Leave';
  } else if (isPastDay && hasOpenOrIncomplete && settings.require_logout_for_completion) {
    status = 'Incomplete';
    isIncomplete = true;
    needsReview = true;
  } else {
    const effectiveMinutes = verifiedMinutes > 0 ? verifiedMinutes : authMinutes;
    const late = isLateArrival(new Date(firstLoginAt), settings);
    if (lastLogoutAt && effectiveMinutes > 0 && effectiveMinutes < settings.half_day_threshold_minutes) {
      status = 'Half-day';
    } else if (late) {
      status = 'Late';
    } else if (settings.mark_present_on_login || verifiedMinutes > 0) {
      status = 'Present';
    }
  }

  return {
    ...record,
    first_login_at: firstLoginAt,
    last_logout_at: lastLogoutAt,
    auth_duration_minutes: authMinutes,
    verified_work_minutes: verifiedMinutes,
    status,
    is_incomplete: isIncomplete,
    needs_review: needsReview,
  };
}

export function enumerateWorkingDaysInMonth(
  year: number,
  month1Based: number,
  weeklyHolidays: number[],
  upToDate?: string
): string[] {
  const days: string[] = [];
  const daysInMonth = new Date(Date.UTC(year, month1Based, 0)).getUTCDate();
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${year}-${String(month1Based).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    if (upToDate && iso > upToDate) break;
    if (!isWeeklyHoliday(iso, weeklyHolidays)) {
      days.push(iso);
    }
  }
  return days;
}

export interface MonthlyAttendanceSummary {
  month: string;
  workingDaysCount: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  leaveDays: number;
  absentDays: number;
  incompleteDays: number;
  totalVerifiedMinutes: number;
  totalAuthMinutes: number;
  attendancePercentage: number;
}

export function calculateMonthlySummary(
  employeeId: string,
  monthYYYYMM: string,
  records: AttendanceRecord[],
  leaves: LeaveRequestRecord[],
  settings: CompanySettingsRecord,
  dateOfJoining?: string
): MonthlyAttendanceSummary {
  const [yStr, mStr] = monthYYYYMM.split('-');
  const year = Number(yStr) || new Date().getUTCFullYear();
  const month = Number(mStr) || new Date().getUTCMonth() + 1;
  const today = formatWorkDateInTimezone(new Date(), settings.timezone);
  const allWorkDays = enumerateWorkingDaysInMonth(year, month, settings.weekly_holidays, today);
  const eligibleWorkDays = dateOfJoining ? allWorkDays.filter((d) => d >= dateOfJoining) : allWorkDays;

  const byDate = new Map<string, AttendanceRecord>();
  for (const r of records) {
    if (!r.deleted_at && r.employee_id === employeeId && r.work_date.startsWith(monthYYYYMM)) {
      byDate.set(r.work_date, r);
    }
  }

  let presentDays = 0;
  let lateDays = 0;
  let halfDays = 0;
  let leaveDays = 0;
  let absentDays = 0;
  let incompleteDays = 0;
  let totalVerifiedMinutes = 0;
  let totalAuthMinutes = 0;

  for (const day of eligibleWorkDays) {
    const rec = byDate.get(day);
    if (!rec) {
      if (isEmployeeOnApprovedLeave(employeeId, day, leaves)) {
        leaveDays += 1;
      } else if (day < today) {
        absentDays += 1;
      }
      continue;
    }
    totalVerifiedMinutes += rec.verified_work_minutes || 0;
    totalAuthMinutes += rec.auth_duration_minutes || 0;

    switch (rec.status) {
      case 'Present':
        presentDays += 1;
        break;
      case 'Late':
        lateDays += 1;
        break;
      case 'Half-day':
        halfDays += 1;
        break;
      case 'Leave':
        leaveDays += 1;
        break;
      case 'Incomplete':
        incompleteDays += 1;
        break;
      case 'Absent':
        absentDays += 1;
        break;
      default:
        break;
    }
  }

  // Leave days and weekly holidays are excluded from the denominator unless company policy requires otherwise.
  const countedDays = Math.max(0, eligibleWorkDays.length - leaveDays);
  const attendedUnits = presentDays + lateDays + halfDays * 0.5;
  const attendancePercentage =
    countedDays === 0 ? 0 : Math.min(100, Math.round((attendedUnits / countedDays) * 1000) / 10);

  return {
    month: monthYYYYMM,
    workingDaysCount: eligibleWorkDays.length,
    presentDays,
    lateDays,
    halfDays,
    leaveDays,
    absentDays,
    incompleteDays,
    totalVerifiedMinutes,
    totalAuthMinutes,
    attendancePercentage,
  };
}

export function formatDurationMinutes(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}
