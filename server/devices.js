// One class device for each student. A device is a browser: it keeps a random secret in a cookie that
// scripts cannot read. Moving to another device needs an SMS code and is limited.
import crypto from 'node:crypto';
import { isDuplicate } from './db.js';
import { createSmsCodes } from './smsCodes.js';
import { fail } from './validate.js';

const MONTH = 30 * 24 * 3600_000;
export const MOVES = 2;
const hash = (token) => crypto.createHash('sha256').update(token).digest('hex');

/** "Chrome on Android", for people to recognise. It is not used to decide anything. */
export function deviceName(agent = '') {
  const first = (list) => list.find(([re]) => re.test(agent))?.[1];
  const browser = first([[/FBAN|FBAV|Messenger/, 'Facebook app'], [/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung browser'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]) || 'Browser';
  const system = first([[/Android/, 'Android'], [/iPhone/, 'iPhone'], [/iPad/, 'iPad'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux/, 'Linux']]);
  return system ? `${browser} on ${system}` : browser;
}

export function createDevices(db, env, cookie, sendCode) {
  const codes = createSmsCodes(db, env, 'device_codes', 'device');
  const saved = (userId) => db.get('SELECT * FROM student_devices WHERE user_id = ?', [userId]);
  const same = (row, req) => typeof req.cookies.device === 'string' && !!req.cookies.device && row.token_hash === hash(req.cookies.device);
  const remember = (req, res) => {
    const token = typeof req.cookies.device === 'string' && /^[\w-]{40,60}$/.test(req.cookies.device) ? req.cookies.device : crypto.randomBytes(32).toString('base64url');
    res.cookie('device', token, { ...cookie, maxAge: 400 * 24 * 3600_000 });
    return hash(token);
  };
  const movesLeft = (row) => (Date.now() - row.moves_since > MONTH ? MOVES : MOVES - row.moves);
  const checkMoves = (row) => { if (row && movesLeft(row) < 1) fail(403, `You have changed your class device ${MOVES} times this month. Please contact us to change it again.`); };

  return {
    /** 'none' before the first class, then 'this' or 'other' */
    async state(req) {
      const row = await saved(req.user.id);
      return { device: !row ? 'none' : same(row, req) ? 'this' : 'other', deviceName: row?.name || '' };
    },
    /** True if this browser may join. The first one a student joins with becomes their device. */
    async allow(req, res) {
      let row = await saved(req.user.id);
      if (!row) {
        try {
          await db.run('INSERT INTO student_devices (user_id, token_hash, name, moves, moves_since) VALUES (?, ?, ?, 0, ?)', [req.user.id, remember(req, res), deviceName(req.headers['user-agent']), Date.now()]);
          return true;
        } catch (e) {
          if (!isDuplicate(e)) throw e;
          row = await saved(req.user.id); // another device was a moment earlier
        }
      }
      if (!same(row, req)) return false;
      remember(req, res); // keeps the cookie from running out
      return true;
    },
    async sendCode(user) {
      checkMoves(await saved(user.id));
      const code = await codes.create(user.id);
      if (!code) fail(429, 'Please wait a minute before you ask for another code. You can ask 5 times a day.');
      try { await sendCode(user.phone, code, 'device'); } catch (e) {
        console.error('Device code not sent:', e.message);
        fail(502, 'The SMS could not be sent. Please contact us.');
      }
    },
    async move(req, res, code) {
      const row = await saved(req.user.id);
      checkMoves(row);
      if (!(await codes.use(req.user.id, code))) fail(400, 'That code is not correct or has expired. Please ask for a new one.');
      const fresh = !row || movesLeft(row) === MOVES;
      const values = [remember(req, res), deviceName(req.headers['user-agent']), fresh ? 1 : row.moves + 1, fresh ? Date.now() : row.moves_since, req.user.id];
      if (row) await db.run('UPDATE student_devices SET token_hash = ?, name = ?, moves = ?, moves_since = ? WHERE user_id = ?', values);
      else await db.run('INSERT INTO student_devices (token_hash, name, moves, moves_since, user_id) VALUES (?, ?, ?, ?, ?)', values);
    },
    reset: (userId) => db.run('DELETE FROM student_devices WHERE user_id = ?', [userId]),
  };
}
