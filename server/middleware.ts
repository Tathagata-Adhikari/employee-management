import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from './config.ts';
import type { JsonRepository } from './storage/jsonRepository.ts';
import { hashToken, parseCookieHeader } from './core/security.ts';
import type { EmployeeProfileRecord, RoleRecord, SessionRecord, UserRecord } from './types.ts';

export const SESSION_COOKIE_NAME = 'ems_sid';

export interface AuthContext {
  session: SessionRecord;
  user: UserRecord;
  profile: EmployeeProfileRecord | null;
  role: RoleRecord | null;
  permissions: Set<string>;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext;
    }
  }
}

export function shouldUseSecureCookie(req: Request, config: AppConfig): boolean {
  if (config.cookieSecureMode === 'true') return true;
  if (config.cookieSecureMode === 'false') return false;
  const proto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return req.secure || proto.includes('https');
}

export function setSessionCookie(req: Request, res: Response, token: string, config: AppConfig, maxAgeSec: number): void {
  const isSecure = shouldUseSecureCookie(req, config);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.max(0, Math.floor(maxAgeSec))}`,
  ];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response, config: AppConfig): void {
  const isSecure = shouldUseSecureCookie(req, config);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (isSecure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const t = authHeader.slice(7).trim();
    if (t) return t;
  }
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[SESSION_COOKIE_NAME] || null;
}

export function createAuthMiddleware(repo: JsonRepository, config: AppConfig) {
  return async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
    try {
      const token = extractSessionToken(req);
      if (!token) {
        res.status(401).json({ error: 'Authentication required' });
        return;
      }

      const tokenHash = hashToken(token);
      const sessions = await repo.read('sessions');
      const session = sessions.find((s) => s.token_hash === tokenHash && !s.revoked_at && !s.deleted_at);
      if (!session) {
        clearSessionCookie(req, res, config);
        res.status(401).json({ error: 'Invalid or expired session' });
        return;
      }

      const now = Date.now();
      const expiresMs = Date.parse(session.expires_at);
      const settingsList = await repo.read('company_settings');
      const idleMins = settingsList[0]?.session_idle_minutes || config.sessionIdleMinutes;
      const lastActiveMs = Date.parse(session.last_active_at);

      if (Number.isNaN(expiresMs) || expiresMs <= now || now - lastActiveMs > idleMins * 60_000) {
        await repo.mutate('sessions', (list) => ({
          next: list.map((s) => (s.id === session.id ? { ...s, revoked_at: new Date().toISOString() } : s)),
          result: undefined,
        }));
        clearSessionCookie(req, res, config);
        res.status(401).json({ error: 'Session expired due to inactivity. Please sign in again.' });
        return;
      }

      const users = await repo.read('users');
      const user = users.find((u) => u.id === session.user_id && !u.deleted_at);
      if (!user || user.status !== 'active') {
        clearSessionCookie(req, res, config);
        res.status(401).json({ error: 'Account is inactive or unavailable' });
        return;
      }

      // CSRF verification on cookie-authenticated state-changing requests
      const method = req.method.toUpperCase();
      const isMutation = method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE';
      const usedBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
      if (isMutation && !usedBearer) {
        const csrfHeader = String(req.headers['x-csrf-token'] || '');
        const xrw = String(req.headers['x-requested-with'] || '');
        if (csrfHeader !== session.csrf_token && xrw !== 'MeridianEMS') {
          res.status(403).json({ error: 'CSRF validation failed' });
          return;
        }
      }

      const [profiles, roles, rolePermissions] = await Promise.all([
        repo.read('employee_profiles'),
        repo.read('roles'),
        repo.read('role_permissions'),
      ]);

      const profile = user.employee_id ? profiles.find((p) => p.id === user.employee_id && !p.deleted_at) || null : null;
      const role = roles.find((r) => r.id === user.role_id && !r.deleted_at) || null;
      const permKeys = new Set<string>();
      if (role) {
        for (const rp of rolePermissions) {
          if (rp.role_id === role.id && !rp.deleted_at) {
            permKeys.add(rp.permission_key);
          }
        }
      }

      // Update idle activity timestamp only if >30s elapsed to avoid write amplification
      if (now - lastActiveMs > 30_000) {
        const nowIso = new Date(now).toISOString();
        void repo.mutate('sessions', (list) => ({
          next: list.map((s) => (s.id === session.id ? { ...s, last_active_at: nowIso, updated_at: nowIso } : s)),
          result: undefined,
        }));
      }

      req.auth = { session, user, profile, role, permissions: permKeys };
      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requirePermission(permissionKey: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const auth = req.auth;
    if (!auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (auth.role?.is_super_admin || auth.permissions.has(permissionKey)) {
      next();
      return;
    }
    res.status(403).json({ error: 'You do not have permission to perform this action.' });
  };
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const auth = req.auth;
  if (!auth) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (auth.user.user_type === 'admin' || auth.role?.is_super_admin || auth.permissions.has('dashboard.admin.view')) {
    next();
    return;
  }
  res.status(403).json({ error: 'Administrator access required.' });
}
