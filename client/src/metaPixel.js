// The Meta Pixel: tells Facebook which visitors opened a page and which became a lead, so its ads find more people like them.
import { PRIVATE } from './pageInfo.js';
import { site } from './site.js';

const isPrivate = (path) => !!PRIVATE[path] || /^\/(admin|receipt|checkout)(\/|$)/i.test(path);

/** Meta's own start code, loaded when the first public page opens. */
function start() {
  if (window.fbq) return;
  const fbq = (...args) => (fbq.callMethod ? fbq.callMethod(...args) : fbq.queue.push(args));
  Object.assign(fbq, { push: fbq, loaded: true, version: '2.0', queue: [], disablePushState: true }); // pages are counted below
  window.fbq = window._fbq = fbq;
  const script = document.createElement('script');
  script.async = true;
  script.src = 'https://connect.facebook.net/en_US/fbevents.js';
  document.head.append(script);
  fbq('set', 'autoConfig', false, site.metaPixelId); // no reading of buttons and forms
  fbq('init', site.metaPixelId);
}

/**
 * Keeps the ad click in Meta's own cookie, which the CRM reads when a form is sent. The Pixel does this too,
 * but not when an ad blocker stops it. The cookie covers crm.ieltscaptain.com as well.
 */
function rememberClick() {
  const click = new URLSearchParams(window.location.search).get('fbclid');
  if (!click || !/^[\w-]{1,480}$/.test(click) || document.cookie.includes(`.${click}`)) return;
  const { hostname, protocol } = window.location;
  document.cookie = `_fbc=fb.1.${Date.now()}.${click}; path=/; max-age=${90 * 86400}; samesite=lax`
    + (hostname.includes('.') ? `; domain=${hostname}` : '') + (protocol === 'https:' ? '; secure' : '');
}

let last;
export function trackPage(path) {
  if (!site.metaPixelId || isPrivate(path) || path === last) return;
  last = path;
  rememberClick();
  start();
  window.fbq('track', 'PageView');
}

/** The CRM sends the same lead with the same id. Meta counts them once. */
export function trackLead(eventID) {
  if (site.metaPixelId && window.fbq) window.fbq('track', 'Lead', {}, { eventID });
}
