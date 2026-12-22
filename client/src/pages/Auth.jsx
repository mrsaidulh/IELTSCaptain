import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useUser } from '../user.js';
import { Field, PageTitle, Result, useForm } from '../ui.jsx';
import { rememberedAd } from '../LeadForm.jsx';

export default function Auth({ mode }) {
  const { user, setUser } = useUser();
  const { state } = useLocation();
  const signup = mode === 'register';
  const f = useForm(async (v) => setUser((await api(`/${mode}`, 'POST', signup ? { ...v, ad: rememberedAd() } : v)).user));
  if (user) return <Navigate to={state?.from || (user.role === 'admin' ? '/admin' : '/dashboard')} replace />;
  return (
    <>
      <PageTitle>{signup ? 'Create your account' : 'Log in'}</PageTitle>
      <form className="panel narrow" onSubmit={f.onSubmit}>
        {signup && <Field label="Full name" name="name" required maxLength="120" autoComplete="name" />}
        <Field label="Email" name="email" type="email" required autoComplete="email" />
        {signup && <Field label="Phone number" name="phone" type="tel" required autoComplete="tel" />}
        <Field label="Password" name="password" type="password" required minLength={signup ? 8 : undefined}
          hint={signup ? 'At least 8 characters' : undefined} autoComplete={signup ? 'new-password' : 'current-password'} />
        <Result form={f} />
        <button className="btn red wide" disabled={f.busy}>{signup ? 'Register' : 'Log in'}</button>
        {!signup && <p className="switch"><Link to="/forgot" state={state}>Forgot your password?</Link></p>}
        <p className="switch">
          {signup ? 'Already registered? ' : 'New here? '}
          <Link to={signup ? '/login' : '/register'} state={state}>{signup ? 'Log in' : 'Create an account'}</Link>
        </p>
      </form>
    </>
  );
}

export function Forgot() {
  const { user, setUser } = useUser();
  const { state } = useLocation();
  const [mail, setMail] = useState('');
  const ask = useForm(async (v) => { await api('/forgot', 'POST', v); setMail(v.email); });
  const finish = useForm(async (v) => setUser((await api('/reset', 'POST', { ...v, email: mail })).user));
  if (user) return <Navigate to={state?.from || '/dashboard'} replace />;
  return (
    <>
      <PageTitle>Forgot your password?</PageTitle>
      {!mail ? (
        <form key="ask" className="panel narrow" onSubmit={ask.onSubmit}>
          <p>Enter the email of your account. We send a code to the phone number you registered with.</p>
          <Field label="Email" name="email" type="email" required autoComplete="email" />
          <Result form={ask} />
          <button className="btn red wide" disabled={ask.busy}>Send me a code</button>
          <p className="switch"><Link to="/login" state={state}>Back to log in</Link></p>
        </form>
      ) : (
        <form key="finish" className="panel narrow" onSubmit={finish.onSubmit}>
          <p>If <b>{mail}</b> has an account, a 6-digit code is on its way by SMS. It works for 10 minutes. If nothing comes, please contact us.</p>
          <Field label="Code from the SMS" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength="7" />
          <Field label="New password" name="password" type="password" required minLength={8} hint="At least 8 characters" autoComplete="new-password" />
          <Result form={finish} />
          <button className="btn red wide" disabled={finish.busy}>Save and log in</button>
          <p className="switch"><button type="button" className="as-link" onClick={() => setMail('')}>Use another email or get a new code</button></p>
        </form>
      )}
    </>
  );
}
