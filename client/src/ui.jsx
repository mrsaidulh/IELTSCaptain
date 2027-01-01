import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import {
  FaBars, FaFacebookF, FaInstagram, FaLocationDot, FaPhone, FaEnvelopeOpenText, FaPlane, FaStar, FaUser, FaVideo, FaWhatsapp, FaXmark, FaYoutube, FaLock,
} from 'react-icons/fa6';
import { useUser } from './user.js';
import { api, liveClasses, money } from './api.js';
import { site } from './site.js';

const NAV = [['/', 'Home'], ['/courses', 'Course'], ['/webinar', 'Free Webinar'], ['/vocabulary', 'Vocabulary'],
  ['/contact', 'Contact Us'], ['/gallery', 'Gallery'], ['/blogs', 'Blogs']];

export function Header({ slim }) {
  const { user } = useUser();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [pathname]);
  if (slim) {
    return (
      <header className="header slim">
        <div className="wrap header-row"><Link to="/"><img src={site.logo} alt={site.name} className="logo" width="184" height="62" /></Link></div>
      </header>
    );
  }
  const account = !user ? '/login' : user.role === 'admin' ? '/admin' : '/dashboard';
  return (
    <header className="header">
      <div className="wrap header-row">
        <Link to="/"><img src={site.logo} alt={site.name} className="logo" width="184" height="62" /></Link>
        <nav className={open ? 'nav open' : 'nav'} id="menu" aria-label="Main">
          {NAV.map(([to, label]) => <NavLink key={to} to={to} end={to === '/'}>{label}</NavLink>)}
        </nav>
        <div className="header-actions">
          {user ? <Link to={account} className="icon-link" aria-label="My account"><FaUser /></Link>
            : <Link to={account} className="icon-link login" title="Student login"><FaUser aria-hidden="true" /><span>Login</span></Link>}
          {user
            ? <Link to={account} className="pill">{user.role === 'admin' ? 'Admin' : 'Dashboard'}</Link>
            : <Link to="/register" className="pill" title="Student registration">Registration</Link>}
          <button type="button" className="menu-btn" aria-expanded={open} aria-controls="menu"
            aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen(!open)}>
            {open ? <FaXmark /> : <FaBars />}
          </button>
        </div>
      </div>
    </header>
  );
}

// Runs a form submit: collects the fields, shows errors, blocks double clicks.
export function useForm(send) {
  const [state, setState] = useState({ busy: false, error: '', done: false });
  const onSubmit = async (e) => {
    e.preventDefault();
    if (state.busy) return;
    const form = e.currentTarget;
    setState({ busy: true, error: '', done: false });
    try {
      await send(Object.fromEntries(new FormData(form)));
      form.reset();
      setState({ busy: false, error: '', done: true });
    } catch (err) {
      setState({ busy: false, error: err.message, done: false });
    }
  };
  return { ...state, onSubmit };
}

const SOCIAL = [['facebook', 'Facebook', FaFacebookF], ['youtube', 'YouTube', FaYoutube], ['instagram', 'Instagram', FaInstagram]];

const Policies = () => <><Link to="/refund">Refund Policy</Link><Link to="/terms">Terms</Link><Link to="/privacy">Privacy</Link></>;

export function Footer() {
  const f = useForm((v) => api('/subscribe', 'POST', v));
  return (
    <footer className="footer">
      <div className="wrap footer-grid">
        <div>
          <img src={site.logo} alt={site.name} width="184" height="62" loading="lazy" />
          <p>Comprehension &amp; Skill-based IELTS Preparation | Anytime, Anywhere | 100% Course Engagement | Authentic Resources | True Learning</p>
        </div>
        <div>
          <h3>Quick Links</h3>
          <ul>
            {[['/', 'Home'], ['/#about', 'About Us'], ['/courses', 'Courses'], ['/#features', 'Features'], ['/blogs', 'Blog'], ['/contact', 'Contact Us']]
              .map(([to, label]) => <li key={label}><Link to={to}>{label}</Link></li>)}
          </ul>
        </div>
        <div>
          <h3>Contact Info</h3>
          <ContactList />
        </div>
        <div>
          <h3>Stay Updated</h3>
          <form className="subscribe" onSubmit={f.onSubmit}>
            <input type="email" name="email" required placeholder="Enter your email address" aria-label="Email address" autoComplete="email" />
            <button className="btn red" disabled={f.busy}>Subscribe</button>
          </form>
          <Result form={f} ok="Thank you for subscribing!" />
          <div className="social">
            {SOCIAL.map(([key, label, Icon]) => (site.social[key]
              ? <a key={key} href={site.social[key]} target="_blank" rel="noreferrer" aria-label={label}><Icon /></a>
              : <span key={key}><Icon aria-hidden="true" /></span>))}
          </div>
        </div>
      </div>
      <p className="copyright">© {new Date().getFullYear()} {site.name}. All Rights Reserved. <Policies /></p>
    </footer>
  );
}

