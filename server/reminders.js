// SMS about live classes: a reminder before each class if the batch has it switched on, and news when a class
// is cancelled or moved. They go through the same waiting list as the payment SMS, and never carry a class link.
import { startsBetween } from './classTime.js';
import { withPlan } from './plan.js';
import { isDuplicate } from './db.js';

const MINUTE = 60_000;
export const BEFORE = [0, 30, 60, 120, 180]; // minutes before the class, 0 is off

export function createReminders(db, sms) {
  let running = null;
  const students = (batchId) => db.all(`SELECT id, phone FROM users WHERE phone <> '' AND locked = 0
    AND id IN (SELECT user_id FROM orders WHERE batch_id = ? AND status = 'approved') ORDER BY id`, [batchId]);

  async function run(now) {
    const batches = await withPlan(db, await db.all('SELECT * FROM batches WHERE remind_minutes > 0'));
    for (const b of batches) {
      for (const start of startsBetween(b, now, now + b.remind_minutes * MINUTE)) {
        const list = [];
        for (const s of await students(b.id)) {
          try {
            await db.run('INSERT INTO class_reminders (batch_id, starts_at, user_id) VALUES (?, ?, ?)', [b.id, start, s.id]);
            list.push(s.phone);
          } catch (e) { if (!isDuplicate(e)) throw e; } // has it already
        }
        await sms.classNews('reminder', list, { batch: b.name, startsAt: start }, start);
      }
    }
    await db.run('DELETE FROM class_reminders WHERE starts_at < ?', [now - 7 * 24 * 60 * MINUTE]);
  }

  return {
    /** Sends the reminders that are due. Each student gets one for each class, however often this runs. */
    due(now = Date.now()) {
      running ||= run(now).finally(() => { running = null; });
      return running;
    },
    /** kind: cancelled, moved (with oldStart) or back. Returns how many students are told. */
    async tell(kind, batch, startsAt, oldStart) {
      const phones = (await students(batch.id)).map((s) => s.phone);
      await sms.classNews(kind, phones, { batch: batch.name, startsAt, oldStart }, Math.max(startsAt, oldStart || 0));
      return phones.length;
    },
  };
}
