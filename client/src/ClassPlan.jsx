// Admin: the class list of one batch. Which topic is on which date, and the Zoom link of each class.
import { useState } from 'react';
import { api, useApi } from './api.js';
import { classDay, classTime } from './ClassTimes.js';
import { Field, Loading, Problem, Result, useForm } from './ui.jsx';

const toInput = (ms) => new Date(ms + 6 * 3600_000).toISOString().slice(0, 16);

function ClassForm({ batch, topics, row, onClose }) {
  const [topic, setTopic] = useState(String(row.topic_id ?? topics[0]?.id ?? 0));
  const f = useForm(async (v) => {
    const { problem } = await api(row.id ? `/admin/planned/${row.id}` : `/admin/batches/${batch.id}/planned`, row.id ? 'PUT' : 'POST', v);
    onClose(problem ? `The class is saved, but students cannot join it yet. ${problem}` : '');
  });
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>{row.id ? `Change ${row.name}` : 'Add a class'}</h2>
      <label className="field"><span>Topic</span>
        <select name="topic_id" value={topic} onChange={(e) => setTopic(e.target.value)}>
          {topics.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          <option value="0">No topic (extra class)</option>
        </select>
      </label>
      {topic === '0' && <Field label="Name of the class" name="title" defaultValue={row.title || ''} maxLength="190" hint="For example: Mock test. Students see it" />}
      <Field label="Date and time (Bangladesh time)" name="starts" type="datetime-local" required defaultValue={row.starts_at ? toInput(row.starts_at) : ''} />
      <Field label="Length (minutes)" name="minutes" type="number" min="15" max="600" required defaultValue={row.minutes || batch.class_minutes || 90} />
      <Field label="Different Zoom link for this class" name="join_url" type="url" defaultValue={row.join_url || ''} hint="Leave empty to use the link of the batch" />
      {row.id && <label className="check"><input type="checkbox" name="tell" value="1" defaultChecked /> If the date or time changes, tell the students by SMS</label>}
      {topic !== '0' && <label className="check"><input type="checkbox" name="same_topic" value="1" /> Use this link for all coming classes of this topic</label>}
      <Result form={f} />
      <div className="actions">
        <button className="btn red" disabled={f.busy}>Save</button>
        <button type="button" className="btn line" onClick={() => onClose()}>Cancel</button>
      </div>
    </form>
  );
}

export function ClassPlan({ id, onClose, LinkBox }) {
  const { data, error, reload } = useApi(`/admin/batches/${id}/plan`);
  const [row, setRow] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [tell, setTell] = useState(true);
  const run = async (...call) => {
    setBusy(true);
    try { await api(...call); setProblem(''); } catch (e) { setProblem(e.message); }
    setBusy(false);
    setCancelling(null);
    reload();
  };
  const back = <button type="button" className="btn line" onClick={onClose}>Back to batches</button>;
  if (error) return <>{back}<Problem error={error} /></>;
  if (!data) return <Loading />;
  const { batch: b, topics, classes, differs } = data;
  if (row) return <ClassForm batch={b} topics={topics} row={row} onClose={(text) => { setRow(null); if (text !== undefined) { setProblem(text); reload(); } }} />;
  const make = () => run(`/admin/batches/${id}/plan`, 'POST');
  const again = () => window.confirm('Make the coming classes again from the topics and the class days? Dates you moved by hand go back to the class days. Finished, cancelled and extra classes stay.') && make();
  const cancel = (c, shift) => run(`/admin/planned/${c.id}/cancel`, 'PUT', { cancelled: true, shift, tell });
  const bringBack = (c) => run(`/admin/planned/${c.id}/cancel`, 'PUT', { cancelled: false, tell: window.confirm(`Tell the students by SMS that ${c.name} is on again? Cancel brings the class back without an SMS.`) });
  return (
    <>
      {back}
      <h2>{b.name}: class list</h2>
      <p>{b.schedule}</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <h3>Zoom link of this batch</h3>
      <p>It works for every class below that has no link of its own.</p>
      <LinkBox batch={b} onSaved={reload} />
      {!topics.length && <p className="note warn">This course has no topics yet. Go to Courses, press Topics, and add what you teach. Then come back to make the class list.</p>}
      {differs && <p className="note warn">This list does not match the topics of the course. Press Update class list to correct the coming classes, or leave it if you changed it on purpose.</p>}
      <div className="row-actions plan-actions">
        {topics.length > 0 && (classes.length ? <button type="button" disabled={busy} onClick={again}>Update class list</button>
          : <button type="button" className="btn red" disabled={busy} onClick={make}>Make class list</button>)}
        <button type="button" disabled={busy} onClick={() => setRow({})}>Add a class</button>
      </div>
      {!classes.length ? <p className="state">No class list yet. The batch repeats every week on its class days.</p> : (
        <ul className="rows class-list">
          {classes.map((c) => (
            <li key={c.id} className={c.cancelled ? 'past' : c.over ? 'over' : ''}>
              <div><b>{c.name}</b><small>{classDay(c.starts_at)}, {classTime(c.starts_at)} ({c.minutes} minutes)</small></div>
              {c.cancelled ? <span className="badge rejected">No class</span> : c.over ? <span className="badge">Finished</span>
                : !(c.join_url || b.join_url) ? <span className="badge rejected">No link</span>
                  : c.open ? <span className="badge approved">Open now</span> : <span className="badge approved">{c.join_url ? 'Own link' : 'Batch link'}</span>}
              {!c.over && (c.cancelled ? <button type="button" disabled={busy} onClick={() => bringBack(c)}>Bring back</button> : (
                <>
                  <button type="button" onClick={() => setRow(c)}>Change</button>
                  <button type="button" className="danger" onClick={() => setCancelling(cancelling === c.id ? null : c.id)}>Cancel class</button>
                </>
              ))}
              {cancelling === c.id && (
                <div className="cancel-class note warn">
                  <p>{c.topic_id ? `What should happen to ${c.name}?` : `Cancel ${c.name}?`}</p>
                  <label className="check"><input type="checkbox" checked={tell} onChange={(e) => setTell(e.target.checked)} /> Tell the students by SMS that there is no class on this day</label>
                  <div className="row-actions">
                    {c.topic_id > 0 && <button type="button" disabled={busy} onClick={() => cancel(c, true)}>Teach it in the next class, and move the later topics</button>}
                    <button type="button" disabled={busy} onClick={() => cancel(c, false)}>{c.topic_id ? 'Leave it out' : 'Yes, cancel it'}</button>
                    <button type="button" onClick={() => setCancelling(null)}>Go back</button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
