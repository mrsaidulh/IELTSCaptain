import { useCallback, useEffect, useState } from 'react';

export async function api(url, method = 'GET', body) {
  let res;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Could not reach the server. Check your internet connection.');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong. Please try again.'), { status: res.status });
  return data;
}

export function useApi(url) {
  const [state, setState] = useState({ url: null, data: null, error: null });
  const reload = useCallback(() => {
    if (!url) return undefined; // nothing to load
    let live = true;
    api(url).then(
      (data) => live && setState({ url, data, error: null }),
      (error) => live && setState({ url, data: null, error }),
    );
    return () => { live = false; };
  }, [url]);
  useEffect(() => reload(), [reload]);
  // Never show the previous page's data while a new url is loading.
  const current = state.url === url ? state : { data: null, error: null };
  return { data: current.data, error: current.error, reload };
}

/** "12 Live Classes", read from the length of the course in admin ("12 live classes, 4 weeks"), or '' when it has no such number. */
export const liveClasses = (c) => {
  const n = Number((c.duration || '').match(/(\d+)\s*(?:live\s*)?(?:online\s*)?(?:class|session)/i)?.[1] || 0);
  return n ? `${n} Live ${n === 1 ? 'Class' : 'Classes'}` : '';
};

export const money = (n) => `${Number(n).toLocaleString('en-US')} BDT`;
export const day = (s) => new Date(`${s.replace(' ', 'T')}Z`)
  .toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** A date without a time, e.g. "2027-01-05" -> "Tue, 5 January 2027". */
export const plainDay = (s) => new Date(`${s}T00:00:00Z`)
  .toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A batch as people choose it: "R11 [ Sat, Mon, Wed - 7:00 PM - 8:30 PM ]". The server keeps "Sat, Mon, Wed, 7:00 PM to 8:30 PM". */
export const batchLabel = (b) => (b.schedule ? `${b.name} [ ${b.schedule.replace(/, (\d.*) to /, ' - $1 - ')} ]` : b.name);
