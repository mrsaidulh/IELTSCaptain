// Creates .env if missing, the database tables, the admin login and starter content.
// Safe to run again: it never overwrites existing content.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { openDb } from './db.js';
import { seed } from './seed.js';

const root = path.join(import.meta.dirname, '..');
const envFile = path.join(root, '.env');
if (!fs.existsSync(envFile) && !process.env.JWT_SECRET) {
  fs.writeFileSync(envFile, fs.readFileSync(path.join(root, '.env.example'), 'utf8')
    .replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${crypto.randomBytes(48).toString('hex')}`)
    .replace(/^ADMIN_PASSWORD=.*$/m, `ADMIN_PASSWORD=${crypto.randomBytes(9).toString('base64url')}`));
  console.log('Created .env (your admin login is inside it).');
}
if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
const db = await openDb(process.env);
await seed(db, process.env);
await db.close();
console.log('Database is ready.');
