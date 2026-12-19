// The landing page for the free webinar. Title, date and time come from the CRM.
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaCheck } from 'react-icons/fa6';
import { useApi } from '../api.js';
import { LeadForm } from '../LeadForm.jsx';
import { site } from '../site.js';
import { Dashes } from '../ui.jsx';
import { when } from '../webinar.js';

// What each module's page says. Change these texts to match what you teach in the class.
const MODULES = {
  Reading: {
    head: 'Stop running out of time in IELTS Reading',
    learn: ['Find the right paragraph without reading every line', 'Tell False and Not Given apart',
      'Match headings to paragraphs', 'Plan 60 minutes for 3 passages and 40 questions'],
    quiz: {
      text: 'The library opened in 1990 and was extended in 2005.',
      ask: 'The extension cost more than the original building.',
      options: ['True', 'False', 'Not Given'], answer: 2,
      why: 'The text gives two dates but says nothing about cost. It would be False only if the text said the opposite.',
    },
  },
  Writing: {
    head: 'Know what the examiner wants in your IELTS essay',
    learn: ['What the four marking criteria mean', 'Plan a Task 2 essay in five minutes',
      'Write a clear Task 1 overview', 'Fix the grammar and linking mistakes that lower a score'],
    quiz: {
      text: 'Task 2 topic: Are online classes good for students?',
      ask: 'Which sentence works best in the essay?',
      options: ['Nowadays online classes are a very important thing.', 'Online classes let village students learn from teachers they could not meet otherwise.', 'I like online classes and they are good.'], answer: 1,
      why: 'It makes one clear point and says who benefits and how. The other two give an opinion with nothing to support it.',
    },
  },
  Speaking: {
    head: 'Keep talking in IELTS Speaking without getting stuck',
    learn: ['Give fuller answers in Part 1', 'Use your one minute of preparation well in Part 2',
      'Explain and support an opinion in Part 3', 'What examiners listen for when they mark you'],
    quiz: {
      text: 'Examiner: Do you like reading?',
      ask: 'Which is the best answer?',
      options: ['Yes, I do.', 'Yes, mostly crime stories, because I enjoy guessing the ending.', 'Reading is a process of understanding written text.'], answer: 1,
      why: 'It answers the question, then adds a detail and a reason. That gives the examiner some English to mark.',
    },
  },
  Listening: {
    head: 'Stop missing answers in IELTS Listening',
    learn: ['Use the time before each part to predict answers', 'Notice when a speaker changes their mind',
      'Avoid the spelling and number mistakes that lose marks', 'Follow maps and plans without getting lost'],
    quiz: {
      text: '“Let’s meet on Thursday. Oh wait, I’m working then, so Friday is better.”',
      ask: 'Which day do you write?',
      options: ['Thursday', 'Friday', 'Thursday or Friday'], answer: 1,
      why: 'The speaker says Thursday first, then corrects it. The first answer you hear is often not the final one.',
    },
  },
};
const ANY = { ...MODULES.Reading, head: 'Join a free live IELTS class', learn: ['How each part of the test is marked', 'Common mistakes and how to avoid them', 'How to plan your time in the test', 'What to practise next'] };

const STEPS = [
  ['Register', 'Enter your name and mobile number, then the code we send you.'],
  ['Get your link', 'Your own join link comes by SMS. We remind you before the class.'],
  ['Join on Zoom', 'Open your link. It works from 30 minutes before the start.'],
];
const QUESTIONS = [
  ['Is it really free?', 'Yes. You do not pay for the webinar, and we do not ask for payment details when you register.'],
  ['Do I need the Zoom app?', 'On a phone, install the free Zoom app before the class. On a computer you can also join from your browser.'],
  ['Why do you need my mobile number?', 'We send your code, your join link and reminders to it. We may also send IELTS Captain offers, which you can stop at any time.'],
  ['Can I share my link with a friend?', 'Please don’t. The link is yours, and it is how we know you came. Your friend can register here in a minute.'],
];

function Quiz({ quiz }) {
  const [picked, setPicked] = useState(null);
  return (
    <div className="quiz">
      <h2>Try one question now</h2>
      <blockquote>{quiz.text}</blockquote>
      <p id="quiz-ask">{quiz.ask}</p>
      <div role="group" aria-labelledby="quiz-ask">
        {quiz.options.map((o, i) => (
          <button key={o} type="button" aria-pressed={picked === i} onClick={() => setPicked(i)}
            className={picked === null ? '' : i === quiz.answer ? 'right' : i === picked ? 'wrong' : ''}>{o}</button>
        ))}
      </div>
      <div aria-live="polite">
        {picked !== null && <p className="why"><b>{picked === quiz.answer ? 'Correct.' : `The answer is “${quiz.options[quiz.answer].replace(/\.$/, '')}”.`}</b> {quiz.why}</p>}
      </div>
    </div>
  );
}

