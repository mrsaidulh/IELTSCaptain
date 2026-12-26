// Practice tests of a batch and the score of each student. A student only ever gets their own.
import { SKILLS, bandOf, isBand, isCorrect } from '../client/src/bands.js';
import { fail, text } from './validate.js';

export function createScores(db) {
  const find = async (id) => await db.get('SELECT * FROM score_tests WHERE id = ?', [Number(id) || 0]) || fail(404, 'Test not found.');
  const show = (r) => ({ ...r, band: Number(r.band) });

  function read(body, students) {
    const skill = String(body.skill || '');
    if (!Object.hasOwn(SKILLS, skill)) fail(400, 'Please choose what the test was about.');
    const byCorrect = !!SKILLS[skill].table && body.by === 'correct';
    const taken = String(body.taken_on || '');
    if (!/^\d{4}-\d\d-\d\d$/.test(taken) || new Date(`${taken}T00:00:00Z`).toJSON()?.slice(0, 10) !== taken) fail(400, 'Please choose the date of the test.');
    const scores = [];
    for (const { user_id, value } of Array.isArray(body.scores) ? body.scores : []) {
      if (value === '' || value === null || value === undefined) continue; // did not take it
      const s = students.find((x) => x.id === Number(user_id)) || fail(400, 'One of these students is not in this batch.');
      const n = Number(value);
      if (byCorrect ? !isCorrect(n) : !isBand(n)) fail(400, byCorrect ? `${s.name}: write the correct answers from 0 to 40.` : `${s.name}: write a band from 0 to 9, for example 6 or 6.5.`);
      if (!scores.some((x) => x[0] === s.id)) scores.push([s.id, byCorrect ? n : null, byCorrect ? bandOf(skill, n) : n]);
    }
    if (!scores.length) fail(400, 'Please write the score of at least one student.');
    return { row: [text(body, 'name', { max: 120, label: 'Name of the test' }), skill, taken], scores };
  }
  async function put(id, scores) {
    await db.run('DELETE FROM scores WHERE test_id = ?', [id]);
    for (const s of scores) await db.run('INSERT INTO scores (test_id, user_id, correct, band) VALUES (?, ?, ?, ?)', [id, ...s]);
  }
  // Students of the batch now, and those who took a test before they moved to another one
  const students = (batch) => db.all(`SELECT id, name, phone FROM users WHERE id IN (SELECT user_id FROM orders WHERE batch_id = ? AND status = 'approved')
    OR id IN (SELECT s.user_id FROM scores s JOIN score_tests t ON t.id = s.test_id WHERE t.batch_id = ?) ORDER BY name, id`, [batch, batch]);

  return {
    async ofBatch(batch) {
      const tests = await db.all('SELECT id, name, skill, taken_on FROM score_tests WHERE batch_id = ? ORDER BY taken_on DESC, id DESC', [batch]);
      const all = (await db.all('SELECT s.* FROM scores s JOIN score_tests t ON t.id = s.test_id WHERE t.batch_id = ?', [batch])).map(show);
      return { students: await students(batch), tests: tests.map((t) => ({ ...t, scores: all.filter((s) => s.test_id === t.id) })) };
    },
    async add(batch, body) {
      const { row, scores } = read(body, await students(batch));
      const { id } = await db.run('INSERT INTO score_tests (name, skill, taken_on, batch_id) VALUES (?, ?, ?, ?)', [...row, batch]);
      await put(id, scores);
    },
    async change(id, body) {
      const t = await find(id);
      const { row, scores } = read(body, await students(t.batch_id));
      await db.run('UPDATE score_tests SET name = ?, skill = ?, taken_on = ? WHERE id = ?', [...row, t.id]);
      await put(t.id, scores);
    },
    async remove(id) { await db.run('DELETE FROM score_tests WHERE id = ?', [(await find(id)).id]); },
    /** One student's scores, the oldest first */
    of: async (user) => (await db.all(`SELECT t.id, t.name, t.skill, t.taken_on, s.correct, s.band FROM scores s JOIN score_tests t ON t.id = s.test_id
      WHERE s.user_id = ? ORDER BY t.taken_on, t.id`, [user])).map(show),
  };
}
