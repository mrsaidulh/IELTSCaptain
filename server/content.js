// Copies courses, class materials and batches from one copy of the website to another, such as from the
// owner's PC to the live site. Students, payments, reviews and class links never travel, and nothing is deleted.
import { scheduleText } from './classTime.js';
import { EDITABLE, fail, readRow } from './validate.js';

const cols = (table, except) => EDITABLE[table].map(([c]) => c).filter((c) => !except.includes(c));
const COURSE = cols('courses', ['rating', 'reviews']); // reviews belong to the site they were written on
const LESSON = cols('lessons', ['course_id']);
const TOPIC = cols('topics', ['course_id']);
const BATCH = cols('batches', ['course_id', 'join_url']);
const same = (s) => String(s).trim().replace(/\s+/g, ' ').toLowerCase();
const pick = (row, names) => Object.fromEntries(names.map((c) => [c, row[c]]));

/** The checked values of one row, by column name. */
const read = (table, row, names, extra = {}) => {
  const values = readRow(table, { ...row, ...extra });
  return pick(Object.fromEntries(EDITABLE[table].map(([c], i) => [c, values[i]])), names);
};
const list = (v, max) => {
  if (v === undefined) return [];
  if (!Array.isArray(v) || v.length > max || v.some((x) => !x || typeof x !== 'object')) fail(400, 'This is not a course file from this website.');
  return v;
};

export async function exportContent(db) {
  const courses = await db.all('SELECT * FROM courses ORDER BY id');
  for (const [i, c] of courses.entries()) {
    courses[i] = {
      ...pick(c, COURSE),
      lessons: (await db.all('SELECT * FROM lessons WHERE course_id = ? ORDER BY position, id', [c.id])).map((l) => pick(l, LESSON)),
      topics: (await db.all('SELECT * FROM topics WHERE course_id = ? ORDER BY position, id', [c.id])).map((t) => pick(t, TOPIC)),
      batches: (await db.all('SELECT * FROM batches WHERE course_id = ? ORDER BY id', [c.id])).map((b) => pick(b, BATCH)),
    };
  }
  return { kind: 'ielts-captain-courses', courses };
}

/** Says what a file would change. With apply, it also changes it. */
export async function importContent(db, { file, apply, hideOthers }) {
  if (file?.kind !== 'ielts-captain-courses') fail(400, 'This is not a course file from this website.');
  // Everything is checked before the first change
  const wanted = list(file.courses, 100).map((c) => ({
    ...read('courses', c, COURSE),
    lessons: list(c.lessons, 500).map((l) => read('lessons', l, LESSON)),
    topics: list(c.topics, 200).map((t) => read('topics', t, TOPIC)),
    // Example batches come in closed, so nobody can pay for a made-up class time
    batches: list(c.batches, 200).map((b) => read('batches', b, BATCH, /\(example\)/i.test(b.name) ? { published: false } : {})),
  }));
  if (!wanted.length) fail(400, 'There are no courses in this file.');

  const insert = (table, row) => db.run(`INSERT INTO ${table} (${Object.keys(row).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
  const here = await db.all('SELECT * FROM courses');
  const slugs = new Set(here.map((c) => c.slug));
  const freeSlug = (c) => {
    const base = slugs.has(c.slug) ? readRow('courses', { ...c, slug: '' })[0] : c.slug;
    let slug = base;
    for (let n = 2; slugs.has(slug); n += 1) slug = `${base}-${n}`;
    slugs.add(slug);
    return slug;
  };

  const report = [];
  const kept = new Set();
  for (const { lessons, topics, batches, ...course } of wanted) {
    // The title decides: a renamed course is a new course here, so nobody's paid course turns into another one.
    const old = here.find((c) => !kept.has(c.id) && same(c.title) === same(course.title));
    let id = old?.id;
    if (old) {
      kept.add(id);
      delete course.slug; // old links keep working
      if (apply) await db.run(`UPDATE courses SET ${Object.keys(course).map((c) => `${c} = ?`).join(', ')} WHERE id = ?`, [...Object.values(course), id]);
    } else {
      course.slug = freeSlug(course);
      if (apply) ({ id } = await insert('courses', { ...course, rating: 0, reviews: 0 }));
    }
    const has = async (table, col) => new Set((old ? await db.all(`SELECT ${col} AS name FROM ${table} WHERE course_id = ?`, [old.id]) : []).map((r) => same(r.name)));
    const oldLessons = await has('lessons', 'title');
    const oldTopics = await has('topics', 'title');
    const oldBatches = await has('batches', 'name');
    const newLessons = lessons.filter((l) => !oldLessons.has(same(l.title)));
    const newTopics = topics.filter((t) => !oldTopics.has(same(t.title)));
    const newBatches = batches.filter((b) => !oldBatches.has(same(b.name)));
    if (apply) {
      for (const l of newLessons) await insert('lessons', { course_id: id, ...l });
      for (const t of newTopics) await insert('topics', { course_id: id, ...t });
      for (const b of newBatches) await insert('batches', { course_id: id, ...b, schedule: scheduleText(b) });
    }
    report.push({ title: course.title, isNew: !old, lessons: newLessons.length, topics: newTopics.length, batches: newBatches.map((b) => ({ name: b.name, open: !!b.published })) });
  }
  const others = here.filter((c) => !kept.has(c.id) && c.published);
  if (apply && hideOthers) for (const c of others) await db.run('UPDATE courses SET published = 0 WHERE id = ?', [c.id]);
  return { courses: report, others: others.map((c) => c.title) };
}
