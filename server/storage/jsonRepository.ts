import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type {
  CollectionMap,
  CollectionName,
  PaginationResult,
  SchemaVersionRecord,
  StorageDiagnostic,
} from '../types.ts';
import { FileLockManager } from './fileLock.ts';
import { CURRENT_SCHEMA_VERSION, runMigrations } from './migrations.ts';

export const ALL_COLLECTIONS: CollectionName[] = [
  'users',
  'employee_profiles',
  'departments',
  'roles',
  'permissions',
  'role_permissions',
  'attendance',
  'attendance_sessions',
  'attendance_audit_logs',
  'achievements',
  'employee_achievements',
  'notifications',
  'activity_logs',
  'leave_requests',
  'announcements',
  'company_settings',
  'password_reset_tokens',
  'sessions',
  'chat_messages',
  'chat_rooms',
  'schema_version',
];

interface WalEntry {
  txId: string;
  startedAt: string;
  status: 'prepared' | 'committed' | 'rolled_back';
  collections: CollectionName[];
  snapshots: Partial<Record<CollectionName, string>>; // raw JSON before tx
}

export class StorageCorruptionError extends Error {
  public readonly collection: CollectionName;
  public readonly quarantinedFile?: string;

  constructor(collection: CollectionName, message: string, quarantinedFile?: string) {
    super(message);
    this.name = 'StorageCorruptionError';
    this.collection = collection;
    this.quarantinedFile = quarantinedFile;
  }
}

