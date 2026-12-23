// Who logged in, when, from which address and browser. The admin sees it for each student.
import { isIP } from 'node:net';
import { deviceName } from './devices.js';

const KEEP = 180 * 24 * 3600_000;
const LOCAL = /^(::1$|::ffff:127\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

/** The visitor's address. Behind the Cloudflare Tunnel every request comes from this server itself, and
 *  Cloudflare writes the real address in a header. It is not believed when a request came from outside. */
export function visitorIp(req) {
  const real = req.headers['cf-connecting-ip'];
  const ip = LOCAL.test(req.ip || '') && isIP(real || '') ? real : req.ip || '';
  return ip.replace(/^::ffff:/, '');
}

export function createActivity(db, devices) {
  return {
    /** kind: login, register, reset or wrong (a wrong password). Never fails, so it cannot stop a login. */
    async log(req, user, kind) {
      try {
        const { device } = await devices.state({ user, cookies: req.cookies });
        await db.run('DELETE FROM login_history WHERE created_at < ?', [Date.now() - KEEP]);
        await db.run('INSERT INTO login_history (user_id, kind, ip, device, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
          [user.id, kind, visitorIp(req), deviceName(req.headers['user-agent']), device, Date.now()]);
      } catch (e) { console.error('Login not recorded:', e.message); }
    },
    /** What the admin did with the account: lock, unlock or password */
    async byAdmin(userId, kind) {
      await db.run("INSERT INTO login_history (user_id, kind, ip, device, status, created_at) VALUES (?, ?, '', 'Admin', '', ?)", [userId, kind, Date.now()]);
    },
    /** The newest 100 logins and class joins together. status is this, other or none: is it the class device? */
    async of(userId) {
      const logins = await db.all('SELECT kind, ip, device, status, created_at FROM login_history WHERE user_id = ? ORDER BY id DESC LIMIT 100', [userId]);
      const joins = await db.all(`SELECT j.allowed, j.ip, j.device, j.created_at, b.name AS batch FROM class_joins j JOIN batches b ON b.id = j.batch_id
        WHERE j.user_id = ? ORDER BY j.id DESC LIMIT 100`, [userId]);
      return [...logins, ...joins.map(({ allowed, ...j }) => ({ ...j, kind: allowed ? 'class' : 'blocked', status: allowed ? 'this' : 'other' }))]
        .sort((a, b) => b.created_at - a.created_at).slice(0, 100);
    },
  };
}