export const SlimFooter = () => (
  <footer className="slim-footer">
    <div className="wrap">
      <span>© {new Date().getFullYear()} {site.name}</span>
      <Link to="/">Home</Link><Link to="/courses">Courses</Link><Link to="/contact">Contact Us</Link><Policies />
    </div>
  </footer>
);

/** Opens WhatsApp with a first message that says which page the student was on. */
export function WhatsApp() {
  const { pathname } = useLocation();
  if (!site.whatsapp || pathname.startsWith('/admin')) return null;
  const about = /^\/webinar/.test(pathname) ? 'the free webinar' : /^\/offer/.test(pathname) ? 'the webinar offer'
    : /^\/(courses|checkout)/.test(pathname) ? 'your IELTS course' : 'IELTS Captain';
  return (
    <a className="wa" target="_blank" rel="noreferrer" aria-label="Ask on WhatsApp"
      href={`https://wa.me/${site.whatsapp}?text=${encodeURIComponent(`Hello, I have a question about ${about}.`)}`}>
      <FaWhatsapp aria-hidden="true" /><span>Ask on WhatsApp</span>
    </a>
  );
}

export const ContactList = () => (
  <ul className="contact-list">
    <li><FaLocationDot /><span>{site.address.map((l) => <span key={l} className="line">{l}</span>)}</span></li>
    <li><FaPhone /><a href={`tel:${site.phone.replace(/[^\d+]/g, '')}`}>{site.phone}</a></li>
    <li><FaEnvelopeOpenText /><a href={`mailto:${site.email}`}>{site.email}</a></li>
  </ul>
);

export const Result = ({ form, ok }) => (
  <div aria-live="polite">
    {form.error && <p className="note bad">{form.error}</p>}
    {form.done && ok && <p className="note good">{ok}</p>}
  </div>
);

export const Field = ({ label, hint, area, ...props }) => (
  <label className="field">
    <span>{label}</span>
    {area ? <textarea rows="5" {...props} /> : <input {...props} />}
    {hint && <small>{hint}</small>}
  </label>
);

export const Dashes = () => <div className="dashes" aria-hidden="true"><i /><i /><i /><i /></div>;

export const Plane = ({ side = 'right', style }) => (
  <div className={`plane ${side}`} style={style} aria-hidden="true">
    <FaPlane />
    <svg viewBox="0 0 170 140" fill="none" stroke="currentColor" strokeWidth="1.2" strokeDasharray="3 2">
      <path d="M2 2c28 55 70 76 112 70 34-5 64-27 54-52-10-24-46-14-46 28 0 40 18 66 48 86" />
    </svg>
  </div>
);

export const Loading = () => <p className="state" role="status">Loading…</p>;
export const Problem = ({ error }) => <p className="state" role="alert">{error.message}</p>;

export const PageTitle = ({ children, sub }) => (
  <div className="page-title">
    <div className="wrap">
      <h1>{children}</h1>
      <Dashes />
      {sub && <p>{sub}</p>}
    </div>
  </div>
);

export const Rating = ({ value, reviews }) => (
  <div className="rating">
    <b>{Number(value).toFixed(1)} ({reviews} {reviews === 1 ? 'review' : 'reviews'})</b>
    <span role="img" aria-label={`${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => <FaStar key={n} className={n <= Math.round(value) ? '' : 'off'} />)}
    </span>
  </div>
);

/** The price students pay, with the regular price crossed out when there is a discount. */
export const Price = ({ c }) => {
  const off = c.regular_price > c.price ? Math.floor((1 - c.price / c.regular_price) * 100) : 0;
  return (
    <span className="price-now">
      {c.regular_price > c.price && <s><span className="sr">Regular price </span>{money(c.regular_price)}</s>}
      <strong>{money(c.price)}</strong>
      {off > 0 && <em>{off}% off</em>}
    </span>
  );
};

export const Soon = () => <span className="soon"><FaLock aria-hidden="true" />Coming soon</span>;

export const CourseCard = ({ c }) => (
  <Link to={`/courses/${c.slug}`} className="course-card">
    <img className="course-img" src={c.image || '/images/about.webp'} alt="" loading="lazy" />
    <div className="course-body">
      <span className="tag">{c.category}</span>
      <h3>{c.title}</h3>
      <div className="course-meta">
        <img src={c.teacher_photo || '/images/instructor.webp'} alt="" width="40" height="40" loading="lazy" />
        <span>{c.instructor}</span>
        {liveClasses(c) && <span className="live-count"><FaVideo aria-hidden="true" />{liveClasses(c)}</span>}
      </div>
      <p>{c.summary}</p>
      <div className="course-foot">
        {c.reviews > 0 ? <Rating value={c.rating} reviews={c.reviews} /> : <span />}
        {c.coming_soon ? <Soon /> : <Price c={c} />}
      </div>
    </div>
  </Link>
);
