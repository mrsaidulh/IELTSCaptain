// Practice test scores: the page where the admin writes them for a batch, and what one student sees.
import { useState } from 'react';
import { api, plainDay, useApi } from './api.js';
import { SKILLS, bandOf, isCorrect } from './bands.js';
import { Field, Loading, Problem, Result, useForm } from './ui.jsx';

const band = (n) => Number(n).toFixed(1);
const shortDay = (s) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const words = (t) => `${shortDay(t.taken_on)}, ${t.name}: band ${band(t.band)}${t.correct === null ? '' : ` (${t.correct} of 40)`}`;

/** The band of one skill, test after test. The list under it has the same numbers in words. */
function BandLine({ tests }) {
  const [at, setAt] = useState(null);
  const W = 440, H = 150, left = 30, right = 34, top = 14, bottom = 26;
  const bands = tests.map((t) => t.band);
  const low = Math.max(0, Math.floor(Math.min(...bands)) - 1), high = Math.min(9, Math.ceil(Math.max(...bands)) + 1);
  const x = (i) => left + (i / (tests.length - 1)) * (W - left - right);
  const y = (b) => top + ((high - b) / (high - low)) * (H - top - bottom);
  const ticks = Array.from({ length: high - low + 1 }, (_, i) => low + i).filter((b) => high - low <= 4 || (b - low) % 2 === 0);
  const last = tests.length - 1;
  const half = (W - left - right) / last / 2;
  return (
    <div className="band-line">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Band from ${band(bands[0])} to ${band(bands[last])} in ${tests.length} tests`} onMouseLeave={() => setAt(null)}>
        {ticks.map((b) => <g key={b}><line x1={left} x2={W - right} y1={y(b)} y2={y(b)} className="grid" /><text x={left - 10} y={y(b) + 4} textAnchor="end">{b}</text></g>)}
        {at !== null && <line x1={x(at)} x2={x(at)} y1={top} y2={H - bottom} className="cross" />}
        <polyline points={tests.map((t, i) => `${x(i)},${y(t.band)}`).join(' ')} />
        {tests.map((t, i) => <circle key={t.id} cx={x(i)} cy={y(t.band)} r={i === at ? 6 : 4.5} />)}
        <text x={x(last) + 10} y={y(bands[last]) + 5} className="end">{band(bands[last])}</text>
        <text x={left} y={H - 5}>{shortDay(tests[0].taken_on)}</text>
        <text x={W - right} y={H - 5} textAnchor="end">{shortDay(tests[last].taken_on)}</text>
        {tests.map((t, i) => <rect key={t.id} x={x(i) - half} width={half * 2} y="0" height={H} fill="transparent" onMouseEnter={() => setAt(i)} onClick={() => setAt(i)} />)}
      </svg>
      <small aria-live="polite">{at === null ? 'Touch a point to see the test.' : words(tests[at])}</small>
    </div>
  );
}

/** One student's scores, on their dashboard and on their page in admin */
export function MyScores({ rows }) {
  const skills = Object.keys(SKILLS).map((k) => [SKILLS[k].name, rows.filter((r) => r.skill === k)]).filter(([, list]) => list.length);
  if (!skills.length) return <p>Practice test scores appear here after the first test.</p>;
  return (
    <>
      <div className="score-cards">
        {skills.map(([name, list]) => {
          const change = list.at(-1).band - list[0].band;
          return (
            <section key={name} className="score-card">
              <h3>{name}</h3>
              <p><b>{band(list.at(-1).band)}</b> newest band{list.length > 1 && <>, {change > 0 ? `up ${band(change)} since the first test` : change < 0 ? `down ${band(-change)} since the first test` : 'the same as in the first test'}</>}</p>
              {list.length > 1 && <BandLine tests={list} />}
              <details><summary>{list.length === 1 ? 'See the test' : `See all ${list.length} tests`}</summary><ul>{[...list].reverse().map((t) => <li key={t.id}>{words(t)}</li>)}</ul></details>
            </section>
          );
        })}
      </div>
      <small>These are practice tests. A band made from correct answers is an estimate, and your real IELTS score can be different.</small>
    </>
  );
}

function TestForm({ batch, students, test, onClose }) {
  const old = Object.fromEntries((test.scores || []).map((s) => [s.user_id, s]));
  const [skill, setSkill] = useState(test.skill || 'reading-ac');
  const [by, setBy] = useState(test.id && test.scores[0]?.correct === null ? 'band' : 'correct');
  const correct = !!SKILLS[skill].table && by === 'correct';
  const [values, setValues] = useState(() => Object.fromEntries(students.map((s) => [s.id, String((by === 'correct' ? old[s.id]?.correct : old[s.id]?.band) ?? '')])));
  // A number of answers is not a band, so changing the way empties the boxes
  const change = (nextSkill, nextBy) => {
    if ((!!SKILLS[nextSkill].table && nextBy === 'correct') !== correct) setValues(Object.fromEntries(students.map((s) => [s.id, ''])));
    setSkill(nextSkill);
    setBy(nextBy);
  };
  const f = useForm(async (v) => {
    const body = { name: v.name, taken_on: v.taken_on, skill, by, scores: students.map((s) => ({ user_id: s.id, value: values[s.id] })) };
    await api(test.id ? `/admin/scores/${test.id}` : `/admin/batches/${batch}/scores`, test.id ? 'PUT' : 'POST', body);
    onClose(true);
  });
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>{test.id ? 'Change the test' : 'New test'}</h2>
      <Field label="Name of the test" name="name" required maxLength="120" defaultValue={test.name || ''} hint="For example: Practice test 1. Students see it" />
      <Field label="Date of the test" name="taken_on" type="date" required defaultValue={test.taken_on || new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 10)} />
      <label className="field"><span>What was it about?</span>
        <select value={skill} onChange={(e) => change(e.target.value, by)}>{Object.entries(SKILLS).map(([k, s]) => <option key={k} value={k}>{s.name}</option>)}</select>
      </label>
      {SKILLS[skill].table && (
        <label className="field"><span>What do you write for each student?</span>
          <select value={by} onChange={(e) => change(skill, e.target.value)}><option value="correct">Correct answers out of 40</option><option value="band">The band</option></select>
        </label>
      )}
      <p>Leave the box empty for a student who did not take the test.</p>
      <ul className="rows score-list">
        {students.map((s) => {
          const n = Number(values[s.id]);
          return (
            <li key={s.id}>
              <div><b>{s.name}</b><small>{s.phone}</small></div>
              <input type="number" min="0" max={correct ? 40 : 9} step={correct ? 1 : 0.5} aria-label={`Score of ${s.name}`} value={values[s.id]} onChange={(e) => setValues({ ...values, [s.id]: e.target.value })} />
              <span>{correct && values[s.id] !== '' && isCorrect(n) ? `Band ${band(bandOf(skill, n))}` : ''}</span>
            </li>
          );
        })}
      </ul>
      <Result form={f} />
      <div className="actions">
        <button className="btn red" disabled={f.busy}>Save scores</button>
        <button type="button" className="btn line" onClick={() => onClose()}>Cancel</button>
      </div>
    </form>
  );
}

/** Admin: the tests of one batch */
export function BatchScores({ id, onClose }) {
  const { data, error, reload } = useApi(`/admin/batches/${id}/scores`);
  const [test, setTest] = useState(null);
  const [problem, setProblem] = useState('');
  const back = <button type="button" className="btn line" onClick={onClose}>Back to batches</button>;
  if (error) return <>{back}<Problem error={error} /></>;
  if (!data) return <Loading />;
  if (test) return <TestForm batch={id} students={data.students} test={test} onClose={(saved) => { setTest(null); if (saved) reload(); }} />;
  const remove = async (t) => {
    if (!window.confirm(`Delete ${t.name} and the scores of ${t.scores.length} students? You cannot undo this.`)) return;
    try { await api(`/admin/scores/${t.id}`, 'DELETE'); setProblem(''); } catch (e) { setProblem(e.message); }
    reload();
  };
  return (
    <>
      {back}
      <h2>{data.name}: test scores</h2>
      <p>{data.schedule}</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {data.students.length ? <button type="button" className="btn red" onClick={() => setTest({})}>Add a test</button> : <p className="state">This batch has no students yet.</p>}
      {data.students.length > 0 && !data.tests.length && <p className="state">No tests yet.</p>}
      <ul className="rows">
        {data.tests.map((t) => (
          <li key={t.id}>
            <div><b>{t.name}</b><small>{SKILLS[t.skill].name}, {plainDay(t.taken_on)}</small><small>{t.scores.length} of {data.students.length} students, average band {band(t.scores.reduce((n, s) => n + s.band, 0) / t.scores.length)}</small></div>
            <button type="button" onClick={() => setTest(t)}>See or change</button>
            <button type="button" className="danger" onClick={() => remove(t)}>Delete</button>
          </li>
        ))}
      </ul>
    </>
  );
}
