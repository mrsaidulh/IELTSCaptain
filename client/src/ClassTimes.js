const bd = (ms, how) => new Date(ms).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', ...how });
export const classDay = (ms) => bd(ms, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
export const classTime = (ms) => bd(ms, { hour: 'numeric', minute: '2-digit', hour12: true }).toUpperCase();
