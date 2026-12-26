// When a batch has class. Days are 0 (Sunday) to 6, times are Bangladesh time.
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const BD = 6 * 60 * MINUTE;
export const EARLY = 15 * MINUTE;
const NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const minutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (min) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, '0')} ${Math.floor(min / 60) % 24 < 12 ? 'AM' : 'PM'}`;
const days = (b) => (b.class_days || '').split(',').filter(Boolean).map(Number);

/** "Sat, Mon, Wed", with the week starting on Saturday */
export const daysText = (b) => days(b).sort((x, y) => (x + 1) % 7 - (y + 1) % 7).map((d) => NAMES[d]).join(', ');
/** "9:00 PM to 10:30 PM" */
export const timeText = (b) => (b.class_time ? `${clock(minutes(b.class_time))} to ${clock(minutes(b.class_time) + b.class_minutes)}` : '');
export const scheduleText = (b) => `${daysText(b)}, ${timeText(b)}`;

// A batch can have a list of dated classes (see plan.js) in b.classes. Then the list decides, not the week.
const hasList = (b) => b.classes?.length > 0;
const planned = (b) => b.classes.filter((c) => !c.cancelled);
export const classEnd = (c) => c.starts_at + c.minutes * MINUTE;
/** The class on the list that is going on or comes next */
export const currentClass = (b, now = Date.now()) => (hasList(b) && planned(b).find((c) => now < classEnd(c))) || null;

/** The link that lets students in now: the one of this class, or else the one of the batch. */
export function linkOf(b, now = Date.now()) {
  const c = currentClass(b, now);
  // Opened by hand outside the class times: the class that comes next has nothing to do with it
  if (b.opened_until > now && !(c && linkOf.open(c, now))) return b.join_url || c?.join_url || '';
  return c?.join_url || b.join_url;
}
linkOf.open = (c, now) => now >= c.starts_at - EARLY && now < classEnd(c);

/** The next times by the days of the week, after a moment, without the ones that are taken */
export function nextDates(b, after, count, taken = () => false) {
  const found = [];
  const first = Math.max(Math.floor((after + BD) / DAY) * DAY, Date.parse(`${b.starts_on}T00:00:00Z`));
  for (let day = first; found.length < count && days(b).length; day += DAY) {
    if (!days(b).includes(new Date(day).getUTCDay())) continue;
    const start = day - BD + minutes(b.class_time) * MINUTE;
    if (start > after && !taken(start)) found.push(start);
  }
  return found;
}

/** Whether students can go in now, and when the class starts that is going on or comes next. */
export function classState(b, now = Date.now()) {
  if (hasList(b)) {
    const c = currentClass(b, now);
    return { open: b.opened_until > now || (!!c && linkOf.open(c, now)), nextAt: c ? c.starts_at : null };
  }
  if (!days(b).length || !b.class_time) return { open: true, nextAt: null }; // no times saved, so nothing to wait for
  const nextAt = nextClass(b, now);
  return { open: b.opened_until > now || (nextAt !== null && now >= nextAt - EARLY), nextAt };
}

function nextClass(b, now) {
  const last = b.ends_on ? Date.parse(`${b.ends_on}T00:00:00Z`) : Infinity;
  // From yesterday, because a late class can end after midnight
  const yesterday = Math.floor((now + BD) / DAY) * DAY - DAY;
  const first = Math.max(yesterday, Date.parse(`${b.starts_on}T00:00:00Z`));
  for (let day = first; day <= Math.min(first + 8 * DAY, last); day += DAY) {
    if (!days(b).includes(new Date(day).getUTCDay())) continue;
    const start = day - BD + minutes(b.class_time) * MINUTE;
    if (now < start + b.class_minutes * MINUTE) return start;
  }
  return null;
}

/** When the classes start that begin after one moment and not later than another */
export function startsBetween(b, after, until) {
  if (hasList(b)) return planned(b).map((c) => c.starts_at).filter((s) => s > after && s <= until);
  if (!days(b).length || !b.class_time) return [];
  return nextDates(b, after, 7).filter((s) => s <= until && (!b.ends_on || today(s) <= b.ends_on));
}

/** The classes by the timetable that ended after `from` and not later than `to`, as { start, end } */
export function classesEnded(b, from, to) {
  if (hasList(b)) return planned(b).filter((c) => classEnd(c) > from && classEnd(c) <= to).map((c) => ({ start: c.starts_at, end: classEnd(c), title: c.name, topic_id: c.topic_id }));
  const found = [];
  if (!days(b).length || !b.class_time) return found;
  const last = Math.min(to + BD, b.ends_on ? Date.parse(`${b.ends_on}T00:00:00Z`) : Infinity);
  const first = Math.max(Math.floor((from + BD) / DAY) * DAY - DAY, Date.parse(`${b.starts_on}T00:00:00Z`));
  for (let day = first; day <= last; day += DAY) {
    if (!days(b).includes(new Date(day).getUTCDay())) continue;
    const start = day - BD + minutes(b.class_time) * MINUTE;
    const end = start + b.class_minutes * MINUTE;
    if (end > from && end <= to) found.push({ start, end });
  }
  return found;
}

/** Whether a class by the timetable is going on now, or its Join button is open already */
export function classIsOn(b, now) {
  if (hasList(b)) return !!currentClass(b, now) && linkOf.open(currentClass(b, now), now);
  const next = days(b).length && b.class_time ? nextClass(b, now) : null;
  return next !== null && now >= next - EARLY;
}

/** The day in Bangladesh, e.g. "2027-01-09" */
export const today = (now = Date.now()) => new Date(now + BD).toISOString().slice(0, 10);
export const isOver = (b, now) => (hasList(b) ? !currentClass(b, now) : !!b.ends_on && b.ends_on < today(now));

/** Whether two batches ever have class at the same time. One Zoom user can teach only one of them. */
export function clash(a, b) {
  if (hasList(a) || hasList(b)) {
    const [x, other] = hasList(a) ? [a, b] : [b, a];
    const coming = planned(x).filter((c) => classEnd(c) > Date.now());
    if (!coming.length) return false;
    return classesEnded(other, Date.now(), classEnd(coming.at(-1)) + DAY).some((o) => coming.some((c) => c.starts_at < o.end && o.start < classEnd(c)));
  }
  if (!a.class_time || !b.class_time) return false;
  if ((a.ends_on && a.ends_on < b.starts_on) || (b.ends_on && b.ends_on < a.starts_on)) return false;
  const WEEK = 7 * 1440;
  const starts = (x) => days(x).map((d) => d * 1440 + minutes(x.class_time));
  // How long after the other one a class starts, also over midnight and from Saturday to Sunday
  return starts(a).some((s) => starts(b).some((t) => (t - s + WEEK) % WEEK < a.class_minutes || (s - t + WEEK) % WEEK < b.class_minutes));
}
