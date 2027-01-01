// One small query layer for both databases. SQL in this project sticks to
// syntax that MySQL and SQLite share, with `?` placeholders.
import fs from 'node:fs';
import path from 'node:path';

const schema = (id, suffix) => [
  `CREATE TABLE IF NOT EXISTS users (
    id ${id}, name VARCHAR(120) NOT NULL, email VARCHAR(190) NOT NULL UNIQUE,
    phone VARCHAR(30) NOT NULL DEFAULT '', password_hash VARCHAR(100) NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'student',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS courses (
    id ${id}, slug VARCHAR(190) NOT NULL UNIQUE, title VARCHAR(190) NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'IELTS Full Course',
    instructor VARCHAR(120) NOT NULL DEFAULT '', modules INT NOT NULL DEFAULT 0,
    summary VARCHAR(500) NOT NULL DEFAULT '', description TEXT NOT NULL,
    price INT NOT NULL, image VARCHAR(500) NOT NULL DEFAULT '',
    rating DECIMAL(2,1) NOT NULL DEFAULT 0, reviews INT NOT NULL DEFAULT 0,
    published INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS lessons (
    id ${id}, course_id INT NOT NULL, title VARCHAR(190) NOT NULL,
    position INT NOT NULL DEFAULT 1, video_url VARCHAR(500) NOT NULL DEFAULT '',
    content TEXT NOT NULL, is_preview INT NOT NULL DEFAULT 0,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS orders (
    id ${id}, user_id INT NOT NULL, course_id INT NOT NULL, amount INT NOT NULL,
    method VARCHAR(20) NOT NULL, sender_number VARCHAR(30) NOT NULL,
    trx_id VARCHAR(60) NOT NULL UNIQUE, status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id),
    FOREIGN KEY (course_id) REFERENCES courses(id))`,
  `CREATE TABLE IF NOT EXISTS lesson_progress (
    user_id INT NOT NULL, lesson_id INT NOT NULL, PRIMARY KEY (user_id, lesson_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (lesson_id) REFERENCES lessons(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS messages (
    id ${id}, name VARCHAR(120) NOT NULL, email VARCHAR(190) NOT NULL,
    phone VARCHAR(30) NOT NULL DEFAULT '', message TEXT NOT NULL,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS subscribers (
    id ${id}, email VARCHAR(190) NOT NULL UNIQUE,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS posts (
    id ${id}, slug VARCHAR(190) NOT NULL UNIQUE, title VARCHAR(190) NOT NULL,
    summary VARCHAR(500) NOT NULL DEFAULT '', body TEXT NOT NULL,
    image VARCHAR(500) NOT NULL DEFAULT '', published INT NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`,
  `CREATE TABLE IF NOT EXISTS vocabulary (
    id ${id}, word VARCHAR(100) NOT NULL, type VARCHAR(30) NOT NULL DEFAULT '',
    topic VARCHAR(60) NOT NULL DEFAULT '', meaning VARCHAR(500) NOT NULL,
    example VARCHAR(500) NOT NULL DEFAULT '')`,
  // Groups that start a live course together. starts_on is YYYY-MM-DD; seats 0 means no limit.
  `CREATE TABLE IF NOT EXISTS batches (
    id ${id}, course_id INT NOT NULL, name VARCHAR(120) NOT NULL, starts_on VARCHAR(10) NOT NULL,
    schedule VARCHAR(200) NOT NULL DEFAULT '', seats INT NOT NULL DEFAULT 0,
    join_url VARCHAR(500) NOT NULL DEFAULT '', lms_url VARCHAR(500) NOT NULL DEFAULT '',
    note VARCHAR(500) NOT NULL DEFAULT '', published INT NOT NULL DEFAULT 1,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  // The one browser each student joins classes with, and how often they moved to another one
  `CREATE TABLE IF NOT EXISTS student_devices (
    user_id INT PRIMARY KEY, token_hash VARCHAR(64) NOT NULL, name VARCHAR(60) NOT NULL DEFAULT '',
    moves INT NOT NULL DEFAULT 0, moves_since BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS device_codes (
    user_id INT PRIMARY KEY, code_hash VARCHAR(64) NOT NULL, expires_at BIGINT NOT NULL,
    tries INT NOT NULL DEFAULT 0, sent_at BIGINT NOT NULL, sent_count INT NOT NULL, first_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // Every press of "Join live class". allowed is 0 when it came from another device.
  `CREATE TABLE IF NOT EXISTS class_joins (
    id ${id}, user_id INT NOT NULL, batch_id INT NOT NULL, device VARCHAR(60) NOT NULL, allowed INT NOT NULL, created_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE)`,
  // Classes that are over, and the mark of each student: present, late or absent
  `CREATE TABLE IF NOT EXISTS class_sessions (
    id ${id}, batch_id INT NOT NULL, starts_at BIGINT NOT NULL, ends_at BIGINT NOT NULL,
    extra INT NOT NULL DEFAULT 0, cancelled INT NOT NULL DEFAULT 0, UNIQUE (batch_id, starts_at),
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS attendance (
    session_id INT NOT NULL, user_id INT NOT NULL, status VARCHAR(10) NOT NULL,
    joined_at BIGINT NOT NULL DEFAULT 0, edited INT NOT NULL DEFAULT 0, PRIMARY KEY (session_id, user_id),
    FOREIGN KEY (session_id) REFERENCES class_sessions(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS login_history (
    id ${id}, user_id INT NOT NULL, kind VARCHAR(10) NOT NULL, ip VARCHAR(45) NOT NULL, device VARCHAR(60) NOT NULL,
    status VARCHAR(10) NOT NULL, created_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS zoom_links (
    user_id INT NOT NULL, meeting_id VARCHAR(20) NOT NULL, registrant_id VARCHAR(60) NOT NULL, join_url VARCHAR(1000) NOT NULL,
    PRIMARY KEY (user_id, meeting_id), FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // What a course teaches in its live classes, and in how many classes
  `CREATE TABLE IF NOT EXISTS topics (
    id ${id}, course_id INT NOT NULL, title VARCHAR(190) NOT NULL, classes INT NOT NULL DEFAULT 1,
    position INT NOT NULL DEFAULT 0, about VARCHAR(500) NOT NULL DEFAULT '',
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  // The dated classes of each batch. topic_id is 0 for an extra class, and an empty join_url means the link of the batch.
  `CREATE TABLE IF NOT EXISTS planned_classes (
    id ${id}, batch_id INT NOT NULL, topic_id INT NOT NULL DEFAULT 0, title VARCHAR(190) NOT NULL DEFAULT '',
    starts_at BIGINT NOT NULL, minutes INT NOT NULL, join_url VARCHAR(500) NOT NULL DEFAULT '', cancelled INT NOT NULL DEFAULT 0,
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE)`,
  // The courses someone started to join, paid or not
  `CREATE TABLE IF NOT EXISTS course_interests (
    user_id INT NOT NULL, course_id INT NOT NULL, batch_id INT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL,
    PRIMARY KEY (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  // People who want to hear when a locked course opens. sent is 1 once the CRM has them.
  `CREATE TABLE IF NOT EXISTS course_waiters (
    id ${id}, course_id INT NOT NULL, name VARCHAR(120) NOT NULL, phone VARCHAR(30) NOT NULL,
    ad VARCHAR(500) NOT NULL DEFAULT '', created_at BIGINT NOT NULL, sent INT NOT NULL DEFAULT 0,
    UNIQUE (course_id, phone), FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  // Webinar prices. ends_at is in milliseconds.
  `CREATE TABLE IF NOT EXISTS offers (
    id ${id}, slug VARCHAR(190) NOT NULL UNIQUE, title VARCHAR(190) NOT NULL,
    course_id INT NOT NULL, price INT NOT NULL, ends_at BIGINT NOT NULL,
    note VARCHAR(500) NOT NULL DEFAULT '', published INT NOT NULL DEFAULT 1,
    FOREIGN KEY (course_id) REFERENCES courses(id))`,
  `CREATE TABLE IF NOT EXISTS password_resets (
    user_id INT PRIMARY KEY, code_hash VARCHAR(64) NOT NULL, expires_at BIGINT NOT NULL,
    tries INT NOT NULL DEFAULT 0, sent_at BIGINT NOT NULL, sent_count INT NOT NULL, first_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // The SMS code of the admin login
  `CREATE TABLE IF NOT EXISTS admin_codes (
    user_id INT PRIMARY KEY, code_hash VARCHAR(64) NOT NULL, expires_at BIGINT NOT NULL,
    tries INT NOT NULL DEFAULT 0, sent_at BIGINT NOT NULL, sent_count INT NOT NULL, first_at BIGINT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // Who had a reminder SMS for which class, so nobody gets it twice
  `CREATE TABLE IF NOT EXISTS class_reminders (
    batch_id INT NOT NULL, starts_at BIGINT NOT NULL, user_id INT NOT NULL, PRIMARY KEY (batch_id, starts_at, user_id),
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // Practice tests of a batch. correct is empty when the admin wrote the band itself.
  `CREATE TABLE IF NOT EXISTS score_tests (
    id ${id}, batch_id INT NOT NULL, name VARCHAR(120) NOT NULL, skill VARCHAR(20) NOT NULL, taken_on VARCHAR(10) NOT NULL,
    FOREIGN KEY (batch_id) REFERENCES batches(id) ON DELETE CASCADE)`,
  `CREATE TABLE IF NOT EXISTS scores (
    test_id INT NOT NULL, user_id INT NOT NULL, correct INT, band DECIMAL(2,1) NOT NULL, PRIMARY KEY (test_id, user_id),
    FOREIGN KEY (test_id) REFERENCES score_tests(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE)`,
  // status is pending, approved or hidden
  `CREATE TABLE IF NOT EXISTS course_reviews (
    id ${id}, user_id INT NOT NULL, course_id INT NOT NULL, stars INT NOT NULL, body TEXT NOT NULL,
    status VARCHAR(10) NOT NULL DEFAULT 'pending', created_at BIGINT NOT NULL, UNIQUE (user_id, course_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE)`,
  // The privacy, terms and refund pages, once the admin has changed them (see policies.js)
  `CREATE TABLE IF NOT EXISTS policies (
    slug VARCHAR(20) PRIMARY KEY, body TEXT NOT NULL, updated_at BIGINT NOT NULL)`,
  // Payment and class SMS, kept 7 days. body is what the CRM needs to write the text.
  `CREATE TABLE IF NOT EXISTS sms_queue (
    id ${id}, kind VARCHAR(20) NOT NULL, body VARCHAR(2000) NOT NULL,
    tries INT NOT NULL DEFAULT 0, sent INT NOT NULL DEFAULT 0, created_at BIGINT NOT NULL)`,
  // Students whose news the CRM has not received yet
  `CREATE TABLE IF NOT EXISTS crm_queue (
    id ${id}, user_id INT NOT NULL, ad VARCHAR(500) NOT NULL DEFAULT '')`,
].map((s) => s + suffix);

// Columns added after the first version. Databases made before that get them at the next start.
const ADDED = [
  // When the payment was approved, and how much of it went back to the student
  ['orders', 'approved_at', 'BIGINT NOT NULL DEFAULT 0'],
  ['orders', 'refunded', 'INT NOT NULL DEFAULT 0'],
  ['orders', 'refunded_at', 'BIGINT NOT NULL DEFAULT 0'],
  // How long before a class the students get an SMS, 0 is off
  ['batches', 'remind_minutes', 'INT NOT NULL DEFAULT 0'],
  // Where the code for the admin login goes. Empty means only the password is asked.
  ['users', 'code_phone', "VARCHAR(30) NOT NULL DEFAULT ''"],
  // An SMS that makes no sense any more after this moment is not sent, 0 is never
  ['sms_queue', 'expires_at', 'BIGINT NOT NULL DEFAULT 0'],
  // Shown on the website with a lock: nobody can buy it yet
  ['courses', 'coming_soon', 'INT NOT NULL DEFAULT 0'],
  // Which class of the list it was
  ['class_sessions', 'title', "VARCHAR(190) NOT NULL DEFAULT ''"],
  ['class_sessions', 'topic_id', 'INT NOT NULL DEFAULT 0'],
  // Attendance is done up to here, and when an extra class was opened by hand
  ['batches', 'marked_to', 'BIGINT NOT NULL DEFAULT 0'],
  ['batches', 'extra_from', 'BIGINT NOT NULL DEFAULT 0'],
  ['users', 'locked', 'INT NOT NULL DEFAULT 0'],
  ['class_joins', 'ip', "VARCHAR(45) NOT NULL DEFAULT ''"],
  ['batches', 'ends_on', "VARCHAR(10) NOT NULL DEFAULT ''"],
  ['batches', 'class_days', "VARCHAR(20) NOT NULL DEFAULT ''"],
  ['batches', 'class_time', "VARCHAR(5) NOT NULL DEFAULT ''"],
  ['batches', 'class_minutes', 'INT NOT NULL DEFAULT 0'],
  ['batches', 'opened_until', 'BIGINT NOT NULL DEFAULT 0'],
  ['orders', 'batch_id', 'INT NOT NULL DEFAULT 0'],
  // The course page. TEXT cannot have a default in MySQL, so these start as NULL.
  ...['outcomes', 'includes', 'syllabus', 'requirements', 'audience', 'teacher_bio', 'faq'].map((c) => ['courses', c, 'TEXT']),
  ['courses', 'regular_price', 'INT'], // before the discount; NULL until it was set once
  ['courses', 'duration', "VARCHAR(120) NOT NULL DEFAULT ''"],
  ['courses', 'intro_video', "VARCHAR(500) NOT NULL DEFAULT ''"],
  ['courses', 'teacher_photo', "VARCHAR(500) NOT NULL DEFAULT ''"],
  ['orders', 'offer', "VARCHAR(190) NOT NULL DEFAULT ''"],
  ['lesson_progress', 'done_at', 'BIGINT NOT NULL DEFAULT 0'],
  ['users', 'password_changed_at', 'BIGINT NOT NULL DEFAULT 0'],
];

async function openMysql(env) {
  const mysql = await import('mysql2/promise');
  const pool = mysql.createPool({
    host: env.MYSQL_HOST, port: Number(env.MYSQL_PORT || 3306),
    user: env.MYSQL_USER, password: env.MYSQL_PASSWORD, database: env.MYSQL_DATABASE,
    charset: 'utf8mb4', dateStrings: true, decimalNumbers: true,
    // MySQL 8 logins need the server's key. That is safe to ask for on the same
    // machine; a remote database must use an encrypted connection instead.
    allowPublicKeyRetrieval: ['localhost', '127.0.0.1', '::1'].includes(env.MYSQL_HOST),
  });
  // Store every timestamp in UTC, same as SQLite.
  pool.pool.on('connection', (c) => c.query("SET time_zone = '+00:00'"));
  const ddl = schema('INT AUTO_INCREMENT PRIMARY KEY', ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4');
  for (const s of ddl) await pool.query(s);
  return {
    all: async (sql, p = []) => (await pool.query(sql, p))[0],
    run: async (sql, p = []) => {
      const [r] = await pool.query(sql, p);
      return { id: r.insertId, changes: r.affectedRows };
    },
    close: () => pool.end(),
  };
}

async function openSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite');
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  for (const s of schema('INTEGER PRIMARY KEY AUTOINCREMENT', '')) raw.exec(s);
  return {
    all: async (sql, p = []) => raw.prepare(sql).all(...p),
    run: async (sql, p = []) => {
      const r = raw.prepare(sql).run(...p);
      return { id: Number(r.lastInsertRowid), changes: Number(r.changes) };
    },
    close: async () => raw.close(),
  };
}

export async function openDb(env, file = env.SQLITE_FILE || path.join(import.meta.dirname, 'data', 'site.db')) {
  const db = env.DB_CLIENT === 'mysql' ? await openMysql(env) : await openSqlite(file);
  db.get = async (sql, p) => (await db.all(sql, p))[0];
  for (const [table, column, type] of ADDED) {
    try {
      await db.all(`SELECT ${column} FROM ${table} LIMIT 1`);
    } catch {
      await db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
    }
  }
  return db;
}

export const isDuplicate = (e) =>
  e.code === 'ER_DUP_ENTRY' || /UNIQUE constraint failed/.test(e.message);
export const isInUse = (e) =>
  ['ER_ROW_IS_REFERENCED_2', 'ER_NO_REFERENCED_ROW_2'].includes(e.code) || /FOREIGN KEY constraint failed/.test(e.message);
