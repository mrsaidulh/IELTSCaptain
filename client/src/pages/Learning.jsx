import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api, day, money, plainDay, useApi } from '../api.js';
import { MyAttendance } from '../Attendance.jsx';
import { BatchChoice } from '../BatchChoice.jsx';
import { TellMe } from '../ComingSoon.jsx';
import { useUser } from '../user.js';
import { NextClass } from '../LiveClass.jsx';
import { MyReview } from '../Reviews.jsx';
import { MyScores } from '../Scores.jsx';
import { MyClasses } from '../MyClasses.jsx';
import { AccountForm, ResetForm } from './Auth.jsx';
import { CourseCard, Field, Loading, PageTitle, Problem, Result, Soon, useForm } from '../ui.jsx';

const METHOD = { bkash: 'bKash', nagad: 'Nagad' };
const PAYMENT = { pending: 'Checking', approved: 'Paid', rejected: 'Not found' };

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

const NotOpen = ({ c }) => <><PageTitle>{c.title}</PageTitle><div className="panel narrow"><TellMe slug={c.slug} /></div></>;

function Join() {
  const { o, course, batch: wanted, ready } = useJoining();
  const [has, setHas] = useState(false);
  const [forgot, setForgot] = useState(false);
  if (course.error) return <Problem error={course.error} />;
  if (!ready) return <Loading />;
  const c = course.data;
  if (c.coming_soon) return <NotOpen c={c} />;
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

  if (c.coming_soon && !c.owned && !f.done && c.orderStatus !== 'pending') return <NotOpen c={c} />;

  let body;
  if (f.done || c.orderStatus === 'pending') {
    body = (
      <div className="panel narrow">
        <h2>Thank you, {user.name}!</h2>
        <p>We have your payment details. We will check them and unlock <b>{c.title}</b> for you.</p>
        <Link to="/dashboard" className="btn red">Go to My Dashboard</Link>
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
          <BatchChoice batches={free} batch={batch} onPick={setBatchId} />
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
        <p className="small-note">When you pay, you agree to our <a href="/terms" target="_blank">Terms</a> and <a href="/refund" target="_blank">Refund Policy</a>.</p>
      </form>
    );
  }
  return <><PageTitle>Checkout</PageTitle>{body}</>;
}

const PAID_BY = { ...METHOD, cash: 'Cash', other: 'Other' };

/** The student's own page: the next class, the courses, every payment and the account. */
export function Dashboard() {
  const { user, setUser } = useUser();
  const { data, error, reload } = useApi('/my/orders');
  const attendance = useApi('/my/attendance').data;
  const scores = useApi('/my/scores').data;
  const logout = async () => { await api('/logout', 'POST'); setUser(null); };
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  return <DashboardView user={user} data={data} attendance={attendance} scores={scores} onChange={reload} onLogout={logout} />;
}

/** The admin's look at the dashboard of one student: the same page, but nothing on it can be used. */
export function StudentDashboard() {
  const { id } = useParams();
  const { data, error } = useApi(`/admin/students/${id}/dashboard`);
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <div className="viewing">
        <div className="wrap">
          <p><b>You are looking at the dashboard of {data.user.name}.</b> You can only look: nothing here can be changed.{data.locked && ' This account is locked, so the student cannot open it now.'}</p>
          <Link to="/admin" className="btn line">Back to admin</Link>
        </div>
      </div>
      <DashboardView user={data.user} data={data.orders} attendance={data.attendance} scores={data.scores} readOnly />
    </>
  );
}

