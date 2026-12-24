// A student's live class: when it is, the Join button, and moving the class to a new device.
import { useEffect, useState } from 'react';
import { FaClipboardCheck, FaVideo } from 'react-icons/fa6';
import { api, plainDay } from './api.js';
import { Field, Result, useForm } from './ui.jsx';

const bd = (ms, how) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', ...how });
const dayOf = (ms) => bd(ms, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const timeOf = (ms) => bd(ms, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();

function until(ms) {
  const min = Math.ceil((ms - Date.now()) / 60_000);
  const say = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  if (min <= 0) return 'Going on now';
  if (min < 60) return `Starts in ${say(min, 'minute')}`;
  if (min < 48 * 60) return `Starts in ${say(Math.round(min / 60), 'hour')}`;
  return `Starts in ${say(Math.round(min / 1440), 'day')}`;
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

function Enter({ batch, courseId, onChange }) {
  if (!batch.hasLink) return <p>The class link is coming soon. You can join here when it is ready.</p>;
  return batch.device === 'other' ? <MoveDevice deviceName={batch.deviceName} courseId={courseId} onChange={onChange} />
    : <JoinClass batch={batch} courseId={courseId} onChange={onChange} />;
}

/** For the admin: how the Join button looks for the student now. It cannot be pressed. */
const JoinPreview = ({ batch }) => (!batch.hasLink ? <p>The class link is coming soon. You can join here when it is ready.</p> : (
  <>
    <button type="button" className="btn red" disabled><FaVideo aria-hidden="true" />Join live class</button>
    <p>{batch.open ? 'The student can press this button now.' : 'This button opens 15 minutes before each class.'}</p>
  </>
));

const Exercises = ({ url }) => url && <p><a href={url} target="_blank" rel="noreferrer" className="btn line"><FaClipboardCheck aria-hidden="true" />Exercises and tests</a></p>;

const BatchFacts = ({ batch }) => (
  <dl className="batch-facts">
    <div><dt>Batch</dt><dd>{batch.name}</dd></div>
    {batch.days ? <div><dt>Days</dt><dd>{batch.days}</dd></div> : batch.schedule && <div><dt>Class time</dt><dd>{batch.schedule}</dd></div>}
    {batch.time && <div><dt>Time</dt><dd>{batch.time}</dd></div>}
  </dl>
);

/** On the dashboard: the next class of one course. */
export function NextClass({ title, batch, courseId, onChange, readOnly }) {
  // Opened by the teacher, outside the normal class times
  const extra = batch?.open && !(batch.nextAt - Date.now() <= 15 * 60_000 && batch.nextAt);
  return (
    <section className="my-class next-class" id={`class-${courseId}`}>
      <p className="when-label">{batch?.open ? 'Your class is open' : 'Your next class'}</p>
      <h2>{title}</h2>
      {batch?.nextName && !extra && <p className="topic-now">{batch.nextName}</p>}
      {!batch ? <p>We are choosing your batch. Your class time and Join button will be here soon.</p> : (
        <>
          <BatchFacts batch={batch} />
          {extra ? <p className="when"><b>You can go in now</b></p> : batch.nextAt ? <p className="when"><b>{dayOf(batch.nextAt)}</b><b>{timeOf(batch.nextAt)}</b><span>{until(batch.nextAt)}</span></p>
            : <p>There are no more classes planned in this batch.</p>}
          {batch.note && <p className="prose">{batch.note}</p>}
          {(batch.nextAt || batch.open) && (readOnly ? <JoinPreview batch={batch} /> : <Enter batch={batch} courseId={courseId} onChange={onChange} />)}
          <Exercises url={batch.lms_url} />
        </>
      )}
    </section>
  );
}

/** The student's own class: when it is and the two buttons they need. */
export function MyClass({ batch, courseId, onChange }) {
  return (
    <section className="my-class">
      <h2>Your class</h2>
      {batch ? (
        <>
          <BatchFacts batch={batch} />
          {batch.nextAt ? <p>Next class: {batch.nextName && <b>{batch.nextName}, </b>}{dayOf(batch.nextAt)}, {timeOf(batch.nextAt)}</p> : <p>First class: {plainDay(batch.starts_on)}</p>}
          {batch.note && <p className="prose">{batch.note}</p>}
          <Enter batch={batch} courseId={courseId} onChange={onChange} />
          <Exercises url={batch.lms_url} />
        </>
      ) : <p>You have joined this course. Your batch and class link will be here soon.</p>}
    </section>
  );
}
