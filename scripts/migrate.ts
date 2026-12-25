import { getDb, resolveDbPath } from '../src/lib/db';

// Next.js loads .env for the server; plain Node scripts have to do it themselves.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file: rely on the real environment */
}

const db = getDb();
console.log(`Database ready at ${resolveDbPath()} (schema v${db.pragma('user_version', { simple: true })}).`);
