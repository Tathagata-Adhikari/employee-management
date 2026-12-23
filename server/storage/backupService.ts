import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { CollectionName } from '../types.ts';
import { ALL_COLLECTIONS, atomicWriteJsonFile, JsonRepository } from './jsonRepository.ts';

export interface BackupManifest {
  id: string;
  label: string;
  reason: 'manual' | 'scheduled' | 'pre_restore' | 'migration';
  created_at: string;
  created_by: string;
  schema_version: number;
  collections: Record<string, { count: number; sha256: string; bytes: number }>;
  uploads_count: number;
  total_bytes: number;
}

export interface BackupSummary {
  id: string;
  label: string;
  reason: BackupManifest['reason'];
  created_at: string;
  created_by: string;
  schema_version: number;
  collections_count: number;
  uploads_count: number;
  total_bytes: number;
  verified: boolean;
}

function sha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function safeCopyDir(srcDir: string, destDir: string): { count: number; bytes: number } {
  let count = 0;
  let bytes = 0;
  if (!fs.existsSync(srcDir)) return { count, bytes };
  fs.mkdirSync(destDir, { recursive: true, mode: 0o700 });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const src = path.join(srcDir, entry.name);
    const dst = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      const sub = safeCopyDir(src, dst);
      count += sub.count;
      bytes += sub.bytes;
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
      try {
        fs.chmodSync(dst, 0o600);
      } catch {
        // ignore
      }
      count += 1;
      bytes += fs.statSync(dst).size;
    }
  }
  return { count, bytes };
}

export class BackupService {
  private readonly repo: JsonRepository;
  private readonly backupsDir: string;
  private readonly uploadsDir: string;
  private readonly retentionCount: number;

  constructor(repo: JsonRepository, backupsDir: string, uploadsDir: string, retentionCount = 14) {
    this.repo = repo;
    this.backupsDir = path.resolve(backupsDir);
    this.uploadsDir = path.resolve(uploadsDir);
    this.retentionCount = Math.max(1, retentionCount);
    fs.mkdirSync(this.backupsDir, { recursive: true, mode: 0o700 });
  }

  private resolveBackupPath(backupId: string): string {
    if (!/^[a-zA-Z0-9._-]+$/.test(backupId)) {
      throw new Error('Invalid backup identifier');
    }
    const target = path.resolve(this.backupsDir, backupId);
    if (!target.startsWith(this.backupsDir + path.sep)) {
      throw new Error('Invalid backup path');
    }
    return target;
  }

  public async createBackup(
    label: string,
    reason: BackupManifest['reason'],
    createdBy: string
  ): Promise<BackupManifest> {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const shortId = crypto.randomBytes(3).toString('hex');
    const backupId = `backup_${timestamp}_${shortId}`;
    const backupPath = this.resolveBackupPath(backupId);
    const dataTarget = path.join(backupPath, 'data');
    const uploadsTarget = path.join(backupPath, 'uploads');

    return this.repo.lockManager.withLocks(ALL_COLLECTIONS, () => {
      fs.mkdirSync(dataTarget, { recursive: true, mode: 0o700 });
      const manifestCollections: BackupManifest['collections'] = {};
      let totalBytes = 0;

      for (const col of ALL_COLLECTIONS) {
        const src = this.repo.getFilePath(col);
        if (!fs.existsSync(src)) continue;
        const buf = fs.readFileSync(src);
        const parsed = JSON.parse(buf.toString('utf8'));
        const dst = path.join(dataTarget, `${col}.json`);
        fs.writeFileSync(dst, buf, { mode: 0o600 });
        manifestCollections[col] = {
          count: Array.isArray(parsed) ? parsed.length : 1,
          sha256: sha256(buf),
          bytes: buf.byteLength,
        };
        totalBytes += buf.byteLength;
      }

      const uploadsStats = safeCopyDir(this.uploadsDir, uploadsTarget);
      totalBytes += uploadsStats.bytes;

      const schemaDoc = this.repo.readSync('schema_version');
      const manifest: BackupManifest = {
        id: backupId,
        label: label.trim() || `${reason} backup`,
        reason,
        created_at: new Date().toISOString(),
        created_by: createdBy,
        schema_version: schemaDoc.version,
        collections: manifestCollections,
        uploads_count: uploadsStats.count,
        total_bytes: totalBytes,
      };
      atomicWriteJsonFile(path.join(backupPath, 'manifest.json'), manifest);
      this.pruneOldBackups();
      return manifest;
    });
  }

