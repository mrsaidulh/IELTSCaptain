// One course: what it offers, when the next batch starts, and the class links for its students.
// Every section comes from Admin > Courses, and an empty one is not shown.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaBookOpen, FaBullseye, FaCalendarDays, FaChalkboardUser, FaCheck, FaChevronDown, FaCircleInfo, FaCirclePlay, FaCircleQuestion, FaClipboardCheck, FaClock, FaListOl, FaLock, FaStar, FaUserCheck, FaUsers, FaVideo } from 'react-icons/fa6';
import { api, money, plainDay, useApi } from '../api.js';
import { BatchChoice } from '../BatchChoice.jsx';
import { TellMe } from '../ComingSoon.jsx';
import { site } from '../site.js';
import { ReviewList } from '../Reviews.jsx';
import { useUser } from '../user.js';
import { Price, Loading, Problem, Rating } from '../ui.jsx';
import { MyClass } from '../LiveClass.jsx';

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

/** The coloured title bar of a section */
const Head = ({ icon: Icon, children }) => <h2 className="cp-head"><Icon aria-hidden="true" />{children}</h2>;

const List = ({ icon, title, text }) => {
  const items = lines(text);
  return items.length > 0 && <section><Head icon={icon}>{title}</Head><ul className="bullets">{items.map((t) => <li key={t}>{t}</li>)}</ul></section>;
};

/** What the live classes teach, from the topics in admin */
const Topics = ({ topics }) => (
  <section>
    <Head icon={FaListOl}>Topics in the live classes</Head>
    <ol className="topics">
      {topics.map((t) => <li key={t.id}><span><b>{t.title}</b>{t.about && <small>{t.about}</small>}</span><span>{t.classes} {t.classes === 1 ? 'class' : 'classes'}</span></li>)}
    </ol>
  </section>
);

function Plan({ text }) {
  const parts = blocks(text);
  const [all, setAll] = useState(false);
  if (!parts.length) return null;
  return (
    <section>
      <Head icon={FaListOl}>Class plan</Head>
      <div className="plan-head">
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
      <Head icon={FaBookOpen}>Class materials</Head>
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

/** Price, batch and the join button. */
function Buy({ c, batch, onPick }) {
  const { batches } = c;
  const full = batches.length > 0 && !batch;
  return (
    <>
      <p className="price"><Price c={c} /></p>
      <BatchChoice batches={batches} batch={batch} onPick={onPick} />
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
    if (c) document.title = `${c.title} | ${site.name}`;
  }, [c]);
  if (error) return <Problem error={error} />;
  if (!c) return <Loading />;

  const free = c.batches.filter((b) => b.seats_left !== 0);
  const batch = free.find((b) => b.id === picked) || free[0];
  const isAdmin = user?.role === 'admin';
  const student = c.owned && !isAdmin;
  const locked = !!c.coming_soon && !student;
  const canJoin = !locked && !student && c.orderStatus !== 'pending' && (batch || !c.batches.length);
  const intro = embedUrl(c.intro_video);
  const outcomes = lines(c.outcomes);
  const includes = lines(c.includes);
  const faq = blocks(c.faq);
  const shown = student ? c.myBatch : batch;
  const facts = [
    [FaVideo, 'Live online classes'],
    c.duration && [FaClock, c.duration],
    shown && [FaCalendarDays, `Starts ${plainDay(shown.starts_on)}`],
    c.instructor && [FaUsers, `Instructor: ${c.instructor}`],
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
            {student ? <p><b>You are in this course.</b></p> : locked ? <TellMe slug={c.slug} /> : <Buy c={c} batch={batch} onPick={setPicked} />}
            {isAdmin && locked && <p className="note good">This course is locked. To take admissions, press Unlock in Admin, Courses.</p>}
            {isAdmin && !locked && <p className="note good">You see this as the admin. Visitors see a lock on the materials. Students who paid see the Join live class button at the top.</p>}
            {includes.length > 0 && <><h2>This course includes</h2><Ticks items={includes} /></>}
          </div>
        </div>
      </aside>

      <div className="cp-main">
        {student && <MyClass batch={c.myBatch} courseId={c.id} onChange={reload} />}
        <Materials lessons={c.lessons} owned={c.owned} onChange={reload} />
        {outcomes.length > 0 && <section className="cp-learn"><Head icon={FaBullseye}>What you will learn</Head><Ticks items={outcomes} /></section>}
        {c.topics.length > 0 ? <Topics topics={c.topics} /> : <Plan text={c.syllabus} />}
        <List icon={FaClipboardCheck} title="What you need" text={c.requirements} />
        {c.description && <section><Head icon={FaCircleInfo}>About this course</Head><p className="prose">{c.description}</p></section>}
        <List icon={FaUserCheck} title="Who this course is for" text={c.audience} />
        {c.teacher_bio && (
          <section>
            <Head icon={FaChalkboardUser}>Your instructor</Head>
            <div className="cp-teacher">
              {c.teacher_photo && <img src={c.teacher_photo} alt={c.instructor} loading="lazy" />}
              {/* A short text goes on one line with the name */}
              {c.instructor && lines(c.teacher_bio).length === 1 && c.teacher_bio.length <= 60 ? <h3>{c.instructor}, {c.teacher_bio}</h3>
                : <div>{c.instructor && <h3>{c.instructor}</h3>}<p className="prose">{c.teacher_bio}</p></div>}
            </div>
          </section>
        )}
        {c.reviewList.length > 0 && <section><Head icon={FaStar}>What students say</Head><ReviewList list={c.reviewList} /></section>}
        {faq.length > 0 && (
          <section>
            <Head icon={FaCircleQuestion}>Common questions</Head>
            <div className="plan">
              {faq.map((q) => (
                <details key={q.title}><summary><FaChevronDown aria-hidden="true" /><b>{q.title}</b></summary><p className="prose">{q.rest.join('\n')}</p></details>
              ))}
            </div>
          </section>
        )}
      </div>

      {locked && (
        <div className="w-bar cp-bar"><b>Coming soon</b><a href="#tell-me" className="btn red">Tell me when it opens</a></div>
      )}
      {canJoin && (
        <div className="w-bar cp-bar">
          <b>{money(c.price)}</b><Link to={joinUrl(c, batch)} className="btn red">{batch ? 'Join this batch' : 'Join this course'}</Link>
        </div>
      )}
    </div>
  );
}
