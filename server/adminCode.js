// The second step of the admin login: a code by SMS after the right password. It is off until the owner
// has proved, with a first code, that the SMS reaches the phone. "npm run admin-code-off" on the server
// switches it off again when no SMS arrives.
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createSmsCodes } from './smsCodes.js';
import { fail } from './validate.js';

export function createAdminCode(db, env, sendCode) {
  const codes = createSmsCodes(db, env, 'admin_codes', 'admin');
  // Another key than the login sessions, so a ticket can never be used as a session
  const secret = crypto.createHmac('sha256', env.JWT_SECRET).update('admin-code-ticket').digest('hex');
  const mask = (phone) => `${'*'.repeat(Math.max(0, phone.length - 3))}${phone.slice(-3)}`;

  /** Sends a code and returns what the browser needs for the next step. */
  async function start(user, step, phone) {
    const code = await codes.create(user.id);
    if (code) {
      try { await sendCode(phone, code, 'admin'); } catch (e) {
        // With no answer in time it may well have been sent
        if (e.name !== 'TimeoutError') {
          console.error('Admin code not sent:', e.cause?.code || e.message);
          await db.run('UPDATE admin_codes SET expires_at = 0 WHERE user_id = ?', [user.id]);
          fail(502, 'The SMS with your code could not be sent. Check that the CRM is running and has SMS balance, then try again in a minute.');
        }
      }
    } else if (!await db.get('SELECT user_id FROM admin_codes WHERE user_id = ? AND expires_at > ? AND tries < 5', [user.id, Date.now()])) {
      fail(429, 'Please wait a minute before you ask for another code. You can ask 5 times a day.');
    }
    return { ticket: jwt.sign({ sub: String(user.id), step, phone }, secret, { expiresIn: 600 }), phone: mask(phone) };
  }
  async function finish(body, step) {
    let t;
    try { t = jwt.verify(String(body.ticket || ''), secret, { algorithms: ['HS256'] }); } catch { /* too old */ }
    const user = t?.step === step && await db.get("SELECT * FROM users WHERE id = ? AND role = 'admin' AND locked = 0", [Number(t.sub)]);
    if (!user || t.iat < user.password_changed_at) fail(400, 'This took too long. Please start again.');
    if (!await codes.use(user.id, String(body.code ?? '').replace(/\s/g, ''))) fail(400, 'That code is not correct or has expired.');
    return { user, phone: t.phone };
  }
  const checkPassword = async (user, password) => { if (!await bcrypt.compare(String(password || ''), user.password_hash)) fail(403, 'That is not your password.'); };

  return {
    needed: (user) => user.role === 'admin' && !!user.code_phone,
    login: (user) => start(user, 'login', user.code_phone),
    finishLogin: async (body) => (await finish(body, 'login')).user,
    status: (user) => ({ on: !!user.code_phone, phone: user.code_phone ? mask(user.code_phone) : '' }),
    async turnOn(user, phone, password) { await checkPassword(user, password); return start(user, 'setup', phone); },
    async confirm(admin, body) {
      const { user, phone } = await finish(body, 'setup');
      if (user.id !== admin.id) fail(400, 'Please start again.');
      await db.run('UPDATE users SET code_phone = ? WHERE id = ?', [phone, user.id]);
    },
    async turnOff(user, password) { await checkPassword(user, password); await db.run("UPDATE users SET code_phone = '' WHERE id = ?", [user.id]); },
  };
}
