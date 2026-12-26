// A course that is shown with a lock: nobody can buy it yet, but people can ask to hear when it opens.
import { api } from './api.js';
import { rememberedAd } from './LeadForm.jsx';
import { useUser } from './user.js';
import { Field, Result, Soon, useForm } from './ui.jsx';

export function TellMe({ slug }) {
  const { user } = useUser();
  const f = useForm((v) => api(`/courses/${slug}/wait`, 'POST', { ...v, ad: rememberedAd() }));
  return (
    <div className="tell-me" id="tell-me">
      <Soon />
      {f.done ? <p className="note good" role="status">Thank you! We will contact you when this course opens.</p> : (
        <form onSubmit={f.onSubmit}>
          <p>Admission is not open yet. Leave your number and we will tell you when it opens.</p>
          <Field label="Your name" name="name" required maxLength="120" autoComplete="name" defaultValue={user?.name} />
          <Field label="Mobile number" name="phone" type="tel" required maxLength="20" autoComplete="tel" defaultValue={user?.phone} />
          <Result form={f} />
          <button className="btn red wide" disabled={f.busy}>Tell me when it opens</button>
          <p className="small-note">We use your number only to contact you, as our <a href="/privacy" target="_blank">Privacy Policy</a> says.</p>
        </form>
      )}
    </div>
  );
}
