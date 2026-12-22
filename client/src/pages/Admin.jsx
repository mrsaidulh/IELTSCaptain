import { useState } from 'react';
import { api, day, money, useApi } from '../api.js';
import { useUser } from '../user.js';
import { Field, Loading, PageTitle, Problem, Result, useForm } from '../ui.jsx';

const toBd = (ms) => new Date(ms + 6 * 3600_000).toISOString().slice(0, 16);

// [column, label, input type, hint]
const FORMS = {
  courses: {
    one: 'course', title: (r) => r.title, sub: (r) => `${money(r.price)}${r.published ? '' : ' · hidden'}`,
    fields: [['title', 'Title'], ['slug', 'Web address name', 'text', 'Leave empty to create it from the title'],
      ['category', 'Category'], ['instructor', 'Instructor'], ['modules', 'Number of modules', 'number'],
      ['price', 'Price (BDT)', 'number'], ['summary', 'Short summary'], ['description', 'Full description', 'area'],
      ['image', 'Image link', 'text', 'Starts with https:// or /images/'], ['rating', 'Rating (0 to 5)', 'number'],
      ['reviews', 'Number of reviews', 'number'], ['published', 'Show on website', 'checkbox']],
  },
  lessons: {
    one: 'lesson', title: (r) => `${r.position}. ${r.title}`, sub: (r) => (r.is_preview ? 'Free preview' : ''),
    fields: [['title', 'Title'], ['position', 'Order in the list', 'number'],
      ['video_url', 'Video link', 'text', 'YouTube (unlisted) or Vimeo link'],
      ['content', 'Lesson text', 'area'], ['is_preview', 'Free preview (visible before buying)', 'checkbox']],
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
    one: 'blog post', title: (r) => r.title, sub: (r) => (r.published ? day(r.created_at) : 'Hidden'),
    fields: [['title', 'Title'], ['slug', 'Web address name', 'text', 'Leave empty to create it from the title'],
      ['summary', 'Short summary'], ['body', 'Text', 'area'], ['image', 'Image link', 'text', 'Starts with https:// or /images/'],
      ['published', 'Show on website', 'checkbox']],
  },
  vocabulary: {
    one: 'word', title: (r) => r.word, sub: (r) => r.meaning,
    fields: [['word', 'Word'], ['type', 'Type (noun, verb...)'], ['topic', 'Topic'], ['meaning', 'Meaning'], ['example', 'Example sentence']],
  },
};

function Editor({ table, row, extra, onClose }) {
  const { one, fields } = FORMS[table];
  const courses = useApi(table === 'offers' ? '/admin/courses' : null);
  const f = useForm(async (v) => {
    await api(`/admin/${table}${row.id ? `/${row.id}` : ''}`, row.id ? 'PUT' : 'POST', { ...v, ...extra });
    onClose(true);
  });
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <h2>{row.id ? 'Edit' : 'New'} {one}</h2>
      {fields.map(([key, label, type = 'text', hint]) => (type === 'checkbox' ? (
        <label key={key} className="check"><input type="checkbox" name={key} value="1" defaultChecked={row.id ? !!row[key] : key === 'published'} /> {label}</label>
      ) : type === 'course' ? (
        <label key={key} className="field"><span>{label}</span>
          {courses.data && (
            <select name={key} required defaultValue={row[key] ?? ''}>
              <option value="" disabled>Choose</option>
              {courses.data.map((c) => <option key={c.id} value={c.id}>{c.title} ({money(c.price)})</option>)}
            </select>
          )}
        </label>
      ) : (
        <Field key={key} label={label} name={key} hint={hint} defaultValue={type === 'datetime-local' && row[key] ? toBd(row[key]) : row[key] ?? ''}
          {...(type === 'area' ? { area: true } : { type })}
          {...(type === 'number' ? { min: 0, step: key === 'rating' ? 0.1 : 1 } : {})}
          required={key === fields[0][0] || key === 'price' || key === 'ends_at' || key === 'meaning'} />
      )))}
      <Result form={f} />
      <div className="actions">
        <button className="btn red" disabled={f.busy}>Save</button>
        <button type="button" className="btn line" onClick={() => onClose(false)}>Cancel</button>
      </div>
    </form>
  );
}

