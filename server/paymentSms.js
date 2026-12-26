// SMS about payments: to the owner when one arrives, to the student when it is checked. And about live classes.
// Each one waits in a table until the CRM has sent it, so none is lost while the CRM restarts.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const TRIES = 10;
const ALERTS_A_DAY = 50; // someone sending made-up payments must not empty the SMS balance

export function createPaymentSms(db, crmSync) {
  let running = null;
  let again = false;

  async function sendWaiting() {
    const waiting = await db.all('SELECT id, kind, body, expires_at FROM sms_queue WHERE sent = 0 AND tries < ? AND created_at > ? ORDER BY id', [TRIES, Date.now() - DAY]);
    for (const { id, kind, body, expires_at } of waiting) {
      if (expires_at > 0 && expires_at < Date.now()) continue; // the class has started
      try {
        await (kind === 'class' ? crmSync.sendClassSms : crmSync.sendPaymentSms)(JSON.parse(body));
      } catch (e) {
        // No answer in time: it may well have been sent, and a second copy costs money and confuses people.
        if (e.name !== 'TimeoutError') {
          await db.run('UPDATE sms_queue SET tries = tries + 1 WHERE id = ?', [id]);
          console.error('SMS not sent:', e.cause?.code || e.message);
          continue;
        }
      }
      await db.run('UPDATE sms_queue SET sent = 1 WHERE id = ?', [id]);
    }
  }

  function flush() {
    if (running) { again = true; return running; }
    running = (async () => {
      do { again = false; await sendWaiting(); } while (again);
    })().catch((e) => console.error('SMS queue:', e.message)).finally(() => { running = null; });
    return running;
  }
  if (crmSync.connected) {
    flush();
    setInterval(flush, MINUTE).unref();
  }

  /** Never fails, so an SMS problem cannot stop a payment. */
  async function add(kind, phone, orderId) {
    if (!crmSync.connected || !phone) return;
    try {
      const o = await db.get(`SELECT o.amount, o.method, o.trx_id, u.name, u.email, c.title FROM orders o
        JOIN users u ON u.id = o.user_id JOIN courses c ON c.id = o.course_id WHERE o.id = ?`, [orderId]);
      const now = Date.now();
      await db.run('DELETE FROM sms_queue WHERE created_at < ?', [now - 7 * DAY]);
      if (kind === 'new') {
        const { n } = await db.get("SELECT COUNT(*) AS n FROM sms_queue WHERE kind = 'new' AND created_at > ?", [now - DAY]);
        if (Number(n) >= ALERTS_A_DAY) return;
      }
      const body = { kind, phone, name: o.name, email: o.email, course: o.title, amount: o.amount, method: o.method, trxId: o.trx_id };
      await db.run('INSERT INTO sms_queue (kind, body, created_at) VALUES (?, ?, ?)', [kind, JSON.stringify(body), now]);
      flush();
    } catch (e) {
      console.error('SMS queue:', e.message);
    }
  }

  const owner = () => db.get("SELECT id, phone FROM users WHERE role = 'admin' ORDER BY id LIMIT 1");
  return {
    async newPayment(orderId) { await add('new', (await owner())?.phone, orderId); },
    /** kind: approved, rejected, or added (an account made by the admin, still without a password) */
    toStudent: add,
    /** The same news about one class for many students. It is not sent any more after `until`. */
    async classNews(kind, phones, about, until) {
      if (!crmSync.connected) return;
      for (const phone of phones) {
        await db.run('INSERT INTO sms_queue (kind, body, created_at, expires_at) VALUES (?, ?, ?, ?)', ['class', JSON.stringify({ kind, phone, ...about }), Date.now(), until]);
      }
      if (phones.length) flush();
    },
    async status() {
      const { n } = await db.get('SELECT COUNT(*) AS n FROM sms_queue WHERE sent = 0 AND created_at > ? AND (tries >= ? OR created_at < ? OR (expires_at > 0 AND expires_at < ?))',
        [Date.now() - 7 * DAY, TRIES, Date.now() - DAY, Date.now()]);
      return { connected: crmSync.connected, phone: (await owner())?.phone || '', failed: Number(n) };
    },
    async setPhone(phone) { await db.run("UPDATE users SET phone = ? WHERE id = ?", [phone, (await owner()).id]); },
  };
}
