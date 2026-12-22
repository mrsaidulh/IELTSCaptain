// "Forgot password": a 6-digit code goes by SMS to the phone number saved in the account.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { fail } from './validate.js';

const MINUTE = 60_000;
const VALID = 10 * MINUTE;
const TRIES = 5;
const PER_DAY = 5;

export function createPasswordReset(db, env, sendCode) {
  const hash = (userId, code) => crypto.createHmac('sha256', env.JWT_SECRET).update(`reset:${userId}:${code}`).digest('hex');
  // The admin password cannot be changed by SMS: whoever holds that phone would control the website.
  const find = (mail) => db.get("SELECT id, name, email, phone, role FROM users WHERE email = ? AND role = 'student'", [mail]);

  return {
    /** Runs after the answer has gone out, so nobody can see from it whether the account exists. */
    async request(mail) {
      const user = await find(mail);
      if (!user) return;
      const now = Date.now();
      const old = await db.get('SELECT * FROM password_resets WHERE user_id = ?', [user.id]);
      const sameDay = old && now - old.first_at < 24 * 60 * MINUTE;
      if (old && (now - old.sent_at < MINUTE || (sameDay && old.sent_count >= PER_DAY))) return;
      const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
      const row = [hash(user.id, code), now + VALID, now, sameDay ? old.sent_count + 1 : 1, sameDay ? old.first_at : now, user.id];
      if (old) await db.run('UPDATE password_resets SET code_hash = ?, expires_at = ?, sent_at = ?, sent_count = ?, first_at = ?, tries = 0 WHERE user_id = ?', row);
      else await db.run('INSERT INTO password_resets (code_hash, expires_at, sent_at, sent_count, first_at, user_id) VALUES (?, ?, ?, ?, ?, ?)', row);
      await sendCode(user.phone, code);
    },

    /** Changes the password and returns the student. Every older login stops working. */
    async finish(mail, code, password) {
      const wrong = () => fail(400, 'That code is not correct or has expired. Please ask for a new one.');
      const user = await find(mail);
      if (!user) wrong();
      // Counted before checking, so many guesses at the same moment do not get past the limit.
      const { changes } = await db.run('UPDATE password_resets SET tries = tries + 1 WHERE user_id = ? AND tries < ? AND expires_at > ?', [user.id, TRIES, Date.now()]);
      if (!changes) wrong();
      const { code_hash: saved } = await db.get('SELECT code_hash FROM password_resets WHERE user_id = ?', [user.id]);
      if (!crypto.timingSafeEqual(Buffer.from(saved), Buffer.from(hash(user.id, code)))) wrong();
      const used = await db.run('UPDATE password_resets SET expires_at = 0 WHERE user_id = ? AND expires_at > 0', [user.id]);
      if (!used.changes) wrong();
      // Whole seconds, like the login tokens it is compared with
      await db.run('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', [await bcrypt.hash(password, 10), Math.floor(Date.now() / 1000), user.id]);
      return user;
    },
  };
}