function Manager({ table, course }) {
  const { data, error, reload } = useApi(`/admin/${table}${course ? `?course_id=${course.id}` : ''}`);
  const [row, setRow] = useState(null);
  const [lessonsOf, setLessonsOf] = useState(null);
  const [problem, setProblem] = useState('');
  const { one, title, sub, link } = FORMS[table];
  if (lessonsOf) {
    return (
      <>
        <button type="button" className="btn line" onClick={() => setLessonsOf(null)}>Back to courses</button>
        <h2>{lessonsOf.title}: lessons</h2>
        <Manager table="lessons" course={lessonsOf} />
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
      <button type="button" className="btn red" onClick={() => setRow(course ? { position: data.length + 1 } : {})}>Add {one}</button>
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <ul className="rows">
        {data.map((r) => (
          <li key={r.id}>
            <div><b>{title(r)}</b><small>{sub(r)}</small></div>
            {link && <a href={link(r)} target="_blank" rel="noreferrer">Open page</a>}
            {table === 'courses' && <button type="button" onClick={() => setLessonsOf(r)}>Lessons</button>}
            <button type="button" onClick={() => setRow(r)}>Edit</button>
            <button type="button" className="danger" onClick={() => remove(r)}>Delete</button>
          </li>
        ))}
      </ul>
      {!data.length && <p className="state">Nothing here yet.</p>}
    </>
  );
}

function Table({ url, head, row }) {
  const { data, error, reload } = useApi(url);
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

function Orders() {
  const [problem, setProblem] = useState('');
  const set = async (id, status, reload) => {
    try { await api(`/admin/orders/${id}`, 'PUT', { status }); setProblem(''); reload(); } catch (e) { setProblem(e.message); }
  };
  return (
    <>
      <p>Check each Transaction ID in your bKash or Nagad app before you approve it.</p>
      <CrmStatus />
      {problem && <p className="note bad" role="alert">{problem}</p>}
      <Table url="/admin/orders" head={['Student', 'Course', 'Payment', 'Date', 'Status', 'Action']} row={(o, reload) => [
        <><b>{o.name}</b><small>{o.email}</small><small>{o.phone}</small></>,
        o.title,
        <><b>{money(o.amount)}</b><small>{o.method} from {o.sender_number}</small><small>TrxID {o.trx_id}</small>{o.offer && <small>Offer: {o.offer}</small>}</>,
        day(o.created_at),
        <span className={`badge ${o.status}`}>{o.status}</span>,
        <div className="row-actions">
          {o.status !== 'approved' && <button type="button" onClick={() => set(o.id, 'approved', reload)}>Approve</button>}
          {o.status !== 'rejected' && <button type="button" className="danger" onClick={() => set(o.id, 'rejected', reload)}>{o.status === 'approved' ? 'Remove access' : 'Reject'}</button>}
        </div>,
      ]} />
    </>
  );
}

const TABS = {
  Orders: () => <Orders />,
  Courses: () => <Manager table="courses" />,
  Offers: () => <Manager table="offers" />,
  Students: () => <Table url="/admin/students" head={['Name', 'Email', 'Phone', 'Courses', 'Joined']} row={(s) => [s.name, s.email, s.phone, s.courses, day(s.created_at)]} />,
  Messages: () => <Table url="/admin/messages" head={['From', 'Message', 'Date']} row={(m) => [<><b>{m.name}</b><small>{m.email}</small><small>{m.phone}</small></>, <span className="prose">{m.message}</span>, day(m.created_at)]} />,
  Blog: () => <Manager table="posts" />,
  Vocabulary: () => <Manager table="vocabulary" />,
  Subscribers: () => <Table url="/admin/subscribers" head={['Email', 'Date']} row={(s) => [s.email, day(s.created_at)]} />,
};

export default function Admin() {
  const { setUser } = useUser();
  const [tab, setTab] = useState('Orders');
  const logout = async () => { await api('/logout', 'POST'); setUser(null); };
  return (
    <>
      <PageTitle>Admin</PageTitle>
      <div className="wrap page admin">
        <nav className="tabs" aria-label="Admin sections">
          {Object.keys(TABS).map((t) => <button key={t} type="button" aria-current={t === tab} onClick={() => setTab(t)}>{t}</button>)}
          <button type="button" onClick={logout}>Log out</button>
        </nav>
        <section key={tab}>{TABS[tab]()}</section>
      </div>
    </>
  );
}
