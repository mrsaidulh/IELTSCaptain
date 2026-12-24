import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, day, useApi } from '../api.js';
import { LeadForm } from '../LeadForm.jsx';
import { site } from '../site.js';
import { ContactList, Field, Loading, PageTitle, Problem, Result, useForm } from '../ui.jsx';

function MessageForm() {
  const f = useForm((v) => api('/contact', 'POST', v));
  return (
    <form className="panel" onSubmit={f.onSubmit}>
      <Field label="Full name" name="name" required maxLength="120" autoComplete="name" />
      <Field label="Email" name="email" type="email" required autoComplete="email" />
      <Field label="Phone number (optional)" name="phone" type="tel" autoComplete="tel" />
      <Field label="Message" name="message" area required maxLength="3000" />
      <Result form={f} ok="Thank you! We have your message and will reply soon." />
      <button className="btn red" disabled={f.busy}>Send message</button>
    </form>
  );
}

export const Contact = () => (
  <>
    <PageTitle sub="Book your free consultation with our expert.">Contact Us</PageTitle>
    <div className="wrap contact-page">
      <div><h2>Talk to us</h2><ContactList /></div>
      <LeadForm backup={<MessageForm />} />
    </div>
  </>
);

export function Vocabulary() {
  const { data, error } = useApi('/vocabulary');
  const [q, setQ] = useState('');
  const [topic, setTopic] = useState('');
  const topics = [...new Set((data || []).map((w) => w.topic).filter(Boolean))].sort();
  const find = q.trim().toLowerCase();
  const shown = (data || []).filter((w) => (!topic || w.topic === topic)
    && (!find || `${w.word} ${w.meaning}`.toLowerCase().includes(find)));
  return (
    <>
      <PageTitle sub="Useful IELTS words with meanings and examples.">Vocabulary</PageTitle>
      <div className="wrap page">
        <div className="filters">
          <Field label="Search" type="search" value={q} onChange={(e) => setQ(e.target.value)} />
          <label className="field"><span>Topic</span>
            <select value={topic} onChange={(e) => setTopic(e.target.value)}>
              <option value="">All topics</option>
              {topics.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
        </div>
        {error ? <Problem error={error} /> : !data ? <Loading /> : !shown.length ? <p className="state">No words found.</p> : (
          <dl className="words">
            {shown.map((w) => (
              <div key={w.id}>
                <dt>{w.word} <i>{w.type}</i></dt>
                <dd>{w.meaning}</dd>
                {w.example && <dd className="example">{w.example}</dd>}
              </div>
            ))}
          </dl>
        )}
      </div>
    </>
  );
}

const PHOTOS = [['course-1', 'Students reading together outside'], ['course-2', 'A teacher helping a student'],
  ['course-3', 'A lesson at the whiteboard'], ['course-4', 'Students working on a writing task']];
export const Gallery = () => (
  <>
    <PageTitle>Gallery</PageTitle>
    <div className="wrap page gallery">{PHOTOS.map(([n, alt]) => <img key={n} src={`/images/${n}.webp`} alt={alt} loading="lazy" />)}</div>
  </>
);

export function Blogs() {
  const { data, error } = useApi('/posts');
  return (
    <>
      <PageTitle sub="Tips and guides for your IELTS preparation.">Blogs</PageTitle>
      <div className="wrap page">
        {error ? <Problem error={error} /> : !data ? <Loading /> : !data.length ? <p className="state">No posts yet.</p> : (
          <div className="order-grid">
            {data.map((p) => (
              <Link key={p.id} to={`/blogs/${p.slug}`} className="panel post-card">
                {p.image && <img src={p.image} alt="" loading="lazy" />}
                <small>{day(p.created_at)}</small><h3>{p.title}</h3><p>{p.summary}</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </>
  );
}

export function Post() {
  const { slug } = useParams();
  const { data, error } = useApi(`/posts/${slug}`);
  useEffect(() => { if (data) document.title = `${data.title} | ${site.name}`; }, [data]);
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  return (
    <>
      <PageTitle sub={day(data.created_at)}>{data.title}</PageTitle>
      <article className="wrap page article">
        <p className="prose">{data.body}</p>
        <Link to="/blogs">All blog posts</Link>
      </article>
    </>
  );
}

export const NotFound = () => (
  <><PageTitle>Page not found</PageTitle><p className="state"><Link to="/">Go to the homepage</Link></p></>
);