  public listBackups(): BackupSummary[] {
    if (!fs.existsSync(this.backupsDir)) return [];
    const dirs = fs.readdirSync(this.backupsDir, { withFileTypes: true }).filter((d) => d.isDirectory());
    const summaries: BackupSummary[] = [];
    for (const dir of dirs) {
      const manifestPath = path.join(this.backupsDir, dir.name, 'manifest.json');
      if (!fs.existsSync(manifestPath)) continue;
      try {
        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
        const check = this.verifyBackup(manifest.id);
        summaries.push({
          id: manifest.id,
          label: manifest.label,
          reason: manifest.reason,
          created_at: manifest.created_at,
          created_by: manifest.created_by,
          schema_version: manifest.schema_version,
          collections_count: Object.keys(manifest.collections).length,
          uploads_count: manifest.uploads_count,
          total_bytes: manifest.total_bytes,
          verified: check.valid,
        });
      } catch {
        // skip unreadable manifests
      }
    }
    return summaries.sort((a, b) => b.created_at.localeCompare(a.created_at));
  }

  public verifyBackup(backupId: string): { valid: boolean; errors: string[]; manifest?: BackupManifest } {
    const errors: string[] = [];
    let backupPath: string;
    try {
      backupPath = this.resolveBackupPath(backupId);
    } catch {
      return { valid: false, errors: ['Invalid backup identifier'] };
    }
    const manifestPath = path.join(backupPath, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      return { valid: false, errors: ['Backup manifest is missing'] };
    }
    let manifest: BackupManifest;
    try {
      manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BackupManifest;
    } catch {
      return { valid: false, errors: ['Backup manifest contains invalid JSON'] };
    }
    const dataDir = path.join(backupPath, 'data');
    for (const [col, meta] of Object.entries(manifest.collections)) {
      const file = path.join(dataDir, `${col}.json`);
      if (!fs.existsSync(file)) {
        errors.push(`Missing file: ${col}.json`);
        continue;
      }
      const buf = fs.readFileSync(file);
      if (sha256(buf) !== meta.sha256) {
        errors.push(`Checksum mismatch: ${col}.json`);
        continue;
      }
      try {
        JSON.parse(buf.toString('utf8'));
      } catch {
        errors.push(`Invalid JSON in: ${col}.json`);
      }
    }
    return { valid: errors.length === 0, errors, manifest };
  }

  public async restoreBackup(
    backupId: string,
    requestedBy: string
  ): Promise<{ preRestoreBackupId: string; restoredCollections: number }> {
    const check = this.verifyBackup(backupId);
    if (!check.valid || !check.manifest) {
      throw new Error(`Backup verification failed: ${check.errors.join('; ')}`);
    }

    // Always create a safety pre-restore backup first!
    const preRestore = await this.createBackup(
      `Pre-restore snapshot before restoring ${backupId}`,
      'pre_restore',
      requestedBy
    );

    const backupPath = this.resolveBackupPath(backupId);
    const dataSrc = path.join(backupPath, 'data');
    const uploadsSrc = path.join(backupPath, 'uploads');

    const restoredCollections = await this.repo.lockManager.withLocks(ALL_COLLECTIONS, () => {
      let count = 0;
      for (const col of Object.keys(check.manifest!.collections) as CollectionName[]) {
        if (!ALL_COLLECTIONS.includes(col)) continue;
        // Preserve active sessions carefully or restore full snapshot
        const srcFile = path.join(dataSrc, `${col}.json`);
        if (!fs.existsSync(srcFile)) continue;
        const parsed = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
        const dstFile = this.repo.getFilePath(col);
        atomicWriteJsonFile(dstFile, parsed);
        count += 1;
      }
      if (fs.existsSync(uploadsSrc)) {
        safeCopyDir(uploadsSrc, this.uploadsDir);
      }
      this.repo.clearCache();
      return count;
    });

    return { preRestoreBackupId: preRestore.id, restoredCollections };
  }

  public deleteBackup(backupId: string): void {
    const target = this.resolveBackupPath(backupId);
    if (!fs.existsSync(target)) {
      throw new Error('Backup not found');
    }
    fs.rmSync(target, { recursive: true, force: true });
  }

  public getBackupExportData(backupId: string): { manifest: BackupManifest; data: Record<string, unknown> } {
    const check = this.verifyBackup(backupId);
    if (!check.valid || !check.manifest) {
      throw new Error(`Backup verification failed: ${check.errors.join('; ')}`);
    }
    const backupPath = this.resolveBackupPath(backupId);
    const dataSrc = path.join(backupPath, 'data');
    const data: Record<string, unknown> = {};
    for (const col of Object.keys(check.manifest.collections)) {
      const file = path.join(dataSrc, `${col}.json`);
      if (fs.existsSync(file)) {
        data[col] = JSON.parse(fs.readFileSync(file, 'utf8'));
      }
    }
    return { manifest: check.manifest, data };
  }

  private pruneOldBackups(): void {
    const entries = this.listBackups().filter((b) => b.reason !== 'pre_restore');
    if (entries.length <= this.retentionCount) return;
    const toRemove = entries.slice(this.retentionCount);
    for (const b of toRemove) {
      try {
        this.deleteBackup(b.id);
      } catch {
        // best effort cleanup
      }
    }
  }
}
