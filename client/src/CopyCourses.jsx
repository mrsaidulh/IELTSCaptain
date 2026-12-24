// Admin: takes the courses and batches of one copy of the website to another, such as from the PC to the live site.
import { useState } from 'react';
import { api } from './api.js';
import { Result, useForm } from './ui.jsx';

const count = (n, word, more = `${word}s`) => `${n} ${n === 1 ? word : more}`;

function Download() {
  const form = useForm(async () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(await api('/admin/content'), null, 1)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'ielts-captain-courses.json' });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  return (
    <form onSubmit={form.onSubmit}>
      <h3>1. Download from here</h3>
      <p>Saves the courses, class materials and batches of this website in one file.</p>
      <Result form={form} ok="The file is in your Downloads folder." />
      <button className="btn line" disabled={form.busy}>Download courses</button>
    </form>
  );
}

function Upload() {
  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState(null);
  const [hideOthers, setHideOthers] = useState(false);
  const [error, setError] = useState('');
  const choose = async (e) => {
    setPlan(null); setFile(null); setError(''); setHideOthers(false);
    const chosen = e.target.files[0];
    if (!chosen) return;
    try {
      let data;
      try { data = JSON.parse(await chosen.text()); } catch { throw new Error('This is not a course file from this website.'); }
      setPlan(await api('/admin/content', 'POST', { file: data }));
      setFile(data);
    } catch (err) { setError(err.message); }
  };
  const save = useForm(async () => {
    await api('/admin/content', 'POST', { file, apply: true, hideOthers });
    setFile(null);
  });
  return (
    <form onSubmit={save.onSubmit}>
      <h3>2. Upload to here</h3>
      <p>Students, payments and Zoom links are never copied or changed. You see the changes before anything is saved.</p>
      <label className="copy-file">Course file <input type="file" accept=".json,application/json" onChange={choose} /></label>
      {error && <p className="note bad" role="alert">{error}</p>}
      {plan && (
        <ul className="copy-plan">
          {plan.courses.map((c) => (
            <li key={c.title}>
              <b>{c.title}</b> <span className={`badge ${c.isNew ? 'approved' : 'pending'}`}>{c.isNew ? 'New course' : 'Updated'}</span>
              <small>{[c.lessons > 0 && count(c.lessons, 'new class material'), c.batches.length > 0 && count(c.batches.length, 'new batch', 'new batches')].filter(Boolean).join(', ') || 'No new batches or materials'}</small>
              {c.batches.length > 0 && <small>{c.batches.map((b) => `${b.name}${b.open ? '' : ': closed for joining'}`).join(' · ')}</small>}
            </li>
          ))}
        </ul>
      )}
      {plan?.others.length > 0 && (
        <label className="check"><input type="checkbox" checked={hideOthers} disabled={!file} onChange={(e) => setHideOthers(e.target.checked)} />
          <span>Hide the courses that are not in the file: {plan.others.join(', ')}. Students who paid can still open them.</span></label>
      )}
      <Result form={save} ok={!file && plan && 'Saved. The courses and batches are on this website now.'} />
      {file && <button className="btn red" disabled={save.busy}>Save on this website</button>}
    </form>
  );
}

export const CopyCourses = () => (
  <>
    <h2>Copy courses</h2>
    <p>Prepare your courses on your computer, then bring them to the live website.</p>
    <div className="copy-courses"><Download /><Upload /></div>
  </>
);
