// The attendance register. When a class ends, every student of the batch gets a mark from the time they
// pressed "Join live class". The admin can correct any mark, and a correction is never overwritten.
import { classesEnded, EARLY, classIsOn } from './classTime.js';
import { isDuplicate } from './db.js';
import { withPlan } from './plan.js';

export const LATE = 10 * 60_000; // later than this after the start is "late"
export const MARKS = ['present', 'late', 'absent'];

/** Inserts a row unless it is there already, so doing the same class twice changes nothing. */
const once = async (db, sql, params) => {
  try { await db.run(sql, params); } catch (e) { if (!isDuplicate(e)) throw e; }
};

export function createAttendance(db) {
  async function record(b, { start, end, extra, title = '', topic_id = 0 }) {
    const joins = new Map((await db.all(`SELECT user_id, MIN(created_at) AS at FROM class_joins
      WHERE batch_id = ? AND allowed = 1 AND created_at >= ? AND created_at < ? GROUP BY user_id`,
    [b.id, extra ? start : start - EARLY, end])).map((j) => [j.user_id, Number(j.at)]));
    if (extra && !joins.size) return; // opened by mistake, or nobody came
    const members = await db.all(`SELECT DISTINCT u.id FROM orders o JOIN users u ON u.id = o.user_id
      WHERE o.batch_id = ? AND o.status = 'approved' AND u.locked = 0`, [b.id]);
    const students = new Set([...members.map((m) => m.id), ...joins.keys()]);
    if (!students.size) return;
    await once(db, 'INSERT INTO class_sessions (batch_id, starts_at, ends_at, extra, title, topic_id) VALUES (?, ?, ?, ?, ?, ?)', [b.id, start, end, extra ? 1 : 0, title, topic_id]);
    const { id } = await db.get('SELECT id FROM class_sessions WHERE batch_id = ? AND starts_at = ?', [b.id, start]);
    for (const user of students) {
      const at = joins.get(user) || 0;
      const mark = !at ? 'absent' : !extra && at > start + LATE ? 'late' : 'present';
      await once(db, 'INSERT INTO attendance (session_id, user_id, status, joined_at) VALUES (?, ?, ?, ?)', [id, user, mark, at]);
    }
  }

  return {
    /** Marks every class that ended since the last time. Runs each minute, and before a batch changes. */
    async update(now = Date.now()) {
      for (const b of await withPlan(db, await db.all('SELECT * FROM batches'))) {
        // A new batch starts here: classes from before it was added are not marked as missed.
        const from = Number(b.marked_to);
        if (from) for (const c of classesEnded(b, from, now)) await record(b, c);
        if (b.extra_from && Number(b.opened_until) <= now) {
          await record(b, { start: Number(b.extra_from), end: Number(b.opened_until), extra: true });
          await db.run('UPDATE batches SET extra_from = 0 WHERE id = ? AND extra_from = ?', [b.id, b.extra_from]);
        }
        await db.run('UPDATE batches SET marked_to = ? WHERE id = ?', [now, b.id]);
      }
    },
    /** Opens the Join button by hand for 3 hours, or closes it. Outside the normal class times that is an extra class. */
    async open(b, on, now = Date.now()) {
      await this.update(now);
      if (!on) return db.run('UPDATE batches SET opened_until = ? WHERE id = ? AND opened_until > ?', [now, b.id, now]);
      const { extra_from: running } = await db.get('SELECT extra_from FROM batches WHERE id = ?', [b.id]);
      return db.run('UPDATE batches SET opened_until = ?, extra_from = ? WHERE id = ?',
        [now + 3 * 3600_000, running || (classIsOn(b, now) ? 0 : now), b.id]);
    },
    /** All classes of a batch, newest first, with every student's mark */
    async register(batchId) {
      const classes = await db.all('SELECT id, starts_at, ends_at, extra, cancelled, title FROM class_sessions WHERE batch_id = ? ORDER BY starts_at DESC', [batchId]);
      const marks = await db.all(`SELECT a.session_id, a.user_id, a.status, a.joined_at, a.edited, u.name, u.phone FROM attendance a
        JOIN class_sessions s ON s.id = a.session_id JOIN users u ON u.id = a.user_id WHERE s.batch_id = ? ORDER BY u.name, u.id`, [batchId]);
      return classes.map((c) => ({ ...c, marks: marks.filter((m) => m.session_id === c.id).map(({ session_id, ...m }) => m) }));
    },
    /** One student's classes, newest first. Cancelled classes do not count, so they are left out. */
    of: (userId) => db.all(`SELECT s.id, s.batch_id, s.starts_at, s.extra, s.title, a.status, a.joined_at, b.name AS batch, c.title AS course
      FROM attendance a JOIN class_sessions s ON s.id = a.session_id JOIN batches b ON b.id = s.batch_id JOIN courses c ON c.id = b.course_id
      WHERE a.user_id = ? AND s.cancelled = 0 ORDER BY s.starts_at DESC`, [userId]),
    /** Both answer whether the row exists. MySQL counts only rows that really change, so that is asked first. */
    async mark(sessionId, userId, status) {
      if (!await db.get('SELECT user_id FROM attendance WHERE session_id = ? AND user_id = ?', [sessionId, userId])) return false;
      await db.run('UPDATE attendance SET status = ?, edited = 1 WHERE session_id = ? AND user_id = ?', [status, sessionId, userId]);
      return true;
    },
    async cancel(sessionId, cancelled) {
      if (!await db.get('SELECT id FROM class_sessions WHERE id = ?', [sessionId])) return false;
      await db.run('UPDATE class_sessions SET cancelled = ? WHERE id = ?', [cancelled ? 1 : 0, sessionId]);
      return true;
    },
  };
}
