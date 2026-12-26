import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useUser } from '../user.js';
import { Field, PageTitle, Result, useForm } from '../ui.jsx';
import { rememberedAd } from '../LeadForm.jsx';

/** The fields and button of "Register" or "Log in". extra goes to the server with a new account. */
export function AccountForm({ mode, extra, children }) {
  const { setUser } = useUser();
  const signup = mode === 'register';
  const [sent, setSent] = useState(null); // the admin login goes on with a code by SMS
  const f = useForm(async (v) => {
    const r = await api(`/${mode}`, 'POST', signup ? { ...v, ...extra, ad: rememberedAd() } : v);
    if (r.ticket) setSent(r); else setUser(r.user);
  });
  const code = useForm(async (v) => setUser((await api('/login/code', 'POST', { ...v, ticket: sent.ticket })).user));
  if (sent) {
    return (
      <form key="code" onSubmit={code.onSubmit}>
        <p>We sent a 6-digit code by SMS to <b>{sent.phone}</b>. It works for 10 minutes.</p>
        <Field label="Code from the SMS" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength="7" autoFocus />
        <Result form={code} />
        <button className="btn red wide" disabled={code.busy}>Log in</button>
        <p className="switch"><button type="button" className="as-link" onClick={() => setSent(null)}>Start again</button></p>
      </form>
    );
  }
  return (
    <form onSubmit={f.onSubmit}>
      {signup && <Field label="Full name" name="name" required maxLength="120" autoComplete="name" />}
      <Field label="Email" name="email" type="email" required autoComplete="email" />
      {signup && <Field label="Phone number" name="phone" type="tel" required autoComplete="tel" />}
      <Field label="Password" name="password" type="password" required minLength={signup ? 8 : undefined}
        hint={signup ? 'At least 8 characters' : undefined} autoComplete={signup ? 'new-password' : 'current-password'} />
      <Result form={f} />
      <button className="btn red wide" disabled={f.busy}>{signup ? 'Register' : 'Log in'}</button>
      {signup && <p className="small-note">When you register, you agree to our <a href="/terms" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy Policy</a>.</p>}
      {children}
    </form>
  );
}

/** Asks for the email, then for the code from the SMS and a new password. */
export function ResetForm({ children }) {
  const { setUser } = useUser();
  const [mail, setMail] = useState('');
  const ask = useForm(async (v) => { await api('/forgot', 'POST', v); setMail(v.email); });
  const finish = useForm(async (v) => setUser((await api('/reset', 'POST', { ...v, email: mail })).user));
  return !mail ? (
    <form key="ask" onSubmit={ask.onSubmit}>
      <p>Enter the email of your account. We send a code to the phone number you registered with.</p>
      <Field label="Email" name="email" type="email" required autoComplete="email" />
      <Result form={ask} />
      <button className="btn red wide" disabled={ask.busy}>Send me a code</button>
      {children}
    </form>
  ) : (
    <form key="finish" onSubmit={finish.onSubmit}>
      <p>If <b>{mail}</b> has an account, a 6-digit code is on its way by SMS. It works for 10 minutes. If nothing comes, please contact us.</p>
      <Field label="Code from the SMS" name="code" inputMode="numeric" autoComplete="one-time-code" required maxLength="7" />
      <Field label="New password" name="password" type="password" required minLength={8} hint="At least 8 characters" autoComplete="new-password" />
      <Result form={finish} />
      <button className="btn red wide" disabled={finish.busy}>Save and log in</button>
      <p className="switch"><button type="button" className="as-link" onClick={() => setMail('')}>Use another email or get a new code</button></p>
    </form>
  );
}

export default function Auth({ mode }) {
  const { user } = useUser();
  const { state } = useLocation();
  const signup = mode === 'register';
  if (user) return <Navigate to={state?.from || (user.role === 'admin' ? '/admin' : '/dashboard')} replace />;
  return (
    <>
      <PageTitle sub={signup ? 'Make your account to join a course.' : 'Log in to open your dashboard, classes and payments.'}>{signup ? 'Student registration' : 'Student login'}</PageTitle>
      <div className="panel narrow">
        <AccountForm mode={mode}>
          {!signup && <p className="switch"><Link to="/forgot" state={state}>Forgot your password?</Link></p>}
          <p className="switch">
            {signup ? 'Already registered? ' : 'New here? '}
            <Link to={signup ? '/login' : '/register'} state={state}>{signup ? 'Log in' : 'Create an account'}</Link>
          </p>
        </AccountForm>
      </div>
    </>
  );
}

export function AdminLogin() {
  const { user, setUser } = useUser();
  const logout = async () => { await api('/logout', 'POST'); setUser(null); };
  return (
    <>
      <PageTitle sub="For the owner of this website. Students log in on the student page.">Admin login</PageTitle>
      <div className="panel narrow">
        {user ? (
          <>
            <p className="note bad">You are logged in as {user.name}, which is a student account. It cannot open the admin area.</p>
            <button type="button" className="btn red wide" onClick={logout}>Log out and use the admin account</button>
          </>
        ) : <AccountForm mode="login" />}
        <p className="switch"><Link to={user ? '/dashboard' : '/login'}>{user ? 'Go to My Dashboard' : 'Student login'}</Link></p>
      </div>
    </>
  );
}

export function Forgot() {
  const { user } = useUser();
  const { state } = useLocation();
  if (user) return <Navigate to={state?.from || '/dashboard'} replace />;
  return (
    <>
      <PageTitle>Forgot your password?</PageTitle>
      <div className="panel narrow">
        <ResetForm><p className="switch"><Link to="/login" state={state}>Back to log in</Link></p></ResetForm>
      </div>
    </>
  );
}
