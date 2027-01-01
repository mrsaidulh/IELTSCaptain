import path from 'node:path';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createAttendance } from './attendance.js';
import { createReviews } from './reviews.js';
import { setRegularPrices, useOwnPictures } from './ourCourses.js';

try { process.loadEnvFile(path.join(import.meta.dirname, '..', '.env')); } catch { /* use real environment variables */ }

const db = await openDb(process.env);
// Development passes the port the Vite proxy expects; hosting sets PORT.
await createReviews(db).countAll();
await useOwnPictures(db);
await setRegularPrices(db);
const port = Number(process.argv[2] || process.env.PORT || 4000);
createApp(db, process.env).listen(port, () => {
  console.log(`API running on http://localhost:${port} (${process.env.DB_CLIENT === 'mysql' ? 'MySQL' : 'SQLite'})`);
});

// Marks attendance soon after each class ends
const attendance = createAttendance(db);
const mark = () => attendance.update().catch((e) => console.error('Attendance:', e.message));
mark();
setInterval(mark, 60_000);
