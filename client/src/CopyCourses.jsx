// Admin: takes the courses and batches of one copy of the website to another, such as from the PC to the live site.
import { useState } from 'react';
import { api } from './api.js';
import { Result, useForm } from './ui.jsx';

const count = (n, word, more = `${word}s`) => `${n} ${n === 1 ? word : more}`;

async function download() {
  const url = URL.createObjectURL(new Blob([JSON.stringify(await api('/admin/content'), null, 1)], { type: 'application/json' }));
  Object.assign(document.createElement('a'), { href: url, download: 'ielts-captain-courses.json' }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Upload({ onSaved }) {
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
    onSaved();
  });
  return (
    <form className="copy-courses" onSubmit={save.onSubmit}>
      <h3>Upload courses</h3>
      <p>Choose the file you got from Download courses on your other website. Students, payments and Zoom links are never copied or changed. You see the changes before anything is saved.</p>
      <label className="copy-file">Course file <input type="file" accept=".json,application/json" onChange={choose} /></label>
      {error && <p className="note bad" role="alert">{error}</p>}
      {plan && (
        <ul className="copy-plan">
          {plan.courses.map((c) => (
            <li key={c.title}>
              <b>{c.title}</b> <span className={`badge ${c.isNew ? 'approved' : 'pending'}`}>{c.isNew ? 'New course' : 'Updated'}</span>
              <small>{[c.topics > 0 && count(c.topics, 'new topic'), c.lessons > 0 && count(c.lessons, 'new class material'), c.batches.length > 0 && count(c.batches.length, 'new batch', 'new batches')].filter(Boolean).join(', ') || 'No new topics, batches or materials'}</small>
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

/** The two buttons next to "Add course", and what they open. */
export function CopyCourses({ onSaved }) {
  const [uploading, setUploading] = useState(false);
  const [note, setNote] = useState(null); // [kind, text]
  const save = async () => {
    setUploading(false);
    try { await download(); setNote(['good', 'All courses, class materials and batches are in one file in your Downloads folder.']); } catch (e) { setNote(['bad', e.message]); }
  };
  return (
    <>
      <button type="button" className="btn line" aria-expanded={uploading} onClick={() => { setNote(null); setUploading(!uploading); }}>Upload courses</button>
      <button type="button" className="btn line" onClick={save}>Download courses</button>
      {note && <p className={`note ${note[0]}`} role="status">{note[1]}</p>}
      {uploading && <Upload onSaved={onSaved} />}
    </>
  );
}
