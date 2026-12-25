import bcrypt from 'bcryptjs';

const COURSES = [
  ['ielts-full-preparation', 'IELTS Full Preparation', 'IELTS Full Preparation is a comprehensive course designed to equip you with the skills.'],
  ['advanced-english-with-confidence', 'Advanced English with Confidence', 'Build the advanced grammar, vocabulary and fluency that higher band scores ask for.'],
  ['basic-english-communication', 'Basic English Communication', 'Start from the basics and learn to speak, listen and write in everyday English.'],
  ['ielts-full-preparation-group-class', 'IELTS Full Preparation (Group Class)', 'Prepare for all four IELTS modules together with a group of motivated learners.'],
];
export const LESSONS = [
  ['Course introduction', 'Welcome to the course. In this lesson you will learn how the course is organised and how to plan your weekly study time.', 1],
  ['Understanding the four IELTS modules', 'IELTS tests Listening, Reading, Writing and Speaking. Each module receives a band from 0 to 9, and the overall band is the average of the four.', 0],
  ['Reading: skimming and scanning', 'Skim a passage first for its main idea, then scan for names, dates and key terms when you answer the questions.', 0],
  ['Writing Task 2: planning your essay', 'Spend about five minutes planning. Decide your position, choose two main ideas, and note one example for each.', 0],
];
const POSTS = [
  ['how-the-ielts-band-score-works', 'How the IELTS Band Score Works', 'A simple explanation of how your overall band is calculated.', '/images/course-4.webp',
    'Each of the four modules (Listening, Reading, Writing and Speaking) is given a band from 0 to 9.\n\nYour overall band is the average of those four scores, rounded to the nearest half band. An average ending in .25 goes up to the next half band, and one ending in .75 goes up to the next whole band.\n\nFor example, 6.5, 6.5, 5.0 and 7.0 average 6.25, which gives an overall band of 6.5.'],
  ['five-habits-for-better-ielts-speaking', 'Five Habits for Better IELTS Speaking', 'Small daily habits that make the speaking test feel natural.', '/images/course-2.webp',
    '1. Speak English aloud for ten minutes every day, even alone.\n\n2. Record yourself and listen for long pauses and repeated words.\n\n3. Give a reason and an example with every answer.\n\n4. Learn phrases, not single words.\n\n5. Practise Part 2 with a timer: one minute to prepare and up to two minutes to speak.'],
];
const WORDS = [
  ['abundant', 'adjective', 'Environment', 'existing in large amounts; more than enough', 'The region has abundant natural resources.'],
  ['alleviate', 'verb', 'Society', 'to make a problem or pain less severe', 'Better public transport would alleviate traffic congestion.'],
  ['commute', 'verb', 'Work', 'to travel regularly between home and work', 'Many people commute for over an hour every day.'],
  ['compulsory', 'adjective', 'Education', 'that must be done because of a rule or law', 'Primary education is compulsory in most countries.'],
  ['curriculum', 'noun', 'Education', 'the subjects taught in a school or course', 'Coding has been added to the national curriculum.'],
  ['detrimental', 'adjective', 'Health', 'causing harm or damage', 'A lack of sleep is detrimental to your health.'],
  ['drawback', 'noun', 'General', 'a disadvantage or problem', 'The main drawback of the plan is its cost.'],
  ['innovative', 'adjective', 'Technology', 'using new ideas or methods', 'The company is known for its innovative products.'],
  ['mitigate', 'verb', 'Environment', 'to make something less harmful or serious', 'Planting trees can help mitigate climate change.'],
  ['obsolete', 'adjective', 'Technology', 'no longer used because something newer exists', 'Smartphones have made many devices obsolete.'],
  ['remuneration', 'noun', 'Work', 'payment for work or services', 'Employees expect fair remuneration for overtime.'],
  ['sedentary', 'adjective', 'Health', 'involving a lot of sitting and little exercise', 'A sedentary lifestyle increases the risk of disease.'],
];

export async function seed(db, env) {
  if (env.ADMIN_EMAIL && env.ADMIN_PASSWORD) {
    const mail = env.ADMIN_EMAIL.toLowerCase();
    if (!(await db.get('SELECT id FROM users WHERE email = ?', [mail]))) {
      await db.run("INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, 'admin')",
        ['Admin', mail, await bcrypt.hash(env.ADMIN_PASSWORD, 10)]);
    }
  }
  const empty = async (t) => Number((await db.get(`SELECT COUNT(*) AS n FROM ${t}`)).n) === 0;

  if (await empty('courses')) {
    for (const [i, [slug, title, summary]] of COURSES.entries()) {
      const { id } = await db.run(
        `INSERT INTO courses (slug, title, instructor, modules, summary, description, price, image, rating, reviews)
         VALUES (?, ?, 'Saidul Hasan', 0, ?, ?, 14999, ?, 0, 0)`,
        [slug, title, summary, `${summary}\n\nAll classes are live and online, so you can ask your teacher questions. You practise with exercises and tests between classes.`, `/images/course-${i + 1}.webp`]);
      for (const [p, [t, c, preview]] of LESSONS.entries()) {
        await db.run('INSERT INTO lessons (course_id, title, position, content, is_preview) VALUES (?, ?, ?, ?, ?)', [id, t, p + 1, c, preview]);
      }
    }
  }
  if (await empty('posts')) {
    for (const p of POSTS) await db.run('INSERT INTO posts (slug, title, summary, image, body) VALUES (?, ?, ?, ?, ?)', p);
  }
  if (await empty('vocabulary')) {
    for (const w of WORDS) await db.run('INSERT INTO vocabulary (word, type, topic, meaning, example) VALUES (?, ?, ?, ?, ?)', w);
  }
}
