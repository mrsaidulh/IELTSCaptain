import path from 'node:path';
import { openDb } from './db.js';
import { createApp } from './app.js';

try { process.loadEnvFile(path.join(import.meta.dirname, '..', '.env')); } catch { /* use real environment variables */ }

const db = await openDb(process.env);
// Development passes the port the Vite proxy expects; hosting sets PORT.
const port = Number(process.argv[2] || process.env.PORT || 4000);
createApp(db, process.env).listen(port, () => {
  console.log(`API running on http://localhost:${port} (${process.env.DB_CLIENT === 'mysql' ? 'MySQL' : 'SQLite'})`);
});
