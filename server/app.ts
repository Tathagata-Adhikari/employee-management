import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { ensureAppDirectories, type AppConfig } from './config.ts';
import { JsonRepository, StorageCorruptionError } from './storage/jsonRepository.ts';
import { BackupService } from './storage/backupService.ts';
import { createAuthMiddleware } from './middleware.ts';
import { registerAuthAndSetupRoutes } from './routes/authRoutes.ts';
import { registerPortalRoutes } from './routes/portalRoutes.ts';
import { registerAdminRoutes } from './routes/adminRoutes.ts';
import { registerChatRoutes } from './routes/chatRoutes.ts';
import { formatWorkDateInTimezone } from './services/attendanceService.ts';
import crypto from 'crypto';

export interface EmsServerContext {
  app: Express;
  repo: JsonRepository;
  backupService: BackupService;
  shutdown: () => Promise<void>;
}

export function createEmsApp(config: AppConfig): EmsServerContext {
  ensureAppDirectories(config);

  const repo = new JsonRepository(config.dataDir, config.walDir, config.locksDir);
  repo.initialize();

  const backupService = new BackupService(
    repo,
    config.backupsDir,
    config.uploadsDir,
    config.backupRetentionCount
  );

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (never set X-Frame-Options: DENY inside AI Studio preview iframe)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
  });

  // Trusted-host validation (only enforced if explicitly configured beyond empty)
  if (config.trustedHosts.length > 0 && process.env.EMS_ENFORCE_TRUSTED_HOSTS === 'true') {
    app.use((req, res, next) => {
      const host = String(req.headers.host || '').split(':')[0].toLowerCase();
      if (host && !config.trustedHosts.includes(host)) {
        res.status(400).json({ error: 'Untrusted host header.' });
        return;
      }
      next();
    });
  }

  app.use(express.json({ limit: '4mb' }));

  // Health check endpoint
  app.get('/api/health', (_req, res) => {
    const diags = repo.getDiagnostics();
    const hasCorruption = diags.some((d) => d.status === 'corrupted');
    res.status(hasCorruption ? 503 : 200).json({
      status: hasCorruption ? 'degraded' : 'ok',
      timestamp: new Date().toISOString(),
      storageCollections: diags.length,
      corruptedCollections: diags.filter((d) => d.status === 'corrupted').map((d) => d.collection),
    });
  });

  const requireAuth = createAuthMiddleware(repo, config);
  registerAuthAndSetupRoutes(app, repo, config, requireAuth);
  registerPortalRoutes(app, repo, config, requireAuth);
  registerAdminRoutes(app, repo, backupService, config, requireAuth);
  registerChatRoutes(app, repo, config, requireAuth);

  // Explicit 404 for unknown API paths
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Safe error handler — never leaks stack traces or secrets to the client
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof StorageCorruptionError) {
      res.status(503).json({
        error: err.message,
        collection: err.collection,
        quarantinedFile: err.quarantinedFile,
      });
      return;
    }
    const maybeErr = err as { code?: string; type?: string; message?: string };
    if (maybeErr?.code === 'LIMIT_FILE_SIZE') {
      res.status(413).json({ error: 'File exceeds the 5 MB maximum upload size.' });
      return;
    }
    if (maybeErr?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Malformed JSON request body.' });
      return;
    }
    console.error('[EMS ERROR]', maybeErr?.message || err);
    res.status(500).json({ error: 'An internal server error occurred.' });
  });

  // Background idempotent local scheduler (birthday/anniversary reminders + auto-backup check)
  let schedulerRunning = false;
  const schedulerTimer = setInterval(async () => {
    if (schedulerRunning) return;
    schedulerRunning = true;
    try {
      const settingsList = await repo.read('company_settings');
      const settings = settingsList[0];
      if (!settings) return;
      const today = formatWorkDateInTimezone(new Date(), settings.timezone);

      // Birthday & anniversary reminders (runs at most once per calendar day in company timezone)
      if (settings.last_reminder_run_date !== today) {
        await repo.transaction(
          ['company_settings', 'employee_profiles', 'users', 'notifications'],
          (ctx) => {
            const curSettings = ctx.get('company_settings')[0];
            if (!curSettings || curSettings.last_reminder_run_date === today) return;
            const mmdd = today.slice(5, 10);
            const activeProfiles = ctx.get('employee_profiles').filter((p) => !p.deleted_at);
            const admins = ctx.get('users').filter((u) => !u.deleted_at && u.status === 'active' && u.user_type === 'admin');
            const newNotifs = [];
            const nowIso = new Date().toISOString();

            for (const p of activeProfiles) {
              if (p.date_of_birth && p.date_of_birth.slice(5, 10) === mmdd) {
                for (const a of admins) {
                  newNotifs.push({
                    id: crypto.randomUUID(),
                    user_id: a.id,
                    title: 'Birthday Reminder',
                    message: `Today is ${p.full_name}'s birthday.`,
                    category: 'system' as const,
                    is_read: false,
                    read_at: null,
                    link_section: 'employees',
                    created_at: nowIso,
                    updated_at: nowIso,
                    deleted_at: null,
                  });
                }
              }
              if (
                p.date_of_joining &&
                p.date_of_joining.slice(5, 10) === mmdd &&
                p.date_of_joining.slice(0, 4) < today.slice(0, 4)
              ) {
                const years = Number(today.slice(0, 4)) - Number(p.date_of_joining.slice(0, 4));
                for (const a of admins) {
                  newNotifs.push({
                    id: crypto.randomUUID(),
                    user_id: a.id,
                    title: 'Work Anniversary Reminder',
                    message: `${p.full_name} celebrates ${years} year(s) with the organization today.`,
                    category: 'system' as const,
                    is_read: false,
                    read_at: null,
                    link_section: 'employees',
                    created_at: nowIso,
                    updated_at: nowIso,
                    deleted_at: null,
                  });
                }
              }
            }
            if (newNotifs.length > 0) {
              ctx.set('notifications', [...newNotifs, ...ctx.get('notifications')]);
            }
            ctx.set('company_settings', [{ ...curSettings, last_reminder_run_date: today, updated_at: nowIso }]);
          }
        );
      }

      // Scheduled automatic backup check
      const lastBackupMs = settings.last_auto_backup_at ? Date.parse(settings.last_auto_backup_at) : 0;
      const intervalMs = Math.max(1, settings.auto_backup_interval_hours || 24) * 3600_000;
      if (Date.now() - lastBackupMs >= intervalMs) {
        await backupService.createBackup('Scheduled automatic backup', 'scheduled', 'System Scheduler');
        await repo.mutate('company_settings', (list) => ({
          next: list.map((s, idx) =>
            idx === 0 ? { ...s, last_auto_backup_at: new Date().toISOString() } : s
          ),
          result: undefined,
        }));
      }
    } catch {
      // Non-fatal background tick
    } finally {
      schedulerRunning = false;
    }
  }, 60_000);
  schedulerTimer.unref?.();

  return {
    app,
    repo,
    backupService,
    shutdown: async () => {
      clearInterval(schedulerTimer);
      await repo.lockManager.waitForIdle(5_000);
    },
  };
}
