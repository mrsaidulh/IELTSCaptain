import http from 'node:http';
import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../db.js';
import { createApp } from '../app.js';
import { seed } from '../seed.js';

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
  const batch = { course_id: course.id, name: 'Batch 1', starts_on: '2099-01-05', schedule: 'Sat, 9 PM', seats: 1, published: true,
    join_url: 'https://zoom.example.com/secret', lms_url: 'https://learn.example.com/secret' };
  const { data: b } = await admin('POST', '/admin/batches', batch);
  await admin('POST', '/admin/batches', { ...batch, name: 'Old', starts_on: '2020-01-05' });
  await admin('POST', '/admin/batches', { ...batch, name: 'Closed', published: false });
  assert.equal((await admin('POST', '/admin/batches', { ...batch, starts_on: '2099-02-31' })).status, 400);
  assert.equal((await admin('POST', '/admin/batches', { ...batch, join_url: 'javascript:alert(1)' })).status, 400);

  const s = await student('batch@example.com');
  let page = (await s('GET', '/courses/live-course')).data;
  assert.equal(page.outcomes, 'One\nTwo');
  assert.deepEqual(page.batches, [{ id: b.id, name: 'Batch 1', starts_on: '2099-01-05', schedule: 'Sat, 9 PM', seats_left: 1 }]);

  const order = await s('POST', '/orders', pay(course.id, 'BATCH12345', { batch_id: b.id }));
  assert.equal(order.status, 201);
  page = (await s('GET', '/courses/live-course')).data;
  assert.equal(page.batches[0].seats_left, 0);
  assert.equal(JSON.stringify(page).includes('secret'), false); // not before the payment is approved

  await admin('PUT', `/admin/orders/${order.data.id}`, { status: 'approved' });
  assert.equal((await s('GET', '/courses/live-course')).data.myBatch.join_url, batch.join_url);
  assert.equal((await s('GET', '/my/orders')).data[0].schedule, 'Sat, 9 PM');
  assert.equal(JSON.stringify((await client()('GET', '/courses/live-course')).data).includes('secret'), false);
  assert.equal((await admin('DELETE', `/admin/batches/${b.id}`)).status, 409);

  // The admin can move a student, but not into another course's batch
  const { data: other } = await admin('POST', '/admin/batches', { ...batch, course_id: 2 });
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
      if (up) got.push({ url: req.url, key: req.headers['x-website-key'], ...JSON.parse(body) });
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
  const batch = async (course_id, name) => (await boss('POST', '/admin/batches', { course_id, name, starts_on: '2099-03-01', published: true })).data.id;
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
