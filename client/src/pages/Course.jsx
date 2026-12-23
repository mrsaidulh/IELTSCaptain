// One course: what it offers, when the next batch starts, and the class links for its students.
// Every section comes from Admin > Courses, and an empty one is not shown.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaCalendarDays, FaCheck, FaChevronDown, FaCirclePlay, FaClipboardCheck, FaClock, FaLock, FaUsers, FaVideo } from 'react-icons/fa6';
import { api, money, plainDay, useApi } from '../api.js';
import { site } from '../site.js';
import { useUser } from '../user.js';
import { Field, Loading, Problem, Rating, Result, useForm } from '../ui.jsx';

const lines = (text) => (text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
// Blocks are separated by an empty line. The first line of a block is its title.
const blocks = (text) => (text || '').split(/\r?\n\s*\r?\n/).map(lines).filter((b) => b.length)
  .map(([title, ...rest]) => ({ title, rest }));

// Turns a normal YouTube or Vimeo link into one that can play inside the page.
function embedUrl(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^(www|m)\./, '');
    const last = u.pathname.split('/').filter(Boolean).pop() || '';
    if (host === 'youtu.be' || host === 'youtube.com' || host === 'youtube-nocookie.com') {
      const id = u.searchParams.get('v') || last;
      return /^[\w-]{11}$/.test(id) ? `https://www.youtube-nocookie.com/embed/${id}` : null;
    }
    if (host === 'vimeo.com' || host === 'player.vimeo.com') {
      const id = u.pathname.match(/\d{6,}/)?.[0];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
  } catch { /* not a link */ }
  return null;
}

const Video = ({ src, title }) => (
  <iframe className="video" src={src} title={title} allow="fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
);

const Ticks = ({ items }) => <ul className="ticks">{items.map((t) => <li key={t}><FaCheck aria-hidden="true" /><span>{t}</span></li>)}</ul>;

const List = ({ title, text }) => {
  const items = lines(text);
  return items.length > 0 && <section><h2>{title}</h2><ul className="bullets">{items.map((t) => <li key={t}>{t}</li>)}</ul></section>;
};

function Plan({ text }) {
  const parts = blocks(text);
  const [all, setAll] = useState(false);
  if (!parts.length) return null;
  return (
    <section>
      <div className="plan-head">
        <h2>Class plan</h2>
        <button type="button" className="as-link" onClick={() => setAll(!all)}>{all ? 'Close all' : 'Open all'}</button>
      </div>
      <div className="plan" key={String(all)}>
        {parts.map((p, i) => (p.rest.length ? (
          <details key={p.title} open={all || i === 0}>
            <summary><FaChevronDown aria-hidden="true" /><b>{p.title}</b><span>{p.rest.length} {p.rest.length === 1 ? 'topic' : 'topics'}</span></summary>
            <ul>{p.rest.map((t) => <li key={t}>{t}</li>)}</ul>
          </details>
        ) : <p key={p.title}><b>{p.title}</b></p>))}
      </div>
    </section>
  );
}

/** On a device that is not the student's class device: an SMS code moves the class here. */
function MoveDevice({ deviceName, courseId, onChange }) {
  const [sent, setSent] = useState(false);
  const ask = useForm(async () => { await api('/class/device/code', 'POST', { course_id: courseId }); setSent(true); });
  const move = useForm(async (v) => { await api('/class/device', 'POST', v); onChange(); });
  return (
    <div className="move-device">
      <p><b>This is not your class device.</b> You join classes with {deviceName || 'another device'}. Please open this page there.</p>
      {sent ? (
        <form onSubmit={move.onSubmit}>
          <Field label="Code from the SMS" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength="6" required />
          <Result form={move} />
          <button className="btn red" disabled={move.busy}>Use this device</button>
        </form>
      ) : (
        <form onSubmit={ask.onSubmit}>
          <p>New phone or computer? We can send a code to your mobile number. Your old device will then stop working for classes. You can do this 2 times a month.</p>
          <Result form={ask} />
          <button className="btn line" disabled={ask.busy}>Send me a code</button>
        </form>
      )}
    </div>
  );
}

