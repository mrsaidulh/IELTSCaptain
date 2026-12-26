// The class list of each batch: which topic is taught on which date. The topics belong to the course, so
// every batch of it teaches the same ones on its own days. A batch without a list just repeats every week.
import { classEnd, currentClass, linkOf, nextDates } from './classTime.js';
import { fail } from './validate.js';

/** Adds the class list to batches, oldest class first, each class with its name such as "Skimming 2". */
export async function withPlan(db, batches) {
  const rows = batches.length ? await db.all(`SELECT p.*, t.title AS topic FROM planned_classes p LEFT JOIN topics t ON t.id = p.topic_id
    WHERE p.batch_id IN (${batches.map(() => '?').join(', ')}) ORDER BY p.starts_at, p.id`, batches.map((b) => b.id)) : [];
  return batches.map((b) => {
    const classes = rows.filter((c) => c.batch_id === b.id);
    const total = (id) => classes.filter((c) => c.topic_id === id && !c.cancelled).length;
    const seen = {};
    for (const c of classes) {
      c.starts_at = Number(c.starts_at);
      if (c.topic) {
        c.number = c.cancelled ? 0 : (seen[c.topic_id] = (seen[c.topic_id] || 0) + 1);
        c.name = c.topic + (c.number && total(c.topic_id) > 1 ? ` ${c.number}` : '');
      } else {
        c.name = c.title || 'Extra class';
      }
    }
    return { ...b, classes };
  });
}

export const topicsOf = (db, courseId) => db.all('SELECT id, title, classes, about FROM topics WHERE course_id = ? ORDER BY position, id', [courseId]);

/** What a student may know about the classes: never a link, only whether there is one. */
export const forStudent = (b, now = Date.now()) => {
  const next = currentClass(b, now);
  return b.classes.map((c) => ({
    id: c.id, name: c.name, topic_id: c.topic_id, starts_at: c.starts_at, ends_at: classEnd(c), cancelled: !!c.cancelled,
    over: classEnd(c) <= now, open: c === next && linkOf.open(c, now), hasLink: !!(c.join_url || b.join_url),
  }));
};

