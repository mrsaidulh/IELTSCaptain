// Admin: income, new students and attendance of one month, with an Excel download.
import { useState } from 'react';
import { FaCircleCheck, FaMoneyBillWave, FaRotateLeft, FaUsers } from 'react-icons/fa6';
import { money, plainDay, useApi } from './api.js';
import { Loading, Problem } from './ui.jsx';

const thisMonth = () => new Date(Date.now() + 6 * 3600_000).toISOString().slice(0, 7);
const name = (m) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** This month and the 23 before it */
const months = () => {
  const [y, m] = thisMonth().split('-').map(Number);
  return Array.from({ length: 24 }, (_, i) => new Date(Date.UTC(y, m - 1 - i, 1)).toISOString().slice(0, 7));
};

const List = ({ title, head, rows, empty }) => (
  <>
    <h2>{title}</h2>
    {!rows.length ? <p>{empty}</p> : (
      <div className="table-scroll"><table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={head[j]}>{c}</td>)}</tr>)}</tbody>
      </table></div>
    )}
  </>
);

export function Report({ Figures }) {
  const [month, setMonth] = useState(thisMonth);
  const { data: r, error } = useApi(`/admin/report?month=${month}`);
  const lines = (list) => list.map((x) => [plainDay(x.date), <><b>{x.name}</b><small>{x.phone}</small></>, <>{x.course}{x.batch && <small>{x.batch}</small>}</>, <>{x.method}{x.trx && <small>TrxID {x.trx}</small>}</>, money(x.amount), <a href={`/receipt/${x.id}`} target="_blank" rel="noreferrer">{x.receipt}</a>]);
  const HEAD = ['Date', 'Student', 'Course', 'Method', 'Amount', 'Receipt'];
  return (
    <>
      <div className="inline-form">
        <label className="field"><span>Month</span>
          <select value={month} onChange={(e) => setMonth(e.target.value)}>{months().map((m) => <option key={m} value={m}>{name(m)}</option>)}</select>
        </label>
        <a className="btn red" href={`/api/admin/report.xlsx?month=${month}`} download>Download Excel</a>
      </div>
      {error ? <Problem error={error} /> : !r ? <Loading /> : (
        <>
          <Figures list={[
            [FaMoneyBillWave, 'green', money(r.income), 'Income after refunds'],
            [FaRotateLeft, 'red', money(r.refunded), 'Refunds'],
            [FaCircleCheck, 'violet', r.payments.length, 'Courses sold'],
            [FaUsers, 'amber', r.students.length, 'New student accounts'],
          ]} />
          <List title="Income by course" head={['Course', 'Sold', 'Payments', 'Refunds', 'Income']} empty="No payments in this month." rows={r.courses.map((c) => [c.course, c.sales, money(c.paid), money(c.refunded), money(c.income)])} />
          <List title="Attendance by batch" head={['Batch', 'Classes', 'Students', 'Attendance', 'Late', 'Absent']} empty="No classes with students in this month." rows={r.attendance.map((a) => [<><b>{a.batch}</b><small>{a.course}</small></>, a.classes, a.students, `${a.percent}%`, a.late, a.absent])} />
          <List title="Payments" head={HEAD} empty="No payments in this month." rows={lines(r.payments)} />
          {r.refunds.length > 0 && <List title="Refunds" head={HEAD} rows={lines(r.refunds)} />}
          <List title="New students" head={['Joined', 'Student', 'Email', 'Open courses']} empty="No new accounts in this month." rows={r.students.map((s) => [plainDay(s.date), <><b>{s.name}</b><small>{s.phone}</small></>, s.email, s.courses])} />
          <p className="small-note">A payment counts on the day you approved it, and a refund on the day you wrote it down. Payments from before this report existed count on the day the student sent them.</p>
        </>
      )}
    </>
  );
}
