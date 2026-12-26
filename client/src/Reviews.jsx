// Reviews: the form for a student who finished, the list on a course page, and the admin's page.
import { useState } from 'react';
import { FaStar } from 'react-icons/fa6';
import { api, useApi } from './api.js';
import { Field, Loading, Problem, Result, useForm } from './ui.jsx';

const when = (ms) => new Date(ms).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
export const Stars = ({ n }) => (
  <span className="stars" role="img" aria-label={`${n} out of 5 stars`}>{[1, 2, 3, 4, 5].map((i) => <FaStar key={i} className={i <= n ? '' : 'off'} />)}</span>
);

/** On the dashboard, for a course whose batch has finished */
export function MyReview({ order, onChange, readOnly }) {
  const { review } = order;
  const [open, setOpen] = useState(false);
  const f = useForm(async (v) => { await api('/my/reviews', 'POST', { ...v, course_id: order.course_id }); setOpen(false); onChange(); });
  if (open) {
    return (
      <form className="panel my-review" onSubmit={f.onSubmit}>
        <h3>Your review of {order.title}</h3>
        <fieldset className="pick-stars"><legend>How was the course?</legend>
          {[1, 2, 3, 4, 5].map((n) => <label key={n}><input type="radio" name="stars" value={n} required defaultChecked={review?.stars === n} /> {n} <FaStar aria-hidden="true" /></label>)}
        </fieldset>
        <Field label="Your review" name="body" area required minLength="10" maxLength="1500" defaultValue={review?.body || ''} hint="Write what was good and what was not. We read it before it shows on the website with your name" />
        <Result form={f} />
        <div className="actions"><button className="btn red" disabled={f.busy}>Send review</button><button type="button" className="btn line" onClick={() => setOpen(false)}>Cancel</button></div>
      </form>
    );
  }
  return (
    <div className="note good my-review">
      <p>{!review ? <><b>You finished {order.title}.</b> Tell other students how it was.</>
        : <><b>Your review of {order.title}:</b> <Stars n={review.stars} /> {review.status === 'approved' ? 'It is on the website.' : review.status === 'pending' ? 'We will read it soon.' : 'It is not on the website.'}</>}</p>
      {!readOnly && <button type="button" className="btn line" onClick={() => setOpen(true)}>{review ? 'Change it' : 'Write a review'}</button>}
    </div>
  );
}

export const ReviewList = ({ list }) => (
  <ul className="review-list">
    {list.map((r) => <li key={r.id}><Stars n={r.stars} /><p className="prose">{r.body}</p><b>{r.name}</b><small>{when(r.created_at)}</small></li>)}
  </ul>
);

const STATE = { pending: ['', 'Waiting'], approved: ['approved', 'On the website'], hidden: ['rejected', 'Hidden'] };
export function AdminReviews({ onChange }) {
  const { data, error, reload } = useApi('/admin/reviews');
  const [problem, setProblem] = useState('');
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  const set = async (id, status) => {
    try { await api(`/admin/reviews/${id}`, 'PUT', { status }); setProblem(''); } catch (e) { setProblem(e.message); }
    reload();
    onChange();
  };
  return (
    <>
      <p className="note">Students can write a review after the last class of their batch. Hide a review only if it is rude, false or not about the course. Hiding honest bad reviews misleads new students.</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {!data.length && <p className="state">No reviews yet.</p>}
      <ul className="rows">
        {data.map((r) => (
          <li key={r.id}>
            <div><b>{r.name}</b> <Stars n={r.stars} /><small>{r.course}, {when(r.created_at)}</small><p className="prose">{r.body}</p></div>
            <span className={`badge ${STATE[r.status][0]}`}>{STATE[r.status][1]}</span>
            {r.status !== 'approved' && <button type="button" onClick={() => set(r.id, 'approved')}>Approve</button>}
            {r.status !== 'hidden' && <button type="button" className="danger" onClick={() => set(r.id, 'hidden')}>Hide</button>}
          </li>
        ))}
      </ul>
    </>
  );
}