export function createPlan(db, { checkLink }) {
  const insert = (batch, c) => db.run('INSERT INTO planned_classes (batch_id, topic_id, title, starts_at, minutes, join_url, cancelled) VALUES (?, ?, ?, ?, ?, ?, 0)',
    [batch, c.topic_id, c.title || '', c.starts_at, c.minutes, c.join_url || '']);
  const overlaps = (a, b) => a.starts_at < classEnd(b) && b.starts_at < classEnd(a);
  const load = async (id) => (await withPlan(db, await db.all('SELECT * FROM batches WHERE id = ?', [id])))[0] || fail(404, 'Batch not found.');
  const find = async (id) => {
    const row = await db.get('SELECT batch_id FROM planned_classes WHERE id = ?', [id]) || fail(404, 'Class not found.');
    const b = await load(row.batch_id);
    return { b, c: b.classes.find((x) => x.id === id) };
  };
  const notOver = (c) => { if (classEnd(c) <= Date.now()) fail(409, 'This class is over. Correct it under Attendance instead.'); };
  const free = (b, c, id) => {
    const other = b.classes.find((x) => x.id !== id && !x.cancelled && overlaps(x, c));
    if (other) fail(409, `This batch already has a class at that time: ${other.name}.`);
  };

  async function read(b, body, old) {
    const typed = String(body.starts ?? '');
    const starts_at = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(typed) ? Date.parse(`${typed}:00+06:00`) : NaN; // Bangladesh time
    if (!starts_at) fail(400, 'Please choose the date and time.');
    if (starts_at !== old?.starts_at && (starts_at < Date.now() || old?.starts_at <= Date.now())) fail(400, old && old.starts_at <= Date.now() ? 'This class has started, so its time cannot change.' : 'Please choose a time that is still to come.');
    const minutes = Number(body.minutes);
    if (!Number.isInteger(minutes) || minutes < 15 || minutes > 600) fail(400, 'Please enter how long the class is, from 15 to 600 minutes.');
    const topic_id = Number(body.topic_id) || 0;
    if (topic_id && !await db.get('SELECT id FROM topics WHERE id = ? AND course_id = ?', [topic_id, b.course_id])) fail(400, 'That topic belongs to another course.');
    const join_url = String(body.join_url ?? '').trim();
    if (join_url && (!/^https:\/\/\S+$/.test(join_url) || join_url.length > 500)) fail(400, 'Paste the full class link. It starts with https://');
    const c = { topic_id, title: topic_id ? '' : String(body.title ?? '').trim().slice(0, 190), starts_at, minutes, join_url };
    free(b, c, old?.id);
    await checkLink(b.id, join_url);
    return c;
  }
  // One link for all the classes of a topic that are not over yet
  const spread = async (b, c, body) => {
    if (body.same_topic && c.topic_id) await db.run('UPDATE planned_classes SET join_url = ? WHERE batch_id = ? AND topic_id = ? AND starts_at + minutes * 60000 > ?', [c.join_url, b.id, c.topic_id, Date.now()]);
  };

  return {
    load,
    /** Whether the list teaches other topics, or a topic more or less often, than the course says */
    differs(b, topics) {
      const planned = (id) => b.classes.filter((c) => c.topic_id === id && !c.cancelled).length;
      return b.classes.length > 0 && topics.some((t) => planned(t.id) !== t.classes);
    },
    /** Makes the list, or makes the classes that did not start yet again. What is over, cancelled or extra stays. */
    async build(id) {
      const now = Date.now();
      const b = await load(id);
      const topics = await topicsOf(db, b.course_id);
      if (!topics.length) fail(400, 'Add the topics of this course first: Courses, then Topics.');
      if (!b.class_days || !b.class_time) fail(400, 'Choose the class days and time of this batch first.');
      const kept = b.classes.filter((c) => c.starts_at <= now || c.cancelled || !c.topic_id);
      const old = b.classes.filter((c) => !kept.includes(c));
      const wanted = topics.flatMap((t) => {
        const done = kept.filter((c) => c.topic_id === t.id && !c.cancelled).length;
        return Array.from({ length: Math.max(0, t.classes - done) }, (_, i) => ({
          topic_id: t.id, minutes: b.class_minutes, join_url: old.find((c) => c.topic_id === t.id && c.number === done + i + 1)?.join_url,
        }));
      });
      const dates = nextDates(b, now, wanted.length, (starts_at) => kept.some((c) => overlaps(c, { starts_at, minutes: b.class_minutes })));
      for (const c of old) await db.run('DELETE FROM planned_classes WHERE id = ?', [c.id]);
      for (const [i, c] of wanted.entries()) await insert(id, { ...c, starts_at: dates[i] });
    },
    async add(id, body) {
      const b = await load(id);
      const c = await read(b, body);
      await insert(id, c);
      await spread(b, c, body);
      return { batch: id, url: c.join_url };
    },
    async change(id, body) {
      const { b, c: old } = await find(id);
      notOver(old);
      const c = await read(b, body, old);
      await db.run('UPDATE planned_classes SET topic_id = ?, title = ?, starts_at = ?, minutes = ?, join_url = ? WHERE id = ?', [c.topic_id, c.title, c.starts_at, c.minutes, c.join_url, id]);
      await spread(b, c, body);
      return { batch: b.id, url: c.join_url, before: b, startsAt: c.starts_at, oldStart: old.starts_at };
    },
    /** No class on this day. With shift, its topic and all later ones move to the next class, and one class comes at the end. */
    async cancel(id, { cancelled, shift }) {
      const { b, c } = await find(id);
      notOver(c);
      if (!cancelled) free(b, c, id);
      else if (shift && c.topic_id && !c.cancelled) {
        const row = [c, ...b.classes.filter((x) => x.topic_id && !x.cancelled && x.starts_at > c.starts_at)];
        const last = row.at(-1);
        const [starts_at] = nextDates(b, last.starts_at, 1, (at) => b.classes.some((x) => overlaps(x, { starts_at: at, minutes: b.class_minutes })));
        await insert(b.id, { ...last, starts_at, minutes: b.class_minutes });
        for (let i = row.length - 1; i > 0; i -= 1) await db.run('UPDATE planned_classes SET topic_id = ?, join_url = ? WHERE id = ?', [row[i - 1].topic_id, row[i - 1].join_url, row[i].id]);
      }
      await db.run('UPDATE planned_classes SET cancelled = ? WHERE id = ?', [cancelled ? 1 : 0, id]);
      return { batch: b, startsAt: c.starts_at, changed: !!c.cancelled !== cancelled };
    },
    /** Before a topic is deleted: its finished classes keep the name, and coming classes stop the deleting. */
    async dropTopic(id) {
      const rows = await db.all('SELECT DISTINCT batch_id AS id FROM planned_classes WHERE topic_id = ?', [id]);
      const batches = await withPlan(db, rows);
      for (const b of batches) {
        if (b.classes.some((c) => c.topic_id === id && classEnd(c) > Date.now())) fail(409, `This topic has coming classes in ${(await load(b.id)).name}. Change those classes to another topic first.`);
      }
      for (const c of batches.flatMap((b) => b.classes).filter((x) => x.topic_id === id)) await db.run('UPDATE planned_classes SET title = ?, topic_id = 0 WHERE id = ?', [c.name, c.id]);
    },
    /** What a student would miss by moving to a batch: the classes it had already that the student never came to. */
    async moveWarning(userId, batchId) {
      const b = await load(batchId);
      const now = Date.now();
      const had = await db.all(`SELECT s.topic_id, COUNT(*) AS n FROM attendance a JOIN class_sessions s ON s.id = a.session_id JOIN batches x ON x.id = s.batch_id
        WHERE a.user_id = ? AND a.status <> 'absent' AND s.cancelled = 0 AND s.topic_id > 0 AND x.course_id = ? GROUP BY s.topic_id`, [userId, b.course_id]);
      const missed = (await topicsOf(db, b.course_id)).map((t) => ({
        title: t.title,
        n: b.classes.filter((c) => c.topic_id === t.id && !c.cancelled && classEnd(c) <= now).length - Number(had.find((h) => h.topic_id === t.id)?.n || 0),
      })).filter((t) => t.n > 0);
      if (!missed.length) return '';
      const next = currentClass(b, now);
      return `${b.name} ${next ? `is now at: ${next.name}` : 'has finished its classes'}. This student has not had: ${missed.map((t) => `${t.title} (${t.n} ${t.n === 1 ? 'class' : 'classes'})`).join(', ')}.`;
    },
  };
}
