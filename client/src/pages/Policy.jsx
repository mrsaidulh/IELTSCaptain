// Privacy, terms and refund. The text comes from Admin, Policies.
import { Link } from 'react-router-dom';
import { useApi } from '../api.js';
import { ContactList, Loading, PageTitle, Problem } from '../ui.jsx';

/** "# " is a heading, "- " a point, an empty line starts a new paragraph. */
function PolicyText({ text }) {
  const parts = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const kind = !line ? 'gap' : line.startsWith('# ') ? 'h2' : line.startsWith('- ') ? 'ul' : 'p';
    const last = parts.at(-1);
    if (kind === 'ul' && last?.kind === 'ul') last.lines.push(line.slice(2));
    else if (kind === 'p' && last?.kind === 'p') last.lines.push(line);
    else parts.push({ kind, lines: [line.replace(/^[#-] /, '')] });
  }
  return parts.map(({ kind, lines }, i) => (kind === 'h2' ? <h2 key={i}>{lines[0]}</h2>
    : kind === 'ul' ? <ul key={i}>{lines.map((l) => <li key={l}>{l}</li>)}</ul>
      : kind === 'p' && <p key={i}>{lines.join(' ')}</p>));
}

const NAMES = [['/refund', 'Refund Policy'], ['/terms', 'Terms and Conditions'], ['/privacy', 'Privacy Policy']];

export default function Policy({ slug }) {
  const { data, error } = useApi(`/policies/${slug}`);
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  const day = new Date(data.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
  return (
    <>
      <PageTitle sub={`Last changed on ${day}`}>{data.title}</PageTitle>
      <div className="wrap page policy">
        <article><PolicyText text={data.body} /></article>
        <aside className="panel">
          <h2>Questions?</h2>
          <ContactList />
          <h2>More</h2>
          <ul>{NAMES.filter(([to]) => to !== `/${slug}`).map(([to, name]) => <li key={to}><Link to={to}>{name}</Link></li>)}</ul>
        </aside>
      </div>
    </>
  );
}
