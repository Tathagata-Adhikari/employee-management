import type { JsonRepository } from './jsonRepository.ts';
import type { SchemaVersionRecord } from '../types.ts';

export const CURRENT_SCHEMA_VERSION = 1;

interface Migration {
  targetVersion: number;
  note: string;
  apply: (repo: JsonRepository) => void;
}

const MIGRATIONS: Migration[] = [
  {
    targetVersion: 1,
    note: 'Baseline v1 EMS schema with normalized collections',
    apply: (_repo) => {
      // Initial baseline; preserves any unknown existing keys in user records.
    },
  },
];

export function runMigrations(repo: JsonRepository): void {
  const versionDoc = repo.readSync('schema_version') as SchemaVersionRecord;
  let currentVersion = versionDoc.version ?? 0;
  if (currentVersion >= CURRENT_SCHEMA_VERSION) return;

  const pending = MIGRATIONS.filter((m) => m.targetVersion > currentVersion).sort(
    (a, b) => a.targetVersion - b.targetVersion
  );

  for (const migration of pending) {
    migration.apply(repo);
    currentVersion = migration.targetVersion;
    versionDoc.version = currentVersion;
    versionDoc.updated_at = new Date().toISOString();
    versionDoc.history.push({
      version: currentVersion,
      applied_at: versionDoc.updated_at,
      note: migration.note,
    });
    repo.writeSync('schema_version', versionDoc);
  }
}
