// 6-digit codes sent by SMS, one table for each purpose. A code works once, for 10 minutes and 5 tries.
import crypto from 'node:crypto';

const MINUTE = 60_000;
const VALID = 10 * MINUTE;
const TRIES = 5;
const PER_DAY = 5;

export function createSmsCodes(db, env, table, purpose) {
  const hash = (userId, code) => crypto.createHmac('sha256', env.JWT_SECRET).update(`${purpose}:${userId}:${code}`).digest('hex');
  return {
    /** A new code to send, or null if this person asked too often. */
    async create(userId) {
      const now = Date.now();
      const old = await db.get(`SELECT * FROM ${table} WHERE user_id = ?`, [userId]);
      const sameDay = old && now - old.first_at < 24 * 60 * MINUTE;
      if (old && (now - old.sent_at < MINUTE || (sameDay && old.sent_count >= PER_DAY))) return null;
      const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
      const row = [hash(userId, code), now + VALID, now, sameDay ? old.sent_count + 1 : 1, sameDay ? old.first_at : now, userId];
      if (old) await db.run(`UPDATE ${table} SET code_hash = ?, expires_at = ?, sent_at = ?, sent_count = ?, first_at = ?, tries = 0 WHERE user_id = ?`, row);
      else await db.run(`INSERT INTO ${table} (code_hash, expires_at, sent_at, sent_count, first_at, user_id) VALUES (?, ?, ?, ?, ?, ?)`, row);
      return code;
    },

    /** True once for the right code. */
    async use(userId, code) {
      // Counted before checking, so many guesses at the same moment do not get past the limit.
      const { changes } = await db.run(`UPDATE ${table} SET tries = tries + 1 WHERE user_id = ? AND tries < ? AND expires_at > ?`, [userId, TRIES, Date.now()]);
      if (!changes) return false;
      const { code_hash: saved } = await db.get(`SELECT code_hash FROM ${table} WHERE user_id = ?`, [userId]);
      if (!crypto.timingSafeEqual(Buffer.from(saved), Buffer.from(hash(userId, code)))) return false;
      return !!(await db.run(`UPDATE ${table} SET expires_at = 0 WHERE user_id = ? AND expires_at > 0`, [userId])).changes;
    },
  };
}