export function atomicWriteJsonFile(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const serialized = JSON.stringify(data, null, 2);
  // Sanity-verify serialization produces valid JSON before touching disk
  JSON.parse(serialized);

  const tmpPath = path.join(dir, `.${path.basename(filePath)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  const fd = fs.openSync(tmpPath, 'w', 0o600);
  try {
    fs.writeFileSync(fd, serialized, 'utf8');
    fs.fsyncSync(fd);
  } catch (err) {
    try {
      fs.closeSync(fd);
    } catch {
      // ignore
    }
    try {
      fs.unlinkSync(tmpPath);
    } catch {
      // ignore
    }
    throw err;
  }
  fs.closeSync(fd);
  fs.renameSync(tmpPath, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore on platforms without POSIX chmod
  }
}

function defaultCollectionContent<K extends CollectionName>(name: K): CollectionMap[K] {
  if (name === 'schema_version') {
    const versionDoc: SchemaVersionRecord = {
      version: CURRENT_SCHEMA_VERSION,
      updated_at: new Date().toISOString(),
      history: [{ version: CURRENT_SCHEMA_VERSION, applied_at: new Date().toISOString(), note: 'Initial schema' }],
    };
    return versionDoc as CollectionMap[K];
  }
  return [] as unknown as CollectionMap[K];
}

function validateCollectionShape(name: CollectionName, parsed: unknown): boolean {
  if (name === 'schema_version') {
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      !Array.isArray(parsed) &&
      typeof (parsed as SchemaVersionRecord).version === 'number' &&
      Array.isArray((parsed as SchemaVersionRecord).history)
    );
  }
  return Array.isArray(parsed);
}

export class JsonRepository {
  public readonly dataDir: string;
  public readonly walDir: string;
  public readonly lockManager: FileLockManager;
  private readonly diagnostics = new Map<CollectionName, StorageDiagnostic>();
  private readonly cache = new Map<CollectionName, { mtimeMs: number; data: unknown }>();
  private readonly logger: (level: 'info' | 'warn' | 'error', msg: string) => void;

  constructor(
    dataDir: string,
    walDir: string,
    locksDir: string,
    logger?: (level: 'info' | 'warn' | 'error', msg: string) => void
  ) {
    this.dataDir = path.resolve(dataDir);
    this.walDir = path.resolve(walDir);
    this.lockManager = new FileLockManager(locksDir);
    this.logger =
      logger ||
      ((level, msg) => {
        const line = `[${new Date().toISOString()}] [${level.toUpperCase()}] [STORAGE] ${msg}`;
        if (level === 'error') console.error(line);
        else if (level === 'warn') console.warn(line);
      });
  }

  public getFilePath(collection: CollectionName): string {
    if (!ALL_COLLECTIONS.includes(collection)) {
      throw new Error(`Unknown collection: ${collection}`);
    }
    const target = path.resolve(this.dataDir, `${collection}.json`);
    if (!target.startsWith(this.dataDir + path.sep)) {
      throw new Error('Invalid collection path resolution');
    }
    return target;
  }

  public initialize(): void {
    fs.mkdirSync(this.dataDir, { recursive: true, mode: 0o700 });
    fs.mkdirSync(this.walDir, { recursive: true, mode: 0o700 });

    // Recover any incomplete multi-file transactions before reading collections
    this.recoverIncompleteTransactions();

    // Ensure every required JSON file exists and is valid; NEVER silently overwrite corruption
    for (const collection of ALL_COLLECTIONS) {
      const filePath = this.getFilePath(collection);
      if (!fs.existsSync(filePath)) {
        const initDoc = defaultCollectionContent(collection);
        atomicWriteJsonFile(filePath, initDoc);
        this.diagnostics.set(collection, {
          collection,
          status: 'healthy',
          recordCount: Array.isArray(initDoc) ? 0 : 1,
          fileSizeBytes: fs.statSync(filePath).size,
        });
        continue;
      }

      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        if (!validateCollectionShape(collection, parsed)) {
          throw new Error(`Unexpected root JSON shape for ${collection}.json`);
        }
        const stat = fs.statSync(filePath);
        this.diagnostics.set(collection, {
          collection,
          status: 'healthy',
          recordCount: Array.isArray(parsed) ? parsed.length : 1,
          fileSizeBytes: stat.size,
        });
      } catch (err) {
        const quarantinePath = `${filePath}.corrupt.${Date.now()}`;
        try {
          fs.copyFileSync(filePath, quarantinePath);
          fs.chmodSync(quarantinePath, 0o600);
        } catch {
          // best effort preserve
        }
        const msg = err instanceof Error ? err.message : String(err);
        this.logger('error', `Corrupt JSON detected in ${collection}.json (${msg}). Preserved copy at ${path.basename(quarantinePath)}. Writes blocked.`);
        this.diagnostics.set(collection, {
          collection,
          status: 'corrupted',
          recordCount: 0,
          fileSizeBytes: fs.existsSync(filePath) ? fs.statSync(filePath).size : 0,
          error: `Corrupt JSON detected: ${msg}`,
          quarantinedFile: path.basename(quarantinePath),
        });
      }
    }

    // Run schema migrations safely if healthy
    const schemaDiag = this.diagnostics.get('schema_version');
    if (schemaDiag?.status === 'healthy') {
      runMigrations(this);
    }
  }

  private recoverIncompleteTransactions(): void {
    if (!fs.existsSync(this.walDir)) return;
    const files = fs.readdirSync(this.walDir).filter((f) => f.endsWith('.wal.json'));
    for (const file of files) {
      const walPath = path.join(this.walDir, file);
      try {
        const entry = JSON.parse(fs.readFileSync(walPath, 'utf8')) as WalEntry;
        if (entry.status === 'prepared') {
          this.logger('warn', `Recovering incomplete transaction ${entry.txId}: rolling back ${entry.collections.join(', ')}`);
          for (const col of entry.collections) {
            const snap = entry.snapshots[col];
            const target = this.getFilePath(col);
            if (typeof snap === 'string') {
              const parsed = JSON.parse(snap);
              atomicWriteJsonFile(target, parsed);
            }
          }
          entry.status = 'rolled_back';
          atomicWriteJsonFile(walPath, entry);
        }
        fs.unlinkSync(walPath);
      } catch (err) {
        this.logger('error', `Failed to recover WAL file ${file}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private assertHealthy(collection: CollectionName): void {
    const diag = this.diagnostics.get(collection);
    if (diag && diag.status === 'corrupted') {
      throw new StorageCorruptionError(
        collection,
        `Collection "${collection}" is quarantined due to corruption. Administrator recovery required.`,
        diag.quarantinedFile
      );
    }
  }

  public getDiagnostics(): StorageDiagnostic[] {
    return ALL_COLLECTIONS.map((collection) => {
      const diag = this.diagnostics.get(collection);
      if (diag?.status === 'corrupted') return diag;
      const filePath = this.getFilePath(collection);
      if (!fs.existsSync(filePath)) {
        return { collection, status: 'corrupted', recordCount: 0, fileSizeBytes: 0, error: 'File missing' };
      }
      const stat = fs.statSync(filePath);
      const cached = this.cache.get(collection);
      const count =
        cached && Array.isArray(cached.data)
          ? cached.data.length
          : diag?.recordCount ?? 0;
      return {
        collection,
        status: 'healthy',
        recordCount: count,
        fileSizeBytes: stat.size,
      };
    });
  }

  public clearCache(): void {
    this.cache.clear();
  }

  public readSync<K extends CollectionName>(collection: K): CollectionMap[K] {
    this.assertHealthy(collection);
    const filePath = this.getFilePath(collection);
    const stat = fs.statSync(filePath);
    const cached = this.cache.get(collection);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return structuredClone(cached.data) as CollectionMap[K];
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!validateCollectionShape(collection, parsed)) {
      throw new StorageCorruptionError(collection, `Malformed root shape in ${collection}.json`);
    }
    this.cache.set(collection, { mtimeMs: stat.mtimeMs, data: parsed });
    this.diagnostics.set(collection, {
      collection,
      status: 'healthy',
      recordCount: Array.isArray(parsed) ? parsed.length : 1,
      fileSizeBytes: stat.size,
    });
    return structuredClone(parsed) as CollectionMap[K];
  }

  public writeSync<K extends CollectionName>(collection: K, data: CollectionMap[K]): void {
    this.assertHealthy(collection);
    if (!validateCollectionShape(collection, data)) {
      throw new Error(`Invalid data structure for collection ${collection}`);
    }
    const filePath = this.getFilePath(collection);
    atomicWriteJsonFile(filePath, data);
    const stat = fs.statSync(filePath);
    this.cache.set(collection, { mtimeMs: stat.mtimeMs, data: structuredClone(data) });
    this.diagnostics.set(collection, {
      collection,
      status: 'healthy',
      recordCount: Array.isArray(data) ? data.length : 1,
      fileSizeBytes: stat.size,
    });
  }

  public async read<K extends CollectionName>(collection: K): Promise<CollectionMap[K]> {
    return this.lockManager.withLock(collection, () => this.readSync(collection));
  }

  public async mutate<K extends CollectionName, R = CollectionMap[K]>(
    collection: K,
    mutator: (current: CollectionMap[K]) => { next: CollectionMap[K]; result: R } | Promise<{ next: CollectionMap[K]; result: R }>
  ): Promise<R> {
    return this.lockManager.withLock(collection, async () => {
      const current = this.readSync(collection);
      const { next, result } = await mutator(current);
      this.writeSync(collection, next);
      return result;
    });
  }

  /**
   * Recoverable multi-file atomic transaction using a write-ahead journal.
   * Locks all involved collections in deterministic order, snapshots their prior
   * state to disk before mutating, commits atomically, and rolls back on failure.
   */
  public async transaction<R>(
    collections: CollectionName[],
    work: (ctx: {
      get<K extends CollectionName>(col: K): CollectionMap[K];
      set<K extends CollectionName>(col: K, data: CollectionMap[K]): void;
    }) => R | Promise<R>
  ): Promise<R> {
    const uniqueCols = Array.from(new Set(collections));
    return this.lockManager.withLocks(uniqueCols, async () => {
      for (const col of uniqueCols) this.assertHealthy(col);

      const snapshots: Partial<Record<CollectionName, string>> = {};
      const workingCopy = new Map<CollectionName, unknown>();
      const dirty = new Set<CollectionName>();

      for (const col of uniqueCols) {
        const data = this.readSync(col);
        snapshots[col] = JSON.stringify(data);
        workingCopy.set(col, data);
      }

      const result = await work({
        get<K extends CollectionName>(col: K): CollectionMap[K] {
          if (!workingCopy.has(col)) {
            throw new Error(`Collection "${col}" was not declared in transaction lock set`);
          }
          return workingCopy.get(col) as CollectionMap[K];
        },
        set<K extends CollectionName>(col: K, data: CollectionMap[K]): void {
          if (!workingCopy.has(col)) {
            throw new Error(`Collection "${col}" was not declared in transaction lock set`);
          }
          if (!validateCollectionShape(col, data)) {
            throw new Error(`Validation failed for collection "${col}" inside transaction`);
          }
          workingCopy.set(col, data);
          dirty.add(col);
        },
      });

      if (dirty.size === 0) return result;

      const txId = crypto.randomUUID();
      const walPath = path.join(this.walDir, `${txId}.wal.json`);
      const walEntry: WalEntry = {
        txId,
        startedAt: new Date().toISOString(),
        status: 'prepared',
        collections: Array.from(dirty),
        snapshots,
      };

      // Write WAL journal BEFORE applying any file replacements
      atomicWriteJsonFile(walPath, walEntry);

      const written: CollectionName[] = [];
      try {
        for (const col of dirty) {
          this.writeSync(col, workingCopy.get(col) as CollectionMap[typeof col]);
          written.push(col);
        }
        walEntry.status = 'committed';
        atomicWriteJsonFile(walPath, walEntry);
        fs.unlinkSync(walPath);
        return result;
      } catch (err) {
        // Attempt immediate rollback of any collections already replaced
        for (const col of written) {
          try {
            const snap = snapshots[col];
            if (snap) {
              this.writeSync(col, JSON.parse(snap));
            }
          } catch (rollbackErr) {
            this.logger('error', `Rollback failed for ${col} in tx ${txId}: ${rollbackErr}`);
          }
        }
        try {
          walEntry.status = 'rolled_back';
          atomicWriteJsonFile(walPath, walEntry);
          fs.unlinkSync(walPath);
        } catch {
          // Leave WAL for startup recovery
        }
        throw err;
      }
    });
  }

  public paginate<T>(items: T[], page = 1, pageSize = 20): PaginationResult<T> {
    const safePageSize = Math.max(1, Math.min(200, Math.floor(pageSize)));
    const total = items.length;
    const totalPages = Math.max(1, Math.ceil(total / safePageSize));
    const safePage = Math.max(1, Math.min(totalPages, Math.floor(page)));
    const start = (safePage - 1) * safePageSize;
    return {
      items: items.slice(start, start + safePageSize),
      total,
      page: safePage,
      pageSize: safePageSize,
      totalPages,
    };
  }
}
