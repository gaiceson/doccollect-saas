import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { MIGRATIONS } from './schema';

export type Db = Database.Database;

const DEFAULT_URL = 'file:./.data/doccollect.db';

/** `file:./.data/doccollect.db` → absolute path. `file::memory:` → `:memory:`. */
export function resolveDbPath(url: string | undefined = process.env.DATABASE_URL): string {
  const raw = (url ?? '').trim() || DEFAULT_URL;
  const p = raw.startsWith('file:') ? raw.slice('file:'.length) : raw;
  return p === ':memory:' ? p : path.resolve(p);
}

export function migrate(db: Db): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let i = current; i < MIGRATIONS.length; i++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[i]!);
      db.pragma(`user_version = ${i + 1}`);
    })();
  }
}

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.pragma('busy_timeout = 5000');
  migrate(db);
  return db;
}

const g = globalThis as unknown as { __doccollectDb?: Db };

/** Lazily opened process-wide connection (never touched at build time). */
export function getDb(): Db {
  return (g.__doccollectDb ??= openDb(resolveDbPath()));
}

export function setDbForTests(db: Db | undefined): void {
  g.__doccollectDb = db;
}
