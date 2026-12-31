// Remembers the ad a visitor clicked. The click ids are only in the address of the first page, so they are saved in the CRM
// on arrival under a short Ref code. The code goes along with the forms, a new account and the WhatsApp message.
import { site } from './site.js';

const TAGS = 'ad-tracking';
const CLICK = 'ad-click';
const KEEP = 90 * 86400_000;
const IDS = ['fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid'];
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L, because staff may have to type the code

function saved() {
  try {
    const click = JSON.parse(localStorage.getItem(CLICK));
    return click && Date.now() - click.at < KEEP ? click : null;
  } catch { return null; }
}
const save = (click) => { try { localStorage.setItem(CLICK, JSON.stringify(click)); } catch { /* storage is blocked */ } };

/** The code of the last ad this visitor clicked, or nothing. */
export const adRef = () => saved()?.ref || '';

async function tellCrm(click) {
  try {
    const r = await fetch(`${site.crmUrl}/api/visit`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ ref: click.ref, search: click.search, page: click.page }),
    });
    if (r.ok) save({ ...click, told: true });
  } catch { /* the CRM does not answer: tried again on the next visit */ }
}

/** Call once, when the website opens. */
export function rememberAd() {
  const kept = [...new URLSearchParams(window.location.search)].filter(([k]) => k.startsWith('utm_') || IDS.includes(k));
  const tags = kept.filter(([k]) => k.startsWith('utm_'));
  if (tags.length) try { sessionStorage.setItem(TAGS, new URLSearchParams(tags)); } catch { /* storage is blocked */ }

  const search = new URLSearchParams(kept).toString();
  let click = saved();
  if (search && click?.search !== search) {
    const ref = [...crypto.getRandomValues(new Uint8Array(6))].map((n) => LETTERS[n % LETTERS.length]).join('');
    click = { ref, search, page: window.location.origin + window.location.pathname, at: Date.now() };
    save(click);
  }
  if (click && !click.told) tellCrm(click);
}

/** The ad in one line, for the CRM: its Ref code and the utm tags of this visit. */
export function rememberedAd() {
  let tags = '';
  try { tags = sessionStorage.getItem(TAGS) || ''; } catch { /* storage is blocked */ }
  return [adRef() && `ref=${adRef()}`, tags].filter(Boolean).join('&');
}
