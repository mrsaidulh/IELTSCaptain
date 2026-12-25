// "npm run fix-samples" replaces the sample text and sample reviews this website started with.
// It changes a box only while the sample is still in it, so the owner's own text is never touched.
// Safe to run again. "npm run fix-samples -- --show" only says what it would change.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { courseDraft } from '../client/src/courseDraft.js';
import { openDb } from './db.js';
import { LESSONS } from './seed.js';

const LIVE = 'All classes are live and online, so you can ask your teacher questions.';
const OWN_PACE = 'You will study at your own pace with step-by-step lessons, and your progress is saved so you always know what comes next.';
const FULL = 'IELTS Full Preparation is a comprehensive course designed to equip you with the skills.';
const BASIC = 'Start from the basics and learn to speak, listen and write in everyday English.';
const GROUP = 'Prepare for all four IELTS modules together with a group of motivated learners.';
const GRAMMAR = 'Build the advanced grammar, vocabulary and fluency that higher band scores ask for.';
const four = 'Prepare for all four parts of IELTS in live online classes: Listening, Reading, Writing and Speaking.';
const writing = 'Learn IELTS Writing in 12 live online classes. Plan and write clear answers for Task 1 and Task 2.';
const listening = 'Learn IELTS Listening in 12 live online classes. Predict answers, follow the speakers and avoid common traps.';
const reading = 'Learn IELTS Reading in 12 live online classes over 4 weeks, from the basics to the advanced question types.';

// course title: { column: [the sample, the new text] }
const TEXT = {
  'IELTS Full Preparation': { summary: [FULL, four], description: [`${FULL} ${OWN_PACE}`, `${four}\n\n${LIVE}`] },
  'Advanced English with Confidence': { description: [`${GRAMMAR} ${OWN_PACE}`, `${GRAMMAR}\n\n${LIVE}`] },
  'IELTS Writing Preparation': {
    summary: [FULL, writing],
    description: ['IELTS Full Preparation covers all four parts of the test: Listening, Reading, Writing and Speaking. All classes are live and online, so you can ask your teacher questions. You practise with exercises and tests between classes.',
      `This course is only for the Writing part of IELTS. You learn how to plan and write Task 1 and Task 2.\n\n${LIVE}`],
    outcomes: [courseDraft.outcomes, 'Understand the format and timing of the Writing test\nPlan and write a clear Task 1 answer\nPlan and write a clear Task 2 essay\nLink your ideas and avoid common mistakes\nKnow what examiners look for in Writing'],
    syllabus: [courseDraft.syllabus, 'Task 1\nPlanning your answer\nDescribing information\n\nTask 2\nPlanning your essay\nOpinions and examples\n\nBetter writing\nLinking ideas\nAvoiding common mistakes'],
  },
  'Listening Mastery Skills': { summary: [BASIC, listening], description: [`${BASIC} ${OWN_PACE}`, `${listening}\n\n${LIVE}`], duration: ['12 live classess', '12 live classes'] },
  'IELTS Reading Module': { summary: [GROUP, reading], description: [`${GROUP} ${OWN_PACE}`, `${reading}\n\n${LIVE}`], syllabus: ['Later Discus', ''] },
};
const same = (s) => String(s || '').trim().replace(/\s+/g, ' ');

/** Returns one line for each change. With apply, it also makes them. */
export async function fixSamples(db, { apply = false } = {}) {
  const report = [];
  for (const c of await db.all('SELECT * FROM courses ORDER BY id')) {
    const change = {};
    for (const [col, [old, text]] of Object.entries(TEXT[same(c.title)] || {})) if (same(c[col]) === same(old)) change[col] = text;
    if (Number(c.rating) === 5 && c.reviews === 89) Object.assign(change, { rating: 0, reviews: 0 });
    const cols = Object.keys(change);
    if (cols.length && apply) await db.run(`UPDATE courses SET ${cols.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, [...Object.values(change), c.id]);
    const old = (await db.all('SELECT id, title, content, video_url FROM lessons WHERE course_id = ?', [c.id]))
      .filter((l) => !l.video_url && LESSONS.some(([title, content]) => l.title === title && same(l.content) === same(content)));
    if (apply) for (const l of old) await db.run('DELETE FROM lessons WHERE id = ?', [l.id]);
    const parts = [cols.length && `new ${cols.join(', ')}`, old.length && `${old.length} sample materials removed`].filter(Boolean);
    if (parts.length) report.push(`${same(c.title)}: ${parts.join('; ')}`);
  }
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const envFile = path.join(import.meta.dirname, '..', '.env');
  if (fs.existsSync(envFile)) process.loadEnvFile(envFile);
  const apply = !process.argv.includes('--show');
  const db = await openDb(process.env);
  const report = await fixSamples(db, { apply });
  await db.close();
  console.log(report.length ? `${apply ? 'Changed' : 'Would change'}:\n${report.map((r) => `  ${r}`).join('\n')}` : 'No sample content left. Nothing to change.');
}
