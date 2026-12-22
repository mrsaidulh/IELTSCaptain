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
        <p className="switch">
          {signup ? 'Already registered? ' : 'New here? '}
          <Link to={signup ? '/login' : '/register'} state={state}>{signup ? 'Log in' : 'Create an account'}</Link>
        </p>
      </form>
    </>
  );
}
