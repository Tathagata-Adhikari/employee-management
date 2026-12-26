import path from 'path';
import fs from 'fs';
import os from 'os';

export interface AppConfig {
  host: string;
  port: number;
  appBaseUrl: string;
  dataDir: string;
  uploadsDir: string;
  profilePhotosDir: string;
  certificatesDir: string;
  backupsDir: string;
  logsDir: string;
  tempExportsDir: string;
  walDir: string;
  locksDir: string;
  sessionTtlHours: number;
  sessionIdleMinutes: number;
  backupRetentionCount: number;
  autoBackupIntervalHours: number;
  cookieSecureMode: 'auto' | 'true' | 'false';
  trustedHosts: string[];
  defaultTimezone: string;
  maxUploadBytes: number;
  chatMaxUploadBytes: number;
}

function resolveDir(envValue: string | undefined, fallbackRelative: string): string {
  const base = process.cwd();
  const target = envValue && envValue.trim().length > 0 ? envValue.trim() : fallbackRelative;
  return path.resolve(base, target);
}

export function loadConfig(): AppConfig {
  const dataDir = resolveDir(process.env.EMS_DATA_DIR, './data');
  const uploadsDir = resolveDir(process.env.EMS_UPLOADS_DIR, './uploads');
  const backupsDir = resolveDir(process.env.EMS_BACKUPS_DIR, './backups');
  const logsDir = resolveDir(process.env.EMS_LOGS_DIR, './logs');
  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const trustedRaw = process.env.EMS_TRUSTED_HOSTS || '';
  const trustedHosts = trustedRaw
    .split(',')
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);

  return {
    host,
    port,
    appBaseUrl: process.env.APP_BASE_URL || `http://localhost:${port}`,
    dataDir,
    uploadsDir,
    profilePhotosDir: path.join(uploadsDir, 'profile_photos'),
    certificatesDir: path.join(uploadsDir, 'certificates'),
    backupsDir,
    logsDir,
    tempExportsDir: path.join(logsDir, 'temp_exports'),
    walDir: path.join(dataDir, '.wal'),
    locksDir: path.join(dataDir, '.locks'),
    sessionTtlHours: Math.max(1, Number.parseInt(process.env.EMS_SESSION_TTL_HOURS || '24', 10) || 24),
    sessionIdleMinutes: Math.max(5, Number.parseInt(process.env.EMS_SESSION_IDLE_MINUTES || '60', 10) || 60),
    backupRetentionCount: Math.max(1, Number.parseInt(process.env.EMS_BACKUP_RETENTION_COUNT || '14', 10) || 14),
    autoBackupIntervalHours: Math.max(1, Number.parseInt(process.env.EMS_AUTO_BACKUP_INTERVAL_HOURS || '24', 10) || 24),
    cookieSecureMode:
      process.env.EMS_COOKIE_SECURE === 'true'
        ? 'true'
        : process.env.EMS_COOKIE_SECURE === 'false'
        ? 'false'
        : 'auto',
    trustedHosts,
    defaultTimezone: process.env.EMS_COMPANY_TZ || 'UTC',
    maxUploadBytes: 5 * 1024 * 1024, // 5 MB
    chatMaxUploadBytes: 25 * 1024 * 1024, // 25 MB for chat file sharing
  };
}

export function ensureAppDirectories(config: AppConfig): void {
  const dirs = [
    config.dataDir,
    config.walDir,
    config.locksDir,
    config.uploadsDir,
    config.profilePhotosDir,
    config.certificatesDir,
    config.backupsDir,
    config.logsDir,
    config.tempExportsDir,
  ];
  for (const dir of dirs) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    try {
      fs.chmodSync(dir, 0o700);
    } catch {
      // Ignore chmod errors on filesystems that don't support POSIX modes
    }
  }
}

export function getLanAddresses(): string[] {
  const nets = os.networkInterfaces();
  const addresses: string[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        addresses.push(net.address);
      }
    }
  }
  return addresses;
}
