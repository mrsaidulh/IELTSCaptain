import { useState } from 'react';
import {
  FaArrowUpRightFromSquare, FaBell, FaBookOpen, FaCalendarDays, FaChartColumn, FaCircleCheck, FaClock, FaEnvelope, FaFileLines, FaGaugeHigh, FaGear, FaMoneyBillWave, FaNewspaper, FaReceipt, FaRightFromBracket, FaSpellCheck, FaStar, FaTag, FaUsers,
} from 'react-icons/fa6';
import { api, batchLabel, day, money, plainDay, useApi } from '../api.js';
import { attendedText, MyAttendance, Register } from '../Attendance.jsx';
import { Policies, Settings } from '../AdminSettings.jsx';
import { ClassPlan } from '../ClassPlan.jsx';
import { Report } from '../Report.jsx';
import { AdminReviews } from '../Reviews.jsx';
import { BatchScores, MyScores } from '../Scores.jsx';
import { CopyCourses } from '../CopyCourses.jsx';
import { courseDraft } from '../courseDraft.js';
import { useUser } from '../user.js';
import { Field, Loading, Problem, Result, useForm } from '../ui.jsx';

const toBd = (ms) => new Date(ms + 6 * 3600_000).toISOString().slice(0, 16);

// [column, label, input type, hint]
const FORMS = {
  courses: {
    one: 'course', title: (r) => r.title, sub: (r) => money(r.price), pic: (r) => r.image || '/images/about.webp',
    label: (r) => (!r.published ? ['hidden', 'Hidden'] : r.coming_soon ? ['', 'Coming soon'] : ['approved', 'Open']),
    fields: [['title', 'Title'], ['slug', 'Web address name', 'text', 'Leave empty to create it from the title'],
      ['category', 'Category'], ['price', 'Price students pay (BDT)', 'number'],
      ['regular_price', 'Regular price (BDT)', 'number', 'Shown crossed out, with the discount. Use your real normal price. 0 hides it'],
      ['duration', 'Length of the course', 'text', 'For example: 12 live classes, 4 weeks. The course card shows the number of classes from here'],
      ['summary', 'Short summary'], ['image', 'Image link', 'text', 'Starts with https:// or /images/'],
      ['intro_video', 'Intro video link', 'text', 'YouTube or Vimeo. It replaces the image on the course page'],
      ['outcomes', 'What students will learn', 'area', 'One point on each line'],
      ['includes', 'What the course includes', 'area', 'One point on each line'],
      ['syllabus', 'Class plan', 'area', 'Shown only when the course has no topics. First line: the week or topic. Next lines: what you teach. Leave an empty line before the next one'],
      ['requirements', 'What students need', 'area', 'One point on each line'],
      ['description', 'Full description', 'area'],
      ['audience', 'Who the course is for', 'area', 'One point on each line'],
      ['instructor', 'Instructor name'], ['teacher_bio', 'About the instructor', 'area', 'Experience, your own IELTS score, how you teach'],
      ['teacher_photo', 'Instructor photo link', 'text', 'Starts with https:// or /images/'],
      ['faq', 'Common questions', 'area', 'First line: the question. Next lines: the answer. Leave an empty line before the next question'],
      ['published', 'Admission', 'admission']],
  },
  batches: {
    one: 'batch', title: (r) => `${r.name}: ${plainDay(r.starts_on)}`,
    sub: (r) => [r.schedule, r.seats ? `${r.seats} seats` : 'No seat limit', !r.join_url && 'no class link yet', !r.published && 'closed for joining'].filter(Boolean).join(' · '),
    fields: [['name', 'Batch name', 'text', 'For example: R15'], ['starts_on', 'First class', 'date', 'People can join until this day'],
      ['ends_on', 'Last class', 'date', 'The Join button stops after this day. Empty means the classes go on'],
      ['class_days', 'Class days', 'days'], ['class_time', 'Class starts at (Bangladesh time)', 'time'],
      ['class_minutes', 'Length of a class (minutes)', 'number', 'Students can join from 15 minutes before the start until the end'],
      ['seats', 'Seats', 'number', '0 means no limit'],
      ['join_url', 'Live class link', 'text', 'Zoom. Students never see it, they press a Join button'],
      ['lms_url', 'Exercises and tests link', 'text', 'Moodle. Only students who paid see it'],
      ['note', 'Message to the students', 'text', 'Shown above the Join button'], ['published', 'Open for joining', 'checkbox']],
  },
  lessons: {
    one: 'material', title: (r) => `${r.position}. ${r.title}`, sub: (r) => (r.is_preview ? 'Free before joining' : 'Opens after joining'),
    fields: [['title', 'Title'], ['position', 'Order in the list', 'number'],
      ['video_url', 'Video link', 'text', 'YouTube (unlisted) or Vimeo link'],
      ['content', 'Text', 'area'], ['is_preview', 'Free to read before joining', 'checkbox']],
  },
  topics: {
    one: 'topic', title: (r) => `${r.position}. ${r.title}`, sub: (r) => `${r.classes} live ${r.classes === 1 ? 'class' : 'classes'}`,
    fields: [['title', 'Topic', 'text', 'For example: True, False, Not Given'], ['classes', 'Number of live classes', 'number', 'How many classes you need to teach it'],
      ['position', 'Order in the course', 'number'], ['about', 'Short text', 'text', 'Shown on the course page. You can leave it empty']],
  },
  offers: {
    one: 'offer', title: (r) => r.title,
    sub: (r) => `${money(r.price)} · ${r.ends_at > Date.now() ? 'ends' : 'ended'} ${toBd(r.ends_at).replace('T', ', ')}${r.published ? '' : ' · hidden'}`,
    link: (r) => `/offer/${r.slug}`,
    fields: [['title', 'Title', 'text', 'The headline of the page, e.g. Your webinar price for the full course'],
      ['slug', 'Web address name', 'text', 'Short, because it goes in SMS. Leave empty to create it from the title'],
      ['course_id', 'Course', 'course'], ['price', 'Webinar price (BDT)', 'number'], ['ends_at', 'Ends (Bangladesh time)', 'datetime-local'],
      ['note', 'Short text under the title', 'text', 'Empty shows the course summary'], ['published', 'Show on website', 'checkbox']],
  },
  posts: {
    one: 'blog post', title: (r) => r.title, sub: (r) => (r.published ? day(r.created_at) : 'Hidden'), pic: (r) => r.image,
    fields: [['title', 'Title'], ['slug', 'Web address name', 'text', 'Leave empty to create it from the title'],
      ['summary', 'Short summary'], ['body', 'Text', 'area'], ['image', 'Image link', 'text', 'Starts with https:// or /images/'],
      ['published', 'Show on website', 'checkbox']],
  },
  vocabulary: {
    one: 'word', title: (r) => r.word, sub: (r) => r.meaning,
    fields: [['word', 'Word'], ['type', 'Type (noun, verb...)'], ['topic', 'Topic'], ['meaning', 'Meaning'], ['example', 'Example sentence']],
  },
};

