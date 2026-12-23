import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, day, money, plainDay, useApi } from '../api.js';
import { useUser } from '../user.js';
import { AccountForm, ResetForm } from './Auth.jsx';
import { CourseCard, Field, Loading, PageTitle, Problem, Result, useForm } from '../ui.jsx';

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

// The course someone is joining, and the webinar offer if they came from one.
function useJoining() {
  const { slug } = useParams();
  const query = new URLSearchParams(useLocation().search);
  const offerSlug = query.get('offer');
  const offer = useApi(offerSlug && `/offers/${encodeURIComponent(offerSlug)}`);
  const course = useApi(`/courses/${slug}`);
  // Not decided again while someone is paying: the hook only looks when the page opens.
  const o = offer.data?.course.slug === slug && offer.data.ends_at > offer.data.now ? offer.data : null;
  return { slug, offerSlug, o, course, batch: Number(query.get('batch')) || null, ready: course.data && (!offerSlug || offer.data || offer.error) };
}

/** Joining a course: first the account, then the payment, on the same page. */
export function Checkout() {
  const { user } = useUser();
  return user ? <Payment key={user.id} /> : <Join />;
}

function Join() {
  const { o, course, batch: wanted, ready } = useJoining();
  const [has, setHas] = useState(false);
  const [forgot, setForgot] = useState(false);
  if (course.error) return <Problem error={course.error} />;
  if (!ready) return <Loading />;
  const c = course.data;
  const batch = c.batches.find((b) => b.id === wanted);
  const pick = (yes) => { setHas(yes); setForgot(false); };
  return (
    <>
      <PageTitle sub="Step 1 of 2: your account. Step 2: payment.">Join {c.title}</PageTitle>
      <div className="panel narrow">
        <div className="summary">
          <span>{c.title}{o && <small>Webinar price</small>}{batch && <small>Starts {plainDay(batch.starts_on)}</small>}</span><b>{money(o ? o.price : c.price)}</b>
        </div>
        <fieldset className="methods either">
          <legend>Do you already have an account with us?</legend>
          <label><input type="radio" name="has" checked={!has} onChange={() => pick(false)} /> No, I am new</label>
          <label><input type="radio" name="has" checked={has} onChange={() => pick(true)} /> Yes, I have one</label>
        </fieldset>
        {!has ? <AccountForm key="register" mode="register" extra={{ course_id: c.id, batch_id: batch?.id }} />
          : forgot ? <ResetForm><p className="switch"><button type="button" className="as-link" onClick={() => setForgot(false)}>Back to log in</button></p></ResetForm>
            : <AccountForm key="login" mode="login"><p className="switch"><button type="button" className="as-link" onClick={() => setForgot(true)}>Forgot your password?</button></p></AccountForm>}
      </div>
    </>
  );
}

function Payment() {
  const { user } = useUser();
  const { slug, offerSlug, o, course, batch: wanted, ready } = useJoining();
  const methods = useApi('/payment-methods');
  const [picked, setPicked] = useState(null);
  const [batchId, setBatchId] = useState(wanted);
  const c = course.data;
  const method = methods.data?.find((m) => m.id === picked) || methods.data?.[0];
  const price = o ? o.price : c?.price;
  const free = (c?.batches || []).filter((b) => b.seats_left !== 0);
  const batch = free.find((b) => b.id === batchId) || free[0];
  const f = useForm((v) => api('/orders', 'POST', { ...v, course_id: c.id, method: method.id, offer: o?.slug, batch_id: batch?.id }));
  // The CRM hears which course someone wants before they pay, so they can be helped if they stop here.
  const interested = c && !c.owned && c.orderStatus !== 'pending' ? c.id : null;
  useEffect(() => {
    if (interested) api('/interest', 'POST', { course_id: interested, batch_id: batch?.id }).catch(() => {});
  }, [interested, batch?.id]);
  const error = course.error || methods.error;
  if (error) return <Problem error={error} />;
  if (!ready || !methods.data) return <Loading />;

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
  } else if (c.batches.length && !batch) {
    body = <div className="panel narrow"><p>This batch is full. Please do not send money yet. Ask us about the next batch.</p><Link to="/contact" className="btn red">Contact us</Link></div>;
  } else if (!method) {
    body = <div className="panel narrow"><p>Online payment is not available yet. Please contact us to join this course.</p><Link to="/contact" className="btn red">Contact us</Link></div>;
  } else {
    body = (
      <form className="panel narrow" onSubmit={f.onSubmit}>
        {offerSlug && !o && <p className="note bad">The webinar offer has ended. This is the normal price.</p>}
        <div className="summary"><span>{c.title}{o && <small>Webinar price</small>}</span><b>{money(price)}</b></div>
        {batch && (
          <fieldset className="batches">
            <legend>{free.length > 1 ? 'Choose your batch' : 'Your batch'}</legend>
            {free.map((b) => (
              <label key={b.id}>
                {free.length > 1 && <input type="radio" checked={b.id === batch.id} onChange={() => setBatchId(b.id)} />}
                <span><b>{plainDay(b.starts_on)}</b>{b.schedule && <small>{b.schedule}</small>}</span>
              </label>
            ))}
          </fieldset>
        )}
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
                    {o.starts_on && <p>Starts {plainDay(o.starts_on)}{o.schedule && <><br />{o.schedule}</>}</p>}
                    <Link to={`/courses/${o.slug}`} className="btn red">Open my class</Link>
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
