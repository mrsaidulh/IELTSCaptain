import { useState } from 'react';
import { api, useApi } from './api.js';
import { Loading, Problem } from './ui.jsx';

const MARK = { present: 'Present', late: 'Late', absent: 'Absent' };
const COLOR = { present: 'approved', late: '', absent: 'rejected' };
const at = (ms, options) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', ...options });
const classDay = (ms) => at(ms, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const time = (ms) => at(ms, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
const count = (marks, status) => marks.filter((m) => m.status === status).length;
const percent = (attended, all) => `${Math.round((attended / all) * 100)}%`;

/** "8 of 10 classes (80%)" */
export const attendedText = (attended, all) => (all ? `${attended} of ${all} ${all === 1 ? 'class' : 'classes'} (${percent(attended, all)})` : 'No classes yet');

/** One student's classes, on their dashboard and on their page in admin */
export function MyAttendance({ rows }) {
  if (!rows.length) return <p>Attendance appears here after the first class.</p>;
  const attended = rows.length - count(rows, 'absent');
  return (
    <details className="progress">
      <summary>
        <b>{attendedText(attended, rows.length)}</b>
        <progress value={attended} max={rows.length} aria-label="Classes attended" />
        <small>Present {count(rows, 'present')}, late {count(rows, 'late')}, absent {count(rows, 'absent')}. Press to see each class.</small>
      </summary>
      <ul className="class-marks">
        {rows.map((r) => (
          <li key={r.id}>
            <span>{r.title && <b>{r.title}</b>}{r.title && <br />}{classDay(r.starts_at)}, {time(r.starts_at)}<small>{r.course}, {r.batch}{!!r.extra && ', extra class'}</small></span>
            <span className={`badge ${COLOR[r.status]}`}>{MARK[r.status]}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

/** The register of one batch: a sheet for each class, and the total of each student */
export function Register({ id, onClose }) {
  const { data, error, reload } = useApi(`/admin/batches/${id}/attendance`);
  const [picked, setPicked] = useState(0);
  const [problem, setProblem] = useState('');
  const save = async (url, body) => {
    try { await api(url, 'PUT', body); setProblem(''); } catch (e) { setProblem(e.message); }
    reload();
  };
  const back = <button type="button" className="btn line" onClick={onClose}>Back to batches</button>;
  if (error) return <>{back}<Problem error={error} /></>;
  if (!data) return <Loading />;
  const { classes } = data;
  const c = classes.find((x) => x.id === picked) || classes[0];
  const totals = new Map();
  for (const x of classes.filter((y) => !y.cancelled)) {
    for (const m of x.marks) {
      const t = totals.get(m.user_id) || { id: m.user_id, name: m.name, phone: m.phone, present: 0, late: 0, absent: 0 };
      t[m.status] += 1;
      totals.set(m.user_id, t);
    }
  }
  const all = (t) => t.present + t.late + t.absent;
  // The students who miss the most classes come first.
  const students = [...totals.values()].sort((a, b) => b.absent / all(b) - a.absent / all(a) || a.name.localeCompare(b.name));
  return (
    <>
      {back}
      <h2>{data.name}: attendance</h2>
      <p>{data.schedule}</p>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {!c ? <p className="state">No classes to show yet. A class appears here when it ends, if the batch has students.</p> : (
        <>
          <div className="row-actions">
            <label className="field"><span>Class</span>
              <select value={c.id} onChange={(e) => setPicked(Number(e.target.value))}>
                {classes.map((x) => (
                  <option key={x.id} value={x.id}>
                    {classDay(x.starts_at)}, {time(x.starts_at)}{x.title ? `, ${x.title}` : x.extra ? ' (extra class)' : ''}: {x.cancelled ? 'no class' : `${x.marks.length - count(x.marks, 'absent')} of ${x.marks.length} came`}
                  </option>
                ))}
              </select>
            </label>
            {c.cancelled ? <button type="button" onClick={() => save(`/admin/classes/${c.id}`, { cancelled: false })}>There was a class</button>
              : <button type="button" onClick={() => window.confirm('Was there no class on this day? It will not count for any student. You can undo this.') && save(`/admin/classes/${c.id}`, { cancelled: true })}>There was no class</button>}
          </div>
          {c.cancelled ? <p className="note">There was no class on this day, so it does not count.</p> : (
            <>
              <p>Present {count(c.marks, 'present')}, late {count(c.marks, 'late')}, absent {count(c.marks, 'absent')}</p>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Student</th><th>Pressed Join</th><th>Attendance</th></tr></thead>
                  <tbody>{c.marks.map((m) => (
                    <tr key={m.user_id}>
                      <td><b>{m.name}</b><small>{m.phone}</small></td>
                      <td>{m.joined_at ? time(m.joined_at) : '-'}</td>
                      <td>
                        <select className={`mark ${m.status}`} aria-label={`Attendance of ${m.name}`} value={m.status} onChange={(e) => save(`/admin/classes/${c.id}/students/${m.user_id}`, { status: e.target.value })}>
                          {Object.entries(MARK).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                        </select>
                        {!!m.edited && <small>Changed by you</small>}
                      </td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
          {students.length > 0 && (
            <>
              <h2>All classes together</h2>
              <div className="table-scroll">
                <table>
                  <thead><tr><th>Student</th><th>Came to</th><th>Late</th><th>Absent</th></tr></thead>
                  <tbody>{students.map((t) => (
                    <tr key={t.id}><td><b>{t.name}</b><small>{t.phone}</small></td><td>{attendedText(t.present + t.late, all(t))}</td><td>{t.late}</td><td>{t.absent}</td></tr>
                  ))}</tbody>
                </table>
              </div>
            </>
          )}
        </>
      )}
    </>
  );
}
