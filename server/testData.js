// Test students and payments, for trying out the whole website before real students join.
//   npm run test-data                  shows what is here now and changes nothing
//   npm run test-data -- --replace     removes all students, payments and messages, and puts the test students in
//   npm run test-data -- --remove      removes all students, payments and messages, for a clean start
// The admin login, courses, topics, batches, class lists, offers, posts and words always stay.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import { openDb } from './db.js';
import { createPlan } from './plan.js';
import { createZoom } from './zoom.js';

const DAY = 86_400_000;
// No operator in Bangladesh uses 012, so an SMS to these numbers reaches nobody.
// The CRM's scripts/test-data.ts has the same numbers for the people who came to a webinar first.
export const STUDENTS = [
  { name: 'মোঃ রাকিব', email: 'rakib@example.com', phone: '01200000002', orders: [['IELTS Writing Preparation', '', 2999, 'approved'], ['IELTS Reading Module', 'R12', 2999, 'approved']] },
  { name: 'Farhana Sultana', email: 'farhana@example.com', phone: '01200000011', orders: [['Listening Mastery Skills', '', 2999, 'approved'], ['IELTS Reading Module', 'R11', 2999, 'approved']] },
  { name: 'Tania Akter', email: 'tania@example.com', phone: '01200000003', orders: [['IELTS Reading Module', 'R12', 2999, 'pending']] },
  { name: 'Path Test', email: 'path@example.com', phone: '01200000012', ad: 'utm_source=facebook&utm_campaign=reading1', orders: [['IELTS Reading Module', 'R12', 2999, 'approved']] },
  { name: 'Hand Added', email: 'hand@example.com', phone: '01200000013', method: 'cash', orders: [['IELTS Reading Module', 'R11', 2500, 'approved']] },
];
// Children before parents
const TABLES = ['scores', 'score_tests', 'course_reviews', 'class_reminders', 'attendance', 'class_sessions', 'class_joins', 'zoom_links', 'student_devices', 'device_codes', 'password_resets',
  'course_interests', 'course_waiters', 'lesson_progress', 'sms_queue', 'crm_queue', 'messages', 'subscribers'];
const same = (s) => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

export async function look(db) {
  const count = async (table, where = '') => Number((await db.get(`SELECT COUNT(*) AS n FROM ${table} ${where}`)).n);
  return {
    students: await db.all(`SELECT u.name, u.phone, u.created_at, (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'approved') AS paid
      FROM users u WHERE u.role = 'student' ORDER BY u.id`),
    payments: await count('orders'), messages: await count('messages'), subscribers: await count('subscribers'), attendance: await count('attendance'),
  };
}

export async function removeStudents(db, env = {}) {
  const zoom = createZoom(db, env);
  const withLinks = await db.all('SELECT DISTINCT user_id FROM zoom_links');
  await db.run('DELETE FROM orders');
  if (zoom.connected) for (const { user_id } of withLinks) await zoom.tidy(user_id); // their Zoom links stop working too
  for (const t of TABLES) await db.run(`DELETE FROM ${t}`);
  await db.run("DELETE FROM login_history WHERE user_id IN (SELECT id FROM users WHERE role = 'student')");
  await db.run('UPDATE courses SET rating = 0, reviews = 0');
  await db.run("DELETE FROM users WHERE role = 'student'");
}

