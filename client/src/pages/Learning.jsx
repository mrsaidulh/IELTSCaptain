import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { FaCheck, FaCirclePlay, FaLock } from 'react-icons/fa6';
import { api, day, money, useApi } from '../api.js';
import { useUser } from '../user.js';
import { CourseCard, Field, Loading, PageTitle, Problem, Rating, Result, useForm } from '../ui.jsx';

const METHOD = { bkash: 'bKash', nagad: 'Nagad' };
const STATUS = { pending: 'Checking payment', approved: 'Active', rejected: 'Payment not found' };

export function Courses() {
  const { data, error } = useApi('/courses');
  return (
    <>
      <PageTitle sub="Choose the course that fits your target band score.">Our Courses</PageTitle>
      <section className="courses-band slim">
        <div className="wrap">
          {error ? <Problem error={error} /> : !data ? <Loading />
            : data.length ? <div className="course-grid">{data.map((c) => <CourseCard key={c.id} c={c} />)}</div>
              : <p className="state">New courses are coming soon.</p>}
        </div>
      </section>
    </>
  );
}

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

function Lesson({ lesson, owned, onChange }) {
  const [error, setError] = useState('');
  const src = embedUrl(lesson.video_url);
  const toggle = async () => {
    try {
      await api(`/lessons/${lesson.id}/done`, 'PUT', { done: !lesson.done });
      setError('');
      onChange();
    } catch (e) { setError(e.message); }
  };
  return (
    <article className="lesson-view">
      <h2>{lesson.title}</h2>
      {src && <iframe src={src} title={lesson.title} allow="fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />}
      {!src && lesson.video_url && <p><a href={lesson.video_url} target="_blank" rel="noreferrer">Open the lesson link</a></p>}
      <p className="prose">{lesson.content}</p>
      {owned && <button type="button" className={lesson.done ? 'btn line' : 'btn red'} onClick={toggle}>{lesson.done ? 'Completed. Mark as not done' : 'Mark as completed'}</button>}
      {error && <p className="note bad" role="alert">{error}</p>}
    </article>
  );
}

export function Course() {
  const { slug } = useParams();
  const { data: c, error, reload } = useApi(`/courses/${slug}`);
  const [openId, setOpenId] = useState(null);
  if (error) return <Problem error={error} />;
  if (!c) return <Loading />;
  const playable = c.lessons.filter((l) => !l.locked);
  const current = playable.find((l) => l.id === openId) || playable.find((l) => !l.done) || playable[0];
  const done = c.lessons.filter((l) => l.done).length;
  return (
    <>
      <PageTitle sub={c.summary}>{c.title}</PageTitle>
      <div className="wrap course-page">
        <div>
          {current && <Lesson key={current.id} lesson={current} owned={c.owned} onChange={reload} />}
          <h2>About this course</h2>
          <p className="prose">{c.description}</p>
        </div>
        <aside>
          <div className="panel">
            {c.image && <img src={c.image} alt="" className="course-cover" />}
            {c.owned ? <p><b>{done} of {c.lessons.length} lessons completed</b></p> : (
              <>
                <p className="price">{money(c.price)}</p>
                {c.reviews > 0 && <Rating value={c.rating} reviews={c.reviews} />}
                {c.orderStatus === 'pending'
                  ? <p className="note good">We are checking your payment. The course unlocks as soon as it is confirmed.</p>
                  : <Link to={`/checkout/${c.slug}`} className="btn red wide">Buy this course</Link>}
              </>
            )}
          </div>
          <div className="panel">
            <h3>Lessons</h3>
            <ol className="lesson-list">
              {c.lessons.map((l) => (
                <li key={l.id}>
                  <button type="button" disabled={l.locked} aria-current={l.id === current?.id} onClick={() => setOpenId(l.id)}>
                    {l.locked ? <FaLock aria-label="Locked" /> : l.done ? <FaCheck aria-label="Completed" /> : <FaCirclePlay aria-hidden="true" />}
                    <span>{l.title}</span>
                    {!c.owned && l.preview && <em>Free</em>}
                  </button>
                </li>
              ))}
            </ol>
            {!c.lessons.length && <p>Lessons will be added soon.</p>}
          </div>
        </aside>
      </div>
    </>
  );
}

export function Checkout() {
  const { slug } = useParams();
  const { user } = useUser();
  const offerSlug = new URLSearchParams(useLocation().search).get('offer');
  const offer = useApi(offerSlug && `/offers/${encodeURIComponent(offerSlug)}`);
  const course = useApi(`/courses/${slug}`);
  const methods = useApi('/payment-methods');
  const [picked, setPicked] = useState(null);
  const c = course.data;
  const method = methods.data?.find((m) => m.id === picked) || methods.data?.[0];
  // Decided once, when the page opens: the price must not change while someone is paying.
  const o = offer.data?.course.slug === slug && offer.data.ends_at > offer.data.now ? offer.data : null;
  const price = o ? o.price : c?.price;
  const f = useForm((v) => api('/orders', 'POST', { ...v, course_id: c.id, method: method.id, offer: o?.slug }));
  const error = course.error || methods.error;
  if (error) return <Problem error={error} />;
  if (!c || !methods.data || (offerSlug && !offer.data && !offer.error)) return <Loading />;

  let body;
  if (f.done || c.orderStatus === 'pending') {
    body = (
      <div className="panel narrow">
        <h2>Thank you, {user.name}!</h2>
        <p>We have your payment details. We will check them and unlock <b>{c.title}</b> for you.</p>
        <Link to="/dashboard" className="btn red">Go to My Courses</Link>
      </div>
    );
  } else if (c.owned) {
    body = <div className="panel narrow"><p>You already have this course.</p><Link to={`/courses/${slug}`} className="btn red">Open course</Link></div>;
  } else if (!method) {
    body = <div className="panel narrow"><p>Online payment is not available yet. Please contact us to join this course.</p><Link to="/contact" className="btn red">Contact us</Link></div>;
  } else {
    body = (
      <form className="panel narrow" onSubmit={f.onSubmit}>
        {offerSlug && !o && <p className="note bad">The webinar offer has ended. This is the normal price.</p>}
        <div className="summary"><span>{c.title}{o && <small>Webinar price</small>}</span><b>{money(price)}</b></div>
        <fieldset className="methods">
          <legend>Payment method</legend>
          {methods.data.map((m) => (
            <label key={m.id}>
              <input type="radio" checked={m.id === method.id} onChange={() => setPicked(m.id)} /> {METHOD[m.id]}
            </label>
          ))}
        </fieldset>
        <ol className="steps">
          <li>Open your {METHOD[method.id]} app and choose <b>Send Money</b>.</li>
          <li>Send <b>{money(price)}</b> to <b>{method.number}</b>.</li>
          <li>Enter your number and the Transaction ID below.</li>
        </ol>
        <Field label={`Your ${METHOD[method.id]} number`} name="sender_number" type="tel" required />
        <Field label="Transaction ID (TrxID)" name="trx_id" required minLength="6" maxLength="60" autoComplete="off" />
        <Result form={f} />
        <button className="btn red wide" disabled={f.busy}>Submit payment</button>
      </form>
    );
  }
  return <><PageTitle>Checkout</PageTitle>{body}</>;
}

export function Dashboard() {
  const { user, setUser } = useUser();
  const { data, error } = useApi('/my/orders');
  const logout = async () => { await api('/logout', 'POST'); setUser(null); };
  return (
    <>
      <PageTitle sub={`Welcome, ${user.name}`}>My Courses</PageTitle>
      <div className="wrap page">
        {error ? <Problem error={error} /> : !data ? <Loading /> : !data.length ? (
          <p className="state">You have no courses yet. <Link to="/courses">See our courses</Link></p>
        ) : (
          <div className="order-grid">
            {data.map((o) => (
              <article key={o.id} className="panel">
                <img src={o.image || '/images/about.webp'} alt="" />
                <h3>{o.title}</h3>
                <span className={`badge ${o.status}`}>{STATUS[o.status]}</span>
                {o.status === 'approved' && (
                  <>
                    <progress value={o.done} max={o.lessons || 1} aria-label="Course progress" />
                    <p>{o.done} of {o.lessons} lessons completed</p>
                    <Link to={`/courses/${o.slug}`} className="btn red">Continue learning</Link>
                  </>
                )}
                {o.status === 'pending' && <p>TrxID {o.trx_id}, sent {day(o.created_at)}</p>}
                {o.status === 'rejected' && <><p>We could not find TrxID {o.trx_id}. Please check it and try again.</p><Link to={`/checkout/${o.slug}`} className="btn line">Try again</Link></>}
              </article>
            ))}
          </div>
        )}
        <button type="button" className="btn line" onClick={logout}>Log out</button>
      </div>
    </>
  );
}
