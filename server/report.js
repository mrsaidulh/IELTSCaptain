// Payment receipts, and the report of one month in Bangladesh time.
import { fail } from './validate.js';
import { xlsx } from './xlsx.js';

const BD = 6 * 3600_000;
const utc = (s) => Date.parse(`${s.replace(' ', 'T')}Z`);
const bdDay = (ms) => new Date(ms + BD).toISOString().slice(0, 10);
const METHOD = { bkash: 'bKash', nagad: 'Nagad', cash: 'Cash', other: 'Other' };
const receiptNo = (o) => `IC-${bdDay(utc(o.created_at)).slice(0, 4)}-${String(o.id).padStart(5, '0')}`;
// Orders from before the approval time was kept count on the day they were sent
const paidAt = (o) => Number(o.approved_at) || utc(o.created_at);
const trx = (o) => (o.trx_id.startsWith('HAND-') ? '' : o.trx_id);
const sum = (list, f) => list.reduce((n, x) => n + f(x), 0);

export function createReports(db) {
  const SALES = `SELECT o.*, u.name, u.phone, u.email, c.title AS course, b.name AS batch, b.schedule FROM orders o
    JOIN users u ON u.id = o.user_id JOIN courses c ON c.id = o.course_id LEFT JOIN batches b ON b.id = o.batch_id
    WHERE (o.status = 'approved' OR o.refunded > 0)`;

  async function month(value) {
    const [, y, m] = /^(20\d\d)-(0[1-9]|1[0-2])$/.exec(String(value)) || fail(400, 'Please choose a month.');
    const from = Date.UTC(y, m - 1, 1) - BD, to = Date.UTC(y, m, 1) - BD;
    const within = (ms) => ms >= from && ms < to;
    const sales = await db.all(`${SALES} ORDER BY o.id`);
    const row = (o) => ({ id: o.id, receipt: receiptNo(o), name: o.name, phone: o.phone, course: o.course, batch: o.batch || '', method: METHOD[o.method] || o.method, trx: trx(o) });
    const payments = sales.filter((o) => within(paidAt(o))).map((o) => ({ ...row(o), date: bdDay(paidAt(o)), amount: o.amount })).sort((a, b) => a.date.localeCompare(b.date));
    // Money that went back counts in the month it was sent back
    const refunds = sales.filter((o) => o.refunded > 0 && within(Number(o.refunded_at))).map((o) => ({ ...row(o), date: bdDay(Number(o.refunded_at)), amount: o.refunded })).sort((a, b) => a.date.localeCompare(b.date));
    const courses = [...new Set([...payments, ...refunds].map((x) => x.course))].sort().map((course) => {
      const got = payments.filter((x) => x.course === course), back = sum(refunds.filter((x) => x.course === course), (x) => x.amount);
      const paid = sum(got, (x) => x.amount);
      return { course, sales: got.length, paid, refunded: back, income: paid - back };
    });
    const stamp = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
    const students = (await db.all(`SELECT u.id, u.name, u.phone, u.email, u.created_at,
        (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'approved') AS courses
      FROM users u WHERE u.role = 'student' AND u.created_at >= ? AND u.created_at < ? ORDER BY u.id`, [stamp(from), stamp(to)]))
      .map(({ created_at, ...u }) => ({ ...u, date: bdDay(utc(created_at)), courses: Number(u.courses) }));
    const marks = await db.all(`SELECT b.id, b.name AS batch, c.title AS course, s.id AS class_id, a.status, a.user_id FROM class_sessions s JOIN batches b ON b.id = s.batch_id
      JOIN courses c ON c.id = b.course_id JOIN attendance a ON a.session_id = s.id WHERE s.cancelled = 0 AND s.starts_at >= ? AND s.starts_at < ? ORDER BY b.name, b.id`, [from, to]);
    const attendance = [...new Set(marks.map((x) => x.id))].map((id) => {
      const own = marks.filter((x) => x.id === id);
      const n = (status) => own.filter((x) => x.status === status).length;
      return { id, batch: own[0].batch, course: own[0].course, classes: new Set(own.map((x) => x.class_id)).size, students: new Set(own.map((x) => x.user_id)).size,
        present: n('present'), late: n('late'), absent: n('absent'), percent: Math.round(((own.length - n('absent')) / own.length) * 100) };
    });
    const paid = sum(payments, (x) => x.amount), refunded = sum(refunds, (x) => x.amount);
    return { month: `${y}-${m}`, paid, refunded, income: paid - refunded, courses, payments, refunds, students, attendance };
  }

  return {
    month,
    async excel(value) {
      const r = await month(value);
      const money = [['Date', 'Receipt', 'Student', 'Phone', 'Course', 'Batch', 'Method', 'Transaction ID', 'Amount (BDT)']];
      const lines = (list) => [...money, ...list.map((x) => [x.date, x.receipt, x.name, x.phone, x.course, x.batch, x.method, x.trx, x.amount])];
      return xlsx([
        { name: 'Summary', rows: [[`IELTS Captain, ${r.month}`, ''], ['Payments (BDT)', r.paid], ['Refunds (BDT)', r.refunded], ['Income after refunds (BDT)', r.income], ['Courses sold', r.payments.length], ['New student accounts', r.students.length]] },
        { name: 'Income by course', rows: [['Course', 'Sold', 'Payments (BDT)', 'Refunds (BDT)', 'Income (BDT)'], ...r.courses.map((c) => [c.course, c.sales, c.paid, c.refunded, c.income])] },
        { name: 'Payments', rows: lines(r.payments) },
        { name: 'Refunds', rows: lines(r.refunds) },
        { name: 'New students', rows: [['Joined', 'Name', 'Phone', 'Email', 'Courses'], ...r.students.map((s) => [s.date, s.name, s.phone, s.email, s.courses])] },
        { name: 'Attendance', rows: [['Batch', 'Course', 'Classes', 'Students', 'Present', 'Late', 'Absent', 'Attendance %'], ...r.attendance.map((a) => [a.batch, a.course, a.classes, a.students, a.present, a.late, a.absent, a.percent])] },
      ]);
    },
    /** Only for the student who paid, and the admin */
    async receipt(user, id) {
      const o = await db.get(`${SALES} AND o.id = ?`, [Number(id) || 0]);
      if (!o || (user.role !== 'admin' && o.user_id !== user.id)) fail(404, 'Receipt not found. You get one after we approve your payment.');
      return { number: receiptNo(o), name: o.name, phone: o.phone, email: o.email, course: o.course, batch: o.batch || '', schedule: o.schedule || '',
        amount: o.amount, method: METHOD[o.method] || o.method, trx: trx(o), sent: bdDay(utc(o.created_at)), approved: bdDay(paidAt(o)),
        refunded: o.refunded, refundedOn: o.refunded ? bdDay(Number(o.refunded_at)) : '' };
    },
  };
}
