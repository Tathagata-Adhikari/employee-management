import fs from 'fs';
import path from 'path';

const STALE_LOCK_MS = 15_000;
const RETRY_INTERVAL_MS = 12;
const DEFAULT_TIMEOUT_MS = 10_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Dual-layer lock combining:
 * 1) In-process FIFO async queue (prevents lockfile contention inside a single worker).
 * 2) Cross-process exclusive OS lockfile (`O_CREAT | O_EXCL` via 'wx') with stale recovery.
 */
export class FileLockManager {
  private readonly locksDir: string;
  private readonly queues = new Map<string, Promise<void>>();
  private activeCount = 0;

  constructor(locksDir: string) {
    this.locksDir = locksDir;
    fs.mkdirSync(locksDir, { recursive: true, mode: 0o700 });
  }

  public async withLock<T>(key: string, fn: () => Promise<T> | T, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
    const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_');
    const prev = this.queues.get(safeKey) || Promise.resolve();
    let releaseQueue!: () => void;
    const next = new Promise<void>((resolve) => {
      releaseQueue = resolve;
    });
    this.queues.set(safeKey, prev.then(() => next));

    await prev;
    this.activeCount += 1;
    const lockPath = path.join(this.locksDir, `${safeKey}.lock`);
    let fd: number | null = null;
    try {
      fd = await this.acquireFileLock(lockPath, timeoutMs);
      return await fn();
    } finally {
      if (fd !== null) {
        try {
          fs.closeSync(fd);
        } catch {
          // ignore
        }
        try {
          fs.unlinkSync(lockPath);
        } catch {
          // ignore
        }
      }
      this.activeCount -= 1;
      releaseQueue();
      if (this.queues.get(safeKey) === next) {
        this.queues.delete(safeKey);
      }
    }
  }

  public async withLocks<T>(keys: string[], fn: () => Promise<T> | T, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<T> {
    // Deterministic ordering prevents deadlocks across multi-collection transactions.
    const sorted = Array.from(new Set(keys)).sort();
    const run = (index: number): Promise<T> => {
      if (index >= sorted.length) {
        return Promise.resolve().then(fn);
      }
      return this.withLock(sorted[index], () => run(index + 1), timeoutMs);
    };
    return run(0);
  }

  public async waitForIdle(timeoutMs = 5_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (this.activeCount > 0 && Date.now() < deadline) {
      await sleep(20);
    }
  }

  private async acquireFileLock(lockPath: string, timeoutMs: number): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      try {
        const fd = fs.openSync(lockPath, 'wx', 0o600);
        const payload = JSON.stringify({ pid: process.pid, ts: Date.now() });
        fs.writeSync(fd, payload);
        return fd;
      } catch (err: unknown) {
        const code = (err as NodeJS.ErrnoException).code;
        if (code !== 'EEXIST') {
          throw err;
        }
        // Check if existing lockfile is stale from a crashed process
        try {
          const stat = fs.statSync(lockPath);
          if (Date.now() - stat.mtimeMs > STALE_LOCK_MS) {
            fs.unlinkSync(lockPath);
            continue;
          }
        } catch {
          continue;
        }
        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for storage lock: ${path.basename(lockPath)}`);
        }
        await sleep(RETRY_INTERVAL_MS);
      }
    }
  }
}
