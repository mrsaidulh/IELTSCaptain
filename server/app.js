import crypto from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { createCrmSync } from './crmSync.js';
import { createActivity, visitorIp } from './activity.js';
import { createAttendance, MARKS } from './attendance.js';
import { clash, classState, currentClass, daysText, isOver, linkOf, scheduleText, timeText } from './classTime.js';
import { createPlan, forStudent, topicsOf, withPlan } from './plan.js';
import { createDevices, deviceName } from './devices.js';
import { createPasswordReset } from './passwordReset.js';
import { createZoom, meetingId } from './zoom.js';
import { createPaymentSms } from './paymentSms.js';
import { BEFORE, createReminders } from './reminders.js';
import { createAdminCode } from './adminCode.js';
import { createPolicies } from './policies.js';
import { createReports } from './report.js';
import { createReviews } from './reviews.js';
import { createScores } from './scores.js';
import { isDuplicate, isInUse } from './db.js';
import { createSeo } from './seo.js';
import { exportContent, importContent } from './content.js';
import { EDITABLE, HttpError, email, fail, newPassword, phone, readRow, text } from './validate.js';

const WEEK = 7 * 24 * 60 * 60;
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

export function createApp(db, env) {
  if (!env.JWT_SECRET || env.JWT_SECRET.length < 32) {
    throw new Error('JWT_SECRET is missing or too short. Run "npm run setup" first.');
  }
  const prod = env.NODE_ENV === 'production';
  const methods = { bkash: env.BKASH_NUMBER, nagad: env.NAGAD_NUMBER };
  const crm = (env.CRM_URL || 'https://crm.ieltscaptain.com').replace(/\/+$/, '');
  const crmSync = createCrmSync(db, env, crm);
  const paymentSms = createPaymentSms(db, crmSync);
  const passwordReset = createPasswordReset(db, env, crmSync.sendResetCode);
  const adminCode = createAdminCode(db, env, crmSync.sendResetCode);
  const policies = createPolicies(db);
  const reports = createReports(db);
  const reviews = createReviews(db);
  const scores = createScores(db);
  const reminders = createReminders(db, paymentSms);
  if (crmSync.connected) setInterval(() => reminders.due().catch((e) => console.error('Reminders:', e.message)), 60_000).unref();
  const zoom = createZoom(db, env);
  const app = express();
  app.set('trust proxy', Number(env.TRUST_PROXY || 0));
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        'img-src': ["'self'", 'data:', 'https:'],
        // The Meta Pixel (see client/src/metaPixel.js)
        'script-src': ["'self'", 'https://connect.facebook.net'],
        'connect-src': ["'self'", 'https://connect.facebook.net', 'https://www.facebook.com', crm], // the CRM saves ad clicks (client/src/adClick.js)
        'frame-src': ['https://www.youtube-nocookie.com', 'https://player.vimeo.com', crm],
        // Only force https in production, so local testing over http works.
        'upgrade-insecure-requests': prod ? [] : null,
      },
    },
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' }, // YouTube embeds need a referrer
  }));
  app.use('/api/admin/content', express.json({ limit: '2mb' })); // a file with all courses
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  const limit = (max) => rateLimit({
    windowMs: 15 * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false,
    skip: () => env.NODE_ENV === 'test',
    keyGenerator: (req) => ipKeyGenerator(visitorIp(req)), // each visitor has their own limit, also behind the tunnel
    message: { error: 'Too many attempts. Please try again in a few minutes.' },
  });
  const authLimit = limit(20);
  const formLimit = limit(10);

  const cookie = { httpOnly: true, sameSite: 'lax', secure: prod, path: '/' };
  const devices = createDevices(db, env, cookie, crmSync.sendResetCode);
  const activity = createActivity(db, devices);
  const attendance = createAttendance(db);
  const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, phone: u.phone, role: u.role });
  const signIn = async (req, res, user, kind) => {
    await activity.log(req, user, kind);
    const token = jwt.sign({ sub: String(user.id) }, env.JWT_SECRET, { expiresIn: WEEK });
    res.cookie('session', token, { ...cookie, maxAge: WEEK * 1000 });
    res.json({ user: publicUser(user) });
  };

  app.use('/api', async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    req.body ??= {};
    if (req.cookies.session) {
      let token;
      try { token = jwt.verify(req.cookies.session, env.JWT_SECRET, { algorithms: ['HS256'] }); } catch { /* expired */ }
      const user = token && await db.get('SELECT * FROM users WHERE id = ?', [Number(token.sub)]);
      // A new password ends older logins, and a locked account is out at once.
      if (user && !user.locked && token.iat >= user.password_changed_at) req.user = user;
    }
    next();
  });
  const needUser = (req, res, next) => next(req.user ? undefined : new HttpError(401, 'Please log in first.'));
  const needAdmin = (req, res, next) => next(req.user?.role === 'admin'
    ? undefined : new HttpError(req.user ? 403 : 401, 'Admin access only.'));

  const hasCourse = async (user, courseId) => !!user && (user.role === 'admin' || !!(await db.get(
    "SELECT id FROM orders WHERE user_id = ? AND course_id = ? AND status = 'approved'", [user.id, courseId])));

  // ---- Free webinars, planned in the CRM ----
  let webinars = { until: 0, list: null };
  const loadWebinars = async () => {
    const r = await fetch(`${crm}/api/webinar/list`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error(`the CRM answered ${r.status}`);
    return (await r.json()).webinars;
  };
  app.get('/api/webinars', async (req, res) => {
    const now = Date.now();
    if (now >= webinars.until) {
      const last = webinars.list;
      // Ask at most once a minute, for all visitors together. If the CRM is down, keep the last list.
      webinars = { until: now + 60_000, list: loadWebinars().catch((e) => {
        console.error('Could not load webinars:', e.message);
        webinars.until = Date.now() + 10_000;
        return last;
      }) };
    }
    const list = await webinars.list;
    if (!list) fail(503, 'The webinar dates are not available right now.');
    res.json({ webinars: list.filter((w) => w.startsAt + w.durationMin * 60_000 > now) });
  });

  // ---- Accounts ----
  app.get('/api/me', (req, res) => res.json({ user: req.user ? publicUser(req.user) : null }));

  /** Remembers which course and batch someone wants. True if that is news for the CRM. */
  const saveInterest = async (userId, body) => {
    const course = await db.get('SELECT id FROM courses WHERE id = ? AND published = 1', [Number(body.course_id) || 0]);
    if (!course) return false;
    const batch = (await db.get('SELECT id FROM batches WHERE id = ? AND course_id = ?', [Number(body.batch_id) || 0, course.id]))?.id || 0;
    const old = await db.get('SELECT batch_id FROM course_interests WHERE user_id = ? AND course_id = ?', [userId, course.id]);
    if (old?.batch_id === batch) return false;
    if (old) await db.run('UPDATE course_interests SET batch_id = ? WHERE user_id = ? AND course_id = ?', [batch, userId, course.id]);
    else {
      try {
        await db.run('INSERT INTO course_interests (user_id, course_id, batch_id, created_at) VALUES (?, ?, ?, ?)', [userId, course.id, batch, Date.now()]);
      } catch (e) {
        if (isDuplicate(e)) return false; // the page asked twice at the same moment
        throw e;
      }
    }
    return true;
  };

  app.post('/api/register', authLimit, async (req, res) => {
    const name = text(req.body, 'name', { max: 120, label: 'Name' });
    const mail = email(req.body);
    const tel = phone(req.body, 'phone', 'Phone number');
    const pass = newPassword(req.body);
    let id;
    try {
      ({ id } = await db.run('INSERT INTO users (name, email, phone, password_hash) VALUES (?, ?, ?, ?)',
        [name, mail, tel, await bcrypt.hash(pass, 10)]));
    } catch (e) {
      if (isDuplicate(e)) fail(409, 'An account with this email already exists. Please log in.');
      throw e;
    }
    await saveInterest(id, req.body);
    await crmSync.changed(id, req.body.ad);
    res.status(201);
    await signIn(req, res, { id, name, email: mail, phone: tel, role: 'student' }, 'register');
  });

  app.post('/api/login', authLimit, async (req, res) => {
    const user = await db.get('SELECT * FROM users WHERE email = ?', [email(req.body)]);
    const ok = await bcrypt.compare(String(req.body.password || ''), user?.password_hash || DUMMY_HASH);
    if (user && !ok) await activity.log(req, user, 'wrong');
    if (!user || !ok) fail(401, 'Wrong email or password.');
    // Said only to someone who knows the password
    if (user.locked) {
      await activity.log(req, user, 'locked');
      fail(403, 'Your account is locked. Please contact us.');
    }
    if (adminCode.needed(user)) return res.json(await adminCode.login(user));
    await signIn(req, res, user, 'login');
  });
  app.post('/api/login/code', authLimit, async (req, res) => signIn(req, res, await adminCode.finishLogin(req.body), 'login'));

  app.post('/api/forgot', authLimit, async (req, res) => {
    const mail = email(req.body);
    res.json({ ok: true });
    passwordReset.request(mail).catch((e) => console.error('Password code not sent:', e.message));
  });
  app.post('/api/reset', authLimit, async (req, res) => {
    const mail = email(req.body);
    const code = String(req.body.code ?? '').replace(/\s/g, '');
    await signIn(req, res, await passwordReset.finish(mail, code, newPassword(req.body)), 'reset');
  });

  app.post('/api/interest', needUser, limit(60), async (req, res) => {
    if (req.user.role === 'student' && await saveInterest(req.user.id, req.body)) await crmSync.changed(req.user.id);
    res.json({ ok: true });
  });

  app.post('/api/logout', (req, res) => res.clearCookie('session', cookie).json({ ok: true }));

  // ---- Public content ----
  /** The price of a locked course is not decided yet, so it does not leave the server. */
  const asShown = (c) => (c.coming_soon ? { ...c, price: null } : c);

  app.get('/api/courses', async (req, res) => {
    res.json((await db.all('SELECT * FROM courses WHERE published = 1 ORDER BY coming_soon, id')).map(asShown));
  });

  // Batches people can still join: open, and not started yet in Bangladesh.
  const openBatches = async (courseId) => {
    const today = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10);
    const rows = await db.all(`SELECT b.id, b.name, b.starts_on, b.schedule, b.seats,
        (SELECT COUNT(*) FROM orders o WHERE o.batch_id = b.id AND o.status IN ('pending', 'approved')) AS taken
      FROM batches b WHERE b.course_id = ? AND b.published = 1 AND b.starts_on >= ? ORDER BY b.starts_on, b.class_time, b.id`, [courseId, today]);
    return rows.map(({ seats, taken, ...b }) => ({ ...b, seats_left: seats ? Math.max(0, seats - taken) : null }));
  };

  // ---- Live classes: only for students of the batch, on their one device ----
  const batchOf = async (user, courseId) => (await withPlan(db, (await db.all(`SELECT b.* FROM orders o JOIN batches b ON b.id = o.batch_id
    WHERE o.user_id = ? AND o.course_id = ? AND o.status = 'approved' ORDER BY o.id DESC`, [user.id, courseId])).slice(0, 1)))[0];
  // The page never gets the live link itself, only whether there is one.
  const myBatch = async (req, courseId) => {
    const b = req.user && await batchOf(req.user, courseId);
    if (!b) return null;
    const { id, name, starts_on, schedule, note, lms_url } = b;
    return { id, over: isOver(b), classes: forStudent(b), nextName: currentClass(b)?.name || '', name, starts_on, schedule, days: daysText(b), time: timeText(b), note, lms_url, hasLink: !!linkOf(b), ...classState(b), ...await devices.state(req) };
  };
  const logJoin = (req, b, allowed) => db.run('INSERT INTO class_joins (user_id, batch_id, device, ip, allowed, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    [req.user.id, b.id, deviceName(req.headers['user-agent']), visitorIp(req), allowed ? 1 : 0, Date.now()]);
  app.post('/api/class/join', needUser, limit(60), async (req, res) => {
    const b = await batchOf(req.user, Number(req.body.course_id) || 0);
    if (!b) fail(403, 'This class is only for students of the batch.');
    if (!classState(b).open) fail(409, 'The class is not open yet.');
    let url = linkOf(b);
    if (!url) fail(409, 'The class link is not ready yet. Please contact us.');
    const allowed = await devices.allow(req, res);
    await logJoin(req, b, allowed);
    if (!allowed) fail(423, 'This is not your class device.');
    const meeting = zoom.connected && meetingId(url);
    if (meeting) {
      try { url = await zoom.linkFor(req.user, meeting); } catch (e) {
        // Not the shared link instead: that would let anyone in whenever Zoom has a problem.
        console.error(`No Zoom link for student ${req.user.id}:`, e.message);
        fail(502, 'Zoom did not answer. Please try again in a minute, or contact us.');
      }
    }
    res.json({ url });
  });
  app.post('/api/class/device/code', needUser, authLimit, async (req, res) => {
    const b = await batchOf(req.user, Number(req.body.course_id) || 0);
    if (!b) fail(403, 'This class is only for students of the batch.');
    await logJoin(req, b, false);
    await devices.sendCode(req.user);
    res.json({ ok: true });
  });
  app.post('/api/class/device', needUser, authLimit, async (req, res) => {
    await devices.move(req, res, String(req.body.code ?? '').replace(/\s/g, ''));
    res.json({ ok: true });
  });

  app.get('/api/courses/:slug', async (req, res) => {
    const course = await db.get('SELECT * FROM courses WHERE slug = ?', [req.params.slug]);
    const owned = course ? await hasCourse(req.user, course.id) : false;
    if (!course || (!course.published && !owned)) fail(404, 'Course not found.');
    const lessons = await db.all('SELECT * FROM lessons WHERE course_id = ? ORDER BY position, id', [course.id]);
    const done = req.user ? await db.all('SELECT lesson_id FROM lesson_progress WHERE user_id = ?', [req.user.id]) : [];
    const doneIds = new Set(done.map((d) => d.lesson_id));
    const order = req.user && await db.get(
      'SELECT status FROM orders WHERE user_id = ? AND course_id = ? ORDER BY id DESC', [req.user.id, course.id]);
    // Students who already have it keep everything, also when the admin locks it again
    const locked = !!course.coming_soon && !owned;
    res.json({
      ...(locked ? asShown(course) : course),
      owned,
      orderStatus: order?.status || null,
      topics: await topicsOf(db, course.id),
      batches: course.coming_soon ? [] : await openBatches(course.id),
      myBatch: await myBatch(req, course.id),
      reviewList: await reviews.ofCourse(course.id),
      // Paid material never leaves the server unless this person may see it.
      lessons: lessons.map((l) => {
        const open = owned || (!!l.is_preview && !locked);
        return {
          id: l.id, title: l.title, preview: !!l.is_preview, locked: !open, done: doneIds.has(l.id),
          ...(open && { video_url: l.video_url, content: l.content }),
        };
      }),
    });
  });

  // "Tell me when it opens", for a course that is still locked
  app.post('/api/courses/:slug/wait', formLimit, async (req, res) => {
    const course = await db.get('SELECT id, coming_soon FROM courses WHERE slug = ? AND published = 1', [req.params.slug]);
    if (!course) fail(404, 'Course not found.');
    if (!course.coming_soon) fail(409, 'This course is open now. Please open the page again to join.');
    const name = text(req.body, 'name', { max: 120, label: 'Name' });
    const tel = phone(req.body, 'phone', 'Phone number').replace(/\D/g, '').replace(/^(00)?880?(?=1\d{9}$)/, '0');
    try {
      await db.run('INSERT INTO course_waiters (course_id, name, phone, ad, created_at) VALUES (?, ?, ?, ?, ?)',
        [course.id, name, tel, String(req.body.ad || '').slice(0, 500), Date.now()]);
    } catch (e) {
      if (!isDuplicate(e)) throw e; // already on the list
    }
    crmSync.flush();
    res.status(201).json({ ok: true });
  });

  app.get('/api/posts', async (req, res) => {
    res.json(await db.all('SELECT id, slug, title, summary, image, created_at FROM posts WHERE published = 1 ORDER BY id DESC'));
  });
  app.get('/api/posts/:slug', async (req, res) => {
    res.json((await db.get('SELECT * FROM posts WHERE slug = ? AND published = 1', [req.params.slug])) || fail(404, 'Post not found.'));
  });
  app.get('/api/policies/:slug', async (req, res) => res.json((await policies.get(req.params.slug)) || fail(404, 'Page not found.')));
  app.get('/api/reviews', async (req, res) => res.json(await reviews.latest()));
  app.get('/api/vocabulary', async (req, res) => res.json(await db.all('SELECT * FROM vocabulary ORDER BY word')));

  app.post('/api/contact', formLimit, async (req, res) => {
    await db.run('INSERT INTO messages (name, email, phone, message) VALUES (?, ?, ?, ?)', [
      text(req.body, 'name', { max: 120, label: 'Name' }),
      email(req.body),
      req.body.phone ? phone(req.body, 'phone', 'Phone number') : '',
      text(req.body, 'message', { max: 3000, label: 'Message' }),
    ]);
    res.status(201).json({ ok: true });
  });
  app.post('/api/subscribe', formLimit, async (req, res) => {
    try {
      await db.run('INSERT INTO subscribers (email) VALUES (?)', [email(req.body)]);
    } catch (e) {
      if (!isDuplicate(e)) throw e;
    }
    res.status(201).json({ ok: true });
  });

  // ---- Webinar offers ----
  // Someone who opened checkout in time may still be typing the Transaction ID when the offer ends.
  const GRACE = 30 * 60_000;
  const OFFERS = `SELECT o.slug, o.title, o.note, o.price, o.ends_at, o.course_id, c.slug AS c_slug, c.title AS c_title, c.price AS c_price,
      c.image, c.summary, c.modules, c.instructor, (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons
    FROM offers o JOIN courses c ON c.id = o.course_id WHERE o.published = 1 AND c.published = 1 AND c.coming_soon = 0`;
  const showOffer = (o) => ({
    slug: o.slug, title: o.title, note: o.note, price: o.price, ends_at: Number(o.ends_at), now: Date.now(),
    course: { slug: o.c_slug, title: o.c_title, price: o.c_price, image: o.image, summary: o.summary, modules: o.modules, instructor: o.instructor, lessons: Number(o.lessons) },
  });
  app.get('/api/offers', async (req, res) => {
    res.json((await db.all(`${OFFERS} AND o.ends_at > ? ORDER BY o.ends_at`, [Date.now()])).map(showOffer));
  });
  app.get('/api/offers/:slug', async (req, res) => {
    const offer = await db.get(`${OFFERS} AND o.slug = ?`, [req.params.slug]);
    if (!offer) fail(404, 'This offer was not found.');
    res.json(showOffer(offer));
  });

  // ---- Buying and learning ----
  app.get('/api/payment-methods', (req, res) => {
    res.json(Object.entries(methods).filter(([, n]) => n).map(([id, number]) => ({ id, number })));
  });

  app.post('/api/orders', needUser, formLimit, async (req, res) => {
    const course = await db.get('SELECT * FROM courses WHERE id = ? AND published = 1', [Number(req.body.course_id) || 0]);
    if (!course) fail(404, 'Course not found.');
    if (course.coming_soon) fail(409, 'This course is not open yet. If you already sent the money, please contact us.');
    const method = String(req.body.method || '');
    if (!Object.hasOwn(methods, method) || !methods[method]) fail(400, 'Please choose a payment method.');
    const sender = phone(req.body, 'sender_number', 'Sender number');
    const trx = text(req.body, 'trx_id', { min: 6, max: 60, label: 'Transaction ID' }).toUpperCase();
    if (!/^[A-Z0-9]+$/.test(trx)) fail(400, 'Transaction ID can only contain letters and numbers.');
    const open = await db.get(
      "SELECT status FROM orders WHERE user_id = ? AND course_id = ? AND status IN ('pending', 'approved')", [req.user.id, course.id]);
    if (open) fail(409, open.status === 'approved' ? 'You already own this course.' : 'Your payment for this course is already being checked.');
    let { price } = course;
    // A batch that filled up or closed meanwhile is still accepted: the money has already been sent.
    const batch = await db.get('SELECT id FROM batches WHERE id = ? AND course_id = ?', [Number(req.body.batch_id) || 0, course.id]);
    const wanted = typeof req.body.offer === 'string' ? req.body.offer : '';
    if (wanted) {
      const offer = await db.get(`${OFFERS} AND o.slug = ? AND o.course_id = ?`, [wanted, course.id]);
      if (!offer || Date.now() > Number(offer.ends_at) + GRACE) fail(409, `This offer has ended. If you already sent the money, please contact us. The price is now ${course.price} BDT.`);
      price = offer.price;
    }
    try {
      // The price always comes from the database, never from the browser.
      const { id } = await db.run(
        'INSERT INTO orders (user_id, course_id, amount, method, sender_number, trx_id, offer, batch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [req.user.id, course.id, price, method, sender, trx, wanted, batch?.id || 0]);
      await saveInterest(req.user.id, req.body);
      await crmSync.changed(req.user.id);
      await paymentSms.newPayment(id);
      res.status(201).json({ id, status: 'pending' });
    } catch (e) {
      if (isDuplicate(e)) fail(409, 'This transaction ID has already been used.');
      throw e;
    }
  });

  app.get('/api/my/attendance', needUser, async (req, res) => res.json(await attendance.of(req.user.id)));
  app.get('/api/my/scores', needUser, async (req, res) => res.json(await scores.of(req.user.id)));
  app.get('/api/my/receipts/:id', needUser, async (req, res) => res.json(await reports.receipt(req.user, req.params.id)));
  app.post('/api/my/reviews', needUser, formLimit, async (req, res) => {
    const course = Number(req.body.course_id) || 0;
    const b = await batchOf(req.user, course);
    if (!b || !isOver(b)) fail(403, 'You can write a review after the last class of your batch.');
    await reviews.write(req.user.id, course, req.body);
    res.status(201).json({ ok: true });
  });
  // who is a request, or { user, cookies } when the admin looks at a student's dashboard
  const ordersOf = async (who) => {
    const orders = await db.all(`SELECT o.id, o.course_id, o.amount, o.method, o.trx_id, o.status, o.refunded, o.created_at, c.title, c.slug, c.image, b.starts_on, b.schedule,
        (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id) AS lessons,
        (SELECT COUNT(*) FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id
          WHERE l.course_id = c.id AND p.user_id = o.user_id) AS done
      FROM orders o JOIN courses c ON c.id = o.course_id LEFT JOIN batches b ON b.id = o.batch_id
      WHERE o.user_id = ? ORDER BY o.id DESC`, [who.user.id]);
    for (const o of orders.filter((x) => x.status === 'approved')) {
      o.batch = await myBatch(who, o.course_id);
      o.topics = await topicsOf(db, o.course_id);
      o.review = await reviews.of(who.user.id, o.course_id);
    }
    return orders;
  };
  app.get('/api/my/orders', needUser, async (req, res) => res.json(await ordersOf(req)));

  app.put('/api/lessons/:id/done', needUser, async (req, res) => {
    const lesson = await db.get('SELECT * FROM lessons WHERE id = ?', [Number(req.params.id) || 0]);
    if (!lesson || !(await hasCourse(req.user, lesson.course_id))) fail(403, 'You do not have access to this lesson.');
    await db.run('DELETE FROM lesson_progress WHERE user_id = ? AND lesson_id = ?', [req.user.id, lesson.id]);
    if (req.body.done) await db.run('INSERT INTO lesson_progress (user_id, lesson_id, done_at) VALUES (?, ?, ?)', [req.user.id, lesson.id, Date.now()]);
    res.json({ ok: true });
  });

  // ---- Admin ----
  const admin = express.Router();
  app.use('/api/admin', needAdmin, admin);

  admin.get('/orders', async (req, res) => {
    res.json(await db.all(`SELECT o.*, u.name, u.email, u.phone, c.title FROM orders o
      JOIN users u ON u.id = o.user_id JOIN courses c ON c.id = o.course_id ORDER BY o.id DESC`));
  });
  admin.put('/orders/:id/batch', async (req, res) => {
    const order = await db.get('SELECT id, user_id, course_id FROM orders WHERE id = ?', [Number(req.params.id) || 0]);
    if (!order) fail(404, 'Order not found.');
    const batch = Number(req.body.batch_id) || 0;
    if (batch && !(await db.get('SELECT id FROM batches WHERE id = ? AND course_id = ?', [batch, order.course_id]))) fail(400, 'That batch belongs to another course.');
    await db.run('UPDATE orders SET batch_id = ? WHERE id = ?', [batch, order.id]);
    zoom.tidy(order.user_id).catch((e) => console.error('Zoom:', e.message));
    await crmSync.changed(order.user_id);
    res.json({ ok: true });
  });
  admin.put('/orders/:id', async (req, res) => {
    const id = Number(req.params.id) || 0;
    if (!['approved', 'rejected'].includes(req.body.status)) fail(400, 'Unknown status.');
    const order = await db.get('SELECT o.user_id, o.status, u.phone FROM orders o JOIN users u ON u.id = o.user_id WHERE o.id = ?', [id]);
    if (!order) fail(404, 'Order not found.');
    // Only the click that changes it counts, so two quick clicks send one SMS.
    const { changes } = await db.run('UPDATE orders SET status = ? WHERE id = ? AND status = ?', [req.body.status, id, order.status]);
    // Approving it again after a refund means the money is there again
    if (changes && req.body.status === 'approved' && order.status !== 'approved') await db.run('UPDATE orders SET approved_at = ?, refunded = 0, refunded_at = 0 WHERE id = ?', [Date.now(), id]);
    if (changes && req.body.status !== order.status) {
      zoom.tidy(order.user_id).catch((e) => console.error('Zoom:', e.message));
      await crmSync.changed(order.user_id);
      // Taking a course away from someone who had it is not "payment not found", so that sends nothing.
      if (req.body.status === 'approved' || order.status === 'pending') await paymentSms.toStudent(req.body.status, order.phone, id);
    }
    res.json({ ok: true });
  });
  // Writes down money that the admin sent back in bKash or Nagad. The website itself never moves money.
  admin.put('/orders/:id/refund', async (req, res) => {
    const order = await db.get('SELECT id, user_id, amount, refunded, refunded_at, status FROM orders WHERE id = ?', [Number(req.params.id) || 0]);
    if (!order) fail(404, 'Order not found.');
    if (order.status !== 'approved' && !order.refunded) fail(409, 'Only an approved payment can be refunded.');
    const amount = Number(req.body.amount);
    if (req.body.amount === '' || !Number.isInteger(amount) || amount < 0 || amount > order.amount) fail(400, `Write how much you sent back, up to ${order.amount} BDT. Write 0 if nothing was sent back.`);
    if (!amount && req.body.remove) fail(400, 'To take the course away without a refund, use Remove access.');
    if (!amount && order.status !== 'approved') fail(409, 'Approve this payment again to undo the refund.');
    const status = req.body.remove ? 'rejected' : order.status;
    await db.run('UPDATE orders SET refunded = ?, refunded_at = ?, status = ? WHERE id = ?', [amount, !amount ? 0 : amount === order.refunded ? order.refunded_at : Date.now(), status, order.id]);
    if (status !== order.status) {
      zoom.tidy(order.user_id).catch((e) => console.error('Zoom:', e.message));
      await crmSync.changed(order.user_id);
    }
    res.json({ ok: true });
  });

  admin.get('/report', async (req, res) => res.json(await reports.month(req.query.month)));
  admin.get('/report.xlsx', async (req, res) => {
    const file = await reports.excel(req.query.month);
    res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename="ielts-captain-${req.query.month}.xlsx"` }).send(file);
  });
  admin.get('/reviews', async (req, res) => res.json(await reviews.all()));
  admin.put('/reviews/:id', async (req, res) => { await reviews.decide(Number(req.params.id) || 0, req.body.status); res.json({ ok: true }); });
  admin.get('/batches/:id/scores', async (req, res) => { const b = await findBatch(req); res.json({ name: b.name, schedule: b.schedule, ...await scores.ofBatch(b.id) }); });
  admin.post('/batches/:id/scores', async (req, res) => { await scores.add((await findBatch(req)).id, req.body); res.status(201).json({ ok: true }); });
  admin.put('/scores/:id', async (req, res) => { await scores.change(req.params.id, req.body); res.json({ ok: true }); });
  admin.delete('/scores/:id', async (req, res) => { await scores.remove(req.params.id); res.json({ ok: true }); });

  // The SMS code of the admin login. Changing it needs the password again, so an open screen is not enough.
  admin.get('/login-code', (req, res) => res.json({ ...adminCode.status(req.user), connected: crmSync.connected }));
  admin.post('/login-code', authLimit, async (req, res) => res.json(await adminCode.turnOn(req.user, phone(req.body, 'phone', 'Phone number'), req.body.password)));
  admin.post('/login-code/confirm', authLimit, async (req, res) => { await adminCode.confirm(req.user, req.body); res.json({ ok: true }); });
  admin.post('/login-code/off', authLimit, async (req, res) => { await adminCode.turnOff(req.user, req.body.password); res.json({ ok: true }); });

  admin.get('/policies', async (req, res) => res.json(await policies.all()));
  admin.put('/policies/:slug', async (req, res) => { await policies.save(req.params.slug, text(req.body, 'body', { max: 20_000, label: 'Text' })); res.json({ ok: true }); });

  admin.get('/alerts', async (req, res) => res.json(await paymentSms.status()));
  admin.put('/alerts', async (req, res) => {
    await paymentSms.setPhone(req.body.phone ? phone(req.body, 'phone', 'Phone number') : '');
    res.json({ ok: true });
  });

  // Someone who paid in cash or in a chat. Makes the account if there is none with this email.
  admin.post('/enrol', async (req, res) => {
    const course = await db.get('SELECT id FROM courses WHERE id = ?', [Number(req.body.course_id) || 0]);
    if (!course) fail(400, 'Please choose a course.');
    const batch = Number(req.body.batch_id) || 0;
    if (batch && !(await db.get('SELECT id FROM batches WHERE id = ? AND course_id = ?', [batch, course.id]))) fail(400, 'That batch belongs to another course.');
    const amount = Number(req.body.amount);
    if (req.body.amount === '' || !Number.isInteger(amount) || amount < 0 || amount > 1e8) fail(400, 'Please enter the amount in BDT. Write 0 if it was free.');
    const method = String(req.body.method || '');
    if (!['cash', 'bkash', 'nagad', 'other'].includes(method)) fail(400, 'Please choose how the student paid.');
    const typed = String(req.body.trx_id || '').trim().toUpperCase();
    if (typed && !/^[A-Z0-9]{6,60}$/.test(typed)) fail(400, 'Transaction ID can only contain letters and numbers, 6 or more.');
    if (typed && await db.get('SELECT id FROM orders WHERE trx_id = ?', [typed])) fail(409, 'This transaction ID has already been used.');
    // Students cannot type "-", so this can never be one of theirs.
    const trx = typed || `HAND-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

    let user;
    if (req.body.user_id) {
      user = await db.get("SELECT id, phone, role FROM users WHERE id = ? AND role = 'student'", [Number(req.body.user_id) || 0]);
      if (!user) fail(404, 'Student not found.');
    } else {
      const name = text(req.body, 'name', { max: 120, label: 'Name' });
      const mail = email(req.body);
      const tel = phone(req.body, 'phone', 'Phone number');
      user = await db.get('SELECT id, phone, role FROM users WHERE email = ?', [mail]);
      if (user && user.role !== 'student') fail(400, 'This email belongs to an admin.');
      if (!user) {
        // Nobody knows this password. The student makes one with "Forgot your password?".
        const { id } = await db.run('INSERT INTO users (name, email, phone, password_hash) VALUES (?, ?, ?, ?)',
          [name, mail, tel, await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10)]);
        user = { id, phone: tel, isNew: true };
      }
    }
    const open = await db.get("SELECT status FROM orders WHERE user_id = ? AND course_id = ? AND status IN ('pending', 'approved')", [user.id, course.id]);
    if (open) fail(409, open.status === 'approved' ? 'This student already has this course.' : 'This student already sent a payment for this course. Approve it in Orders.');
    const { id } = await db.run("INSERT INTO orders (user_id, course_id, batch_id, amount, method, sender_number, trx_id, status, approved_at) VALUES (?, ?, ?, ?, ?, '', ?, 'approved', ?)",
      [user.id, course.id, batch, amount, method, trx, Date.now()]);
    await crmSync.changed(user.id);
    if (req.body.sms) await paymentSms.toStudent(user.isNew ? 'added' : 'approved', user.phone, id);
    res.status(201).json({ user_id: user.id, isNew: !!user.isNew });
  });
  admin.get('/crm', async (req, res) => res.json(await crmSync.status()));
  admin.post('/crm', async (req, res) => { await crmSync.all(); res.json({ ok: true }); });
  admin.get('/students', async (req, res) => {
    res.json(await db.all(`SELECT u.id, u.name, u.email, u.phone, u.created_at, u.locked,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'approved') AS courses,
        (SELECT COUNT(DISTINCT l.id) FROM lessons l JOIN orders o ON o.course_id = l.course_id
          WHERE o.user_id = u.id AND o.status = 'approved') AS lessons,
        (SELECT COUNT(DISTINCT l.id) FROM lesson_progress p JOIN lessons l ON l.id = p.lesson_id JOIN orders o ON o.course_id = l.course_id
          WHERE p.user_id = u.id AND o.user_id = u.id AND o.status = 'approved') AS done,
        (SELECT MAX(p.done_at) FROM lesson_progress p WHERE p.user_id = u.id) AS last_lesson,
        (SELECT GROUP_CONCAT(b.name) FROM orders o JOIN batches b ON b.id = o.batch_id WHERE o.user_id = u.id AND o.status = 'approved') AS batches,
        (SELECT d.name FROM student_devices d WHERE d.user_id = u.id) AS device,
        (SELECT MAX(h.created_at) FROM login_history h WHERE h.user_id = u.id AND h.kind IN ('login', 'register', 'reset')) AS last_login,
        (SELECT COUNT(*) FROM attendance a JOIN class_sessions s ON s.id = a.session_id WHERE a.user_id = u.id AND s.cancelled = 0) AS classes,
        (SELECT COUNT(*) FROM attendance a JOIN class_sessions s ON s.id = a.session_id WHERE a.user_id = u.id AND s.cancelled = 0 AND a.status <> 'absent') AS attended
      FROM users u WHERE u.role = 'student' ORDER BY u.id DESC`));
  });
  admin.get('/students/:id', async (req, res) => {
    const student = await db.get("SELECT id, name, email, phone, created_at, locked FROM users WHERE id = ? AND role = 'student'", [Number(req.params.id) || 0]);
    if (!student) fail(404, 'Student not found.');
    const orders = await db.all(`SELECT o.id, o.course_id, o.batch_id, o.amount, o.method, o.sender_number, o.trx_id, o.offer, o.status, o.refunded, o.created_at, c.title
      FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.user_id = ? ORDER BY o.id DESC`, [student.id]);
    const lessons = await db.all(`SELECT l.id, l.course_id, l.title, p.done_at FROM lessons l
      LEFT JOIN lesson_progress p ON p.lesson_id = l.id AND p.user_id = ?
      WHERE l.course_id IN (SELECT course_id FROM orders WHERE user_id = ? AND status = 'approved') ORDER BY l.position, l.id`, [student.id, student.id]);
    // The newest approved order decides the batch, the same as on the student's own pages.
    const own = new Map(orders.filter((o) => o.status === 'approved').reverse().map((o) => [o.course_id, o]));
    res.json({
      student, orders,
      device: (await db.get('SELECT name, moves, moves_since FROM student_devices WHERE user_id = ?', [student.id])) || null,
      history: await activity.of(student.id),
      attendance: await attendance.of(student.id),
      scores: await scores.of(student.id),
      courses: [...own].map(([id, o]) => ({
        id, title: o.title, order_id: o.id, batch_id: o.batch_id,
        // done_at is 0 for lessons finished before the date was kept
        lessons: lessons.filter((l) => l.course_id === id).map((l) => ({ id: l.id, title: l.title, done: l.done_at !== null, done_at: Number(l.done_at) || null })),
      })),
    });
  });
  admin.get('/messages', async (req, res) => res.json(await db.all('SELECT * FROM messages ORDER BY id DESC')));
  admin.get('/waiting', async (req, res) => res.json(await db.all('SELECT id, course_id, name, phone, created_at, sent FROM course_waiters ORDER BY id DESC')));
  admin.get('/subscribers', async (req, res) => res.json(await db.all('SELECT * FROM subscribers ORDER BY id DESC')));

  // Who is in a batch, with which device, and when they came
  // Every batch gets its own meeting: with a shared one, students could enter each other's class.
  const checkLink = async (id, url) => {
    if (!url) return;
    const same = (x) => x.join_url === url || (meetingId(url) && meetingId(x.join_url) === meetingId(url));
    const other = (await withPlan(db, await db.all('SELECT * FROM batches WHERE id <> ?', [id]))).find((x) => !isOver(x) && [x, ...x.classes].some(same));
    if (other) fail(409, `${other.name} already uses this class link. Schedule a separate Zoom meeting for each batch.`);
  };
  // Students of the batch lose their personal links to a meeting it no longer uses.
  const linkChanged = async (id) => {
    if (!zoom.connected) return;
    for (const { user_id } of await db.all("SELECT DISTINCT user_id FROM orders WHERE batch_id = ? AND status = 'approved'", [id])) await zoom.tidy(user_id);
  };
  const plan = createPlan(db, { checkLink });
  /** Turns on registration in a new meeting at once, so it is ready for personal links. Says what is wrong, or ''. */
  const readyLink = async (url) => (!zoom.connected || !url ? '' : !meetingId(url) ? 'This is not a Zoom meeting link, so students cannot get personal links.'
    : zoom.prepare(url).catch((e) => e.message));
  // All batches on one page
  admin.get('/timetable', async (req, res) => {
    const rows = await withPlan(db, await db.all(`SELECT b.*, c.title AS course,
        (SELECT COUNT(DISTINCT o.user_id) FROM orders o WHERE o.batch_id = b.id AND o.status = 'approved') AS students
      FROM batches b JOIN courses c ON c.id = b.course_id ORDER BY b.name, b.id`));
    const running = rows.filter((b) => !isOver(b));
    res.json({
      zoom: zoom.connected,
      sms: crmSync.connected,
      batches: rows.map((b) => ({
        ...b, ...classState(b), over: isOver(b), hasLink: !!linkOf(b), nextName: currentClass(b)?.name || '',
        classes: b.classes.filter((c) => !c.cancelled).length,
        clashes: isOver(b) ? [] : running.filter((x) => x.id !== b.id && clash(b, x)).map((x) => x.name),
      })),
    });
  });
  admin.put('/batches/:id/link', async (req, res) => {
    const b = await findBatch(req);
    const url = String(req.body.join_url ?? '').trim();
    if (url && (!/^https:\/\/\S+$/.test(url) || url.length > 500)) fail(400, 'Paste the full class link. It starts with https://');
    await checkLink(b.id, url);
    await db.run('UPDATE batches SET join_url = ? WHERE id = ?', [url, b.id]);
    linkChanged(b.id).catch((e) => console.error('Zoom:', e.message));
    res.json({ ok: true, problem: await readyLink(url) });
  });
  admin.put('/batches/:id/remind', async (req, res) => {
    const { id } = await findBatch(req);
    const minutes = Number(req.body.minutes);
    if (!BEFORE.includes(minutes)) fail(400, 'Please choose a time from the list.');
    await db.run('UPDATE batches SET remind_minutes = ? WHERE id = ?', [minutes, id]);
    res.json({ ok: true });
  });
  const findBatch = (req) => plan.load(Number(req.params.id) || 0);

  // The class list of a batch. Classes that are over get their marks before anything moves.
  admin.get('/batches/:id/plan', async (req, res) => {
    const b = await findBatch(req);
    const topics = await topicsOf(db, b.course_id);
    const seen = forStudent(b);
    res.json({ batch: b, topics, differs: plan.differs(b, topics), classes: b.classes.map((c, i) => ({ ...c, over: seen[i].over, open: seen[i].open })) });
  });
  admin.post('/batches/:id/plan', async (req, res) => {
    const b = await findBatch(req);
    await attendance.update();
    await plan.build(b.id);
    res.json({ ok: true });
  });
  const saved = async (res, { batch, url }) => {
    linkChanged(batch).catch((e) => console.error('Zoom:', e.message));
    res.json({ ok: true, problem: await readyLink(url) });
  };
  admin.post('/batches/:id/planned', async (req, res) => { const b = await findBatch(req); await attendance.update(); await saved(res, await plan.add(b.id, req.body)); });
  admin.put('/planned/:id', async (req, res) => {
    await attendance.update();
    const r = await plan.change(Number(req.params.id) || 0, req.body);
    if (req.body.tell && r.startsAt !== r.oldStart) await reminders.tell('moved', r.before, r.startsAt, r.oldStart);
    await saved(res, r);
  });
  admin.put('/planned/:id/cancel', async (req, res) => {
    await attendance.update();
    const cancelled = !!req.body.cancelled;
    const r = await plan.cancel(Number(req.params.id) || 0, { cancelled, shift: !!req.body.shift });
    if (req.body.tell && r.changed) await reminders.tell(cancelled ? 'cancelled' : 'back', r.batch, r.startsAt);
    res.json({ ok: true });
  });
  // What the student would miss in another batch, to ask before moving them
  admin.get('/orders/:id/move/:batch', async (req, res) => {
    const order = await db.get('SELECT user_id FROM orders WHERE id = ?', [Number(req.params.id) || 0]) || fail(404, 'Order not found.');
    res.json({ warning: Number(req.params.batch) ? await plan.moveWarning(order.user_id, Number(req.params.batch)) : '' });
  });
  admin.get('/batches/:id/class', async (req, res) => {
    const b = await findBatch(req);
    res.json({
      batch: b, ...classState(b), openedByHand: b.opened_until > Date.now(), zoom: await zoom.check(b.join_url),
      students: await db.all(`SELECT u.id, u.name, u.phone, d.name AS device,
          (SELECT MAX(j.created_at) FROM class_joins j WHERE j.user_id = u.id AND j.batch_id = ? AND j.allowed = 1) AS last_join,
          (SELECT COUNT(*) FROM class_joins j WHERE j.user_id = u.id AND j.batch_id = ? AND j.allowed = 0) AS blocked
        FROM users u LEFT JOIN student_devices d ON d.user_id = u.id
        WHERE u.id IN (SELECT o.user_id FROM orders o WHERE o.batch_id = ? AND o.status = 'approved') ORDER BY u.name, u.id`, [b.id, b.id, b.id]),
      // Students of the course who can be moved into this batch
      others: await db.all(`SELECT o.id AS order_id, u.name, u.phone, x.name AS batch FROM orders o JOIN users u ON u.id = o.user_id LEFT JOIN batches x ON x.id = o.batch_id
        WHERE o.course_id = ? AND o.batch_id <> ? AND o.status = 'approved' ORDER BY u.name, o.id`, [b.course_id, b.id]),
    });
  });
  admin.post('/batches/:id/open', async (req, res) => {
    const b = await findBatch(req);
    await attendance.open(b, !!req.body.open);
    res.json({ ok: true });
  });
  admin.get('/batches/:id/attendance', async (req, res) => {
    const b = await findBatch(req);
    await attendance.update();
    res.json({ name: b.name, schedule: b.schedule, classes: await attendance.register(b.id) });
  });
  admin.put('/classes/:id', async (req, res) => {
    if (!await attendance.cancel(Number(req.params.id) || 0, !!req.body.cancelled)) fail(404, 'Class not found.');
    res.json({ ok: true });
  });
  admin.put('/classes/:id/students/:user', async (req, res) => {
    if (!MARKS.includes(req.body.status)) fail(400, 'Choose present, late or absent.');
    if (!await attendance.mark(Number(req.params.id) || 0, Number(req.params.user) || 0, req.body.status)) fail(404, 'This student is not on the list of that class.');
    res.json({ ok: true });
  });
  admin.post('/batches/:id/zoom', async (req, res) => {
    const b = await findBatch(req);
    if (!zoom.connected || !meetingId(b.join_url)) fail(400, 'Add the Zoom keys and a Zoom meeting link first.');
    const problem = await zoom.prepare(b.join_url).catch((e) => e.message);
    if (problem) fail(502, problem);
    res.json({ ok: true });
  });
  // Only students: the admin's own account cannot be locked or changed from here.
  const findStudent = async (req) => await db.get("SELECT id, locked FROM users WHERE id = ? AND role = 'student'", [Number(req.params.id) || 0]) || fail(404, 'Student not found.');
  // What the student sees on their dashboard. Only for reading: the admin is never logged in as the student.
  admin.get('/students/:id/dashboard', async (req, res) => {
    const { id, locked } = await findStudent(req);
    const user = await db.get('SELECT * FROM users WHERE id = ?', [id]);
    res.json({ user: publicUser(user), locked: !!locked, orders: await ordersOf({ user, cookies: {} }), attendance: await attendance.of(id), scores: await scores.of(id) });
  });
  admin.put('/students/:id/lock', async (req, res) => {
    const { id, locked } = await findStudent(req);
    const lock = req.body.locked ? 1 : 0;
    if (lock !== locked) {
      await db.run('UPDATE users SET locked = ? WHERE id = ?', [lock, id]);
      await activity.byAdmin(id, lock ? 'lock' : 'unlock');
      if (lock) zoom.tidy(id).catch((e) => console.error('Zoom:', e.message));
    }
    res.json({ ok: true });
  });
  admin.put('/students/:id/password', async (req, res) => {
    const { id } = await findStudent(req);
    await db.run('UPDATE users SET password_hash = ?, password_changed_at = ? WHERE id = ?', [await bcrypt.hash(newPassword(req.body), 10), Math.floor(Date.now() / 1000), id]);
    await activity.byAdmin(id, 'password');
    res.json({ ok: true });
  });
  admin.delete('/students/:id/device', async (req, res) => { await devices.reset(Number(req.params.id) || 0); res.json({ ok: true }); });

  admin.get('/content', async (req, res) => res.json(await exportContent(db)));
  admin.post('/content', async (req, res) => res.json(await importContent(db, { file: req.body.file, apply: req.body.apply === true, hideOthers: req.body.hideOthers === true })));

  for (const [table, fields] of Object.entries(EDITABLE)) {
    const cols = fields.map(([c]) => c);
    // The class times in words are always written from the days and the time, so they cannot disagree.
    const describe = async (id, values) => {
      if (table !== 'batches') return;
      const b = Object.fromEntries(cols.map((c, i) => [c, values[i]]));
      await db.run('UPDATE batches SET schedule = ? WHERE id = ?', [scheduleText(b), id]);
    };
    const save = async (sql, params) => {
      try {
        return await db.run(sql, params);
      } catch (e) {
        if (isDuplicate(e)) fail(409, 'Another item already uses this slug. Please change it.');
        if (isInUse(e)) fail(400, 'That course does not exist.');
        throw e;
      }
    };
    admin.get(`/${table}`, async (req, res) => {
      const course = Number(req.query.course_id) || 0;
      if (table === 'lessons' || table === 'topics') res.json(await db.all(`SELECT * FROM ${table} WHERE course_id = ? ORDER BY position, id`, [course]));
      else if (table === 'batches') res.json(await db.all(`SELECT * FROM batches ${course ? 'WHERE course_id = ?' : ''} ORDER BY starts_on DESC, id DESC`, course ? [course] : []));
      else res.json(await db.all(`SELECT * FROM ${table} ORDER BY id DESC`));
    });
    admin.post(`/${table}`, async (req, res) => {
      const values = readRow(table, req.body);
      if (table === 'batches') await checkLink(0, values[cols.indexOf('join_url')]);
      const r = await save(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, values);
      await describe(r.id, values);
      if (table === 'batches') await attendance.update();
      res.status(201).json({ id: r.id });
    });
    admin.put(`/${table}/:id`, async (req, res) => {
      const values = readRow(table, req.body);
      const id = Number(req.params.id) || 0;
      if (table === 'batches') {
        await checkLink(id, values[cols.indexOf('join_url')]);
        await attendance.update(); // classes that are over keep the old times
      }
      const before = table === 'batches' && await db.get('SELECT * FROM batches WHERE id = ?', [id]);
      await save(`UPDATE ${table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...values, id]);
      await describe(id, values);
      if (table === 'batches') {
        // The coming classes on the list follow the new days and time.
        const moved = ['starts_on', 'class_days', 'class_time', 'class_minutes'].some((c) => before && before[c] !== values[cols.indexOf(c)]);
        if (moved && await db.get('SELECT id FROM planned_classes WHERE batch_id = ? AND topic_id > 0', [id])) await plan.build(id);
        linkChanged(id).catch((e) => console.error('Zoom:', e.message));
      }
      res.json({ ok: true });
    });
    admin.delete(`/${table}/:id`, async (req, res) => {
      if (table === 'batches' && await db.get('SELECT id FROM orders WHERE batch_id = ?', [Number(req.params.id) || 0])) {
        fail(409, 'Students are in this batch. Close it for joining instead of deleting it.');
      }
      if (table === 'topics') await plan.dropTopic(Number(req.params.id) || 0);
      try {
        await db.run(`DELETE FROM ${table} WHERE id = ?`, [Number(req.params.id) || 0]);
      } catch (e) {
        if (isInUse(e)) fail(409, 'This course has orders or offers. Hide it instead of deleting it.');
        throw e;
      }
      res.json({ ok: true });
    });
  }

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // ---- Built website (production) ----
  const seo = createSeo(db, env);
  app.use((req, res, next) => {
    const main = ['GET', 'HEAD'].includes(req.method) && seo.mainAddress(req.hostname, req.originalUrl);
    return main ? res.redirect(301, main) : next();
  });
  app.get('/robots.txt', (req, res) => res.type('text').send(seo.robots()));
  app.get('/sitemap.xml', async (req, res) => res.type('xml').send(await seo.sitemap()));
  const dist = path.join(import.meta.dirname, '..', 'dist');
  if (fs.existsSync(dist)) {
    // The names of these files change with their content, so browsers and Cloudflare may keep them.
    app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y' }), (req, res) => {
      res.status(404).set('Cache-Control', 'no-store').end();
    });
    app.use(express.static(dist, { index: false }));
    app.use(async (req, res, next) => {
      if (!['GET', 'HEAD'].includes(req.method)) return next();
      const page = await seo.info(req.path);
      const html = await fs.promises.readFile(path.join(dist, 'index.html'), 'utf8');
      return res.status(page.status).set('Cache-Control', 'no-cache').type('html').send(seo.fill(html, page));
    });
  }

  app.use((err, req, res, next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    let message = 'Invalid request.';
    if (err instanceof HttpError) message = err.message; // written for the visitor
    else if (status >= 500) message = 'Something went wrong. Please try again.';
    res.status(status).json({ error: message });
  });
  return app;
}
