import { getDb, resolveDbPath } from '../src/lib/db';

const db = getDb();
console.log(`Database ready at ${resolveDbPath()} (schema v${db.pragma('user_version', { simple: true })}).`);
