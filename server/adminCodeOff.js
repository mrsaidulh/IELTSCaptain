// For the owner on the server, when no SMS arrives: "npm run admin-code-off". The password stays needed.
import path from 'node:path';
import { openDb } from './db.js';

try { process.loadEnvFile(path.join(import.meta.dirname, '..', '.env')); } catch { /* use real environment variables */ }
const db = await openDb(process.env);
const { changes } = await db.run("UPDATE users SET code_phone = '' WHERE role = 'admin' AND code_phone <> ''");
console.log(changes ? 'Done. The admin login asks only for the password now. Turn the code on again in Admin, Settings.' : 'The SMS code was already off.');
await db.close();
