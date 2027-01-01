export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

export function text(body, key, { max = 190, min = 1, label = key } = {}) {
  const v = typeof body[key] === 'string' ? body[key].trim() : '';
  if (v.length < min) fail(400, min > 1 ? `${label} must be at least ${min} characters.` : `${label} is required.`);
  if (v.length > max) fail(400, `${label} is too long.`);
  return v;
}

export function email(body) {
  const v = text(body, 'email', { label: 'Email' }).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) fail(400, 'Please enter a valid email address.');
  return v;
}

export function phone(body, key, label) {
  const v = text(body, key, { label, max: 30 });
  if (!/^\+?[\d\s-]{8,20}$/.test(v)) fail(400, `${label} is not a valid phone number.`);
  return v;
}

export function newPassword(body) {
  const v = typeof body.password === 'string' ? body.password : '';
  if (v.length < 8) fail(400, 'Password must be at least 8 characters.');
  if (Buffer.byteLength(v) > 72) fail(400, 'Password is too long.');
  return v;
}

// Tables the admin can edit: [column, type, max length]. "required" means it cannot be empty.
export const EDITABLE = {
  courses: [['slug', 'slug'], ['title', 'required', 190], ['category', 'text', 80], ['instructor', 'text', 120],
    ['modules', 'int'], ['summary', 'text', 500], ['description', 'text', 20000], ['price', 'int'], ['regular_price', 'regular'],
    ['image', 'url', 500], ['published', 'bool'], ['coming_soon', 'bool'],
    ['duration', 'text', 120], ['intro_video', 'url', 500], ['outcomes', 'text', 5000], ['includes', 'text', 5000],
    ['syllabus', 'text', 20000], ['requirements', 'text', 5000], ['audience', 'text', 5000],
    ['teacher_bio', 'text', 5000], ['teacher_photo', 'url', 500], ['faq', 'text', 20000]],
  batches: [['course_id', 'int'], ['name', 'required', 120], ['starts_on', 'date'], ['ends_on', 'lastday'],
    ['class_days', 'days'], ['class_time', 'clock'], ['class_minutes', 'length'],
    ['seats', 'int'], ['join_url', 'url', 500], ['lms_url', 'url', 500], ['note', 'text', 500], ['published', 'bool']],
  lessons: [['course_id', 'int'], ['title', 'required', 190], ['position', 'int'], ['video_url', 'url', 500],
    ['content', 'text', 20000], ['is_preview', 'bool']],
  topics: [['course_id', 'int'], ['title', 'required', 150], ['classes', 'count'], ['position', 'int'], ['about', 'text', 500]],
  offers: [['slug', 'slug'], ['title', 'required', 190], ['course_id', 'int'], ['price', 'price'], ['ends_at', 'time'],
    ['note', 'text', 500], ['published', 'bool']],
  posts: [['slug', 'slug'], ['title', 'required', 190], ['summary', 'text', 500], ['body', 'text', 20000],
    ['image', 'url', 500], ['published', 'bool']],
  vocabulary: [['word', 'required', 100], ['type', 'text', 30], ['topic', 'text', 60],
    ['meaning', 'required', 500], ['example', 'text', 500]],
};

export function readRow(table, body) {
  return EDITABLE[table].map(([col, type, max]) => {
    const v = body[col];
    if (type === 'bool') return v ? 1 : 0;
    if (type === 'int' || type === 'rating') {
      const n = Number(v || 0);
      const ok = type === 'int' ? Number.isInteger(n) && n >= 0 && n <= 1e8 : n >= 0 && n <= 5;
      return ok ? n : fail(400, `${col} is not a valid number.`);
    }
    if (type === 'regular') { // the price before the discount, 0 for none
      const n = Number(v || 0);
      if (!Number.isInteger(n) || n < 0 || n > 1e8) fail(400, 'Please enter the regular price in BDT.');
      return !n || n > Number(body.price || 0) ? n : fail(400, 'The regular price must be higher than the price students pay. Write 0 if there is no discount.');
    }
    if (type === 'price') return Number.isInteger(Number(v)) && v >= 1 && v <= 1e8 ? Number(v) : fail(400, 'Please enter the price in BDT.');
    if (type === 'time') {
      const t = /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(v) ? Date.parse(`${v.slice(0, 16)}:00+06:00`) : NaN; // typed in Bangladesh time
      return t || fail(400, 'Please choose the date and time.');
    }
    if (type === 'days') return /^[0-6](,[0-6])*$/.test(v) ? [...new Set(v.split(','))].join(',') : fail(400, 'Please choose the class days.');
    if (type === 'clock') return /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fail(400, 'Please choose the time the class starts.');
    if (type === 'length') return Number.isInteger(Number(v)) && v >= 15 && v <= 600 ? Number(v) : fail(400, 'Please enter how long a class is, from 15 to 600 minutes.');
    if (type === 'count') return Number.isInteger(Number(v)) && v >= 1 && v <= 60 ? Number(v) : fail(400, 'Please enter the number of classes, from 1 to 60.');
    if (type === 'lastday' && !v) return '';
    if (type === 'lastday' && v < body.starts_on) fail(400, 'The last class cannot be before the first one.');
    if (type === 'date' || type === 'lastday') {
      const ok = /^\d{4}-\d\d-\d\d$/.test(v) && new Date(`${v}T00:00:00Z`).toJSON()?.startsWith(v);
      return ok ? v : fail(400, 'Please choose a correct date.');
    }
    if (type === 'slug') {
      const s = String(v || body.title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      return s.slice(0, 180) || fail(400, 'Please enter a slug using English letters or numbers.');
    }
    const s = String(v ?? '').trim();
    if (type === 'required' && !s) fail(400, `${col} is required.`);
    if (type === 'url' && s && !/^(https:\/\/|\/(?!\/))/.test(s)) fail(400, `${col} must start with https:// or /`);
    if (s.length > max) fail(400, `${col} is too long.`);
    return s;
  });
}
