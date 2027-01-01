import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { seed } from '../seed.js';
import { createSeo } from '../seo.js';
import { fixSamples } from '../fixSamples.js';
import { setRegularPrices, useOwnPictures } from '../ourCourses.js';
import { STUDENTS, addTestStudents, freshBackup, look, makeClassLists, removeStudents } from '../testData.js';
import { classState, scheduleText } from '../classTime.js';
import { createReminders } from '../reminders.js';
import { createReports } from '../report.js';
import { bandOf } from '../../client/src/bands.js';

const env = {
  NODE_ENV: 'test', JWT_SECRET: 'x'.repeat(40), ADMIN_EMAIL: 'boss@example.com',
  ADMIN_PASSWORD: 'test-admin-pass', BKASH_NUMBER: '01700000000',
};
const db = await openDb(env, ':memory:');
await seed(db, env);
const server = createApp(db, env).listen(0);
await new Promise((r) => server.once('listening', r));
test.after(() => server.close());

function client() {
  let cookie = '';
  return async (method, url, body) => {
    const res = await fetch(`http://localhost:${server.address().port}/api${url}`, {
      method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, data: await res.json() };
  };
}
const student = async (mail) => {
  const c = client();
  const r = await c('POST', '/register', { name: 'Test', email: mail, phone: '01711111111', password: 'password123' });
  assert.equal(r.status, 201);
  return c;
};
const pay = (course_id, trx_id, extra) => ({ course_id, method: 'bkash', sender_number: '01711111111', trx_id, ...extra });

test('student buys a course and it unlocks only after approval', async () => {
  const s = await student('a@example.com');
  const admin = client();
  assert.equal((await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' })).data.user.role, 'admin');
  const course = (await s('GET', '/courses')).data[0];
  const page = `/courses/${course.slug}`;

  let lessons = (await s('GET', page)).data.lessons;
  assert.equal(lessons[0].locked, false);
  assert.equal(lessons[1].locked, true);
  assert.equal('content' in lessons[1], false);
  assert.equal((await s('PUT', `/lessons/${lessons[1].id}/done`, { done: true })).status, 403);

  const order = await s('POST', '/orders', pay(course.id, 'abc12345', { amount: 1 }));
  assert.equal(order.status, 201);
  assert.equal((await s('GET', page)).data.owned, false);
  assert.equal((await s('POST', '/orders', pay(course.id, 'OTHER999'))).status, 409);

  assert.equal((await admin('GET', '/admin/orders')).data[0].amount, 14999);
  assert.equal((await admin('PUT', `/admin/orders/${order.data.id}`, { status: 'approved' })).status, 200);

  lessons = (await s('GET', page)).data.lessons;
  assert.ok(lessons[1].content);
  assert.equal((await s('PUT', `/lessons/${lessons[1].id}/done`, { done: true })).status, 200);
  assert.equal((await s('GET', '/my/orders')).data[0].done, 1);
  assert.equal((await admin('DELETE', `/admin/courses/${course.id}`)).status, 409);
});

test('a batch shows its seats, keeps its class links private and follows the order', async () => {
  const admin = client();
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Live Course', price: 900, published: true, outcomes: 'One\nTwo' });
  const batch = { course_id: course.id, name: 'Batch 1', starts_on: '2099-01-05', class_days: '1,6', class_time: '21:00', class_minutes: 90, seats: 1, published: true,
    join_url: 'https://zoom.example.com/secret', lms_url: 'https://learn.example.com/secret' };
  const { data: b } = await admin('POST', '/admin/batches', batch);
  await admin('POST', '/admin/batches', { ...batch, name: 'Old', starts_on: '2020-01-05', join_url: 'https://zoom.example.com/secret-old' });
  await admin('POST', '/admin/batches', { ...batch, name: 'Closed', published: false, join_url: 'https://zoom.example.com/secret-closed' });
  assert.equal((await admin('POST', '/admin/batches', { ...batch, starts_on: '2099-02-31' })).status, 400);
  assert.equal((await admin('POST', '/admin/batches', { ...batch, ends_on: '2099-01-04' })).status, 400);
  assert.equal((await admin('POST', '/admin/batches', { ...batch, join_url: 'javascript:alert(1)' })).status, 400);

  const s = await student('batch@example.com');
  let page = (await s('GET', '/courses/live-course')).data;
  assert.equal(page.outcomes, 'One\nTwo');
  assert.deepEqual(page.batches, [{ id: b.id, name: 'Batch 1', starts_on: '2099-01-05', schedule: 'Sat, Mon, 9:00 PM to 10:30 PM', seats_left: 1 }]);

  const order = await s('POST', '/orders', pay(course.id, 'BATCH12345', { batch_id: b.id }));
  assert.equal(order.status, 201);
  page = (await s('GET', '/courses/live-course')).data;
  assert.equal(page.batches[0].seats_left, 0);
  assert.equal(JSON.stringify(page).includes('secret'), false); // not before the payment is approved

  await admin('PUT', `/admin/orders/${order.data.id}`, { status: 'approved' });
  const mine = (await s('GET', '/courses/live-course')).data.myBatch;
  assert.deepEqual([mine.lms_url, mine.hasLink, mine.open, mine.device, 'join_url' in mine], [batch.lms_url, true, false, 'none', false]);
  assert.equal((await s('GET', '/my/orders')).data[0].schedule, 'Sat, Mon, 9:00 PM to 10:30 PM');
  assert.equal(JSON.stringify((await client()('GET', '/courses/live-course')).data).includes('secret'), false);
  assert.equal((await admin('DELETE', `/admin/batches/${b.id}`)).status, 409);

  // The admin can move a student, but not into another course's batch
  const { data: other } = await admin('POST', '/admin/batches', { ...batch, course_id: 2, join_url: 'https://zoom.example.com/secret-other' });
  assert.equal((await admin('PUT', `/admin/orders/${order.data.id}/batch`, { batch_id: other.id })).status, 400);
  assert.equal((await admin('PUT', `/admin/orders/${order.data.id}/batch`, { batch_id: 0 })).status, 200);
  assert.equal((await s('GET', '/courses/live-course')).data.myBatch, null);
  assert.equal((await s('PUT', `/admin/orders/${order.data.id}/batch`, { batch_id: b.id })).status, 403);

  // Someone who paid while the last seat went is not turned away
  const late = await student('late@example.com');
  assert.equal((await late('POST', '/orders', pay(course.id, 'BATCH99999', { batch_id: b.id }))).status, 201);
});

test('a transaction ID cannot be used twice, and unset methods are refused', async () => {
  const s = await student('b@example.com');
  assert.equal((await s('POST', '/orders', pay(2, 'ABC12345'))).status, 409);
  assert.equal((await s('POST', '/orders', pay(2, 'NEW12345', { method: 'nagad' }))).status, 400);
  assert.equal((await s('POST', '/orders', pay(2, 'NEW12345', { method: 'constructor' }))).status, 400);
  assert.equal((await s('POST', '/orders', pay(99, 'ZZZ12345'))).status, 404);
  assert.equal((await client()('POST', '/orders', pay(2, 'ZZZ12345'))).status, 401);
});

test('admin area is closed to everyone else', async () => {
  const s = await student('c@example.com');
  for (const p of ['orders', 'students', 'messages', 'courses', 'lessons', 'subscribers']) {
    assert.equal((await s('GET', `/admin/${p}`)).status, 403);
    assert.equal((await client()('GET', `/admin/${p}`)).status, 401);
  }
});

test('admin can add, edit and remove a course', async () => {
  const admin = client();
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data } = await admin('POST', '/admin/courses', { title: 'New One', price: 500, published: true });
  assert.equal((await admin('PUT', `/admin/courses/${data.id}`, { title: 'New One', price: 700, published: false })).status, 200);
  assert.equal((await client()('GET', '/courses/new-one')).status, 404);
  assert.equal((await admin('POST', '/admin/courses', { title: 'New One', price: 1 })).status, 409);
  assert.equal((await admin('POST', '/admin/courses', { title: 'Bad', price: 1, image: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin('DELETE', `/admin/courses/${data.id}`)).status, 200);
});

test('bad logins and bad forms are rejected', async () => {
  const c = client();
  assert.equal((await c('POST', '/login', { email: 'boss@example.com', password: 'nope' })).status, 401);
  assert.equal((await c('POST', '/register', { name: 'X', email: 'bad', phone: '01711111111', password: 'password123' })).status, 400);
  assert.equal((await c('POST', '/contact', { name: 'X', email: 'x@example.com' })).status, 400);
  assert.equal((await c('POST', '/contact')).status, 400);
});

test('accounts and payments reach the CRM, even if it was down', async (t) => {
  const got = [];
  let up = false;
  const crm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (up && req.url === '/api/website/sync') got.push({ url: req.url, key: req.headers['x-website-key'], ...JSON.parse(body) });
      res.writeHead(up ? 200 : 502).end('{}');
    });
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const site = createApp(db, { ...env, CRM_SYNC_KEY: 'k'.repeat(40), CRM_SYNC_URL: `http://localhost:${crm.address().port}` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  t.after(() => { site.close(); crm.close(); });
  const as = () => {
    let cookie = '';
    return async (method, url, body) => {
      const r = await fetch(`http://localhost:${site.address().port}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
      cookie = r.headers.get('set-cookie')?.split(';')[0] || cookie;
      return { status: r.status, data: await r.json() };
    };
  };
  const until = async (ok) => { for (let i = 0; i < 100; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('waited too long'); };

  const student = as();
  const boss = as();
  assert.equal((await student('POST', '/register', { name: 'Sync', email: 'sync@example.com', phone: '01733000001', password: 'password123', ad: 'utm_source=facebook', course_id: 2 })).status, 201);
  await boss('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  assert.equal((await student('GET', '/admin/crm')).status, 403);
  await until(async () => (await boss('GET', '/admin/crm')).data.problem);
  assert.equal((await boss('GET', '/admin/crm')).data.waiting, 1, 'kept while the CRM is down');

  up = true;
  const course = (await student('GET', '/courses')).data[0];
  const order = await student('POST', '/orders', { course_id: course.id, method: 'bkash', sender_number: '01733000001', trx_id: 'SYNC12345' });
  assert.equal(order.status, 201);
  await until(() => got.some((m) => m.orders[0]?.status === 'pending'));
  assert.deepEqual([got[0].url, got[0].key, got[0].ad, got[0].student.phone], ['/api/website/sync', 'k'.repeat(40), 'utm_source=facebook', '01733000001']);
  assert.equal((await boss('PUT', `/admin/orders/${order.data.id}`, { status: 'approved' })).status, 200);
  await until(() => got.some((m) => m.orders[0]?.status === 'approved'));
  assert.equal(got.at(-1).orders[0].amount, course.price);
  assert.ok(Math.abs(got.at(-1).orders[0].createdAt - Date.now()) < 60_000, 'times are UTC');
  await until(async () => (await boss('GET', '/admin/crm')).data.waiting === 0);

  // The CRM knows what someone wants before they pay, and which batch they are in
  assert.deepEqual(got[0].interests[0], { course: (await student('GET', '/courses')).data[1].title, batch: '' });
  const batch = async (course_id, name) => (await boss('POST', '/admin/batches', { course_id, name, starts_on: '2099-03-01', class_days: '1', class_time: '20:00', class_minutes: 60, published: true })).data.id;
  const first = await batch(2, 'Evening');
  assert.equal((await as()('POST', '/interest', { course_id: 2 })).status, 401);
  await student('POST', '/interest', { course_id: 2, batch_id: first });
  await until(() => got.at(-1).interests[0].batch === 'Evening (2099-03-01)');
  const sent = got.length;
  await student('POST', '/interest', { course_id: 2, batch_id: first });
  await student('POST', '/interest', { course_id: 9999 });
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(got.length, sent, 'the same news is not sent twice');
  await boss('PUT', `/admin/orders/${order.data.id}/batch`, { batch_id: await batch(course.id, 'Morning') });
  await until(() => got.at(-1).interests[1].batch === 'Morning (2099-03-01)');
  for (const id of [1, 2]) for (const b of (await boss('GET', `/admin/batches?course_id=${id}`)).data) await boss('DELETE', `/admin/batches/${b.id}`);
});

test('a webinar offer gives its price until it ends, and only for its course', async (t) => {
  const admin = client();
  await admin('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  const [course, other] = (await admin('GET', '/courses')).data;
  const bd = (ms) => new Date(ms + 6 * 3600_000).toISOString().slice(0, 16);
  const HOUR = 3600_000;
  const body = { title: 'Webinar price', course_id: course.id, price: 5000, ends_at: bd(Date.now() + 2 * HOUR), published: true };
  assert.equal((await admin('POST', '/admin/offers', { ...body, price: 0 })).status, 400);
  assert.equal((await admin('POST', '/admin/offers', { ...body, ends_at: '' })).status, 400);
  assert.equal((await admin('POST', '/admin/offers', { ...body, course_id: 9999 })).status, 400);
  assert.equal((await client()('POST', '/admin/offers', body)).status, 401);
  assert.equal((await admin('POST', '/admin/offers', body)).status, 201);
  const [offer] = (await client()('GET', '/offers')).data;
  assert.deepEqual([offer.slug, offer.price, offer.course.price], ['webinar-price', 5000, course.price]);
  assert.ok(Math.abs(offer.ends_at - Date.now() - 2 * HOUR) < 61_000, 'the time is Bangladesh time');

  let n = 0;
  const buy = async (course_id, slug) => {
    const c = client();
    n += 1;
    await c('POST', '/register', { name: 'Offer', email: `offer${n}@example.com`, phone: '01755000001', password: 'password123' });
    const r = await c('POST', '/orders', { course_id, method: 'bkash', sender_number: '01755000001', trx_id: `OFFER000${n}`, offer: slug, amount: 1, price: 1 });
    return r.status === 201 ? (await admin('GET', '/admin/orders')).data.find((o) => o.id === r.data.id) : r;
  };
  const sold = await buy(course.id, 'webinar-price');
  assert.deepEqual([sold.amount, sold.offer], [5000, 'webinar-price']);
  assert.equal((await buy(course.id)).amount, course.price);
  if (other) assert.equal((await buy(other.id, 'webinar-price')).status, 409);
  assert.equal((await buy(course.id, 'made-up')).status, 409);

  const real = Date.now;
  t.after(() => { Date.now = real; });
  Date.now = () => real() + 2 * HOUR + 10 * 60_000;
  assert.equal((await client()('GET', '/offers')).data.length, 0);
  assert.equal((await buy(course.id, 'webinar-price')).amount, 5000, 'they were already paying when it ended');
  Date.now = () => real() + 3 * HOUR;
  assert.equal((await buy(course.id, 'webinar-price')).status, 409);
});

test('a forgotten password is changed with an SMS code', async (t) => {
  const sent = [];
  const crm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => { if (req.url === '/api/website/reset-sms') sent.push(JSON.parse(body)); res.end('{}'); });
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const site = createApp(db, { ...env, CRM_SYNC_KEY: 'k'.repeat(40), CRM_SYNC_URL: `http://localhost:${crm.address().port}` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  const real = Date.now;
  t.after(() => { Date.now = real; site.close(); crm.close(); });
  const call = async (method, url, body, cookie = '') => {
    const r = await fetch(`http://localhost:${site.address().port}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    return { status: r.status, data: await r.json(), cookie: r.headers.get('set-cookie')?.split(';')[0] };
  };
  const pause = () => new Promise((r) => setTimeout(r, 150));
  const mail = 'forgot@example.com';
  const old = (await call('POST', '/register', { name: 'Forgot', email: mail, phone: '01766000001', password: 'password123' })).cookie;

  const unknown = await call('POST', '/forgot', { email: 'nobody@example.com' });
  const known = await call('POST', '/forgot', { email: mail });
  assert.deepEqual([known.status, known.data], [unknown.status, unknown.data], 'the answer does not show who has an account');
  await call('POST', '/forgot', { email: env.ADMIN_EMAIL });
  await call('POST', '/forgot', { email: mail });
  await pause();
  assert.equal(sent.length, 1, 'one SMS a minute, and none for the admin');
  assert.equal(sent[0].phone, '01766000001');

  const reset = (code, password = 'new-password') => call('POST', '/reset', { email: mail, code, password });
  const bad = sent[0].code === '000000' ? '000001' : '000000';
  assert.equal((await reset(sent[0].code, 'short')).status, 400);
  for (let i = 0; i < 5; i++) assert.equal((await reset(bad)).status, 400);
  assert.equal((await reset(sent[0].code)).status, 400, 'too many guesses');

  Date.now = () => real() + 2 * 60_000;
  await call('POST', '/forgot', { email: mail });
  await pause();
  assert.equal(sent.length, 2);
  Date.now = () => real() + 13 * 60_000;
  assert.equal((await reset(sent[1].code)).status, 400, 'too old');
  await call('POST', '/forgot', { email: mail });
  await pause();
  const done = await reset(sent[2].code);
  assert.equal(done.status, 200);
  assert.equal((await reset(sent[2].code)).status, 400, 'a code works once');
  assert.equal((await call('GET', '/me', undefined, old)).data.user, null, 'older logins end');
  assert.equal((await call('GET', '/me', undefined, done.cookie)).data.user.email, mail);
  assert.equal((await call('POST', '/login', { email: mail, password: 'password123' })).status, 401);
  assert.equal((await call('POST', '/login', { email: mail, password: 'new-password' })).status, 200);
});

test('payment SMS go to the owner and the student, once, even if the CRM was down', async (t) => {
  const sent = [];
  let up = true;
  const crm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (req.url === '/api/website/payment-sms') { if (!up) return res.writeHead(502).end('{}'); sent.push(JSON.parse(body)); }
      return res.end('{}');
    });
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const site = createApp(db, { ...env, CRM_SYNC_KEY: 'k'.repeat(40), CRM_SYNC_URL: `http://localhost:${crm.address().port}` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  t.after(() => { site.close(); crm.close(); });
  const call = (cookie) => async (method, url, body) => {
    const r = await fetch(`http://localhost:${site.address().port}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie: cookie.v || '' }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie.v = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, data: await r.json() };
  };
  const pause = () => new Promise((r) => setTimeout(r, 200));
  const admin = call({}), s = call({});
  await admin('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  await s('POST', '/register', { name: 'Payer', email: 'payer@example.com', phone: '01777000001', password: 'password123' });
  assert.equal((await s('PUT', '/admin/alerts', { phone: '01777000001' })).status, 403);
  const [a, b] = (await s('GET', '/courses')).data;
  const buy = (c, trx) => s('POST', '/orders', { course_id: c.id, method: 'bkash', sender_number: '01777000001', trx_id: trx });

  const first = (await buy(a, 'SMSTEST01')).data.id;
  await pause();
  assert.equal(sent.length, 0, 'no number yet, no alert');
  assert.equal((await admin('PUT', '/admin/alerts', { phone: 'abc' })).status, 400);
  assert.equal((await admin('PUT', '/admin/alerts', { phone: '01888000001' })).status, 200);

  up = false;
  await Promise.all([1, 2].map(() => admin('PUT', `/admin/orders/${first}`, { status: 'approved' })));
  await pause();
  assert.equal(sent.length, 0);
  up = true;
  const second = (await buy(b, 'SMSTEST02')).data.id;
  await pause();
  assert.deepEqual(sent.map((m) => [m.kind, m.phone, m.trxId]), [['approved', '01777000001', 'SMSTEST01'], ['new', '01888000001', 'SMSTEST02']]);
  await admin('PUT', `/admin/orders/${first}`, { status: 'rejected' });
  await admin('PUT', `/admin/orders/${second}`, { status: 'rejected' });
  await pause();
  assert.deepEqual(sent.slice(2).map((m) => [m.kind, m.trxId]), [['rejected', 'SMSTEST02']], 'taking a course away sends nothing');
  assert.equal((await admin('GET', '/admin/alerts')).data.failed, 0);

  // Added by hand
  const add = (more) => admin('POST', '/admin/enrol', { name: 'Cash', email: 'cash@example.com', phone: '01777000002', course_id: a.id, amount: '12000', method: 'cash', sms: 'on', ...more });
  const made = await add();
  assert.deepEqual([made.status, made.data.isNew], [201, true]);
  await pause();
  assert.deepEqual([sent.at(-1).kind, sent.at(-1).phone, sent.at(-1).email], ['added', '01777000002', 'cash@example.com']);
  await admin('PUT', '/admin/alerts', { phone: '' });
});

test('the admin can give a course by hand and see how a student is doing', async () => {
  const admin = client();
  await admin('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  const [a, b] = (await admin('GET', '/courses')).data;
  const form = { name: 'Hand', email: 'hand@example.com', phone: '01777000003', course_id: a.id, amount: '0', method: 'cash' };
  const add = (more, by = admin) => by('POST', '/admin/enrol', { ...form, ...more });
  assert.equal((await add({}, client())).status, 401);
  assert.equal((await add({}, await student('nosy@example.com'))).status, 403);
  for (const bad of [{ amount: '' }, { amount: '-5' }, { amount: '1.5' }, { course_id: 9999 }, { method: 'gold' }, { trx_id: 'a-b' }, { email: 'x' }, { email: env.ADMIN_EMAIL }]) {
    assert.equal((await add(bad)).status, 400, JSON.stringify(bad));
  }
  assert.ok(!(await admin('GET', '/admin/students')).data.some((x) => x.email === form.email), 'a refused form makes no account');

  // An account that exists gets the course and keeps its password.
  const s = client();
  await s('POST', '/register', { ...form, password: 'password123' });
  const r = await add({ email: 'HAND@example.com' });
  assert.deepEqual([r.status, r.data.isNew], [201, false]);
  assert.equal((await add({})).status, 409, 'already has it');
  assert.equal((await add({ user_id: r.data.user_id, course_id: b.id, amount: '900', trx_id: 'handtrx1' })).status, 201);
  assert.equal((await add({ email: 'other@example.com', trx_id: 'HANDTRX1' })).status, 409, 'a used transaction ID');
  assert.equal((await client()('POST', '/login', { email: form.email, password: 'password123' })).status, 200);

  const { lessons } = (await s('GET', `/courses/${a.slug}`)).data;
  assert.equal((await s('PUT', `/lessons/${lessons[0].id}/done`, { done: true })).status, 200);
  const seen = (await admin('GET', `/admin/students/${r.data.user_id}`)).data;
  assert.equal(seen.student.password_hash, undefined);
  assert.equal(seen.orders.length, 2);
  const mine = seen.courses.find((c) => c.id === a.id);
  assert.equal(mine.lessons.filter((l) => l.done).length, 1);
  assert.ok(Date.now() - mine.lessons.find((l) => l.done).done_at < 5000);
  const row = (await admin('GET', '/admin/students')).data.find((x) => x.id === r.data.user_id);
  assert.deepEqual([Number(row.courses), Number(row.done), Number(row.lessons)], [2, 1, seen.courses.flatMap((c) => c.lessons).length]);
  assert.equal((await s('GET', `/admin/students/${r.data.user_id}`)).status, 403);
  assert.equal((await admin('GET', '/admin/students/99999')).status, 404);
});

test('webinars come from the CRM, and the last list is kept when it is down', async (t) => {
  const HOUR = 3600_000;
  let asked = 0;
  let up = true;
  const crm = http.createServer((req, res) => {
    asked++;
    res.writeHead(up && req.method === 'POST' && req.url === '/api/webinar/list' ? 200 : 500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ webinars: [
      { id: 'over', title: 'Over', module: 'Writing', startsAt: Date.now() - 3 * HOUR, durationMin: 60 },
      { id: 'next', title: 'Next', module: 'Reading', startsAt: Date.now() + HOUR, durationMin: 60 },
    ] }));
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const CRM_URL = `http://localhost:${crm.address().port}`;
  const site = createApp(db, { ...env, CRM_URL: `${CRM_URL}/` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  t.after(() => { site.close(); crm.close(); });
  const get = () => fetch(`http://localhost:${site.address().port}/api/webinars`);

  up = false;
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  assert.equal((await get()).status, 503);
  up = true;
  t.mock.timers.tick(11_000);
  const both = await Promise.all([get(), get()]);
  for (const r of both) assert.deepEqual((await r.json()).webinars.map((w) => w.id), ['next']);
  assert.equal(asked, 2, 'visitors share one request');
  assert.ok(both[0].headers.get('content-security-policy').includes(CRM_URL), 'its form may be shown');
  up = false;
  t.mock.timers.tick(61_000);
  assert.equal((await (await get()).json()).webinars.length, 1);
});

// ---- Live classes ----
/** A browser that keeps every cookie. */
function browser(at, agent = 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0 Mobile Safari/537.36') {
  const jar = {};
  return async (method, url, body) => {
    const res = await fetch(`${at}/api${url}`, {
      method, headers: { 'Content-Type': 'application/json', 'User-Agent': agent, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body && JSON.stringify(body),
    });
    for (const line of res.headers.getSetCookie()) { const [k, ...v] = line.split(';')[0].split('='); jar[k] = v.join('='); }
    return { status: res.status, data: await res.json() };
  };
}
const listen = async (handler) => {
  const s = http.createServer(handler).listen(0);
  await new Promise((r) => s.once('listening', r));
  test.after(() => { s.closeAllConnections(); s.close(); });
  return `http://localhost:${s.address().port}`;
};

test('class times open and close the Join button in Bangladesh time', () => {
  const b = { starts_on: '2027-01-09', class_days: '6,1,3', class_time: '21:00', class_minutes: 90, opened_until: 0 };
  const at = (t) => classState(b, Date.parse(`${t}+06:00`));
  assert.equal(scheduleText(b), 'Sat, Mon, Wed, 9:00 PM to 10:30 PM');
  assert.deepEqual(at('2027-01-09T20:44:00'), { open: false, nextAt: Date.parse('2027-01-09T21:00:00+06:00') });
  assert.equal(at('2027-01-09T22:31:00').nextAt, Date.parse('2027-01-11T21:00:00+06:00')); // Monday
  const ended = { ...b, ends_on: '2027-01-11' };
  assert.equal(classState(ended, Date.parse('2027-01-11T21:30:00+06:00')).open, true);
  assert.deepEqual(classState(ended, Date.parse('2027-01-11T22:31:00+06:00')), { open: false, nextAt: null });
  assert.equal(at('2027-01-09T20:45:00').open, true);
  assert.equal(at('2027-01-09T22:29:00').open, true);
  assert.equal(at('2027-01-09T22:30:00').open, false);
  assert.equal(at('2027-01-10T21:00:00').open, false); // Sunday
  assert.equal(at('2027-01-06T21:00:00').open, false); // before the batch starts
  const late = { ...b, class_time: '23:30' };
  assert.equal(classState(late, Date.parse('2027-01-10T00:30:00+06:00')).open, true); // after midnight
  assert.equal(classState({ ...b, opened_until: 2 }, 1).open, true);
});

test('only a student of the batch joins, on one device, with a personal Zoom link', async () => {
  const sms = [];
  const crmAt = await listen(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    if (req.url.endsWith('/reset-sms')) sms.push(JSON.parse(raw));
    res.setHeader('Content-Type', 'application/json'); res.end('{"ok":true}');
  });
  const zoomCalls = [];
  const settings = { approval_type: 2 };
  let zoomDown = false;
  const zoomAt = await listen(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    const body = raw && req.url.startsWith('/v2') ? JSON.parse(raw) : null;
    zoomCalls.push([req.method, req.url.split('?')[0], body]);
    const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(data && JSON.stringify(data)); };
    if (zoomDown) return send(500, { message: 'down' });
    if (req.url.startsWith('/oauth')) return send(200, { access_token: 't', expires_in: 3600 });
    if (req.method === 'PATCH') { Object.assign(settings, body.settings); return send(204); }
    if (req.method === 'PUT') return send(204);
    if (req.url.endsWith('/registrants')) return send(201, { registrant_id: `r-${body.email}`, join_url: `https://zoom.us/w/99988877766?tk=${body.email}` });
    return send(200, { type: 8, settings });
  });
  const live = createApp(db, { ...env, CRM_URL: crmAt, CRM_SYNC_KEY: 'k'.repeat(40), ZOOM_ACCOUNT_ID: 'a', ZOOM_CLIENT_ID: 'b', ZOOM_CLIENT_SECRET: 'c', ZOOM_TEST_URL: zoomAt });
  const at = await listen(live);

  const admin = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Zoom Course', price: 900, published: true });
  const { data: b } = await admin('POST', '/admin/batches', { course_id: course.id, name: 'Batch Z', starts_on: '2099-01-05', class_days: '1', class_time: '21:00', class_minutes: 90, seats: 30,
    join_url: 'https://us05web.zoom.us/j/99988877766?pwd=shared', published: true });
  const joinSome = async (mail, trx) => {
    const phone = browser(at);
    assert.equal((await phone('POST', '/register', { name: 'Rahim Uddin', email: mail, phone: '01711111111', password: 'password123' })).status, 201);
    const order = await phone('POST', '/orders', pay(course.id, trx, { batch_id: b.id }));
    return { phone, order: order.data.id };
  };
  const join = (who) => who('POST', '/class/join', { course_id: course.id });
  const { phone, order } = await joinSome('zoom1@example.com', 'ZOOM000001');

  assert.equal((await join(browser(at))).status, 401);
  assert.equal((await join(phone)).status, 403); // not approved yet
  await admin('PUT', `/admin/orders/${order}`, { status: 'approved' });
  assert.equal((await join(phone)).status, 409); // no class now
  assert.equal((await phone('POST', `/admin/batches/${b.id}/open`, { open: true })).status, 403);
  await admin('POST', `/admin/batches/${b.id}/open`, { open: true });

  // Without registration in Zoom nobody gets the shared link instead
  assert.equal((await join(phone)).status, 502);
  assert.match((await admin('GET', `/admin/batches/${b.id}/class`)).data.zoom.problem, /not on/);
  assert.equal((await admin('POST', `/admin/batches/${b.id}/zoom`)).status, 200);
  assert.deepEqual([settings.approval_type, settings.allow_multiple_devices, settings.registrants_confirmation_email], [1, false, false]);
  const [first, twice] = await Promise.all([join(phone), join(phone)]);
  assert.equal(first.data.url, 'https://zoom.us/w/99988877766?tk=zoom1@example.com');
  assert.equal(twice.data.url, first.data.url);
  assert.equal(zoomCalls.filter(([m, u]) => m === 'POST' && u.endsWith('/registrants')).length, 1);
  assert.equal(JSON.stringify((await phone('GET', '/courses/zoom-course')).data).includes('zoom.us'), false);
  const [paid] = (await phone('GET', '/my/orders')).data;
  assert.deepEqual([paid.amount, paid.trx_id, paid.batch.name, paid.batch.open, paid.batch.device], [900, 'ZOOM000001', 'Batch Z', true, 'this']);
  assert.equal(JSON.stringify(paid).includes('zoom.us'), false); // the student never sees a link

  // A friend with the password, on another device
  const friend = browser(at, 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0');
  await friend('POST', '/login', { email: 'zoom1@example.com', password: 'password123' });
  assert.equal((await join(friend)).status, 423);
  const seen = (await friend('GET', '/courses/zoom-course')).data.myBatch;
  assert.deepEqual([seen.device, seen.deviceName], ['other', 'Chrome on Android']);
  assert.equal((await friend('POST', '/class/device', { code: '000000' })).status, 400);

  // The SMS code moves the class, and the old device stops
  assert.equal((await friend('POST', '/class/device/code', { course_id: course.id })).status, 200);
  assert.equal((await friend('POST', '/class/device/code', { course_id: course.id })).status, 429);
  assert.equal(sms.at(-1).purpose, 'device');
  assert.equal((await friend('POST', '/class/device', { code: sms.at(-1).code })).status, 200);
  assert.equal((await friend('POST', '/class/device', { code: sms.at(-1).code })).status, 400); // once
  assert.equal((await join(friend)).status, 200);
  assert.equal((await join(phone)).status, 423);
  await db.run('UPDATE student_devices SET moves = 2');
  assert.equal((await phone('POST', '/class/device/code', { course_id: course.id })).status, 403);

  const list = (await admin('GET', `/admin/batches/${b.id}/class`)).data;
  assert.equal(list.zoom.problem, '');
  assert.deepEqual([list.students.length, list.students[0].device, list.students[0].blocked], [1, 'Firefox on Windows', 5]);
  assert.equal((await phone('DELETE', `/admin/students/${list.students[0].id}/device`)).status, 403);
  await admin('DELETE', `/admin/students/${list.students[0].id}/device`);
  assert.equal((await join(phone)).status, 200);

  // Zoom has a problem: a new student does not get the shared link
  const other = await joinSome('zoom2@example.com', 'ZOOM000002');
  await admin('PUT', `/admin/orders/${other.order}`, { status: 'approved' });
  zoomDown = true;
  const failed = await join(other.phone);
  assert.equal(failed.status, 502);
  assert.match(failed.data.error, /^Zoom did not answer/);
  assert.equal(JSON.stringify(failed.data).includes('zoom.us'), false);
  zoomDown = false;

  // Taking the course away also cancels the link in Zoom
  await admin('PUT', `/admin/orders/${order}`, { status: 'rejected' });
  for (let i = 0; i < 40 && !zoomCalls.some(([, , x]) => x?.action === 'cancel'); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(zoomCalls.some(([, , x]) => x?.action === 'cancel' && x.registrants[0].email === 'zoom1@example.com'));
  assert.equal((await join(phone)).status, 403);
});

test('the admin sees logins with address and device, and puts students in batches', async () => {
  const at = await listen(createApp(db, { ...env, TRUST_PROXY: '1' }));
  // Like the Cloudflare Tunnel: the request comes from this computer, the real address is in a header.
  const from = async (ip, agent, method, url, body, cookie = '') => {
    const r = await fetch(`${at}/api${url}`, { method, headers: { 'Content-Type': 'application/json', 'User-Agent': agent, 'CF-Connecting-IP': ip, cookie }, body: JSON.stringify(body) });
    return { status: r.status, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') };
  };
  const phone = 'Mozilla/5.0 (Linux; Android 14) Chrome/140.0', pc = 'Mozilla/5.0 (Windows NT 10.0) Firefox/140.0';
  const who = { email: 'history@example.com', password: 'password123' };
  const made = await from('103.10.20.30', phone, 'POST', '/register', { ...who, name: 'History', phone: '01711111111' });
  assert.equal(made.status, 201);
  assert.equal((await from('45.60.70.80', pc, 'POST', '/login', { ...who, password: 'guess-guess' })).status, 401);
  assert.equal((await from('2404:1c40::5', pc, 'POST', '/login', who)).status, 200);

  const admin = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'History Course', price: 900, published: true });
  const batch = { course_id: course.id, starts_on: '2099-01-05', class_days: '6,1,3', class_time: '21:00', class_minutes: 120, seats: 30, published: true };
  const { data: r15 } = await admin('POST', '/admin/batches', { ...batch, name: 'R15' });
  const { data: r16 } = await admin('POST', '/admin/batches', { ...batch, name: 'R16' });
  const row = async () => (await admin('GET', '/admin/students')).data.find((x) => x.email === who.email);
  const { id } = await row();
  const give = { user_id: id, course_id: course.id, amount: '900', method: 'cash' };
  const { data: elsewhere } = await admin('POST', '/admin/batches', { ...batch, course_id: 1, name: 'X' });
  assert.equal((await admin('POST', '/admin/enrol', { ...give, batch_id: elsewhere.id })).status, 400);
  assert.equal((await admin('POST', '/admin/enrol', { ...give, batch_id: r15.id })).status, 201);
  assert.equal((await row()).batches, 'R15');

  let seen = (await admin('GET', `/admin/students/${id}`)).data;
  assert.deepEqual(seen.history.map((h) => [h.kind, h.ip, h.device, h.status]), [
    ['login', '2404:1c40::5', 'Firefox on Windows', 'none'], ['wrong', '45.60.70.80', 'Firefox on Windows', 'none'], ['register', '103.10.20.30', 'Chrome on Android', 'none']]);
  assert.equal(seen.courses[0].batch_id, r15.id);

  // Moved from the other batch's own list
  const [other] = (await admin('GET', `/admin/batches/${r16.id}/class`)).data.others;
  assert.deepEqual([other.name, other.batch], ['History', 'R15']);
  assert.equal((await admin('PUT', `/admin/orders/${other.order_id}/batch`, { batch_id: r16.id })).status, 200);
  assert.equal((await admin('GET', `/admin/batches/${r16.id}/class`)).data.students.length, 1);
  const s = browser(at, phone);
  await s('POST', '/login', who);
  const mine = (await s('GET', '/my/orders')).data[0].batch;
  assert.deepEqual([mine.name, mine.days, mine.time], ['R16', 'Sat, Mon, Wed', '9:00 PM to 11:00 PM']);

  // Joining makes this the class device, and later logins say whether they came from it
  await admin('PUT', `/admin/batches/${r16.id}`, { ...batch, name: 'R16', join_url: 'https://meet.example.com/a' });
  await admin('POST', `/admin/batches/${r16.id}/open`, { open: true });
  assert.equal((await s('POST', '/class/join', { course_id: course.id })).status, 200);
  await s('POST', '/login', who);
  await from('45.60.70.80', pc, 'POST', '/login', who);
  seen = (await admin('GET', `/admin/students/${id}`)).data;
  assert.deepEqual(seen.history.slice(0, 3).map((h) => [h.kind, h.status]), [['login', 'other'], ['login', 'this'], ['class', 'this']]);
  assert.equal(seen.device.name, 'Chrome on Android');
  assert.equal(seen.device.token_hash, undefined);
  assert.equal((await s('GET', `/admin/students/${id}`)).status, 403);
});

test('the admin can lock a student and set a new password', async () => {
  const at = await listen(createApp(db, env));
  const who = { email: 'lock@example.com', password: 'password123' };
  const s = browser(at), admin = browser(at);
  await s('POST', '/register', { ...who, name: 'Lock', phone: '01711111111' });
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { id } = (await admin('GET', '/admin/students')).data.find((x) => x.email === who.email);
  assert.equal((await s('PUT', `/admin/students/${id}/lock`, { locked: false })).status, 403);
  assert.equal((await s('PUT', `/admin/students/${id}/password`, { password: 'my-own-choice' })).status, 403);
  const boss = await db.get("SELECT id FROM users WHERE role = 'admin'");
  assert.equal((await admin('PUT', `/admin/students/${boss.id}/lock`, { locked: true })).status, 404);
  assert.equal((await admin('PUT', `/admin/students/${boss.id}/password`, { password: 'password999' })).status, 404);

  // Locked: out at once, and neither the password nor an SMS code lets them in
  assert.equal((await s('GET', '/my/orders')).status, 200);
  assert.equal((await admin('PUT', `/admin/students/${id}/lock`, { locked: true })).status, 200);
  assert.equal((await s('GET', '/my/orders')).status, 401);
  const refused = await s('POST', '/login', who);
  assert.deepEqual([refused.status, refused.data.error], [403, 'Your account is locked. Please contact us.']);
  assert.equal((await s('POST', '/login', { ...who, password: 'not-this-one' })).status, 401); // says nothing about the lock
  await s('POST', '/forgot', { email: who.email });
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(await db.get('SELECT user_id FROM password_resets WHERE user_id = ?', [id]) || null, null);
  assert.equal((await admin('GET', '/admin/students')).data.find((x) => x.id === id).locked, 1);
  await admin('PUT', `/admin/students/${id}/lock`, { locked: false });
  assert.equal((await s('POST', '/login', who)).status, 200);

  // A new password ends the older logins
  assert.equal((await admin('PUT', `/admin/students/${id}/password`, { password: 'short' })).status, 400);
  await new Promise((r) => setTimeout(r, 1100)); // login times are whole seconds
  assert.equal((await admin('PUT', `/admin/students/${id}/password`, { password: 'new-password-1' })).status, 200);
  assert.equal((await s('GET', '/my/orders')).status, 401);
  assert.equal((await s('POST', '/login', who)).status, 401);
  assert.equal((await s('POST', '/login', { ...who, password: 'new-password-1' })).status, 200);
  const { history } = (await admin('GET', `/admin/students/${id}`)).data;
  assert.deepEqual(history.map((h) => h.kind), ['login', 'wrong', 'password', 'login', 'unlock', 'wrong', 'locked', 'lock', 'register']);
  assert.equal(JSON.stringify(history).includes('new-password-1'), false);
});

test('attendance is marked when a class ends, and the admin can correct it', async () => {
  const { createAttendance } = await import('../attendance.js');
  const attendance = createAttendance(db);
  const at = await listen(createApp(db, env));
  const admin = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Register Course', price: 900, published: true });
  const times = { course_id: course.id, name: 'R20', starts_on: '2020-01-04', class_days: '6,1,3', class_time: '21:00', class_minutes: 120, seats: 30, published: true };
  const { data: batch } = await admin('POST', '/admin/batches', times);
  const ids = {};
  for (const name of ['Early', 'Slow', 'Away', 'Blocked', 'Shut']) {
    const s = browser(at);
    await s('POST', '/register', { name, email: `${name}@register.example.com`, phone: '01711111111', password: 'password123' });
    ids[name] = (await db.get('SELECT id FROM users WHERE email = ?', [`${name.toLowerCase()}@register.example.com`])).id;
    assert.equal((await admin('POST', '/admin/enrol', { user_id: ids[name], course_id: course.id, batch_id: batch.id, amount: '900', method: 'cash' })).status, 201);
  }
  await admin('PUT', `/admin/students/${ids.Shut}/lock`, { locked: true });
  const register = async () => (await admin('GET', `/admin/batches/${batch.id}/attendance`)).data.classes;
  assert.deepEqual(await register(), []); // the years before the batch was added are not missed classes

  // Two classes in the past: Saturday 4 and Monday 6 January 2025
  const bd = (s) => Date.parse(`${s}+06:00`);
  const join = (id, time, allowed = 1) => db.run('INSERT INTO class_joins (user_id, batch_id, device, allowed, created_at) VALUES (?, ?, ?, ?, ?)', [id, batch.id, 'x', allowed, bd(time)]);
  const markedTo = (time) => db.run('UPDATE batches SET marked_to = ? WHERE id = ?', [bd(time), batch.id]);
  await join(ids.Early, '2025-01-04T20:50:00');
  await join(ids.Early, '2025-01-04T21:40:00'); // came back after a lost connection: still present
  await join(ids.Slow, '2025-01-04T21:11:00');
  await join(ids.Blocked, '2025-01-04T21:00:00', 0);
  await join(ids.Away, '2025-01-04T20:00:00'); // too early to be this class
  await markedTo('2025-01-04T12:00:00');
  await attendance.update(bd('2025-01-04T22:59:00'));
  assert.equal((await db.all('SELECT id FROM class_sessions WHERE batch_id = ?', [batch.id])).length, 0); // still going on
  await attendance.update(bd('2025-01-06T23:00:00'));
  await markedTo('2025-01-04T12:00:00');
  await attendance.update(bd('2025-01-06T23:00:00')); // twice changes nothing
  await db.run('UPDATE batches SET marked_to = ?', [Date.now()]);
  let classes = await register();
  assert.deepEqual(classes.map((c) => c.starts_at), [bd('2025-01-06T21:00:00'), bd('2025-01-04T21:00:00')]);
  const marks = (c) => Object.fromEntries(c.marks.map((m) => [m.name, m.status]));
  assert.deepEqual(marks(classes[1]), { Early: 'present', Slow: 'late', Away: 'absent', Blocked: 'absent' });

  // Corrections
  const put = (c, who, status) => admin('PUT', `/admin/classes/${c.id}/students/${who}`, { status });
  assert.equal((await put(classes[1], ids.Away, 'present')).status, 200);
  assert.equal((await put(classes[1], ids.Away, 'present')).status, 200); // the same again is no error in MySQL either
  assert.equal((await put(classes[1], ids.Away, 'asleep')).status, 400);
  assert.equal((await put(classes[1], ids.Shut, 'present')).status, 404);
  await markedTo('2025-01-04T12:00:00');
  await attendance.update(bd('2025-01-06T23:00:00'));
  await db.run('UPDATE batches SET marked_to = ?', [Date.now()]);
  assert.equal(marks((await register())[1]).Away, 'present'); // a correction is kept
  assert.equal((await admin('PUT', `/admin/classes/${classes[0].id}`, { cancelled: true })).status, 200);

  // The student sees only their own, without the cancelled class
  const s = browser(at);
  await s('POST', '/login', { email: 'away@register.example.com', password: 'password123' });
  const mine = (await s('GET', '/my/attendance')).data;
  assert.deepEqual(mine.map((m) => [m.status, m.batch, m.course]), [['present', 'R20', 'Register Course']]);
  assert.equal((await s('GET', `/admin/batches/${batch.id}/attendance`)).status, 403);
  assert.equal((await put.call(null, classes[1], 0, 'present')).status, 404);
  assert.equal((await s('PUT', `/admin/classes/${classes[1].id}/students/${ids.Away}`, { status: 'present' })).status, 403);
  const row = (await admin('GET', '/admin/students')).data.find((x) => x.id === ids.Away);
  assert.deepEqual([row.attended, row.classes], [1, 1]);
  assert.equal((await admin('GET', `/admin/students/${ids.Away}`)).data.attendance.length, 1);

  // An extra class counts only when somebody came
  const b = await db.get('SELECT * FROM batches WHERE id = ?', [batch.id]);
  const friday = bd('2025-01-10T10:00:00');
  await markedTo('2025-01-10T09:00:00');
  await attendance.open(b, true, friday);
  await attendance.open(b, false, friday + 60_000);
  await attendance.update(friday + 120_000);
  assert.equal((await db.all('SELECT id FROM class_sessions WHERE batch_id = ?', [batch.id])).length, 2);
  await attendance.open(b, true, friday + 180_000);
  await join(ids.Slow, '2025-01-10T10:30:00');
  await attendance.open(b, false, friday + 3600_000);
  await attendance.update(friday + 3660_000);
  await db.run('UPDATE batches SET marked_to = ?', [Date.now()]);
  classes = await register();
  assert.equal(classes[0].extra, 1);
  assert.deepEqual(marks(classes[0]), { Early: 'absent', Slow: 'present', Away: 'absent', Blocked: 'absent' });
});

test('all batches are on one page, with clashes, and a class link belongs to one batch', async () => {
  const { clash } = await import('../classTime.js');
  const x = { starts_on: '2027-01-09', ends_on: '', class_days: '6,1,3', class_time: '21:00', class_minutes: 120 };
  assert.equal(clash(x, { ...x, class_time: '22:59' }), true);
  assert.equal(clash(x, { ...x, class_time: '23:00' }), false); // one ends when the other starts
  assert.equal(clash(x, { ...x, class_days: '0,2,4' }), false);
  assert.equal(clash({ ...x, class_time: '23:30' }, { ...x, class_days: '0', class_time: '01:00' }), true); // Saturday night into Sunday
  assert.equal(clash({ ...x, ends_on: '2027-02-01' }, { ...x, starts_on: '2027-02-02' }), false);

  const at = await listen(createApp(db, env));
  const admin = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Many Batches', price: 900, published: true });
  const batch = { ...x, course_id: course.id, starts_on: '2098-01-05', seats: 25, published: true };
  const add = async (more) => (await admin('POST', '/admin/batches', { ...batch, ...more })).data.id;
  const a = await add({ name: 'M1' }), b = await add({ name: 'M2', class_time: '22:00' }), c = await add({ name: 'M3', class_days: '5' });
  const list = async () => (await admin('GET', '/admin/timetable')).data.batches.filter((y) => y.course_id === course.id);
  assert.deepEqual((await list()).map((y) => y.clashes.filter((n) => /^M\d$/.test(n))), [['M2'], ['M1'], []]);

  const link = (id, join_url) => admin('PUT', `/admin/batches/${id}/link`, { join_url });
  assert.equal((await link(a, 'https://us06web.zoom.us/j/81234567890?pwd=abc')).status, 200);
  assert.equal((await link(a, 'https://us06web.zoom.us/j/81234567890?pwd=abc')).status, 200); // its own link again
  const refused = await link(b, 'https://zoom.us/j/81234567890'); // the same meeting, written another way
  assert.deepEqual([refused.status, /^M1 already uses/.test(refused.data.error)], [409, true]);
  assert.equal((await admin('PUT', `/admin/batches/${c}`, { ...batch, name: 'M3', class_days: '5', join_url: 'https://zoom.us/j/81234567890' })).status, 409);
  assert.equal((await admin('POST', '/admin/batches', { ...batch, name: 'M4', join_url: 'https://zoom.us/j/81234567890' })).status, 409);
  assert.equal((await link(b, 'zoom.us/j/1')).status, 400);
  assert.equal((await link(b, 'https://zoom.us/j/82234567890')).status, 200);
  assert.equal((await link(b, '')).status, 200);
  assert.deepEqual((await list()).map((y) => !!y.join_url), [true, false, false]);

  const s = browser(at);
  await s('POST', '/register', { name: 'Nosy', email: 'nosy-timetable@example.com', phone: '01711111111', password: 'password123' });
  assert.equal((await s('GET', '/admin/timetable')).status, 403);
  assert.equal((await s('PUT', `/admin/batches/${b}/link`, { join_url: 'https://zoom.us/j/83234567890' })).status, 403);
});

test('the admin can look at the dashboard of a student, without being logged in as them', async () => {
  const at = await listen(createApp(db, env));
  const admin = browser(at), s = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const who = { name: 'Looked At', email: 'looked-at@example.com', phone: '01711111111', password: 'password123' };
  await s('POST', '/register', who);
  const { id } = await db.get('SELECT id FROM users WHERE email = ?', [who.email]);
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Looked At Course', price: 900, published: true });
  const { data: batch } = await admin('POST', '/admin/batches', { course_id: course.id, name: 'L1', starts_on: '2097-01-05', class_days: '6', class_time: '21:00', class_minutes: 60, seats: 25, published: true, join_url: 'https://zoom.example.com/looked-at' });
  await admin('POST', '/admin/enrol', { user_id: id, course_id: course.id, batch_id: batch.id, amount: '900', method: 'cash' });

  const { status, data } = await admin('GET', `/admin/students/${id}/dashboard`);
  assert.equal(status, 200);
  assert.deepEqual(data.orders, (await s('GET', '/my/orders')).data); // the same as the student gets
  assert.equal(data.orders[0].batch.name, 'L1');
  assert.deepEqual([data.user.name, data.locked, data.attendance], ['Looked At', false, []]);
  assert.equal(/looked-at"|password/.test(JSON.stringify(data)), false); // no class link, no password
  assert.equal((await admin('GET', '/me')).data.user?.email ?? (await admin('GET', '/me')).data.email, 'boss@example.com');
  assert.equal(await db.get('SELECT user_id FROM student_devices WHERE user_id = ?', [id]) || null, null); // looking chooses no device

  assert.equal((await s('GET', `/admin/students/${id}/dashboard`)).status, 403);
  assert.equal((await browser(at)('GET', `/admin/students/${id}/dashboard`)).status, 401);
  const boss = await db.get("SELECT id FROM users WHERE role = 'admin'");
  assert.equal((await admin('GET', `/admin/students/${boss.id}/dashboard`)).status, 404);
});

test('courses can be copied to another site without touching its students', async () => {
  const at = await listen(createApp(db, env));
  const admin = browser(at), s = browser(at);
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const make = async (title, slug) => (await admin('POST', '/admin/courses', { title, slug, price: 5000, published: true })).data.id;
  const batch = { starts_on: '2097-01-05', class_days: '6', class_time: '21:00', class_minutes: 60, seats: 25, published: true };
  const paid = await make('Copy Paid Course', 'copy-paid');
  const stays = await make('Copy Same Course', 'copy-same');
  await db.run('UPDATE courses SET reviews = 7, rating = 5 WHERE id = ?', [stays]);
  const { data: b1 } = await admin('POST', '/admin/batches', { ...batch, course_id: stays, name: 'C1', join_url: 'https://zoom.example.com/copy-secret' });
  await s('POST', '/register', { name: 'Copy Student', email: 'copy@example.com', phone: '01711111111', password: 'password123' });
  const { id: user } = await db.get('SELECT id FROM users WHERE email = ?', ['copy@example.com']);
  await admin('POST', '/admin/enrol', { user_id: user, course_id: stays, batch_id: b1.id, amount: '900', method: 'cash' });

  const { data: out } = await admin('GET', '/admin/content');
  assert.equal(/copy-secret|copy@example|password|"reviews"/.test(JSON.stringify(out)), false);
  assert.ok(out.courses.find((c) => c.title === 'Copy Same Course').batches.some((b) => b.name === 'C1'));

  // On the PC the paid course was renamed, and the other one has a new price and two more batches
  const file = { kind: out.kind, courses: [
    { title: 'Copy Renamed Course', slug: 'copy-paid', price: 100, published: true, reviews: 89, lessons: [{ title: 'L1', position: 1 }], topics: [{ title: 'T1', classes: 2 }], batches: [{ ...batch, name: 'N1' }] },
    { title: 'Copy  same course', slug: 'other', price: 6000, published: true, lessons: [], batches: [{ ...batch, name: 'c1', seats: 1 }, { ...batch, name: 'C2 (example)' }] }] };
  const orders = JSON.stringify(await db.all('SELECT * FROM orders ORDER BY id'));
  const before = JSON.stringify(await db.all('SELECT * FROM courses ORDER BY id'));
  const { data: plan } = await admin('POST', '/admin/content', { file });
  assert.deepEqual(plan.courses, [{ title: 'Copy Renamed Course', isNew: true, lessons: 1, topics: 1, batches: [{ name: 'N1', open: true }] },
    { title: 'Copy  same course', isNew: false, lessons: 0, topics: 0, batches: [{ name: 'C2 (example)', open: false }] }]);
  assert.ok(plan.others.includes('Copy Paid Course'));
  assert.equal(JSON.stringify(await db.all('SELECT * FROM courses ORDER BY id')), before); // looking changes nothing

  // One bad row stops the whole file before anything is written
  const bad = { ...file, courses: [...file.courses, { title: 'Bad', price: 'x' }] };
  assert.equal((await admin('POST', '/admin/content', { file: bad, apply: true })).status, 400);
  assert.equal(JSON.stringify(await db.all('SELECT * FROM courses ORDER BY id')), before);

  assert.equal((await admin('POST', '/admin/content', { file, apply: true })).status, 200);
  const course = (id) => db.get('SELECT * FROM courses WHERE id = ?', [id]);
  assert.deepEqual([(await course(paid)).title, (await course(paid)).price, (await course(paid)).published], ['Copy Paid Course', 5000, 1]);
  assert.deepEqual([(await course(stays)).slug, (await course(stays)).price, (await course(stays)).reviews], ['copy-same', 6000, 7]);
  const added = await db.get('SELECT * FROM courses WHERE slug = ?', ['copy-renamed-course']);
  assert.deepEqual([added.price, added.reviews], [100, 0]);
  const c1 = await db.get('SELECT * FROM batches WHERE id = ?', [b1.id]);
  assert.deepEqual([c1.seats, c1.join_url], [25, 'https://zoom.example.com/copy-secret']);
  assert.match((await db.get('SELECT schedule FROM batches WHERE name = ?', ['N1'])).schedule, /9:00 PM/);
  assert.equal(JSON.stringify(await db.all('SELECT * FROM orders ORDER BY id')), orders);

  // The same file again adds nothing
  const { data: again } = await admin('POST', '/admin/content', { file, apply: true });
  assert.deepEqual(again.courses.map((c) => [c.isNew, c.lessons, c.batches.length]), [[false, 0, 0], [false, 0, 0]]);

  assert.equal((await s('GET', '/admin/content')).status, 403);
  assert.equal((await admin('POST', '/admin/content', { file: { courses: [] } })).status, 400);
});

test('a batch has a dated class list with topics, and each class its own link', async () => {
  const at = await listen(createApp(db, env));
  const admin = browser(at), s = browser(at);
  const HOUR = 3600_000;
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { data: course } = await admin('POST', '/admin/courses', { title: 'Topic Course', price: 900, published: true });
  const topic = async (title, classes, position) => (await admin('POST', '/admin/topics', { course_id: course.id, title, classes, position })).data.id;
  const batch = { course_id: course.id, starts_on: '2098-01-04', class_days: '6,1', class_time: '21:00', class_minutes: 60, seats: 25, published: true }; // starts on a Saturday
  const { data: b } = await admin('POST', '/admin/batches', { ...batch, name: 'T1' });
  const { data: b2 } = await admin('POST', '/admin/batches', { ...batch, name: 'T2', class_time: '15:00' });
  const build = (id) => admin('POST', `/admin/batches/${id}/plan`);
  const plan = async (id = b.id) => (await admin('GET', `/admin/batches/${id}/plan`)).data;
  const bdt = (ms) => new Date(ms + 6 * HOUR).toISOString().slice(0, 16);
  const show = async (id) => (await plan(id)).classes.map((c) => `${bdt(c.starts_at).slice(5, 10)} ${c.cancelled ? '-' : c.name}`);

  assert.equal((await build(b.id)).status, 400); // no topics yet
  assert.equal((await admin('POST', '/admin/topics', { course_id: course.id, title: 'X', classes: 0 })).status, 400);
  const match = await topic('Matching', 1, 2);
  const skim = await topic('Skimming', 2, 1);
  assert.equal((await build(b.id)).status, 200);
  await build(b2.id);
  assert.deepEqual(await show(), ['01-04 Skimming 1', '01-06 Skimming 2', '01-11 Matching']);
  assert.deepEqual((await show(b2.id)).length, 3);
  assert.equal(bdt((await plan(b2.id)).classes[0].starts_at), '2098-01-04T15:00');

  // A student sees the topics, but no link and no way in before the admin gives one
  await s('POST', '/register', { name: 'Topic Student', email: 'topics@example.com', phone: '01711111111', password: 'password123' });
  const { id: user } = await db.get('SELECT id FROM users WHERE email = ?', ['topics@example.com']);
  await admin('POST', '/admin/enrol', { user_id: user, course_id: course.id, batch_id: b.id, amount: '900', method: 'cash' });
  const mine = async () => (await s('GET', '/my/orders')).data[0];
  const join = () => s('POST', '/class/join', { course_id: course.id });
  let o = await mine();
  assert.deepEqual(o.topics.map((x) => x.title), ['Skimming', 'Matching']);
  assert.deepEqual(o.batch.classes.map((c) => [c.name, c.hasLink, c.open]), [['Skimming 1', false, false], ['Skimming 2', false, false], ['Matching', false, false]]);
  const start = async (i, ms, id) => { const c = (await plan(id)).classes[i]; await db.run('UPDATE planned_classes SET starts_at = ? WHERE id = ?', [Date.now() + ms, c.id]); return c.id; };
  const now1 = await start(0, 10 * 60_000);
  let r = await join();
  assert.deepEqual([r.status, r.data.error], [409, 'The class link is not ready yet. Please contact us.']);
  await admin('PUT', `/admin/batches/${b.id}/link`, { join_url: 'https://zoom.example.com/batch-t1' });
  r = await join();
  assert.deepEqual([r.status, r.data.url], [200, 'https://zoom.example.com/batch-t1']);
  o = await mine();
  assert.deepEqual([o.batch.nextName, o.batch.open, o.batch.classes[0].open, o.batch.classes[1].open], ['Skimming 1', true, true, false]);
  assert.equal(JSON.stringify(o).includes('zoom.example'), false);

  // A link for one topic goes to all its coming classes; another batch cannot use it
  const cls = async (i, id) => (await plan(id)).classes[i];
  const put = (c, more) => admin('PUT', `/admin/planned/${c.id}`, { topic_id: c.topic_id, starts: bdt(c.starts_at), minutes: c.minutes, join_url: c.join_url, ...more });
  assert.equal((await put(await cls(1), { join_url: 'https://zoom.example.com/skim', same_topic: '1' })).status, 200);
  assert.deepEqual((await plan()).classes.map((c) => c.join_url), ['https://zoom.example.com/skim', 'https://zoom.example.com/skim', '']);
  assert.equal((await join()).data.url, 'https://zoom.example.com/skim');
  assert.equal((await admin('PUT', `/admin/batches/${b2.id}/link`, { join_url: 'https://zoom.example.com/skim' })).status, 409);
  assert.equal((await put(await cls(0, b2.id), { join_url: 'https://zoom.example.com/batch-t1' })).status, 409);
  assert.equal((await put(await cls(1), { starts: '2098-01-11T21:30' })).status, 409); // on top of Matching
  assert.equal((await put(await cls(1), { starts: '2020-01-01T10:00' })).status, 400);
  assert.equal((await admin('DELETE', `/admin/topics/${skim}`)).status, 409);

  // Cancel a class and move the topics on: the links go with the topics
  assert.equal((await admin('PUT', `/admin/planned/${(await cls(1)).id}/cancel`, { cancelled: true, shift: true })).status, 200);
  assert.deepEqual((await show()).slice(1), ['01-06 -', '01-11 Skimming 2', '01-13 Matching']);
  assert.deepEqual((await plan()).classes.slice(2).map((c) => c.join_url), ['https://zoom.example.com/skim', '']);
  assert.equal((await plan()).differs, false);

  // The class ends: attendance knows the topic
  await db.run('UPDATE batches SET marked_to = ? WHERE id = ?', [Date.now() - 3 * HOUR, b.id]);
  await db.run('UPDATE planned_classes SET starts_at = ? WHERE id = ?', [Date.now() - 2 * HOUR, now1]);
  await db.run('UPDATE class_joins SET created_at = ? WHERE batch_id = ?', [Date.now() - 2 * HOUR, b.id]);
  const marks = (await admin('GET', `/admin/batches/${b.id}/attendance`)).data.classes;
  assert.deepEqual(marks.map((c) => [c.title, c.marks[0].status]), [['Skimming 1', 'present']]);
  assert.equal((await put(await cls(0), {})).status, 409); // over

  // New topics and a new time change only the coming classes
  await topic('Headings', 1, 3);
  assert.equal((await plan()).differs, true);
  await build(b.id);
  assert.deepEqual((await show()).slice(1), ['01-04 Skimming 2', '01-06 -', '01-11 Matching', '01-13 Headings']);
  assert.equal((await cls(1)).join_url, 'https://zoom.example.com/skim');
  await admin('PUT', `/admin/batches/${b.id}`, { ...batch, name: 'T1', class_days: '0', join_url: 'https://zoom.example.com/batch-t1' });
  assert.deepEqual((await show()).slice(1), ['01-05 Skimming 2', '01-06 -', '01-12 Matching', '01-19 Headings']);

  // Moving to a batch that is further on warns about what the student would miss
  await start(0, -9 * HOUR, b2.id); await start(1, -7 * HOUR, b2.id); await start(2, -5 * HOUR, b2.id);
  await build(b2.id);
  const { id: order } = await mine();
  const { warning } = (await admin('GET', `/admin/orders/${order}/move/${b2.id}`)).data;
  assert.equal(warning, 'T2 is now at: Headings. This student has not had: Skimming (1 class), Matching (1 class).');
  await admin('PUT', `/admin/orders/${order}/batch`, { batch_id: b2.id });
  o = await mine();
  assert.deepEqual([o.batch.name, o.batch.nextName, o.batch.hasLink], ['T2', 'Headings', false]);
  assert.equal((await s('GET', '/my/attendance')).data[0].title, 'Skimming 1'); // kept

  // Extra class without a topic, and only the admin can change any of this
  assert.equal((await admin('POST', `/admin/batches/${b2.id}/planned`, { topic_id: 0, title: 'Mock test', starts: '2098-03-01T10:00', minutes: 90 })).status, 200);
  assert.equal((await show(b2.id)).at(-1), '03-01 Mock test');
  assert.equal((await s('POST', `/admin/batches/${b2.id}/plan`)).status, 403);
  assert.equal((await s('GET', '/courses/topic-course')).data.topics.length, 3);
  assert.ok(match);
});

test('Google gets the brand name, and a title and text for each page', async () => {
  const seo = createSeo(db, {});
  const page = async (path) => { const p = await seo.info(path); return { ...p, html: seo.fill('<head><meta name="description" content="x" /><title>x</title></head>', p) }; };
  const home = await page('/');
  const [, json] = home.html.match(/ld\+json">(.*?)<\/script>/);
  assert.deepEqual([JSON.parse(json)['@graph'][0]['@type'], JSON.parse(json)['@graph'][0].name], ['WebSite', 'IELTS Captain']);
  assert.match(home.html, /rel="canonical" href="https:\/\/ieltscaptain\.com\/"/);

  await db.run("INSERT INTO courses (slug, title, summary, description, category, price, published) VALUES ('seo-course', ?, ?, 'x', 'x', 1, 1)", ['Tom & "Jerry" </script><b>$&', 'word '.repeat(60)]);
  await db.run("INSERT INTO courses (slug, title, summary, description, category, price, published) VALUES ('seo-hidden', 'Secret', 'x', 'x', 'x', 1, 0)");
  const course = await page('/courses/seo-course/');
  assert.equal(course.html.match(/<\/script>/g).length, 1);
  assert.match(course.html, /<title>Tom &amp; &quot;Jerry&quot; &lt;\/script&gt;&lt;b&gt;\$&amp; \| IELTS Captain<\/title>/);
  assert.match(course.html, /canonical" href="https:\/\/ieltscaptain\.com\/courses\/seo-course"/);
  assert.ok(course.description.length <= 160);
  for (const [path, status] of [['/courses/seo-hidden', 200], ['/dashboard', 200], ['/admin/students/1', 200], ['/checkout/seo-course', 200], ['/offer/x', 200], ['/courses/nope', 404], ['/blogs/nope', 404], ['/wp-login.php', 404], ['/courses/%E0%A4%A', 404], ['/constructor', 404]]) {
    const p = await page(path);
    assert.deepEqual([path, p.status, /noindex/.test(p.html), /canonical/.test(p.html)], [path, status, true, false]);
  }
  const at = `http://localhost:${server.address().port}`;
  const map = await fetch(`${at}/sitemap.xml`);
  assert.match(map.headers.get('content-type'), /xml/);
  const urls = await map.text();
  assert.ok(urls.includes('<loc>https://ieltscaptain.com/courses/seo-course</loc>'));
  assert.equal(/seo-hidden|admin|dashboard/.test(urls), false);
  assert.match(await (await fetch(`${at}/robots.txt`)).text(), /Sitemap: https:\/\/ieltscaptain\.com\/sitemap\.xml/);

  // www goes to the main address, and the main address never goes anywhere
  const open = (host, path) => new Promise((ok, no) => {
    http.get({ port: server.address().port, path, headers: { host } }, (r) => { r.resume(); ok([r.statusCode, r.headers.location]); }).on('error', no);
  });
  assert.deepEqual(await open('www.ieltscaptain.com', '/courses/seo-course?fbclid=1'), [301, 'https://ieltscaptain.com/courses/seo-course?fbclid=1']);
  assert.deepEqual(await open('www.ieltscaptain.com', '/robots.txt'), [301, 'https://ieltscaptain.com/robots.txt']);
  assert.deepEqual(await open('ieltscaptain.com', '/robots.txt'), [200, undefined]);
  assert.equal((await open('www.ieltscaptain.com', '/api/courses'))[0], 200);
});

test('the sample text and reviews can be replaced without touching the owner\'s own text', async () => {
  const add = (slug, title, summary, rating, reviews) => db.run("INSERT INTO courses (slug, title, summary, description, price, rating, reviews) VALUES (?, ?, ?, 'My own text', 5, ?, ?)", [slug, title, summary, rating, reviews]);
  const { id } = await add('fix-1', 'IELTS Writing  Preparation', 'IELTS Full Preparation is a comprehensive course designed to equip you with the skills.', 5, 89);
  const { id: mine } = await add('fix-2', 'IELTS Reading Module', 'My own summary', 4.8, 12);
  const intro = 'Welcome to the course. In this lesson you will learn how the course is organised and how to plan your weekly study time.';
  for (const [course, title, content] of [[id, 'Course introduction', intro], [mine, 'Course introduction', 'My own welcome']]) await db.run('INSERT INTO lessons (course_id, title, content) VALUES (?, ?, ?)', [course, title, content]);
  const get = async (c) => [await db.get('SELECT * FROM courses WHERE id = ?', [c]), (await db.all('SELECT id FROM lessons WHERE course_id = ?', [c])).length];
  const before = [await get(id), await get(mine)];
  assert.ok((await fixSamples(db)).some((r) => r.startsWith('IELTS Writing Preparation: new summary, rating, reviews; 1 sample')));
  assert.deepEqual([await get(id), await get(mine)], before); // only showing changes nothing
  await fixSamples(db, { apply: true });
  const [course, lessons] = await get(id);
  assert.match(course.summary, /^Learn IELTS Writing/);
  assert.deepEqual([course.description, Number(course.rating), course.reviews, lessons], ['My own text', 0, 0, 0]);
  assert.deepEqual(await get(mine), before[1]);
  assert.deepEqual(await fixSamples(db), []);
});

test('a locked course is shown but cannot be bought, and people who wait reach the CRM', async (t) => {
  const boss = client();
  await boss('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  const row = { title: 'Locked Course', price: 3456, published: true, coming_soon: true };
  const { id } = (await boss('POST', '/admin/courses', row)).data;
  await boss('POST', '/admin/lessons', { course_id: id, title: 'Free one', position: 1, content: 'secret-notes', is_preview: true });
  await boss('POST', '/admin/batches', { course_id: id, name: 'L1', starts_on: '2099-01-05', class_days: '1', class_time: '20:00', class_minutes: 60, seats: 5, published: true });
  await boss('POST', '/admin/offers', { title: 'Locked offer', slug: 'locked-offer', course_id: id, price: 100, ends_at: '2099-01-01T10:00', published: true });

  const s = await student('locked@example.com');
  const list = (await s('GET', '/courses')).data;
  assert.deepEqual([list.at(-1).title, list.at(-1).price], ['Locked Course', null], 'locked ones come last, without a price');
  const page = (await s('GET', '/courses/locked-course')).data;
  assert.deepEqual([page.coming_soon, page.price, page.batches, page.lessons[0].locked], [1, null, [], true]);
  assert.equal(/3456|secret-notes/.test(JSON.stringify([list, page])), false);
  assert.equal((await s('GET', '/offers/locked-offer')).status, 404);
  assert.equal((await s('POST', '/orders', pay(id, 'LOCKED001'))).status, 409);
  assert.equal((await s('POST', '/orders', pay(id, 'LOCKED001', { offer: 'locked-offer' }))).status, 409);

  // The waiting list, kept while the CRM is down and sent once
  const got = [];
  let up = false;
  const crm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (up && req.url === '/api/website/waiting') got.push(JSON.parse(body));
      res.writeHead(up ? 200 : 502).end('{}');
    });
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const site = createApp(db, { ...env, CRM_SYNC_KEY: 'k'.repeat(40), CRM_SYNC_URL: `http://localhost:${crm.address().port}` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  t.after(() => { site.close(); crm.close(); });
  const wait = async (body, slug = 'locked-course') => (await fetch(`http://localhost:${site.address().port}/api/courses/${slug}/wait`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).status;
  const until = async (ok) => { for (let i = 0; i < 100; i++) { if (await ok()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail('waited too long'); };
  const waiting = async () => (await boss('GET', '/admin/waiting')).data.filter((w) => w.course_id === id);
  assert.deepEqual([await wait({ name: 'No' }), await wait({ name: 'No', phone: 'abc' }), await wait({ name: 'No', phone: '01755000001' }, 'none')], [400, 400, 404]);
  assert.equal(await wait({ name: 'Wait One', phone: '+880 1755-000001', ad: 'utm_source=facebook' }), 201);
  assert.equal(await wait({ name: 'Wait One', phone: '01755000001' }), 201);
  assert.deepEqual((await waiting()).map((w) => [w.name, w.phone, w.sent]), [['Wait One', '01755000001', 0]]);
  assert.equal((await s('GET', '/admin/waiting')).status, 403);
  up = true;
  assert.equal(await wait({ name: 'Wait Two', phone: '01755000002' }), 201);
  await until(async () => (await waiting()).every((w) => w.sent === 1));
  assert.deepEqual(got.map((g) => [g.name, g.course, g.ad]), [['Wait One', 'Locked Course', 'utm_source=facebook'], ['Wait Two', 'Locked Course', '']]);

  // One press opens it
  assert.equal((await boss('PUT', `/admin/courses/${id}`, { ...row, slug: 'locked-course', coming_soon: false })).status, 200);
  const open = (await s('GET', '/courses/locked-course')).data;
  assert.deepEqual([open.price, open.batches.length, open.lessons[0].locked], [3456, 1, false]);
  assert.equal(await wait({ name: 'Late', phone: '01755000003' }), 409);
  const order = await s('POST', '/orders', pay(id, 'LOCKED001'));
  assert.equal(order.status, 201);
  await boss('PUT', `/admin/orders/${order.data.id}`, { status: 'approved' });
  // Locked again: a student who paid keeps it
  await boss('PUT', `/admin/courses/${id}`, { ...row, slug: 'locked-course' });
  assert.deepEqual([(await s('GET', '/courses/locked-course')).data.owned, (await s('GET', '/courses/locked-course')).data.lessons[0].content], [true, 'secret-notes']);
});

/** The website with a CRM that writes down the SMS it is asked for */
async function withSms(t) {
  const sms = [];
  const state = { up: true };
  const crm = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; }).on('end', () => {
      if (!state.up) return res.writeHead(502).end('{}');
      if (req.url.endsWith('-sms')) sms.push({ path: req.url.split('/').pop(), ...JSON.parse(body) });
      return res.end('{}');
    });
  }).listen(0);
  await new Promise((r) => crm.once('listening', r));
  const site = createApp(db, { ...env, CRM_SYNC_KEY: 'k'.repeat(40), CRM_SYNC_URL: `http://localhost:${crm.address().port}` }).listen(0);
  await new Promise((r) => site.once('listening', r));
  t.after(() => { site.close(); crm.close(); });
  const visitor = () => {
    let cookie = '';
    return async (method, url, body, own) => {
      const r = await fetch(`http://localhost:${site.address().port}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie: own || cookie }, body: body && JSON.stringify(body) });
      const set = r.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      return { status: r.status, data: await r.json(), cookie: !!set };
    };
  };
  return { sms, state, visitor, pause: () => new Promise((r) => setTimeout(r, 250)) };
}

test('students get one reminder before each class, and hear when a class is cancelled or moved', async (t) => {
  const { sms, visitor, pause } = await withSms(t);
  const boss = visitor();
  await boss('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  const course = (await boss('POST', '/admin/courses', { title: 'Remind Course', price: 100, published: true })).data.id;
  await boss('POST', '/admin/topics', { course_id: course, title: 'Skimming', classes: 2, position: 1 });
  const batch = { course_id: course, name: 'M1', starts_on: '2097-01-05', class_days: '6', class_time: '19:00', class_minutes: 90, published: true };
  const { id } = (await boss('POST', '/admin/batches', batch)).data;
  const join = async (mail, tel) => {
    const s = visitor();
    await s('POST', '/register', { name: 'R', email: mail, phone: tel, password: 'password123' });
    const order = (await s('POST', '/orders', pay(course, `REM${tel}`, { batch_id: id }))).data.id;
    await boss('PUT', `/admin/orders/${order}`, { status: 'approved' });
    return (await s('GET', '/me')).data.user.id;
  };
  const one = await join('rem1@example.com', '01766000001');
  await join('rem2@example.com', '01766000002');
  await pause();
  sms.length = 0;

  // The clock is ours here
  const sent = [];
  const reminders = createReminders(db, { classNews: async (kind, phones, about, until) => { for (const p of phones) sent.push([kind, p, about.batch, about.startsAt, until]); } });
  const start = Date.parse('2097-01-05T19:00:00+06:00');
  const MIN = 60_000;
  await reminders.due(start - 30 * MIN);
  assert.equal(sent.length, 0, 'off until the admin switches it on');
  assert.equal((await boss('PUT', `/admin/batches/${id}/remind`, { minutes: 45 })).status, 400);
  assert.equal((await visitor()('PUT', `/admin/batches/${id}/remind`, { minutes: 60 })).status, 401);
  await boss('PUT', `/admin/batches/${id}/remind`, { minutes: 60 });
  await boss('PUT', `/admin/batches/${id}`, batch); // saving the batch keeps the reminder on
  await reminders.due(start - 61 * MIN);
  assert.equal(sent.length, 0, 'not too early');
  await Promise.all([reminders.due(start - 60 * MIN), reminders.due(start - 60 * MIN)]);
  await reminders.due(start - 20 * MIN);
  assert.deepEqual(sent, [['reminder', '01766000001', 'M1', start, start], ['reminder', '01766000002', 'M1', start, start]]);
  await reminders.due(start + 5 * MIN);
  assert.equal(sent.length, 2, 'not after the start');
  await boss('PUT', `/admin/students/${one}/lock`, { locked: true });
  await reminders.due(start + 7 * 24 * 60 * MIN - 30 * MIN); // the next week, without a class list
  assert.deepEqual(sent.slice(2).map((s) => s[1]), ['01766000002'], 'not to a locked student');
  await boss('PUT', `/admin/students/${one}/lock`, { locked: false });

  // With a class list: cancel, bring back and move
  await boss('POST', `/admin/batches/${id}/plan`);
  const classes = (await boss('GET', `/admin/batches/${id}/plan`)).data.classes;
  const news = async () => { await pause(); return sms.splice(0).map((m) => [m.path, m.kind, m.phone, m.startsAt, m.oldStart]); };
  await boss('PUT', `/admin/planned/${classes[1].id}/cancel`, { cancelled: true });
  assert.deepEqual(await news(), [], 'only when the admin asks for it');
  await boss('PUT', `/admin/planned/${classes[1].id}/cancel`, { cancelled: false, tell: true });
  assert.deepEqual((await news()).map((n) => n[1]), ['back', 'back']);
  await boss('PUT', `/admin/planned/${classes[0].id}/cancel`, { cancelled: true, tell: true });
  assert.deepEqual(await news(), ['01766000001', '01766000002'].map((p) => ['class-sms', 'cancelled', p, classes[0].starts_at, undefined]));
  sent.length = 0;
  await db.run('DELETE FROM class_reminders');
  await reminders.due(start - 30 * MIN);
  assert.equal(sent.length, 0, 'no reminder for a cancelled class');
  const edit = { topic_id: classes[1].topic_id, minutes: 90, tell: '1' };
  await boss('PUT', `/admin/planned/${classes[1].id}`, { ...edit, starts: '2097-01-12T19:00' });
  assert.deepEqual(await news(), [], 'the same time is no news');
  await boss('PUT', `/admin/planned/${classes[1].id}`, { ...edit, starts: '2097-01-12T20:00' });
  assert.deepEqual((await news())[0], ['class-sms', 'moved', '01766000001', classes[1].starts_at + 60 * MIN, classes[1].starts_at]);
});

test('a class SMS that is too late is not sent', async (t) => {
  await db.run('INSERT INTO sms_queue (kind, body, created_at, expires_at) VALUES (?, ?, ?, ?)', ['class', '{"kind":"reminder","phone":"late"}', Date.now(), Date.now() - 1000]);
  await db.run('INSERT INTO sms_queue (kind, body, created_at, expires_at) VALUES (?, ?, ?, ?)', ['class', '{"kind":"reminder","phone":"intime"}', Date.now(), Date.now() + 60_000]);
  const { sms, pause } = await withSms(t);
  await pause();
  assert.deepEqual(sms.map((m) => m.phone), ['intime']);
});

test('the admin login asks for a code by SMS once the owner switched it on', async (t) => {
  const { sms, state, visitor } = await withSms(t);
  const secret = { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD };
  const again = () => db.run('UPDATE admin_codes SET sent_at = 0, sent_count = 0'); // a minute later
  const boss = visitor();
  assert.equal((await boss('POST', '/login', secret)).data.user.role, 'admin');
  assert.deepEqual((await boss('GET', '/admin/login-code')).data, { on: false, phone: '', connected: true });
  assert.equal((await visitor()('POST', '/admin/login-code', {})).status, 401);
  assert.equal((await boss('POST', '/admin/login-code', { phone: '01888000009', password: 'no' })).status, 403);
  const setup = (await boss('POST', '/admin/login-code', { phone: '01888000009', password: secret.password })).data;
  assert.deepEqual([sms.at(-1).phone, sms.at(-1).purpose], ['01888000009', 'admin']);
  assert.equal((await boss('GET', '/admin/login-code')).data.on, false, 'only after the first code is right');
  assert.equal((await boss('POST', '/admin/login-code/confirm', { ticket: setup.ticket, code: '000000x' })).status, 400);
  assert.equal((await visitor()('POST', '/login/code', { ticket: setup.ticket, code: sms.at(-1).code })).status, 400, 'this ticket is not for the login');
  assert.equal((await boss('POST', '/admin/login-code/confirm', { ticket: setup.ticket, code: sms.at(-1).code })).status, 200);
  assert.deepEqual((await boss('GET', '/admin/login-code')).data, { on: true, phone: '********009', connected: true });

  await again();
  const v = visitor();
  assert.equal((await v('POST', '/login', { ...secret, password: 'wrong-one' })).status, 401);
  const count = sms.length;
  const step = await v('POST', '/login', secret);
  assert.deepEqual([step.status, step.cookie, step.data.user, step.data.phone, sms.length], [200, false, undefined, '********009', count + 1]);
  assert.equal(JSON.stringify(step.data).includes(sms.at(-1).code), false);
  assert.equal((await v('GET', '/admin/orders')).status, 401);
  assert.equal((await v('GET', '/admin/orders', undefined, `session=${step.data.ticket}`)).status, 401, 'the ticket is not a session');
  assert.equal((await v('POST', '/login', secret)).status, 200, 'pressed twice: the first code still works');
  assert.equal(sms.length, count + 1);
  const wrong = sms.at(-1).code === '111111' ? '222222' : '111111';
  assert.equal((await v('POST', '/login/code', { ticket: step.data.ticket, code: wrong })).status, 400);
  assert.equal((await v('POST', '/login/code', { ticket: step.data.ticket, code: sms.at(-1).code })).data.user.role, 'admin');
  assert.equal((await v('GET', '/admin/orders')).status, 200);
  assert.equal((await visitor()('POST', '/login/code', { ticket: step.data.ticket, code: sms.at(-1).code })).status, 400, 'a code works once');

  await again();
  state.up = false;
  assert.equal((await visitor()('POST', '/login', secret)).status, 502);
  state.up = true;
  assert.equal((await visitor()('POST', '/login', secret)).status, 429, 'a code that was not sent does not count');
  await again();
  const last = (await visitor()('POST', '/login', secret)).data;
  for (let i = 0; i < 5; i++) await visitor()('POST', '/login/code', { ticket: last.ticket, code: wrong });
  assert.equal((await visitor()('POST', '/login/code', { ticket: last.ticket, code: sms.at(-1).code })).status, 400, 'five guesses');
  const s = visitor();
  assert.ok((await s('POST', '/register', { name: 'S', email: 'nocode@example.com', phone: '01766000009', password: 'password123' })).cookie, 'students are not asked');
  assert.equal((await boss('POST', '/admin/login-code/off', { password: 'no' })).status, 403);
  assert.equal((await boss('POST', '/admin/login-code/off', { password: secret.password })).status, 200);
  assert.equal((await visitor()('POST', '/login', secret)).data.user.role, 'admin');
});

test('the old course photos are replaced, and a picture chosen by the owner stays', async () => {
  const add = (slug, image) => db.run("INSERT INTO courses (slug, title, summary, description, price, image) VALUES (?, 'x', 'x', 'x', 5, ?)", [slug, image]);
  await db.run("DELETE FROM courses WHERE slug IN ('ielts-reading', 'ielts-writing')");
  await add('ielts-reading', '/images/course-4.webp');
  await add('ielts-writing', 'https://example.com/mine.jpg');
  await add('another-course', '/images/course-4.webp');
  await useOwnPictures(db); await useOwnPictures(db);
  const image = async (slug) => (await db.get('SELECT image FROM courses WHERE slug = ?', [slug])).image;
  assert.deepEqual([await image('ielts-reading'), await image('ielts-writing'), await image('another-course')],
    ['/images/ielts-reading.webp', 'https://example.com/mine.jpg', '/images/course-4.webp']);
  await db.run("DELETE FROM courses WHERE slug IN ('ielts-reading', 'ielts-writing', 'another-course')");
});

test('a regular price shows a discount, students pay the price, and the owner can change or hide it', async () => {
  const admin = client();
  await admin('POST', '/login', { email: 'boss@example.com', password: 'test-admin-pass' });
  const { id } = await db.run("INSERT INTO courses (slug, title, summary, description, price, published) VALUES ('ielts-speaking', 'Regular', 'x', 'x', 2999, 1)");
  const other = await db.run("INSERT INTO courses (slug, title, summary, description, price, published) VALUES ('regular-other', 'Other', 'x', 'x', 2999, 1)");
  await setRegularPrices(db);
  const row = (i) => db.get('SELECT * FROM courses WHERE id = ?', [i]);
  assert.deepEqual([(await row(id)).regular_price, (await row(other.id)).regular_price], [3500, null]);
  const save = async (more) => (await admin('PUT', `/admin/courses/${id}`, { ...(await row(id)), ...more })).status;
  assert.equal(await save({ regular_price: 2999 }), 400);
  assert.equal(await save({ regular_price: 2500 }), 400);
  assert.equal(await save({ regular_price: 4000 }), 200);
  const shown = async () => { const { price, regular_price: regular } = (await admin('GET', '/courses')).data.find((c) => c.id === id); return [price, regular]; };
  assert.deepEqual(await shown(), [2999, 4000]);
  assert.equal(await save({ regular_price: '0' }), 200);
  await setRegularPrices(db); // the owner's 0 stays
  assert.deepEqual(await shown(), [2999, 0]);
  assert.equal(await save({ regular_price: 4000, coming_soon: 1 }), 200);
  assert.deepEqual(await shown(), [null, null]);
  await db.run('DELETE FROM courses WHERE id IN (?, ?)', [id, other.id]);
});

test('the policy pages have a text, and the admin can change it', async () => {
  const v = client(), boss = client();
  await boss('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  assert.match((await v('GET', '/policies/refund')).data.body, /first class/);
  assert.equal((await v('GET', '/policies/toString')).status, 404);
  assert.equal((await v('PUT', '/admin/policies/refund', { body: 'x' })).status, 401);
  for (const body of ['One', 'Two']) assert.equal((await boss('PUT', '/admin/policies/refund', { body })).status, 200);
  assert.equal((await v('GET', '/policies/refund')).data.body, 'Two');
  assert.deepEqual((await boss('GET', '/admin/policies')).data.map((p) => p.slug), ['refund', 'terms', 'privacy']);
  const seo = createSeo(db, env);
  assert.deepEqual([(await seo.info('/refund')).status, (await seo.info('/refund')).hidden], [200, undefined]);
  await db.run('DELETE FROM policies');
});

test('receipts, refunds, the monthly report, scores and reviews', async () => {
  const boss = client(), a = client(), b = client();
  await boss('POST', '/login', { email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD });
  const course = (await boss('POST', '/admin/courses', { title: 'Report Course', price: 1000, published: true, reviews: 50, rating: 5 })).data.id;
  const { slug, reviews } = (await a('GET', '/courses')).data.find((c) => c.id === course);
  assert.equal(reviews, 0, 'stars cannot be typed in');
  const batch = (await boss('POST', '/admin/batches', { course_id: course, name: 'RP1', starts_on: '2099-01-05', class_days: '6', class_time: '19:00', class_minutes: 60, published: true })).data.id;
  const buy = async (c, name, trx) => {
    await c('POST', '/register', { name, email: `${trx}@example.com`, phone: '01755000001', password: 'password123' });
    return (await c('POST', '/orders', pay(course, trx, { batch_id: batch }))).data.id;
  };
  const one = await buy(a, '=1+1 <b>&"A"', 'REPORT01'), two = await buy(b, 'রাকিব', 'REPORT02');
  const idOf = async (c) => (await c('GET', '/me')).data.user.id;
  const [ua, ub] = [await idOf(a), await idOf(b)];

  // Receipt: after approval, and only for the student and the admin
  assert.equal((await a('GET', `/my/receipts/${one}`)).status, 404);
  for (const id of [one, two]) await boss('PUT', `/admin/orders/${id}`, { status: 'approved' });
  const receipt = (await a('GET', `/my/receipts/${one}`)).data;
  assert.deepEqual([receipt.amount, receipt.trx, receipt.batch, receipt.refunded], [1000, 'REPORT01', 'RP1', 0]);
  assert.match(receipt.number, /^IC-20\d\d-\d{5}$/);
  assert.equal((await b('GET', `/my/receipts/${one}`)).status, 404);
  assert.equal((await client()('GET', `/my/receipts/${one}`)).status, 401);
  assert.equal((await boss('GET', `/my/receipts/${one}`)).status, 200);

  // Report and refunds. Other tests sold courses too, so only this course is looked at.
  const month = new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7);
  const line = async (m = month) => (await boss('GET', `/admin/report?month=${m}`)).data.courses.find((c) => c.course === 'Report Course');
  assert.deepEqual(await line(), { course: 'Report Course', sales: 2, paid: 2000, refunded: 0, income: 2000 });
  assert.equal((await a('GET', `/admin/report?month=${month}`)).status, 403);
  assert.equal((await boss('GET', '/admin/report?month=2026-13')).status, 400);
  const refund = (id, body) => boss('PUT', `/admin/orders/${id}/refund`, body);
  for (const amount of ['', -1, 1001, 1.5]) assert.equal((await refund(two, { amount })).status, 400);
  assert.equal((await refund(two, { amount: '400' })).status, 200);
  assert.equal((await b('GET', `/courses/${slug}`)).data.owned, true);
  assert.equal((await line()).income, 1600);
  assert.equal((await refund(two, { amount: '0' })).status, 200);
  assert.equal((await line()).income, 2000);
  assert.equal((await refund(two, { amount: '1000', remove: '1' })).status, 200);
  assert.equal((await b('GET', `/courses/${slug}`)).data.owned, false);
  assert.deepEqual(await line(), { course: 'Report Course', sales: 2, paid: 2000, refunded: 1000, income: 1000 });
  assert.equal((await b('GET', `/my/receipts/${two}`)).data.refunded, 1000);
  await db.run('UPDATE orders SET refunded_at = ? WHERE id = ?', [Date.parse('2030-03-01T00:30:00+06:00'), two]);
  assert.deepEqual([(await line()).income, (await line('2030-03')).income, await line('2030-02')], [2000, -1000, undefined], 'a refund counts in its own month, Bangladesh time');
  await boss('PUT', `/admin/orders/${two}`, { status: 'approved' });
  assert.deepEqual([(await b('GET', `/my/receipts/${two}`)).data.refunded, (await line()).income], [0, 2000]);
  const book = await createReports(db).excel(month);
  assert.equal(book.subarray(0, 4).toString('latin1'), 'PK\x03\x04');
  assert.ok(book.includes('=1+1 &lt;b&gt;&amp;&quot;A&quot;') && book.includes('রাকিব') && !book.includes('<f>'));

  // Scores
  const test = { name: 'Practice 1', skill: 'reading-ac', by: 'correct', taken_on: '2026-12-01' };
  const url = `/admin/batches/${batch}/scores`;
  for (const bad of [{ scores: [] }, { scores: [{ user_id: ua, value: 41 }] }, { by: 'band', scores: [{ user_id: ua, value: 6.3 }] }, { scores: [{ user_id: 1, value: 30 }] }, { skill: 'toString', scores: [{ user_id: ua, value: 30 }] }, { taken_on: '2026-02-31', scores: [{ user_id: ua, value: 30 }] }]) {
    assert.equal((await boss('POST', url, { ...test, ...bad })).status, 400);
  }
  assert.equal((await a('POST', url, test)).status, 403);
  await boss('POST', url, { ...test, name: 'Practice 2', taken_on: '2026-12-08', scores: [{ user_id: ua, value: '30' }] });
  assert.equal((await boss('POST', url, { ...test, scores: [{ user_id: ua, value: '23' }, { user_id: ub, value: '0' }] })).status, 201);
  await boss('POST', url, { ...test, skill: 'writing', name: 'Essay', scores: [{ user_id: ua, value: '6.5' }, { user_id: ub, value: '' }] });
  const mine = (await a('GET', '/my/scores')).data;
  assert.deepEqual(mine.map((s) => [s.name, s.correct, s.band]), [['Practice 1', 23, 6], ['Essay', null, 6.5], ['Practice 2', 30, 7]]);
  assert.deepEqual((await b('GET', '/my/scores')).data.map((s) => s.band), [0]);
  assert.deepEqual((await boss('GET', `/admin/students/${ua}/dashboard`)).data.scores, mine);
  assert.equal((await boss('PUT', `/admin/scores/${mine[0].id}`, { ...test, scores: [{ user_id: ua, value: '27' }] })).status, 200);
  assert.deepEqual([(await a('GET', '/my/scores')).data[0].band, (await b('GET', '/my/scores')).data.length], [6.5, 0]);
  assert.equal((await boss('DELETE', `/admin/scores/${mine[0].id}`)).status, 200);
  assert.equal((await a('GET', '/my/scores')).data.length, 2);
  assert.deepEqual([bandOf('listening', 40), bandOf('listening', 18), bandOf('reading-gt', 30), bandOf('reading-ac', 0)], [9, 5.5, 6, 0]);

  // Reviews: only after the last class, and shown only after the admin says yes
  const write = (c, stars, body = 'The classes were clear.') => c('POST', '/my/reviews', { course_id: course, stars, body });
  assert.equal((await write(a, 5)).status, 403);
  await db.run("UPDATE batches SET starts_on = '2026-01-03', ends_on = '2026-02-01' WHERE id = ?", [batch]);
  assert.equal((await a('GET', '/my/orders')).data[0].batch.over, true);
  assert.equal((await write(client(), 5)).status, 401);
  for (const bad of [0, 6, 4.5]) assert.equal((await write(a, bad)).status, 400);
  assert.equal((await write(a, 5, 'Good')).status, 400);
  assert.equal((await write(a, '5')).status, 201);
  assert.equal((await write(b, 2, 'Too fast for me, sorry.')).status, 201);
  const page = async () => { const { data: c } = await client()('GET', `/courses/${slug}`); return [c.reviews, Number(c.rating), c.reviewList.length]; };
  assert.deepEqual(await page(), [0, 0, 0]);
  const list = (await boss('GET', '/admin/reviews')).data.filter((r) => r.course === 'Report Course');
  assert.equal((await a('PUT', `/admin/reviews/${list[0].id}`, { status: 'approved' })).status, 403);
  for (const r of list) await boss('PUT', `/admin/reviews/${r.id}`, { status: 'approved' });
  assert.deepEqual(await page(), [2, 3.5, 2]);
  const shown = (await client()('GET', '/reviews')).data[0];
  assert.deepEqual(Object.keys(shown).sort(), ['body', 'course', 'created_at', 'id', 'name', 'stars']);
  await write(b, 4, 'Better the second time.');
  assert.deepEqual(await page(), [1, 5, 1], 'a changed review waits again');
  await boss('PUT', `/admin/reviews/${list.find((r) => r.user_id === ua).id}`, { status: 'hidden' });
  assert.deepEqual(await page(), [0, 0, 0]);
});

test('all students can be replaced by test students, and courses and the admin stay', async () => {
  const count = async (sql) => Number((await db.get(`SELECT COUNT(*) AS n FROM ${sql}`)).n);
  const kept = async () => [await count('courses'), await count('batches'), await count('topics'), await count('posts'), await count("users WHERE role = 'admin'")];
  for (const title of ['IELTS Reading Module', 'IELTS Writing  Preparation']) {
    if (!(await db.get('SELECT id FROM courses WHERE title = ?', [title]))) await db.run("INSERT INTO courses (slug, title, summary, description, price) VALUES (?, ?, 'x', 'x', 5)", [`td-${title.length}`, title]);
  }
  const { id } = await db.get("SELECT id FROM courses WHERE title = 'IELTS Reading Module'");
  await db.run("INSERT INTO topics (course_id, title, classes, position) VALUES (?, 'Skimming', 3, 1)", [id]);
  for (const name of ['R12 (Reading Module)', 'R11 (Reading Module)']) await db.run("INSERT INTO batches (course_id, name, starts_on, class_days, class_time, class_minutes) VALUES (?, ?, '2090-01-07', '6,1,3', '19:00', 90)", [id, name]);
  const before = await kept();
  assert.ok((await look(db)).students.length > 0);

  await removeStudents(db);
  assert.deepEqual(await look(db), { students: [], payments: 0, messages: 0, subscribers: 0, attendance: 0 });
  const { password, missing } = await addTestStudents(db);
  assert.deepEqual(missing, ['Listening Mastery Skills']);
  const now = await look(db);
  assert.deepEqual([now.students.length, now.payments], [5, 6]);
  assert.ok(now.students.every((s) => /^012/.test(s.phone) && Date.now() - Date.parse(`${s.created_at.replace(' ', 'T')}Z`) > 8 * 86_400_000));
  assert.equal(await count('crm_queue'), 5);
  assert.equal(await count('sms_queue'), 0);
  assert.ok((await makeClassLists(db)).includes('R12 (Reading Module)'));
  const login = await fetch(`http://localhost:${server.address().port}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: STUDENTS[0].email, password }) });
  assert.equal(login.status, 200);
  await removeStudents(db); // a second time, as before the real start
  assert.equal((await look(db)).payments, 0);
  assert.deepEqual(await kept(), before);
  assert.equal(freshBackup('/no/such/folder', 'website'), null);
});
