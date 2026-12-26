// Admin: the SMS code of the login, and the texts of the policy pages.
import { useState } from 'react';
import { api, useApi } from './api.js';
import { Field, Loading, Problem, Result, useForm } from './ui.jsx';

export function Settings() {
  const { data, error, reload } = useApi('/admin/login-code');
  const [step, setStep] = useState(''); // '', 'phone', 'off' or the answer to a sent code
  const close = () => { setStep(''); reload(); };
  const send = useForm(async (v) => setStep(await api('/admin/login-code', 'POST', v)));
  const confirm = useForm(async (v) => { await api('/admin/login-code/confirm', 'POST', { ...v, ticket: step.ticket }); close(); });
  const off = useForm(async (v) => { await api('/admin/login-code/off', 'POST', v); close(); });
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  const cancel = <button type="button" className="btn line" onClick={() => setStep('')}>Cancel</button>;
  const password = <Field label="Your admin password" name="password" type="password" required autoComplete="current-password" />;
  return (
    <div className="panel narrow-panel">
      <h2>SMS code at login <span className={`badge ${data.on ? 'approved' : 'rejected'}`}>{data.on ? 'On' : 'Off'}</span></h2>
      <p>{data.on ? <>After your password, a code goes by SMS to <b>{data.phone}</b>. Nobody can open the admin panel with only your password.</>
        : 'Now your password alone opens the admin panel. With this on, the login also needs a code that goes to your phone by SMS.'}</p>
      {!data.connected && <p className="note bad">The CRM sends the SMS, and it is not connected to this website. Connect it before you switch this on.</p>}
      {step === '' && (
        <div className="actions">
          <button type="button" className="btn red" disabled={!data.connected} onClick={() => setStep('phone')}>{data.on ? 'Change the phone number' : 'Turn on'}</button>
          {data.on && <button type="button" className="btn line" onClick={() => setStep('off')}>Turn off</button>}
        </div>
      )}
      {step === 'phone' && (
        <form key="phone" onSubmit={send.onSubmit}>
          <Field label="Mobile number for the code" name="phone" type="tel" required maxLength="20" autoComplete="tel" hint="We send a first code now, to be sure that it reaches you" />
          {password}
          <Result form={send} />
          <div className="actions"><button className="btn red" disabled={send.busy}>Send the code</button>{cancel}</div>
        </form>
      )}
      {step.ticket && (
        <form key="code" onSubmit={confirm.onSubmit}>
          <p>We sent a code to <b>{step.phone}</b>. It works for 10 minutes.</p>
          <Field label="Code from the SMS" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength="7" />
          <Result form={confirm} />
          <div className="actions"><button className="btn red" disabled={confirm.busy}>Save</button>{cancel}</div>
        </form>
      )}
      {step === 'off' && (
        <form key="off" onSubmit={off.onSubmit}>
          {password}
          <Result form={off} />
          <div className="actions"><button className="btn red" disabled={off.busy}>Turn off</button>{cancel}</div>
        </form>
      )}
      <p className="small-note">If no SMS arrives and you cannot log in, run <code>npm run admin-code-off</code> in the website folder on your server.</p>
    </div>
  );
}

export function Policies() {
  const { data, error, reload } = useApi('/admin/policies');
  const [row, setRow] = useState(null);
  const f = useForm(async (v) => { await api(`/admin/policies/${row.slug}`, 'PUT', v); setRow(null); reload(); });
  if (error) return <Problem error={error} />;
  if (!data) return <Loading />;
  if (row) {
    return (
      <form className="panel" onSubmit={f.onSubmit}>
        <h2>{row.title}</h2>
        <p>Start a line with <b># </b> for a heading and with <b>- </b> for a point. Leave an empty line between paragraphs.</p>
        <Field label="Text" name="body" area rows="24" required maxLength="20000" defaultValue={row.body} />
        <Result form={f} />
        <div className="actions"><button className="btn red" disabled={f.busy}>Save</button><button type="button" className="btn line" onClick={() => setRow(null)}>Cancel</button></div>
      </form>
    );
  }
  return (
    <ul className="rows">
      {data.map((p) => (
        <li key={p.slug}>
          <div><b>{p.title}</b><small>Last changed on {new Date(p.updated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</small></div>
          <a href={`/${p.slug}`} target="_blank" rel="noreferrer">Open page</a>
          <button type="button" onClick={() => setRow(p)}>Edit</button>
        </li>
      ))}
    </ul>
  );
}
