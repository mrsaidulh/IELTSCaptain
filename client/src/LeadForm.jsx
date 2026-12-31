import { useEffect, useRef, useState } from 'react';
import { site } from './site.js';
import { trackLead } from './metaPixel.js';
import { rememberedAd } from './adClick.js';

function formUrl(path, params) {
  const query = new URLSearchParams(params);
  new URLSearchParams(rememberedAd()).forEach((v, k) => query.set(k, v));
  return `${site.crmUrl}${path}${query.size ? `?${query}` : ''}`;
}

// A form from the CRM. If the CRM does not answer, visitors get the backup instead.
export function LeadForm({ path = '/form', params, title = 'Free consultation form', backup }) {
  const frame = useRef(null);
  const [src] = useState(() => formUrl(path, params));
  const [height, setHeight] = useState(0);
  const [late, setLate] = useState(false);

  useEffect(() => {
    const listen = ({ origin, source, data }) => {
      if (origin !== site.crmUrl || source !== frame.current?.contentWindow || data?.type !== 'crm-form') return;
      if (data.height) setHeight(data.height);
      if (typeof data.lead === 'string') trackLead(data.lead);
      if (data.showTop && frame.current.getBoundingClientRect().top < 92) frame.current.scrollIntoView();
    };
    window.addEventListener('message', listen);
    const timer = setTimeout(() => setLate(true), 12000);
    return () => { window.removeEventListener('message', listen); clearTimeout(timer); };
  }, []);

  return (
    <div>
      {!height && (late ? backup : <p className="state" role="status">Loading the form…</p>)}
      <iframe ref={frame} src={src} title={title} className="lead-form" style={{ height }} />
    </div>
  );
}
