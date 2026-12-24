// The student's class list: every class of all their courses by date, and the topics that have no date yet.
import { classDay, classTime } from './ClassTimes.js';

const MARK = { present: ['approved', 'Present'], late: ['', 'Late'], absent: ['rejected', 'Absent'] };

function Status({ c, readOnly }) {
  if (c.cancelled) return <span className="badge rejected">No class</span>;
  if (c.over) { const [color, text] = MARK[c.mark] || ['', 'Finished']; return <span className={`badge ${color}`}>{text}</span>; }
  if (!c.hasLink) return <span className="badge">Link coming soon</span>;
  if (c.open) return readOnly ? <span className="badge approved">Open now</span> : <a className="btn red" href={`#class-${c.courseId}`}>Join live class</a>;
  return <span className="badge approved">Link ready</span>;
}

const Row = ({ c, many, readOnly }) => (
  <li className={c.cancelled ? 'past' : ''}>
    <span><b>{c.name}</b><small>{classDay(c.starts_at)}, {classTime(c.starts_at)}</small>{many && <small>{c.course}</small>}</span>
    <Status c={c} readOnly={readOnly} />
  </li>
);

/** orders: the open courses, with their batch and topics. attendance: the marks of the student. */
export function MyClasses({ orders, attendance = [], readOnly }) {
  const many = orders.length > 1;
  const all = orders.flatMap((o) => (o.batch?.classes || []).map((c) => ({
    ...c, course: o.title, courseId: o.course_id, mark: attendance.find((a) => a.batch_id === o.batch.id && a.starts_at === c.starts_at)?.status,
  }))).sort((a, b) => a.starts_at - b.starts_at);
  const waiting = orders.flatMap((o) => (o.topics || []).filter((t) => !o.batch?.classes.some((c) => c.topic_id === t.id && !c.cancelled)).map((t) => ({ ...t, course: o.title })));
  const coming = all.filter((c) => !c.over);
  const over = all.filter((c) => c.over).reverse();
  if (!all.length && !waiting.length) return null;
  const list = (rows) => <ul className="my-classes">{rows.map((c) => <Row key={c.id} c={c} many={many} readOnly={readOnly} />)}</ul>;
  return (
    <>
      <h2>My topics and classes</h2>
      {coming.length > 0 && <p>You can join 15 minutes before each class.</p>}
      {list(coming.slice(0, 6))}
      {coming.length > 6 && <details className="more-classes"><summary>Show {coming.length - 6} more {coming.length === 7 ? 'class' : 'classes'}</summary>{list(coming.slice(6))}</details>}
      {waiting.length > 0 && (
        <ul className="my-classes">
          {waiting.map((t) => <li key={t.id}><span><b>{t.title}</b><small>{t.classes} {t.classes === 1 ? 'class' : 'classes'}{many && `, ${t.course}`}</small></span><span className="badge">Date coming soon</span></li>)}
        </ul>
      )}
      {over.length > 0 && <details className="more-classes"><summary>Finished classes ({over.length})</summary>{list(over)}</details>}
    </>
  );
}