/** The link is asked for at the moment of joining, so the page itself never holds it. */
function JoinClass({ batch, courseId, onChange }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // The class can open while the page is on the screen
  useEffect(() => {
    if (batch.open) return undefined;
    const timer = setInterval(onChange, 60_000);
    return () => clearInterval(timer);
  }, [batch.open, onChange]);
  const join = async () => {
    setBusy(true);
    setError('');
    try {
      window.location.assign((await api('/class/join', 'POST', { course_id: courseId })).url);
    } catch (e) {
      if (e.status === 423) onChange(); // shows how to move to this device
      else setError(e.message);
    }
    setBusy(false);
  };
  return (
    <>
      {batch.device === 'none' && <p className="note warn">You can join classes with one device only. The first device and browser you join with becomes your class device, so please use the one you will always use.</p>}
      <button type="button" className="btn red" disabled={busy || !batch.open} onClick={join}><FaVideo aria-hidden="true" />Join live class</button>
      {!batch.open && <p>This button opens 15 minutes before each class.</p>}
      {error && <p className="note bad" role="alert">{error}</p>}
    </>
  );
}

/** The student's own class: when it is and the two buttons they need. */
function MyClass({ batch, courseId, onChange }) {
  return (
    <section className="my-class">
      <h2>Your class</h2>
      {batch ? (
        <>
          <p><b>{batch.name}</b> starts on {plainDay(batch.starts_on)}.{batch.schedule && ` Classes: ${batch.schedule}.`}</p>
          {batch.note && <p className="prose">{batch.note}</p>}
          {!batch.hasLink ? <p>The class link will be here before the first class.</p>
            : batch.device === 'other' ? <MoveDevice deviceName={batch.deviceName} courseId={courseId} onChange={onChange} />
              : <JoinClass batch={batch} courseId={courseId} onChange={onChange} />}
          {batch.lms_url && <p><a href={batch.lms_url} target="_blank" rel="noreferrer" className="btn line"><FaClipboardCheck aria-hidden="true" />Exercises and tests</a></p>}
        </>
      ) : <p>You have joined this course. Your batch and class link will be here soon.</p>}
    </section>
  );
}

/** Extra material a teacher adds under Admin > Courses > Materials. Visitors see the titles, and can open the free ones. */
function Materials({ lessons, owned, onChange }) {
  const [openId, setOpenId] = useState(null);
  const [error, setError] = useState('');
  if (!lessons.length) return null;
  const open = lessons.filter((l) => !l.locked);
  const current = open.find((l) => l.id === openId) || open.find((l) => !l.done) || open[0];
  const src = embedUrl(current?.video_url);
  const toggle = async () => {
    try {
      setOpenId(current.id);
      await api(`/lessons/${current.id}/done`, 'PUT', { done: !current.done });
      setError('');
      onChange();
    } catch (e) { setError(e.message); }
  };
  return (
    <section>
      <h2>Class materials</h2>
      <p>{owned ? `${lessons.filter((l) => l.done).length} of ${lessons.length} finished` : 'These open when you join the course.'}</p>
      <ol className="lesson-list">
        {lessons.map((l) => (
          <li key={l.id}>
            <button type="button" disabled={l.locked} aria-current={l.id === current?.id} onClick={() => setOpenId(l.id)}>
              {l.locked ? <FaLock aria-label="Opens when you join" /> : l.done ? <FaCheck aria-label="Finished" /> : <FaCirclePlay aria-hidden="true" />}<span>{l.title}</span>
              {!owned && !l.locked && <em>Free</em>}
            </button>
          </li>
        ))}
      </ol>
      {current && <article className="panel">
        <h3>{current.title}</h3>
        {src && <Video src={src} title={current.title} />}
        {!src && current.video_url && <p><a href={current.video_url} target="_blank" rel="noreferrer">Open the link</a></p>}
        <p className="prose">{current.content}</p>
        {owned && <button type="button" className="btn line" onClick={toggle}>{current.done ? 'Finished. Mark as not done' : 'Mark as finished'}</button>}
        {error && <p className="note bad" role="alert">{error}</p>}
      </article>}
    </section>
  );
}

const Seats = ({ left }) => left !== null && <em>{left === 0 ? 'Full' : `${left} ${left === 1 ? 'seat' : 'seats'} left`}</em>;

/** Price, batch and the join button. */
function Buy({ c, batch, onPick }) {
  const { batches } = c;
  const full = batches.length > 0 && !batch;
  return (
    <>
      <p className="price">{money(c.price)}</p>
      {batches.length > 0 && (
        <fieldset className="batches">
          <legend>{batches.length > 1 ? 'Choose your batch' : 'Next batch'}</legend>
          {batches.map((b) => (
            <label key={b.id}>
              {batches.length > 1 && <input type="radio" name="batch" checked={b.id === batch?.id} disabled={b.seats_left === 0} onChange={() => onPick(b.id)} />}
              <span><b>{plainDay(b.starts_on)}</b>{b.schedule && <small>{b.schedule}</small>}{batches.length > 1 && <small>{b.name}</small>}</span>
              <Seats left={b.seats_left} />
            </label>
          ))}
        </fieldset>
      )}
      {c.orderStatus === 'pending' ? <p className="note good">We are checking your payment. Your class page opens as soon as it is confirmed.</p>
        : full ? <><p className="note bad">This batch is full.</p><Link to="/contact" className="btn red wide">Ask about the next batch</Link></>
          : <Link to={joinUrl(c, batch)} className="btn red wide">{batch ? 'Join this batch' : 'Join this course'}</Link>}
      <Link to="/webinar" className="btn line wide">Join the free webinar first</Link>
    </>
  );
}
const joinUrl = (c, batch) => `/checkout/${c.slug}${batch ? `?batch=${batch.id}` : ''}`;