/** The same choice as the CRM's form makes, so the heading and the form show the same webinar. */
function choose(webinars, params) {
  const module = params.get('module')?.toLowerCase();
  return webinars.find((w) => w.id === params.get('w')) || webinars.find((w) => w.module.toLowerCase() === module) || webinars[0];
}

export default function Webinar() {
  const { data, error } = useApi('/webinars');
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const form = useRef(null);
  const [formSeen, setFormSeen] = useState(true);
  const webinar = data && choose(data.webinars, params);
  const none = data && !webinar;
  const copy = (webinar && MODULES[webinar.module]) || ANY;
  const at = webinar && when(webinar);

  useEffect(() => {
    const before = document.title;
    document.title = `Free IELTS webinar | ${site.name}`;
    return () => { document.title = before; };
  }, []);
  useEffect(() => {
    const observer = new IntersectionObserver(([e]) => setFormSeen(e.isIntersecting));
    observer.observe(form.current);
    return () => observer.disconnect();
  }, []);

  const toForm = () => form.current.scrollIntoView();
  const asked = new URLSearchParams([...params].filter(([k]) => k === 'w' || k === 'module'));

  return (
    <div className="webinar">
      <section className="w-hero">
        <img className="w-photo" src="/images/teacher.webp" alt="" width="1086" height="1448" />
        <div className="wrap">
          <div className="w-title">
            <h1>{data || error ? copy.head : '\u00a0'}</h1>
            <Dashes />
            <p>A free live class on Zoom with {site.name}.</p>
            {webinar && (
              <div className="w-date">
                <div className="leaf" aria-hidden="true"><span>{at.month}</span><b>{at.date}</b></div>
                <p><b>{at.day}</b>{at.live ? 'Live now' : at.time} <small>(Bangladesh time)</small></p>
              </div>
            )}
          </div>
          <div className="w-form" ref={form} id="register">
            {none ? (
              <div className="panel">
                <h2>The next class is not open yet</h2>
                <p>We announce a new free class here soon. Until then, talk to us about your IELTS plan.</p>
                <Link to="/contact" className="btn red wide">Book a free consultation</Link>
              </div>
            ) : (
              <LeadForm path="/webinar" params={asked} title="Webinar registration form" backup={(
                <div className="panel">
                  <h2>The form did not open</h2>
                  <p>Please check your internet and try again, or send us a message and we will register you.</p>
                  <button type="button" className="btn red wide" onClick={() => window.location.reload()}>Try again</button>
                  <p className="switch"><a href={`mailto:${site.email}`}>{site.email}</a></p>
                </div>
              )} />
            )}
          </div>
        </div>
      </section>

      <section className="w-learn">
        <div className="wrap">
          <div>
            <h2>What you will learn</h2>
            <Dashes />
            <ul>{copy.learn.map((l) => <li key={l}><FaCheck aria-hidden="true" />{l}</li>)}</ul>
          </div>
          <Quiz key={copy.head} quiz={copy.quiz} />
        </div>
      </section>

      <section className="w-how">
        <div className="wrap">
          <h2>How to join</h2>
          <Dashes />
          <ol>{STEPS.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ol>
        </div>
      </section>

      <section className="w-faq">
        <div className="wrap">
          <div>
            <h2>Common questions</h2>
            <Dashes />
          </div>
          <div>{QUESTIONS.map(([q, a]) => <details key={q}><summary>{q}</summary><p>{a}</p></details>)}</div>
        </div>
      </section>

      {!none && (
        <section className="w-last">
          <div className="wrap">
            <h2>{at ? `${at.day}, ${at.live ? 'live now' : at.time}` : 'Join the next free class'}</h2>
            <button type="button" className="btn white red-text" onClick={toForm}>Register free</button>
          </div>
        </section>
      )}
      {!none && !formSeen && <div className="w-bar"><button type="button" className="btn red wide" onClick={toForm}>Register free</button></div>}
    </div>
  );
}

/** The strip on the home page. Shows nothing when no webinar is planned. */
export function WebinarStrip() {
  const { data } = useApi('/webinars');
  const webinar = data?.webinars[0];
  if (!webinar) return null;
  const at = when(webinar);
  return (
    <aside className="w-strip" aria-label="Free webinar">
      <div className="wrap">
        <p><b>Free {webinar.title}</b><span>{at.live ? 'Live now' : `${at.day}, ${at.time}`}</span></p>
        <Link to="/webinar" className="btn white red-text">Register free</Link>
      </div>
    </aside>
  );
}
