const part = (ms, options) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', ...options }).format(ms);

/** A webinar's date in Bangladesh time, wherever the visitor is. */
export const when = ({ startsAt }) => ({
  day: part(startsAt, { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', ''),
  date: part(startsAt, { day: 'numeric' }),
  month: part(startsAt, { month: 'short' }),
  time: part(startsAt, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase(),
  live: Date.now() >= startsAt, // the CRM stops listing it when it ends
});