/** Puts the test students in and returns their password and what could not be added. */
export async function addTestStudents(db, now = Date.now()) {
  const password = crypto.randomBytes(9).toString('base64url');
  const hash = await bcrypt.hash(password, 10);
  const courses = await db.all('SELECT id, title FROM courses');
  const missing = new Set();
  let trx = 0;
  for (const [i, s] of STUDENTS.entries()) {
    // Older than a week, so the CRM does not count them as new sales for the ad accounts or send a welcome SMS
    const at = now - (30 - i) * DAY;
    const { id } = await db.run("INSERT INTO users (name, email, phone, password_hash, role, created_at) VALUES (?, ?, ?, ?, 'student', ?)", [s.name, s.email, s.phone, hash, stamp(at)]);
    for (const [title, name, amount, status] of s.orders) {
      const course = courses.find((c) => same(c.title) === same(title));
      if (!course) { missing.add(title); continue; }
      const batch = name && (await db.all('SELECT id, name FROM batches WHERE course_id = ? ORDER BY id', [course.id])).find((b) => b.name.startsWith(name));
      if (name && !batch) missing.add(`${title}, batch ${name}`);
      trx += 1;
      await db.run('INSERT INTO orders (user_id, course_id, batch_id, amount, method, sender_number, trx_id, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        [id, course.id, batch?.id || 0, amount, s.method || 'bkash', s.method ? '' : s.phone, `TESTDATA${trx}`, status, stamp(at + 3_600_000)]);
      await db.run('INSERT INTO course_interests (user_id, course_id, batch_id, created_at) VALUES (?, ?, ?, ?)', [id, course.id, batch?.id || 0, at]);
    }
    await db.run('INSERT INTO crm_queue (user_id, ad) VALUES (?, ?)', [id, s.ad || '']); // the running website sends these within a minute
  }
  return { password, missing: [...missing] };
}

/** The dated class list of every open batch that has topics but no list yet. */
export async function makeClassLists(db) {
  const plan = createPlan(db, { checkLink: async () => {} });
  const made = [];
  for (const b of await db.all(`SELECT id, name FROM batches b WHERE published = 1 AND class_days <> '' AND class_time <> ''
    AND EXISTS (SELECT 1 FROM topics t WHERE t.course_id = b.course_id) AND NOT EXISTS (SELECT 1 FROM planned_classes p WHERE p.batch_id = b.id)`)) {
    await plan.build(b.id);
    made.push(b.name);
  }
  return made;
}

/** The newest copy made by the CRM's "npm run backup", if it is less than two hours old. */
export function freshBackup(dir, name, now = Date.now()) {
  if (!fs.existsSync(dir)) return null;
  return fs.readdirSync(dir).filter((f) => new RegExp(`^${name}-\\d{8}-\\d{4}\\.(sql|db)\\.gz$`).test(f))
    .map((f) => ({ file: path.join(dir, f), at: fs.statSync(path.join(dir, f)).mtimeMs }))
    .filter((f) => now - f.at < 2 * 3_600_000).sort((a, b) => b.at - a.at)[0]?.file || null;
}

async function main() {
  const envFile = path.join(import.meta.dirname, '..', '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const replace = process.argv.includes('--replace');
  const remove = process.argv.includes('--remove');
  const db = await openDb(process.env);
  try {
    const now = await look(db);
    console.log(`On this website now: ${now.students.length} students, ${now.payments} payments, ${now.messages} messages, ${now.subscribers} subscribers, ${now.attendance} attendance marks`);
    for (const s of now.students) console.log(`  ${s.name}, phone ...${String(s.phone).slice(-3)}, since ${String(s.created_at).slice(0, 10)}, ${Number(s.paid)} paid courses`);
    if (!replace && !remove) return console.log('Nothing was changed.');

    const backup = freshBackup(process.env.BACKUP_DIR || '/var/backups/ieltscaptain', 'website');
    if (!backup) return console.log('\nSTOPPED, nothing was changed. Make a backup first: cd /var/www/crm && npm run backup');
    console.log(`\nBackup: ${backup}\nAll of the above will be deleted${replace ? ' and the test students added' : ''}. The admin login, courses and batches stay.`);
    const ask = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await ask.question('Type DELETE to go on: ');
    ask.close();
    if (answer.trim() !== 'DELETE') return console.log('Nothing was changed.');

    await removeStudents(db, process.env);
    if (!replace) return console.log('Done. There are no students or payments now.');
    const { password, missing } = await addTestStudents(db);
    const lists = await makeClassLists(db);
    console.log(`Done. Test students: ${STUDENTS.map((s) => s.email).join(', ')}\nPassword for all of them: ${password}   (shown only now)`);
    if (lists.length) console.log(`Class lists made for: ${lists.join(', ')}`);
    if (missing.length) console.log(`Not found on this website, so left out: ${missing.join('; ')}`);
  } finally { await db.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
