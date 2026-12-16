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