export default function Course() {
  const { slug } = useParams();
  const { user } = useUser();
  const { data: c, error, reload } = useApi(`/courses/${slug}`);
  const [picked, setPicked] = useState(null);
  useEffect(() => {
    if (!c) return undefined;
    const before = document.title;
    document.title = `${c.title} | ${site.name}`;
    return () => { document.title = before; };
  }, [c]);
  if (error) return <Problem error={error} />;
  if (!c) return <Loading />;

  const free = c.batches.filter((b) => b.seats_left !== 0);
  const batch = free.find((b) => b.id === picked) || free[0];
  const isAdmin = user?.role === 'admin';
  const student = c.owned && !isAdmin;
  const canJoin = !student && c.orderStatus !== 'pending' && (batch || !c.batches.length);
  const intro = embedUrl(c.intro_video);
  const outcomes = lines(c.outcomes);
  const includes = lines(c.includes);
  const faq = blocks(c.faq);
  const shown = student ? c.myBatch : batch;
  const facts = [
    [FaVideo, 'Live online classes'],
    c.duration && [FaClock, c.duration],
    shown && [FaCalendarDays, `Starts ${plainDay(shown.starts_on)}`],
    c.instructor && [FaUsers, `Taught by ${c.instructor}`],
  ].filter(Boolean);

  return (
    <div className="wrap cp">
      <header className="cp-hero">
        <nav aria-label="Breadcrumb"><Link to="/courses">Courses</Link><span aria-hidden="true">/</span>{c.category}</nav>
        <h1>{c.title}</h1>
        <p>{c.summary}</p>
        {c.reviews > 0 && <Rating value={c.rating} reviews={c.reviews} />}
        <ul className="cp-facts">{facts.map(([Icon, text]) => <li key={text}><Icon aria-hidden="true" />{text}</li>)}</ul>
      </header>

      <aside>
        <div className="cp-card">
          {intro ? <Video src={intro} title={`About ${c.title}`} /> : c.image && <img src={c.image} alt="" />}
          <div>
            {student ? <p><b>You are in this course.</b></p> : <Buy c={c} batch={batch} onPick={setPicked} />}
            {isAdmin && <p className="note good">You see this as the admin. Visitors see a lock on the materials. Students who paid see the Join live class button at the top.</p>}
            {includes.length > 0 && <><h2>This course includes</h2><Ticks items={includes} /></>}
          </div>
        </div>
      </aside>

      <div className="cp-main">
        {student && <MyClass batch={c.myBatch} courseId={c.id} onChange={reload} />}
        <Materials lessons={c.lessons} owned={c.owned} onChange={reload} />
        {outcomes.length > 0 && <section className="cp-learn"><h2>What you will learn</h2><Ticks items={outcomes} /></section>}
        <Plan text={c.syllabus} />
        <List title="What you need" text={c.requirements} />
        {c.description && <section><h2>About this course</h2><p className="prose">{c.description}</p></section>}
        <List title="Who this course is for" text={c.audience} />
        {c.teacher_bio && (
          <section>
            <h2>Your teacher</h2>
            <div className="cp-teacher">
              {c.teacher_photo && <img src={c.teacher_photo} alt={c.instructor} loading="lazy" />}
              <div>{c.instructor && <h3>{c.instructor}</h3>}<p className="prose">{c.teacher_bio}</p></div>
            </div>
          </section>
        )}
        {faq.length > 0 && (
          <section>
            <h2>Common questions</h2>
            <div className="plan">
              {faq.map((q) => (
                <details key={q.title}><summary><FaChevronDown aria-hidden="true" /><b>{q.title}</b></summary><p className="prose">{q.rest.join('\n')}</p></details>
              ))}
            </div>
          </section>
        )}
      </div>

      {canJoin && (
        <div className="w-bar cp-bar">
          <b>{money(c.price)}</b><Link to={joinUrl(c, batch)} className="btn red">{batch ? 'Join this batch' : 'Join this course'}</Link>
        </div>
      )}
    </div>
  );
}
