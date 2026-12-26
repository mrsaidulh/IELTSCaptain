// Reviews by students whose batch has finished. Nothing shows before the admin approves it, and the admin
// can hide a review but never change its words. The stars of a course are counted from the approved ones.
import { fail, text } from './validate.js';
import { isDuplicate } from './db.js';

export const REVIEW_STATES = ['approved', 'hidden'];

export function createReviews(db) {
  const PUBLIC = `SELECT r.id, r.stars, r.body, r.created_at, u.name, c.title AS course FROM course_reviews r
    JOIN users u ON u.id = r.user_id JOIN courses c ON c.id = r.course_id WHERE r.status = 'approved'`;
  const count = async (course) => {
    const { n, stars } = await db.get("SELECT COUNT(*) AS n, AVG(stars) AS stars FROM course_reviews WHERE course_id = ? AND status = 'approved'", [course]);
    await db.run('UPDATE courses SET reviews = ?, rating = ? WHERE id = ?', [Number(n), Math.round(Number(stars || 0) * 10) / 10, course]);
  };
  return {
    async write(user, course, body) {
      const stars = Number(body.stars);
      if (!Number.isInteger(stars) || stars < 1 || stars > 5) fail(400, 'Please choose 1 to 5 stars.');
      const words = text(body, 'body', { min: 10, max: 1500, label: 'Your review' });
      const change = () => db.run("UPDATE course_reviews SET stars = ?, body = ?, status = 'pending', created_at = ? WHERE user_id = ? AND course_id = ?", [stars, words, Date.now(), user, course]);
      try {
        await db.run('INSERT INTO course_reviews (stars, body, created_at, user_id, course_id) VALUES (?, ?, ?, ?, ?)', [stars, words, Date.now(), user, course]);
      } catch (e) {
        if (!isDuplicate(e)) throw e;
        await change(); // a changed review is checked again
      }
      await count(course);
    },
    of: async (user, course) => (await db.get('SELECT stars, body, status FROM course_reviews WHERE user_id = ? AND course_id = ?', [user, course])) || null,
    ofCourse: (course) => db.all(`${PUBLIC} AND r.course_id = ? ORDER BY r.created_at DESC, r.id DESC LIMIT 50`, [course]),
    // The newest, whatever their stars are
    latest: () => db.all(`${PUBLIC} AND c.published = 1 ORDER BY r.created_at DESC, r.id DESC LIMIT 12`),
    all: () => db.all(`SELECT r.*, u.name, u.phone, c.title AS course FROM course_reviews r JOIN users u ON u.id = r.user_id JOIN courses c ON c.id = r.course_id
      ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC, r.id DESC`),
    async decide(id, status) {
      if (!REVIEW_STATES.includes(status)) fail(400, 'Unknown status.');
      const r = await db.get('SELECT id, course_id FROM course_reviews WHERE id = ?', [id]) || fail(404, 'Review not found.');
      await db.run('UPDATE course_reviews SET status = ? WHERE id = ?', [status, r.id]);
      await count(r.course_id);
    },
    /** Runs at each start, so stars typed in by hand before this existed are gone */
    async countAll() { for (const { id } of await db.all('SELECT id FROM courses')) await count(id); },
  };
}
