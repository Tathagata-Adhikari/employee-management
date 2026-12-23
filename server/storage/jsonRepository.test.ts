import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { JsonRepository, StorageCorruptionError } from './jsonRepository';
import { BackupService } from './backupService';
import { hashPassword, verifyPassword, safeResolveChildPath, detectSafeFileType, neutralizeCsvCell } from '../core/security';

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'meridian-ems-test-'));
}

test('JsonRepository serializes concurrent writes with zero lost updates', async () => {
  const tmp = makeTempDir();
  try {
    const repo = new JsonRepository(path.join(tmp, 'data'), path.join(tmp, 'data/.wal'), path.join(tmp, 'data/.locks'));
    repo.initialize();

    await Promise.all(
      Array.from({ length: 20 }).map((_, i) =>
        repo.mutate('departments', (list) => ({
          next: [
            ...list,
            {
              id: `d-${i}`,
              name: `Dept ${i}`,
              code: `D${i}`,
              description: '',
              head_employee_id: null,
              created_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
              deleted_at: null,
            },
          ],
          result: i,
        }))
      )
    );

    const saved = await repo.read('departments');
    assert.equal(saved.length, 20);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('JsonRepository quarantines corrupt JSON without overwriting original data', () => {
  const tmp = makeTempDir();
  try {
    const dataDir = path.join(tmp, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'departments.json'), '{broken json!!!', 'utf8');

    const repo = new JsonRepository(dataDir, path.join(dataDir, '.wal'), path.join(dataDir, '.locks'));
    repo.initialize();

    const diag = repo.getDiagnostics().find((d) => d.collection === 'departments');
    assert.equal(diag?.status, 'corrupted');
    assert.ok(diag?.quarantinedFile);
    assert.ok(fs.existsSync(path.join(dataDir, diag!.quarantinedFile!)));

    assert.throws(() => repo.readSync('departments'), StorageCorruptionError);
    assert.throws(() => repo.writeSync('departments', []), StorageCorruptionError);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('JsonRepository recovers incomplete prepared WAL transaction on startup', () => {
  const tmp = makeTempDir();
  try {
    const dataDir = path.join(tmp, 'data');
    const walDir = path.join(dataDir, '.wal');
    const repo = new JsonRepository(dataDir, walDir, path.join(dataDir, '.locks'));
    repo.initialize();

    const original = [
      {
        id: 'orig-1',
        name: 'Core',
        code: 'CORE',
        description: '',
        head_employee_id: null,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        deleted_at: null,
      },
    ];
    // Simulate mid-transaction crash where file was partially replaced and WAL stayed 'prepared'
    fs.writeFileSync(path.join(dataDir, 'departments.json'), '[]', 'utf8');
    fs.writeFileSync(
      path.join(walDir, 'crash.wal.json'),
      JSON.stringify({
        txId: 'crash-1',
        startedAt: new Date().toISOString(),
        status: 'prepared',
        collections: ['departments'],
        snapshots: { departments: JSON.stringify(original) },
      }),
      'utf8'
    );

    const recoveredRepo = new JsonRepository(dataDir, walDir, path.join(dataDir, '.locks'));
    recoveredRepo.initialize();
    const restored = recoveredRepo.readSync('departments');
    assert.equal(restored.length, 1);
    assert.equal(restored[0].id, 'orig-1');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('BackupService creates, verifies SHA-256 checksums, and restores snapshots', async () => {
  const tmp = makeTempDir();
  try {
    const dataDir = path.join(tmp, 'data');
    const uploadsDir = path.join(tmp, 'uploads');
    const backupsDir = path.join(tmp, 'backups');
    const repo = new JsonRepository(dataDir, path.join(dataDir, '.wal'), path.join(dataDir, '.locks'));
    repo.initialize();

    await repo.mutate('departments', () => ({
      next: [
        {
          id: 'd-snap',
          name: 'Engineering',
          code: 'ENG',
          description: '',
          head_employee_id: null,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
          deleted_at: null,
        },
      ],
      result: undefined,
    }));

    const backupSvc = new BackupService(repo, backupsDir, uploadsDir, 5);
    const manifest = await backupSvc.createBackup('Pre-change test', 'manual', 'tester');
    assert.equal(backupSvc.verifyBackup(manifest.id).valid, true);

    // Modify live data then restore snapshot
    await repo.mutate('departments', () => ({ next: [], result: undefined }));
    assert.equal((await repo.read('departments')).length, 0);

    const res = await backupSvc.restoreBackup(manifest.id, 'tester');
    assert.ok(res.preRestoreBackupId);
    assert.equal((await repo.read('departments')).length, 1);
    assert.equal((await repo.read('departments'))[0].code, 'ENG');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Security helpers enforce scrypt hashing, path confinement, magic bytes, and CSV sanitization', () => {
  const hash = hashPassword('StrongP@ss123');
  assert.equal(verifyPassword('StrongP@ss123', hash), true);
  assert.equal(verifyPassword('WrongP@ss123', hash), false);

  assert.throws(() => safeResolveChildPath('/tmp/base', '../secret.json'));
  assert.equal(safeResolveChildPath('/tmp/base', 'photo.png'), path.resolve('/tmp/base', 'photo.png'));

  assert.equal(detectSafeFileType(Buffer.from('not-an-image-executable'), true), null);
  assert.deepEqual(detectSafeFileType(Buffer.from('%PDF-1.7 test'), true), { ext: '.pdf', mime: 'application/pdf' });
  assert.equal(detectSafeFileType(Buffer.from('%PDF-1.7 test'), false), null);

  assert.equal(neutralizeCsvCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
});