const WEEKDAYS = [[6, 'Sat'], [0, 'Sun'], [1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri']];
function DaysField({ label, name, value }) {
  const [days, setDays] = useState((value || '').split(',').filter(Boolean).map(Number));
  return (
    <fieldset className="days">
      <legend>{label}</legend>
      <input type="hidden" name={name} value={days.join(',')} />
      {WEEKDAYS.map(([n, text]) => (
        <label key={n}><input type="checkbox" checked={days.includes(n)} onChange={() => setDays(days.includes(n) ? days.filter((d) => d !== n) : [...days, n])} /> {text}</label>
      ))}
    </fieldset>
  );
}

// One choice for two columns: is the course on the website, and can people buy it
const ADMISSION = [['open', 'Open: students can buy it'], ['locked', 'Coming soon: shown with a lock, nobody can buy it'], ['hidden', 'Hidden: visitors do not see it']];
function AdmissionField({ label, row }) {
  const [now, setNow] = useState(!row.id ? 'hidden' : !row.published ? 'hidden' : row.coming_soon ? 'locked' : 'open');
  return (
    <label className="field"><span>{label}</span>
      <select value={now} onChange={(e) => setNow(e.target.value)}>{ADMISSION.map(([id, text]) => <option key={id} value={id}>{text}</option>)}</select>
      <input type="hidden" name="published" value={now === 'hidden' ? '' : '1'} />
      <input type="hidden" name="coming_soon" value={now === 'locked' ? '1' : ''} />
    </label>
  );
}

/** Opens a locked course for admission with one press, or locks it again. */
function LockButton({ c, onDone, onProblem }) {
  const [busy, setBusy] = useState(false);
  const press = async () => {
    setBusy(true);
    try {
      if (c.coming_soon) {
        if (!c.price) throw new Error(`Set the price of ${c.title} first: press Edit.`);
        const today = toBd(Date.now()).slice(0, 10);
        const free = (await api(`/admin/batches?course_id=${c.id}`)).filter((b) => b.published && b.starts_on >= today);
        const about = free.length ? `Batches: ${free.map((b) => b.name).join(', ')}.` : 'It has NO open batch, so students would pay without a class time. Add a batch first.';
        if (!window.confirm(`Open ${c.title} for admission at ${money(c.price)}? ${about}`)) return;
      } else if (!window.confirm(`Lock ${c.title}? Nobody can buy it until you unlock it. Students who already have it keep it.`)) return;
      await api(`/admin/courses/${c.id}`, 'PUT', { ...c, coming_soon: !c.coming_soon });
      onProblem('');
      onDone();
    } catch (e) { onProblem(e.message); } finally { setBusy(false); }
  };
  return <button type="button" disabled={busy} onClick={press}>{c.coming_soon ? 'Unlock' : 'Lock'}</button>;
}

/** The people who pressed "Tell me when it opens" */
function WaitingList({ course, people, onClose }) {
  return (
    <>
      <button type="button" className="btn line" onClick={onClose}>Back to courses</button>
      <h2>{course.title}: waiting list</h2>
      <p>These people want to know when the course opens. They are in the CRM too, with the tag "Waiting: {course.title}".</p>
      <div className="table-scroll">
        <table>
          <thead><tr><th>Name</th><th>Mobile number</th><th>Asked on</th><th>CRM</th></tr></thead>
          <tbody>{people.map((p) => <tr key={p.id}><td><b>{p.name}</b></td><td>{p.phone}</td><td>{clock(Number(p.created_at))}</td><td>{p.sent ? 'Sent' : 'Not sent yet'}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

function Editor({ table, row, extra, onClose }) {
  const { one, fields } = FORMS[table];
  const courses = useApi(table === 'offers' ? '/admin/courses' : null);
  const [filled, setFilled] = useState('');
  const fillDraft = (e) => {
    const boxes = Object.entries(courseDraft).map(([key, text]) => [e.target.form.elements[key], text]).filter(([box]) => !box.value.trim());
    for (const [box, text] of boxes) box.value = text;
    setFilled(boxes.length ? `${boxes.length} boxes filled. Read them before you save.` : 'No box is empty.');
  };
  const f = useForm(async (v) => {
    await api(`/admin/${table}${row.id ? `/${row.id}` : ''}`, row.id ? 'PUT' : 'POST', { ...v, ...extra });
    onClose(true);
  });
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>{row.id ? 'Edit' : 'New'} {one}</h2>
      {table === 'courses' && (
        <div className="row-actions draft">
          <button type="button" onClick={fillDraft}>Fill the empty boxes with suggested text</button>
          <span>{filled || 'Read it and change it before you save.'}</span>
        </div>
      )}
      {fields.map(([key, label, type = 'text', hint]) => (type === 'checkbox' ? (
        <label key={key} className="check"><input type="checkbox" name={key} value="1" defaultChecked={row.id ? !!row[key] : key === 'published'} /> {label}</label>
      ) : type === 'admission' ? <AdmissionField key={key} label={label} row={row} /> : type === 'days' ? <DaysField key={key} label={label} name={key} value={row[key]} /> : type === 'course' ? (
        <label key={key} className="field"><span>{label}</span>
          {courses.data && (
            <select name={key} required defaultValue={row[key] ?? ''}>
              <option value="" disabled>Choose</option>
              {courses.data.map((c) => <option key={c.id} value={c.id}>{c.title} ({money(c.price)})</option>)}
            </select>
          )}
        </label>
      ) : (
        <Field key={key} label={label} name={key} hint={hint} defaultValue={type === 'datetime-local' && row[key] ? toBd(row[key]) : row[key] ?? (key === 'classes' ? 1 : '')}
          {...(type === 'area' ? { area: true } : { type })}
          {...(type === 'number' ? { min: 0, step: 1 } : {})}
          required={key === fields[0][0] || key === 'price' || key === 'ends_at' || key === 'starts_on' || key === 'class_time' || key === 'class_minutes' || key === 'meaning'} />
      )))}
      <Result form={f} />
      <div className="actions">
        <button className="btn red" disabled={f.busy}>Save</button>
        <button type="button" className="btn line" onClick={() => onClose(false)}>Cancel</button>
      </div>
    </form>
  );
}

const clock = (ms) => `${plainDay(toBd(ms).slice(0, 10))}, ${toBd(ms).slice(11)}`;

/** The students of one batch, the device each of them uses, and whether the Zoom links are personal. */
function ClassList({ id, onClose }) {
  const { data, error, reload } = useApi(`/admin/batches/${id}/class`);
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (...call) => {
    setBusy(true);
    try { await api(...call); setProblem(''); } catch (e) { setProblem(e.message); }
    setBusy(false);
    reload();
  };
  const back = <button type="button" className="btn line" onClick={onClose}>Back to batches</button>;
  if (error) return <>{back}<Problem error={error} /></>;
  if (!data) return <Loading />;
  const { batch: b, zoom, students, others } = data;
  const addStudent = async (e) => {
    e.preventDefault();
    const order = e.target.elements.order.value;
    if (await mayMove(order, b.id)) run(`/admin/orders/${order}/batch`, 'PUT', { batch_id: b.id });
  };
  return (
    <>
      {back}
      <h2>{b.name}: students and devices</h2>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      {!b.join_url ? <p className="note bad">This batch has no class link yet. Press Edit to add it.</p>
        : !zoom.connected ? <p className="note bad">Zoom is not connected, so everyone in this batch gets the same Zoom link and could share it. Add the three ZOOM_ keys to the website's .env file.</p>
          : !zoom.meeting ? <p className="note bad">This is not a Zoom meeting link, so students cannot get personal links.</p>
            : zoom.problem ? (
              <div className="note bad">
                <p>Students cannot join yet. {zoom.problem}</p>
                <div className="row-actions"><button type="button" disabled={busy} onClick={() => run(`/admin/batches/${id}/zoom`, 'POST')}>Set up this Zoom meeting</button></div>
              </div>
            ) : <p className="note good">Personal Zoom links are on. Each student gets their own link.</p>}
      <div className="row-actions">
        <span>{data.open ? 'The Join button is open now.' : 'The Join button is closed now. It opens 15 minutes before class.'}</span>
        {data.openedByHand ? <button type="button" disabled={busy} onClick={() => run(`/admin/batches/${id}/open`, 'POST', { open: false })}>Stop the extra class</button>
          : !data.open && <button type="button" disabled={busy} onClick={() => run(`/admin/batches/${id}/open`, 'POST', { open: true })}>Open for 3 hours (extra class)</button>}
      </div>
      <h3>{students.length} {students.length === 1 ? 'student' : 'students'}{b.seats > 0 && ` for ${b.seats} seats`}</h3>
      {others.length > 0 && (
        <form className="inline-form" onSubmit={addStudent}>
          <label className="field"><span>Put a student in this batch</span>
            <select name="order" required defaultValue="">
              <option value="" disabled>Choose</option>
              {others.map((o) => <option key={o.order_id} value={o.order_id}>{o.name}, {o.phone} ({o.batch ? `now in ${o.batch}` : 'no batch yet'})</option>)}
            </select>
          </label>
          <button className="btn red" disabled={busy}>Add</button>
        </form>
      )}
      {!students.length ? <p className="state">No students in this batch yet.</p> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Student</th><th>Class device</th><th>Last joined</th><th>Tries from another device</th></tr></thead>
            <tbody>{students.map((s) => (
              <tr key={s.id}>
                <td><b>{s.name}</b><small>{s.phone}</small></td>
                <td>{s.device ? (
                  <div className="row-actions">{s.device}<button type="button" disabled={busy} onClick={() => window.confirm(`Reset the device of ${s.name}? The next device they join with becomes their class device.`) && run(`/admin/students/${s.id}/device`, 'DELETE')}>Reset</button></div>
                ) : 'Not joined yet'}</td>
                <td>{s.last_join ? clock(s.last_join) : '-'}</td>
                <td>{s.blocked || '-'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Manager({ table, course }) {
  const { data, error, reload } = useApi(`/admin/${table}${course ? `?course_id=${course.id}` : ''}`);
  const [row, setRow] = useState(null);
  const waiting = useApi(table === 'courses' ? '/admin/waiting' : null).data || [];
  const [waitFor, setWaitFor] = useState(null);
  const [inside, setInside] = useState(null); // { of: course, table: 'batches', 'topics' or 'lessons' }
  const [problem, setProblem] = useState('');
  const [listed, setListed] = useState(null); // the batch whose students are shown
  const [register, setRegister] = useState(null); // the batch whose attendance is shown
  const [planned, setPlanned] = useState(null); // the batch whose class list is shown
  if (planned) return <ClassPlan id={planned} LinkBox={LinkBox} onClose={() => { setPlanned(null); reload(); }} />;
  const { one, title, sub, link, pic, label } = FORMS[table];
  if (waitFor) return <WaitingList course={waitFor} people={waiting.filter((w) => w.course_id === waitFor.id)} onClose={() => setWaitFor(null)} />;
  if (register) return <Register id={register} onClose={() => setRegister(null)} />;
  if (listed) return <ClassList id={listed} onClose={() => { setListed(null); reload(); }} />;
  if (inside) {
    return (
      <>
        <button type="button" className="btn line" onClick={() => setInside(null)}>Back to courses</button>
        <h2>{inside.of.title}: {inside.table === 'lessons' ? 'class materials' : inside.table}</h2>
        {inside.table === 'topics' && <p>What you teach in the live classes, in order. All batches of this course use the same topics. When you are done, go to Batches, press Classes and make the class list.</p>}
        {inside.table === 'lessons' && <p>Extra notes or videos for your students. Visitors see the titles, so delete the ones you do not use.</p>}
        <Manager table={inside.table} course={inside.of} />
      </>
    );
  }
  if (row) {
    return <Editor table={table} row={row} extra={course && { course_id: course.id }} onClose={(saved) => { setRow(null); if (saved) reload(); }} />;
  }
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  const remove = async (r) => {
    if (!window.confirm(`Delete "${title(r)}"? This cannot be undone.`)) return;
    try { await api(`/admin/${table}/${r.id}`, 'DELETE'); setProblem(''); reload(); } catch (e) { setProblem(e.message); }
  };
  return (
    <>
      <div className="list-actions">
        <button type="button" className="btn red" onClick={() => setRow(course ? { position: data.length + 1 } : {})}>Add {one}</button>
        {table === 'courses' && <CopyCourses onSaved={reload} />}
      </div>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <ul className="rows">
        {data.map((r) => (
          <li key={r.id}>
            {pic?.(r) && <img src={pic(r)} alt="" loading="lazy" />}
            <div><b>{title(r)}</b>{label && <span className={`badge ${label(r)[0]}`}>{label(r)[1]}</span>}<small>{sub(r)}</small></div>
            {link && <a href={link(r)} target="_blank" rel="noreferrer">Open page</a>}
            {table === 'batches' && <button type="button" onClick={() => setPlanned(r.id)}>Classes</button>}
            {table === 'batches' && <button type="button" onClick={() => setListed(r.id)}>Students</button>}
            {table === 'batches' && <button type="button" onClick={() => setRegister(r.id)}>Attendance</button>}
            {table === 'courses' && (
              <>
                <a href={`/courses/${r.slug}`} target="_blank" rel="noreferrer">Open page</a>
                {!!r.published && <LockButton c={r} onDone={reload} onProblem={setProblem} />}
                {waiting.some((w) => w.course_id === r.id) && <button type="button" onClick={() => setWaitFor(r)}>Waiting ({waiting.filter((w) => w.course_id === r.id).length})</button>}
                <button type="button" onClick={() => setInside({ of: r, table: 'topics' })}>Topics</button>
                <button type="button" onClick={() => setInside({ of: r, table: 'batches' })}>Batches</button>
                <button type="button" onClick={() => setInside({ of: r, table: 'lessons' })}>Materials</button>
              </>
            )}
            <button type="button" onClick={() => setRow(r)}>Edit</button>
            <button type="button" className="danger" onClick={() => remove(r)}>Delete</button>
          </li>
        ))}
      </ul>
      {!data.length && <p className="state">Nothing here yet.</p>}
    </>
  );
}

/** The first letter of a name in a circle. The colour stays the same for the same name. */
function Person({ name, children }) {
  const letter = [...name.trim()][0] || '?';
  return (
    <div className="person">
      <span className={`face c${[...name].reduce((n, c) => n + c.codePointAt(0), 0) % 5}`} aria-hidden="true">{letter.toUpperCase()}</span>
      <div>{children}</div>
    </div>
  );
}

/** "from" is a list that the page has loaded already. */
function Table({ url, from, head, row }) {
  const own = useApi(from ? null : url);
  const { data, error, reload } = from || own;
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  if (!data.length) return <p className="state">Nothing here yet.</p>;
  return (
    <div className="table-scroll">
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{data.map((r) => <tr key={r.id}>{row(r, reload).map((cell, i) => <td key={head[i]}>{cell}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

// Whether the CRM has heard about every account and payment
function CrmStatus() {
  const { data, reload } = useApi('/admin/crm');
  const [problem, setProblem] = useState('');
  if (!data) return null;
  if (!data.connected) return <p className="note bad">The CRM is not connected, so it does not know who has paid. Add CRM_SYNC_KEY to the website's .env file.</p>;
  const sendAll = async () => {
    try { await api('/admin/crm', 'POST'); setProblem(''); setTimeout(reload, 1500); } catch (e) { setProblem(e.message); }
  };
  return (
    <div className="row-actions">
      <span>{data.waiting ? `${data.waiting} student${data.waiting > 1 ? 's' : ''} still to send to the CRM${data.problem ? ` (${data.problem})` : ''}. The website tries again every minute.` : 'The CRM is up to date.'}</span>
      <button type="button" onClick={sendAll}>Send all students again</button>
      {problem && <span role="alert">{problem}</span>}
    </div>
  );
}

// Where the SMS about a new payment goes
function PaymentAlerts() {
  const { data, reload } = useApi('/admin/alerts');
  const [editing, setEditing] = useState(false);
  const f = useForm(async (v) => { await api('/admin/alerts', 'PUT', v); setEditing(false); reload(); });
  if (!data?.connected) return null; // the CRM sends the SMS, and CrmStatus already says it is not connected
  return (
    <>
      {data.failed > 0 && <p className="note bad">{data.failed} SMS could not be sent this week. Check your SMS balance in the CRM.</p>}
      {editing ? (
        <form className="inline-form" onSubmit={f.onSubmit}>
          <Field label="Your mobile number" name="phone" type="tel" defaultValue={data.phone} hint="Empty switches the alerts off" />
          <button className="btn red" disabled={f.busy}>Save</button>
          <button type="button" className="btn line" onClick={() => setEditing(false)}>Cancel</button>
          <Result form={f} />
        </form>
      ) : (
        <div className="row-actions">
          <span>{data.phone ? `An SMS goes to ${data.phone} for each new payment.` : 'You do not get an SMS for new payments yet.'}</span>
          <button type="button" onClick={() => setEditing(true)}>{data.phone ? 'Change number' : 'Add your number'}</button>
        </div>
      )}
    </>
  );
}

const PAID_BY = { cash: 'Cash', bkash: 'bKash', nagad: 'Nagad', other: 'Other' };
const Payment = ({ o }) => (
  <>
    <b>{money(o.amount)}</b>
    <small>{PAID_BY[o.method] || o.method}{o.sender_number && ` from ${o.sender_number}`}</small>
    <small>{o.trx_id.startsWith('HAND-') ? 'Added by hand' : `TrxID ${o.trx_id}`}</small>
    {o.offer && <small>Offer: {o.offer}</small>}
    {o.refunded > 0 && <small className="bad">{money(o.refunded)} sent back</small>}
    {(o.status === 'approved' || o.refunded > 0) && <small><a href={`/receipt/${o.id}`} target="_blank" rel="noreferrer">Receipt</a></small>}
  </>
);

/** Before a student moves: says which topics the new batch had already, and asks. */
async function mayMove(order, batch) {
  try {
    const { warning } = await api(`/admin/orders/${order}/move/${batch}`);
    return !warning || window.confirm(`${warning}\n\nMove the student anyway?`);
  } catch { return true; } // the move itself says what is wrong
}

/** Chooses the batch of one order. Shown only when the course has batches. */
function BatchPick({ order, course, value, name, batches, onMove }) {
  const list = batches.filter((b) => b.course_id === course);
  return list.length > 0 && (
    <select className="batch-pick" aria-label={`Batch for ${name}`} value={value} onChange={async (e) => { const to = Number(e.target.value); if (await mayMove(order, to)) onMove(order, to); }}>
      <option value="0">No batch yet</option>
      {list.map((b) => <option key={b.id} value={b.id}>{batchLabel(b)}</option>)}
    </select>
  );
}

const EVENTS = { login: 'Logged in', register: 'Made the account', reset: 'New password by SMS', wrong: 'Wrong password', class: 'Joined class', blocked: 'Tried from another device',
  locked: 'Tried to log in while locked', lock: 'Account locked', unlock: 'Account unlocked', password: 'Password changed' };
const DEVICE = { this: 'Class device', other: 'Other device', none: 'No class device yet' };

function LoginHistory({ rows }) {
  if (!rows.length) return <p>No logins recorded yet.</p>;
  return (
    <div className="table-scroll history">
      <table>
        <thead><tr><th>Date and time</th><th>What</th><th>IP address</th><th>Device</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={i}>
            <td>{clock(r.created_at)}</td>
            <td><span className={['wrong', 'blocked', 'locked', 'lock'].includes(r.kind) ? 'badge rejected' : ''}>{EVENTS[r.kind] || r.kind}</span>{r.batch && <small>{r.batch}</small>}</td>
            <td>{r.ip || '-'}</td>
            <td>{r.device}<small>{DEVICE[r.status]}</small></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

// No letters or numbers that look alike, because the admin reads it out or types it in a message
const makePassword = () => Array.from(crypto.getRandomValues(new Uint32Array(10)), (n) => 'abcdefghjkmnpqrstuvwxyz23456789'[n % 31]).join('');

/** A new password that the admin gives to the student. It is shown only here, never again. */
function NewPassword({ student, onClose }) {
  const [password, setPassword] = useState('');
  const [saved, setSaved] = useState('');
  const f = useForm(async () => { await api(`/admin/students/${student.id}/password`, 'PUT', { password }); setSaved(password); });
  if (saved) {
    return (
      <div className="note good">
        <p>The new password of {student.name} is <b>{saved}</b></p>
        <p>Give it to the student now, because it is not shown again. All their older logins have ended.</p>
        <div className="row-actions"><button type="button" onClick={onClose}>Done</button></div>
      </div>
    );
  }
  return (
    <form className="inline-form" onSubmit={f.onSubmit}>
      <Field label="New password" name="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength="8" maxLength="72" autoComplete="off" />
      <button type="button" className="btn line" onClick={() => setPassword(makePassword())}>Make one for me</button>
      <button className="btn red" disabled={f.busy}>Save password</button>
      <button type="button" className="btn line" onClick={onClose}>Cancel</button>
      <Result form={f} />
    </form>
  );
}

/** Gives a course to someone who paid outside the website. With a student it adds a course, without one it makes the account. */
function Enrol({ student, onClose }) {
  const courses = useApi('/admin/courses');
  const batches = useApi('/admin/batches').data || [];
  const [course, setCourse] = useState('');
  const open = batches.filter((b) => b.course_id === Number(course));
  const f = useForm(async (v) => onClose(await api('/admin/enrol', 'POST', { ...v, user_id: student?.id })));
  if (courses.error) return <Problem error={courses.error} />;
  if (!courses.data) return <Loading />;
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>{student ? `Add a course for ${student.name}` : 'Add a student'}</h2>
      {!student && (
        <>
          <Field label="Full name" name="name" required maxLength="120" />
          <Field label="Email" name="email" type="email" required hint="The student logs in with it. If it already has an account, the course goes there." />
          <Field label="Mobile number" name="phone" type="tel" required />
        </>
      )}
      <label className="field"><span>Course</span>
        <select name="course_id" required value={course} onChange={(e) => setCourse(e.target.value)}>
          <option value="" disabled>Choose</option>
          {courses.data.map((c) => <option key={c.id} value={c.id}>{c.title} ({money(c.price)})</option>)}
        </select>
      </label>
      {open.length > 0 && (
        <label className="field"><span>Batch</span>
          <select key={course} name="batch_id" defaultValue="0">
            <option value="0">Choose later</option>
            {open.map((b) => <option key={b.id} value={b.id}>{batchLabel(b)}</option>)}
          </select>
        </label>
      )}
      <Field label="Amount paid (BDT)" name="amount" type="number" min="0" required hint="Write 0 if it was free" />
      <label className="field"><span>Paid by</span>
        <select name="method" defaultValue="cash">{Object.entries(PAID_BY).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
      </label>
      <Field label="Transaction ID (if there is one)" name="trx_id" maxLength="60" />
      <label className="check"><input type="checkbox" name="sms" defaultChecked /> Tell the student by SMS</label>
      <Result form={f} />
      <div className="row-actions">
        <button className="btn red" disabled={f.busy}>Give the course</button>
        <button type="button" className="btn line" onClick={() => onClose()}>Cancel</button>
      </div>
    </form>
  );
}

const lastLesson = (ms) => (ms ? day(new Date(ms).toISOString().slice(0, 19)) : '-');

function Student({ id, onClose, note }) {
  const { data, error, reload } = useApi(`/admin/students/${id}`);
  const batches = useApi('/admin/batches').data || [];
  const [adding, setAdding] = useState(false);
  const [problem, setProblem] = useState('');
  const [changing, setChanging] = useState(false);
  const run = async (...call) => {
    try { await api(...call); setProblem(''); } catch (e) { setProblem(e.message); }
    reload();
  };
  const lock = (locked) => {
    if (locked && !window.confirm(`Lock the account of ${data.student.name}? They are logged out now and cannot log in or join classes until you unlock it.`)) return;
    run(`/admin/students/${id}/lock`, 'PUT', { locked });
  };
  const back = <button type="button" className="btn line" onClick={onClose}>Back to students</button>;
  if (error) return <>{back}<Problem error={error} /></>;
  if (!data) return <Loading />;
  const { student: s, courses, orders, device, history, attendance, scores } = data;
  if (adding) return <Enrol student={s} onClose={(saved) => { setAdding(false); if (saved) reload(); }} />;
  return (
    <>
      {back}
      {note && <p className="note good">{note}</p>}
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <h2>{s.name} {!!s.locked && <span className="badge rejected">Locked</span>}</h2>
      <p><a href={`tel:${s.phone}`}>{s.phone}</a><br /><a href={`mailto:${s.email}`}>{s.email}</a><br />Joined {day(s.created_at)}</p>
      {changing ? <NewPassword student={s} onClose={() => { setChanging(false); reload(); }} /> : (
        <div className="row-actions account-actions">
          <a href={`/admin/students/${s.id}`} target="_blank" rel="noreferrer">View dashboard</a>
          <button type="button" onClick={() => setChanging(true)}>Change password</button>
          {s.locked ? <button type="button" onClick={() => lock(false)}>Unlock account</button> : <button type="button" className="danger" onClick={() => lock(true)}>Lock account</button>}
        </div>
      )}
      <div className="section-head">
        <h2>Courses</h2>
        <button type="button" className="btn red" onClick={() => setAdding(true)}>Add a course</button>
      </div>
      {!courses.length && <p>No open course yet.</p>}
      {courses.map((c) => {
        const done = c.lessons.filter((l) => l.done);
        const last = Math.max(0, ...done.map((l) => l.done_at || 0));
        return (
          <div key={c.id}>
          <div className="row-actions batch-row">
            <b>{c.title}</b>
            {batches.some((b) => b.course_id === c.id) ? <BatchPick order={c.order_id} course={c.id} value={c.batch_id} name={s.name} batches={batches} onMove={(order, batch_id) => run(`/admin/orders/${order}/batch`, 'PUT', { batch_id })} /> : <span>This course has no batches yet. Add one under Courses.</span>}
          </div>
          <details className="progress">
            <summary>
              <b>Class materials</b>
              <progress value={done.length} max={c.lessons.length || 1} aria-label="Lessons finished" />
              <small>{done.length} of {c.lessons.length} lessons finished{last ? `, last one ${lastLesson(last)}` : ''}</small>
            </summary>
            <ol>{c.lessons.map((l) => <li key={l.id}>{l.title}<small>{l.done ? `Finished${l.done_at ? ` ${lastLesson(l.done_at)}` : ''}` : 'Not finished'}</small></li>)}</ol>
          </details>
          </div>
        );
      })}
      <h2>Attendance</h2>
      <MyAttendance rows={attendance} />
      <h2>Test scores</h2>
      <MyScores rows={scores} />
      <h2>Class device</h2>
      <div className="row-actions">
        {device ? (
          <>
            <span>{device.name}, since {clock(device.moves_since)}{device.moves > 0 && `. Changed ${device.moves} ${device.moves === 1 ? 'time' : 'times'} with an SMS code`}</span>
            <button type="button" onClick={() => window.confirm(`Reset the device of ${s.name}? The next device they join with becomes their class device.`) && run(`/admin/students/${s.id}/device`, 'DELETE')}>Reset device</button>
          </>
        ) : <span>Not chosen yet. It will be the first device they join a class with.</span>}
      </div>
      <h2>Login history</h2>
      <LoginHistory rows={history} />
      <h2>Payments</h2>
      {!orders.length ? <p>No payments yet.</p> : (
        <div className="table-scroll">
          <table>
            <thead><tr><th>Course</th><th>Payment</th><th>Date</th><th>Status</th></tr></thead>
            <tbody>{orders.map((o) => (
              <tr key={o.id}><td>{o.title}</td><td><Payment o={o} /></td><td>{day(o.created_at)}</td><td><span className={`badge ${o.status}`}>{STATUS[o.status]}</span></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </>
  );
}

function Students() {
  const [open, setOpen] = useState(null); // { id, note }
  const [adding, setAdding] = useState(false);
  if (adding) {
    return (
      <Enrol onClose={(saved) => {
        setAdding(false);
        if (saved) setOpen({ id: saved.user_id, note: saved.isNew ? 'The account is ready. The student makes a password with "Forgot your password?" on the log in page.' : 'This email already had an account, so the course was added there.' });
      }} />
    );
  }
  if (open) return <Student id={open.id} note={open.note} onClose={() => setOpen(null)} />;
  return (
    <>
      <button type="button" className="btn red" onClick={() => setAdding(true)}>Add a student</button>
      <Table url="/admin/students" head={['Student', 'Batch', 'Attendance', 'Last login', 'Class device', 'Courses', 'Lessons finished', 'Joined']} row={(s) => [
        <Person name={s.name}><button type="button" className="as-link" onClick={() => setOpen({ id: s.id })}>{s.name}</button>{!!s.locked && <> <span className="badge rejected">Locked</span></>}<small>{s.phone}</small><small>{s.email}</small></Person>,
        s.batches ? s.batches.split(',').map((b) => <small key={b}>{b}</small>) : '-',
        s.classes ? attendedText(s.attended, s.classes) : '-',
        s.last_login ? clock(s.last_login) : '-',
        s.device || '-',
        s.courses,
        s.courses ? `${s.done} of ${s.lessons}` : '-',
        day(s.created_at),
      ]} />
    </>
  );
}

/** Numbers at the top of a page: [icon, colour, number, text] */
const Figures = ({ list }) => (
  <ul className="figures">
    {list.map(([Icon, colour, number, text]) => <li key={text}><span className={`ico ${colour}`}><Icon aria-hidden="true" /></span><div><b>{number}</b>{text}</div></li>)}
  </ul>
);
const STATUS = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' };
const withStatus = (orders, status) => (orders.data || []).filter((o) => o.status === status);
/** What is left after the money that went back */
const income = (orders) => money((orders.data || []).filter((o) => o.status === 'approved' || o.refunded > 0).reduce((sum, o) => sum + o.amount - o.refunded, 0));

/** The first page: what needs work today */
function Overview({ orders, go }) {
  const { user } = useUser();
  const students = useApi('/admin/students').data;
  const timetable = useApi('/admin/timetable').data;
  const waiting = useApi('/admin/waiting').data || [];
  if (orders.error) return <Problem error={orders.error} />;
  if (!orders.data || !students || !timetable) return <Loading />;
  const pending = withStatus(orders, 'pending');
  const next = timetable.batches.filter((b) => !b.over && b.nextAt).sort((a, b) => a.nextAt - b.nextAt);
  const noLink = next.filter((b) => !b.hasLink).length;
  const hour = Number(toBd(Date.now()).slice(11, 13));
  return (
    <>
      <div className="hello">
        <h2>{hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'}, {user.name}</h2>
        <p>{pending.length ? `${pending.length} payment${pending.length > 1 ? 's are' : ' is'} waiting for your approval.` : 'No payment is waiting for you.'}{noLink > 0 && ` ${noLink} batch${noLink > 1 ? 'es have' : ' has'} no Zoom link yet.`}</p>
        <div>
          <button type="button" onClick={() => go('Orders')}>See orders</button>
          <button type="button" onClick={() => go('Batches')}>See batches</button>
        </div>
      </div>
      <Figures list={[
        [FaClock, 'amber', pending.length, 'Payments to approve'],
        [FaMoneyBillWave, 'green', income(orders), 'Total income after refunds'],
        [FaUsers, 'violet', students.length, 'Student accounts'],
        [FaBell, 'red', waiting.length, 'Waiting for a locked course'],
      ]} />
      <div className="two">
        <div className="card">
          <div className="card-head"><h3>Next classes</h3><button type="button" className="as-link" onClick={() => go('Batches')}>All batches</button></div>
          {!next.length && <p>No classes are planned.</p>}
          <ul className="mini">
            {next.slice(0, 5).map((b) => (
              <li key={b.id}>
                <span className="ico violet"><FaCalendarDays aria-hidden="true" /></span>
                <div><b>{b.name}, {b.course}</b><small>{clock(b.nextAt)}</small></div>
                <span className={`badge ${b.hasLink ? 'approved' : 'rejected'}`}>{b.hasLink ? 'Zoom ready' : 'No Zoom link'}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="card">
          <div className="card-head"><h3>Latest orders</h3><button type="button" className="as-link" onClick={() => go('Orders')}>All orders</button></div>
          {!orders.data.length && <p>No orders yet.</p>}
          <ul className="mini">
            {orders.data.slice(0, 5).map((o) => (
              <li key={o.id}>
                <Person name={o.name}><b>{o.name}</b><small>{o.title}, {money(o.amount)}</small></Person>
                <span className={`badge ${o.status}`}>{STATUS[o.status]}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

/** Money the admin has sent back in bKash or Nagad. This only writes it down. */
function Refund({ order: o, onClose }) {
  const f = useForm(async (v) => { await api(`/admin/orders/${o.id}/refund`, 'PUT', v); onClose(true); });
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>Refund for {o.name}</h2>
      <p>{o.title}, {money(o.amount)}, paid by {PAID_BY[o.method] || o.method}{o.sender_number && ` from ${o.sender_number}`}</p>
      <p className="note warn">Send the money in your bKash or Nagad app first. This page does not send money. It only writes the refund down for the receipt and the report.</p>
      <Field label="Amount sent back (BDT)" name="amount" type="number" min="0" max={o.amount} required defaultValue={o.refunded || o.amount} hint="Write 0 to undo a refund" />
      {o.status === 'approved' && <label className="check"><input type="checkbox" name="remove" value="1" defaultChecked={!o.refunded} /> Also take the course away from this student</label>}
      <Result form={f} />
      <div className="actions"><button className="btn red" disabled={f.busy}>Save refund</button><button type="button" className="btn line" onClick={() => onClose()}>Cancel</button></div>
    </form>
  );
}

function Orders({ orders }) {
  const [refund, setRefund] = useState(null);
  const [problem, setProblem] = useState('');
  const batches = useApi('/admin/batches').data || [];
  const move = async (id, batch_id, reload) => {
    try { await api(`/admin/orders/${id}/batch`, 'PUT', { batch_id }); setProblem(''); } catch (e) { setProblem(e.message); }
    reload();
  };
  const set = async (id, status, reload) => {
    try { await api(`/admin/orders/${id}`, 'PUT', { status }); setProblem(''); reload(); } catch (e) { setProblem(e.message); }
  };
  if (refund) return <Refund order={refund} onClose={(saved) => { setRefund(null); if (saved) orders.reload(); }} />;
  return (
    <>
      {orders.data && (
        <Figures list={[
          [FaClock, 'amber', withStatus(orders, 'pending').length, 'Waiting for your approval'],
          [FaCircleCheck, 'violet', withStatus(orders, 'approved').length, 'Approved orders'],
          [FaMoneyBillWave, 'green', income(orders), 'Total income after refunds'],
        ]} />
      )}
      <div className="card notices">
        <CrmStatus />
        <PaymentAlerts />
      </div>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <Table from={orders} head={['Student', 'Course', 'Payment', 'Date', 'Status', 'Action']} row={(o, reload) => [
        <Person name={o.name}><b>{o.name}</b><small>{o.email}</small><small>{o.phone}</small></Person>,
        <>
          {o.title}
          <BatchPick order={o.id} course={o.course_id} value={o.batch_id} name={o.name} batches={batches} onMove={(id, batch) => move(id, batch, reload)} />
        </>,
        <Payment o={o} />,
        day(o.created_at),
        <span className={`badge ${o.status}`}>{STATUS[o.status]}</span>,
        <div className="row-actions">
          {o.status !== 'approved' && <button type="button" onClick={() => set(o.id, 'approved', reload)}>Approve</button>}
          {o.status !== 'rejected' && <button type="button" className="danger" onClick={() => set(o.id, 'rejected', reload)}>{o.status === 'approved' ? 'Remove access' : 'Reject'}</button>}
          {(o.status === 'approved' || o.refunded > 0) && <button type="button" onClick={() => setRefund(o)}>Refund</button>}
        </div>,
      ]} />
    </>
  );
}

/** The link box of one batch. Saving it also turns on personal links in that Zoom meeting. */
function LinkBox({ batch, onSaved }) {
  const [saved, setSaved] = useState(null); // { ok } or { problem }
  const f = useForm(async (v) => {
    setSaved(null);
    const { problem } = await api(`/admin/batches/${batch.id}/link`, 'PUT', v);
    setSaved(problem ? { problem } : { ok: true });
    onSaved();
  });
  return (
    <form className="link-box" onSubmit={f.onSubmit}>
      <input name="join_url" type="url" aria-label={`Zoom link of ${batch.name}`} placeholder="Paste the Zoom link of this batch" defaultValue={batch.join_url} autoComplete="off" />
      <button disabled={f.busy}>Save link</button>
      {saved?.ok && <small role="status">Saved</small>}
      {saved?.problem && <small className="bad" role="alert">The link is saved, but students cannot join yet. {saved.problem}</small>}
      <Result form={f} />
    </form>
  );
}

/** When the students of one batch get an SMS before each class */
function Reminder({ batch, onSaved }) {
  const [problem, setProblem] = useState('');
  const save = async (e) => {
    try { await api(`/admin/batches/${batch.id}/remind`, 'PUT', { minutes: Number(e.target.value) }); setProblem(''); } catch (err) { setProblem(err.message); }
    onSaved();
  };
  return (
    <label className="remind"><FaBell aria-hidden="true" />Reminder SMS
      <select value={batch.remind_minutes} onChange={save}>
        {[[0, 'Off'], [30, '30 minutes before'], [60, '1 hour before'], [120, '2 hours before'], [180, '3 hours before']].map(([m, text]) => <option key={m} value={m}>{text}</option>)}
      </select>
      {batch.remind_minutes > 0 && <small>{batch.students} SMS for each class</small>}
      {problem && <small className="bad" role="alert">{problem}</small>}
    </label>
  );
}

/** Every batch of every course on one page: time, students, Zoom link and attendance */
function Batches() {
  const { data, error, reload } = useApi('/admin/timetable');
  const courses = useApi('/admin/courses').data || [];
  const [view, setView] = useState(null); // { plan }, { list }, { register } or { edit, course }
  const [course, setCourse] = useState('');
  const close = () => { setView(null); reload(); };
  if (view?.plan) return <ClassPlan id={view.plan} LinkBox={LinkBox} onClose={close} />;
  if (view?.list) return <ClassList id={view.list} onClose={close} />;
  if (view?.register) return <Register id={view.register} onClose={close} />;
  if (view?.scores) return <BatchScores id={view.scores} onClose={close} />;
  if (view?.edit) return <Editor table="batches" row={view.edit} extra={{ course_id: view.course }} onClose={close} />;
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  // The next class comes first, finished batches last.
  const list = [...data.batches].sort((a, b) => a.over - b.over || (a.nextAt || Infinity) - (b.nextAt || Infinity) || 0);
  return (
    <>
      <form className="inline-form" onSubmit={(e) => { e.preventDefault(); setView({ edit: {}, course: Number(course) }); }}>
        <label className="field"><span>New batch for</span>
          <select required value={course} onChange={(e) => setCourse(e.target.value)}>
            <option value="" disabled>Choose the course</option>
            {courses.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
        <button className="btn red">Add batch</button>
      </form>
      {!data.zoom && <p className="note bad">Zoom is not connected on this website yet. Until then, all students of a batch get the same link and could share it.</p>}
      {!data.sms && <p className="note bad">The CRM is not connected, so no reminder SMS can be sent before the classes.</p>}
      {!list.length && <p className="state">No batches yet.</p>}
      <ul className="batch-list">
        {list.map((b) => (
          <li key={b.id}>
            <div className="batch-top">
              <div>
                <h3>{b.name} {b.over ? <span className="badge">Finished</span> : b.open && b.hasLink ? <span className="badge approved">Join button is open</span> : !b.hasLink && <span className="badge rejected">No Zoom link</span>}</h3>
                <p>{b.course}</p>
              </div>
              <p><b>{b.schedule || 'No class time'}</b>{!b.over && b.nextAt && <small>Next class: {clock(b.nextAt)}{b.nextName && `, ${b.nextName}`}</small>}{!b.over && !b.classes && <small>No class list yet. It repeats every week.</small>}</p>
              <p><b>{b.students}{b.seats > 0 && ` of ${b.seats}`} students</b>{b.seats > 0 && b.students > b.seats && <small className="bad">More than the seats</small>}</p>
            </div>
            {b.clashes.length > 0 && <p className="note bad">Same class time as {b.clashes.join(', ')}. One Zoom user can usually run only one meeting at a time.</p>}
            {!b.over && <LinkBox batch={b} onSaved={reload} />}
            {!b.over && data.sms && <Reminder batch={b} onSaved={reload} />}
            <div className="row-actions">
              <button type="button" onClick={() => setView({ plan: b.id })}>Classes</button>
              <button type="button" onClick={() => setView({ list: b.id })}>Students</button>
              <button type="button" onClick={() => setView({ register: b.id })}>Attendance</button>
              <button type="button" onClick={() => setView({ scores: b.id })}>Test scores</button>
              <button type="button" onClick={() => setView({ edit: b, course: b.course_id })}>Edit days and time</button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const TABS = {
  Dashboard: { icon: FaGaugeHigh, about: 'What needs your attention today.', show: (p) => <Overview {...p} /> },
  Orders: { icon: FaReceipt, about: 'Check each Transaction ID in your bKash or Nagad app before you approve it.', show: (p) => <Orders {...p} /> },
  Courses: { icon: FaBookOpen, about: 'What you teach, the price and whether admission is open.', show: () => <Manager table="courses" /> },
  Offers: { icon: FaTag, about: 'Special prices for people who came to a webinar.', show: () => <Manager table="offers" /> },
  Batches: { icon: FaCalendarDays, about: 'Class times, Zoom links, students and attendance.', show: () => <Batches /> },
  Students: { icon: FaUsers, about: 'Accounts, batches, logins and class devices.', show: () => <Students /> },
  Reports: { icon: FaChartColumn, about: 'Income, new students and attendance of each month.', show: () => <Report Figures={Figures} /> },
  Reviews: { icon: FaStar, about: 'What students wrote after their course. You decide what goes on the website.', show: (p) => <AdminReviews onChange={p.reviews.reload} /> },
  Messages: { icon: FaEnvelope, about: 'What visitors wrote on the contact page.', show: () => <Table url="/admin/messages" head={['From', 'Message', 'Date']} row={(m) => [<Person name={m.name}><b>{m.name}</b><small>{m.email}</small><small>{m.phone}</small></Person>, <span className="prose">{m.message}</span>, day(m.created_at)]} /> },
  Blog: { icon: FaNewspaper, about: 'Articles on your website.', show: () => <Manager table="posts" /> },
  Vocabulary: { icon: FaSpellCheck, about: 'Words on the vocabulary page.', show: () => <Manager table="vocabulary" /> },
  Subscribers: { icon: FaBell, about: 'People who left their email address.', show: () => <Table url="/admin/subscribers" head={['Email', 'Date']} row={(s) => [s.email, day(s.created_at)]} /> },
  Policies: { icon: FaFileLines, about: 'The refund, terms and privacy pages.', show: () => <Policies /> },
  Settings: { icon: FaGear, about: 'Protect the login of this admin panel.', show: () => <Settings /> },
};

export default function Admin() {
  const { user, setUser } = useUser();
  const [tab, setTab] = useState('Dashboard');
  const orders = useApi('/admin/orders');
  const reviews = useApi('/admin/reviews');
  const waiting = { Orders: withStatus(orders, 'pending').length, Reviews: withStatus(reviews, 'pending').length };
  const go = (name) => { setTab(name); orders.reload(); window.scrollTo(0, 0); };
  const logout = async () => { await api('/logout', 'POST'); setUser(null); };
  const { about, show } = TABS[tab];
  return (
    <div className="admin-shell">
      <aside className="side">
        <a href="/" className="side-logo"><img src="/images/logo.webp" alt="IELTS Captain" /></a>
        <nav aria-label="Admin sections">
          {Object.entries(TABS).map(([name, { icon: Icon }]) => (
            <button key={name} type="button" aria-current={name === tab} onClick={() => go(name)}><Icon aria-hidden="true" />{name}{waiting[name] > 0 && <i>{waiting[name]}<span className="sr"> waiting</span></i>}</button>
          ))}
        </nav>
      </aside>
      <div className="admin-main">
        <header className="topbar">
          <div><h1>{tab}</h1><p>{about}</p></div>
          <div className="who"><Person name={user.name}>{user.name}</Person></div>
          <a href="/" target="_blank" rel="noreferrer"><FaArrowUpRightFromSquare aria-hidden="true" />View website</a>
          <button type="button" onClick={logout}><FaRightFromBracket aria-hidden="true" />Log out</button>
        </header>
        <section key={tab} className="admin">{show({ orders, go, reviews })}</section>
      </div>
    </div>
  );
}