function DashboardView({ user, data, attendance, scores, onChange, onLogout, readOnly }) {
  const active = data.filter((o) => o.status === 'approved');
  // The class that comes first is on top.
  const classes = [...active].sort((a, b) => (b.batch?.open || 0) - (a.batch?.open || 0) || (a.batch?.nextAt || Infinity) - (b.batch?.nextAt || Infinity) || 0);
  const device = active.find((o) => o.batch)?.batch;
  const soon = (useApi('/courses').data || []).filter((c) => c.coming_soon && !active.some((o) => o.course_id === c.id));
  return (
    <>
      <PageTitle sub={`Welcome, ${user.name}`}>My Dashboard</PageTitle>
      <div className="wrap page dash">
        <div>
          {classes.map((o) => <NextClass key={o.id} title={o.title} batch={o.batch} courseId={o.course_id} onChange={onChange} readOnly={readOnly} />)}
          {active.filter((o) => o.batch?.over).map((o) => <MyReview key={o.id} order={o} onChange={onChange} readOnly={readOnly} />)}
          <MyClasses orders={active} attendance={attendance || []} readOnly={readOnly} />
          <h2>My courses</h2>
          {!active.length && <p>You have no open course yet. <Link to="/courses">See our courses</Link></p>}
          <ul className="dash-courses">
            {active.map((o) => (
              <li key={o.id}>
                <img src={o.image || '/images/about.webp'} alt="" />
                <div>
                  <h3>{o.title}</h3>
                  {o.batch && <small>Batch: {o.batch.name}</small>}
                  {o.lessons > 0 && <><progress value={o.done} max={o.lessons} aria-label="Class materials finished" /><small>{o.done} of {o.lessons} class materials finished</small></>}
                </div>
                {!readOnly && <Link to={`/courses/${o.slug}`} className="btn line">Open course</Link>}
              </li>
            ))}
          </ul>
          {soon.length > 0 && (
            <>
              <h2>Coming soon</h2>
              <ul className="dash-courses">
                {soon.map((c) => (
                  <li key={c.id}>
                    <img src={c.image || '/images/about.webp'} alt="" />
                    <div><h3>{c.title}</h3><Soon /></div>
                    {!readOnly && <Link to={`/courses/${c.slug}`} className="btn line">See this course</Link>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {attendance && (attendance.length > 0 || device) && <><h2>My attendance</h2><MyAttendance rows={attendance} /></>}
          {scores && (scores.length > 0 || device) && <><h2>My test scores</h2><MyScores rows={scores} /></>}
          <h2>My payments</h2>
          {!data.length ? <p>You have no payments yet.</p> : (
            <ul className="payments">
              {data.map((o) => (
                <li key={o.id}>
                  <div>
                    <b>{o.title}</b>
                    <small>{day(o.created_at)} · {PAID_BY[o.method] || o.method}{!o.trx_id.startsWith('HAND-') && ` · TrxID ${o.trx_id}`}</small>
                    {o.refunded > 0 && <small>{money(o.refunded)} was sent back to you.</small>}
                    {(o.status === 'approved' || o.refunded > 0) && <small>{readOnly ? <a href={`/receipt/${o.id}`} target="_blank" rel="noreferrer">Receipt</a> : <Link to={`/receipt/${o.id}`}>Download receipt</Link>}</small>}
                    {o.status === 'rejected' && !o.refunded && !active.some((x) => x.course_id === o.course_id) && <small>We could not find this payment. Please check the TrxID and <Link to={`/checkout/${o.slug}`}>try again</Link>, or <Link to="/contact">contact us</Link>.</small>}
                  </div>
                  <b>{money(o.amount)}</b>
                  <span className={`badge ${o.refunded ? '' : o.status}`}>{!o.refunded ? PAYMENT[o.status] : o.refunded === o.amount ? 'Refunded' : 'Part refunded'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <aside className="panel">
          <h2>My account</h2>
          <dl>
            <dt>Name</dt><dd>{user.name}</dd>
            <dt>Email</dt><dd>{user.email}</dd>
            {user.phone && <><dt>Mobile number</dt><dd>{user.phone}</dd></>}
            {device && <><dt>Class device</dt><dd>{device.device === 'none' ? 'Not chosen yet. It will be the first device you join a class with.' : `${device.deviceName}${device.device === 'this' ? ' (this device)' : ''}`}</dd></>}
          </dl>
          <p><small>To protect your account, we keep the time, IP address and device of each login.</small></p>
          {!readOnly && <button type="button" className="btn line" onClick={onLogout}>Log out</button>}
        </aside>
      </div>
    </>
  );
}
