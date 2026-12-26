// Tells the CRM about accounts and payments. Every change is written down first and crossed off only
// when the CRM has answered, so nothing is lost while the CRM is down or restarting.
const MINUTE = 60_000;
const utc = (v) => Date.parse(`${String(v).replace(' ', 'T').replace(/Z$/, '')}Z`) || Date.now();

export function createCrmSync(db, env, crmUrl) {
  const key = (env.CRM_SYNC_KEY || '').trim();
  const base = `${(env.CRM_SYNC_URL || crmUrl).replace(/\/+$/, '')}/api/website`;
  let running = null;
  let again = false;
  let problem = '';

  async function post(path, body) {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Website-Key': key },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new Error(`the CRM answered ${r.status}`);
    return r.json();
  }

  // The student's whole current state goes each time, so an old message can never undo a newer one.
  async function send(userId, ad) {
    const user = await db.get("SELECT id, name, email, phone, created_at FROM users WHERE id = ? AND role = 'student'", [userId]);
    if (!user) return;
    const orders = await db.all(`SELECT o.id, o.amount, o.method, o.trx_id, o.status, o.created_at, c.title
      FROM orders o JOIN courses c ON c.id = o.course_id WHERE o.user_id = ? ORDER BY o.id`, [userId]);
    // With the batch of the payment if there is one, because the admin can change that
    const interests = await db.all(`SELECT c.title, b.name, b.starts_on FROM course_interests i JOIN courses c ON c.id = i.course_id
      LEFT JOIN batches b ON b.id = COALESCE((SELECT o.batch_id FROM orders o WHERE o.user_id = i.user_id AND o.course_id = i.course_id
        AND o.status <> 'rejected' ORDER BY o.id DESC LIMIT 1), i.batch_id)
      WHERE i.user_id = ? ORDER BY i.created_at, i.course_id`, [userId]);
    await post('/sync', {
      student: { id: user.id, name: user.name, email: user.email, phone: user.phone, createdAt: utc(user.created_at) },
      ad,
      interests: interests.map((i) => ({ course: i.title, batch: i.name ? `${i.name} (${i.starts_on})` : '' })),
      orders: orders.map((o) => ({
        id: o.id, course: o.title, amount: o.amount, method: o.method, trxId: o.trx_id, status: o.status, createdAt: utc(o.created_at),
      })),
    });
  }

  /** People who want to hear when a locked course opens */
  async function sendCourseWaiters() {
    const list = await db.all('SELECT w.id, w.name, w.phone, w.ad, w.created_at, c.title FROM course_waiters w JOIN courses c ON c.id = w.course_id WHERE w.sent = 0 ORDER BY w.id');
    for (const w of list) {
      await post('/waiting', { name: w.name, phone: w.phone, ad: w.ad, course: w.title, createdAt: Number(w.created_at) });
      await db.run('UPDATE course_waiters SET sent = 1 WHERE id = ?', [w.id]);
    }
  }

  async function sendWaiting() {
    const waiting = await db.all('SELECT user_id, MAX(id) AS last, MAX(ad) AS ad FROM crm_queue GROUP BY user_id ORDER BY last');
    let failed = '';
    let inARow = 0;
    for (const w of waiting) {
      try {
        await send(w.user_id, w.ad);
        // A change made while this was being sent has a higher id and stays in the queue.
        await db.run('DELETE FROM crm_queue WHERE user_id = ? AND id <= ?', [w.user_id, w.last]);
        inARow = 0;
      } catch (e) {
        failed = e.cause?.code || e.message;
        if (++inARow === 3) break; // the CRM is down, not one student's problem
      }
    }
    try { await sendCourseWaiters(); } catch (e) { failed ||= e.cause?.code || e.message; }
    if (failed && failed !== problem) console.error('Could not update the CRM, trying again every minute:', failed);
    problem = failed;
  }

  function flush() {
    if (!key) return Promise.resolve();
    if (running) { again = true; return running; }
    running = (async () => {
      do { again = false; await sendWaiting(); } while (again);
    })().catch((e) => { problem = e.message; console.error('CRM queue:', e.message); }).finally(() => { running = null; });
    return running;
  }

  if (key) {
    flush();
    setInterval(flush, MINUTE).unref();
  }

  return {
    flush,
    connected: !!key,
    sendPaymentSms: (sms) => post('/payment-sms', sms),
    sendClassSms: (sms) => post('/class-sms', sms),
    /** The CRM has the SMS gateway. On this computer it only pretends, so the code is written here instead. */
    async sendResetCode(phone, code, purpose = 'password') {
      if (!key) throw new Error('CRM_SYNC_KEY is not set, so no SMS can be sent');
      const { simulated } = await post('/reset-sms', { phone, code, purpose });
      if (simulated && env.NODE_ENV !== 'production') console.log(`Code for ${phone} (${purpose}): ${code}`);
    },
    /** Never fails and never waits for the CRM, so a CRM problem cannot stop a student. */
    async changed(userId, ad = '') {
      if (!key) return;
      try {
        await db.run('INSERT INTO crm_queue (user_id, ad) VALUES (?, ?)', [userId, String(ad).slice(0, 500)]);
      } catch (e) {
        console.error('CRM queue:', e.message);
      }
      flush();
    },
    async all() {
      await db.run("INSERT INTO crm_queue (user_id, ad) SELECT id, '' FROM users WHERE role = 'student'");
      flush();
    },
    async status() {
      const { n } = await db.get('SELECT COUNT(DISTINCT user_id) AS n FROM crm_queue');
      return { connected: !!key, waiting: Number(n), problem };
    },
  };
}
