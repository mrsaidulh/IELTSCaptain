import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FaArrowRight, FaBookOpen, FaCalendarDays, FaChartColumn, FaCheck, FaClipboardCheck, FaCommentDots, FaChalkboardUser, FaStar, FaUsers, FaVideo,
} from 'react-icons/fa6';
import { MdVideoSettings } from 'react-icons/md';
import { useApi } from '../api.js';
import { site, stats, testimonials } from '../site.js';
import { Stars } from '../Reviews.jsx';
import { WebinarStrip } from './Webinar.jsx';
import { CourseCard, Dashes, Loading, Plane, Problem } from '../ui.jsx';

const STAT_ICONS = [FaVideo, FaBookOpen, FaUsers, FaCalendarDays, FaChalkboardUser];
const POINTS = ['Expert-Led Online Classes', 'Comprehensive Skill-Based Preparation',
  'Innovative LMS for Flexible Learning', 'Fixed Batches and Class Times'];
const FEATURES = [
  [MdVideoSettings, 'Live Classes', 'Join live online classes from anywhere and talk to your teacher.'],
  [FaChartColumn, 'Progress Tracking', 'See your topics, coming classes and attendance in your dashboard.'],
  [FaClipboardCheck, 'Mock Tests', 'Practice real exam scenarios with timed mock tests to boost your confidence.'],
  [FaCommentDots, 'Ask Your Teacher', 'Ask your questions in class, or send us a message on WhatsApp.'],
];

function Testimonials({ list }) {
  const track = useRef(null);
  const [active, setActive] = useState(0);
  const [pages, setPages] = useState(1);
  const step = () => track.current.children[0].offsetWidth + 30;
  const measure = () => {
    const el = track.current;
    setPages(Math.round((el.scrollWidth - el.clientWidth) / step()) + 1);
    setActive(Math.round(el.scrollLeft / step()));
  };
  useEffect(() => {
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  return (
    <>
      <div className="reviews" ref={track} onScroll={measure} tabIndex="0" role="region" aria-label="Student reviews">
        {list.map((t, i) => (
          <article key={i}>
            {t.stars ? <Stars n={t.stars} /> : <h3>{t.title}</h3>}
            <p>{t.text}</p>
            <div className="reviewer">
              {t.photo && <img src={t.photo} alt="" width="55" height="55" loading="lazy" />}
              <div><b>{t.name}</b><span>{t.role}</span></div>
              {site.trustpilotUrl && <a href={site.trustpilotUrl} target="_blank" rel="noreferrer"><FaStar />Trustpilot</a>}
            </div>
          </article>
        ))}
      </div>
      {pages > 1 && (
        <div className="dots">
          {Array.from({ length: pages }, (_, i) => (
            <button key={i} type="button" aria-label={`Show review ${i + 1}`} aria-current={i === active}
              onClick={() => track.current.scrollTo({ left: i * step(), behavior: 'smooth' })} />
          ))}
        </div>
      )}
    </>
  );
}

export default function Home() {
  const { data: courses, error } = useApi('/courses');
  const said = [...testimonials, ...(useApi('/reviews').data || []).map((r) => ({ stars: r.stars, text: r.body, name: r.name, role: r.course }))];
  return (
    <>
      <WebinarStrip />
      <section className="hero">
        <div className="wrap">
          <h1>Master the IELTS Test with Confidence</h1>
          <Dashes />
          <p>Join Our Expert-Led Courses and Unlock Your Full Potential</p>
          <div className="actions">
            <Link to="/contact" className="btn white">Contact Us</Link>
            <Link to="/courses" className="btn red">See Course</Link>
          </div>
        </div>
      </section>

      <section className="stats">
        <ul className="wrap">
          {stats.map(([n, label, hide], i) => {
            const Icon = STAT_ICONS[i];
            return <li key={label} className={hide}><Icon aria-hidden="true" /><b>{n}</b><span>{label}</span></li>;
          })}
        </ul>
      </section>

      <section className="about" id="about">
        <div className="wrap">
          <img src="/images/about.webp" alt="A student taking an online class on a laptop" width="556" height="552" />
          <div>
            <h2>Skill-Based Learning, Expert Guidance, Live Classes</h2>
            <Dashes />
            <p>At {site.name}, we are dedicated to empowering students to achieve their dream IELTS scores. Our expert instructors, skill-based learning approach, and flexible online classes provide a personalized and effective preparation experience. Join our growing community of successful learners and take the first step toward your goals today!</p>
            <ul className="points">{POINTS.map((p) => <li key={p}><i><FaCheck aria-hidden="true" /></i>{p}</li>)}</ul>
            <Link to="/courses" className="btn red">Explore our Class <FaArrowRight aria-hidden="true" /></Link>
          </div>
        </div>
        <Plane style={{ top: 208 }} />
      </section>

      <section className="courses-band">
        <div className="wrap">
          <h2 className="center">Master IELTS with Expert Courses</h2>
          <Dashes />
          {error && <Problem error={error} />}
          {!error && !courses && <Loading />}
          {courses && <div className="course-grid">{courses.slice(0, 4).map((c) => <CourseCard key={c.id} c={c} />)}</div>}
        </div>
        <Plane side="left" style={{ top: 640 }} />
      </section>

      <section className="features" id="features">
        <div className="wrap">
          <h2 className="center">A Flexible and Effective Learning Platform</h2>
          <Dashes />
          <div className="feature-grid">
            {FEATURES.map(([Icon, title, body]) => (
              <article key={title}><Icon aria-hidden="true" /><h3>{title}</h3><p>{body}</p></article>
            ))}
          </div>
        </div>
        <Plane style={{ top: 178 }} />
      </section>

      <section className="cta">
        <div className="wrap">
          <h2>Ready to Excel in IELTS?</h2>
          <Dashes />
          <p>Get a Free Consultation with Our Expert!</p>
          <Link to="/contact" className="btn white red-text">Get Started</Link>
        </div>
      </section>

      {said.length > 0 && <section className="say">
        <div className="wrap">
          <h2 className="center">What Our Students Say</h2>
          <Dashes />
          <Testimonials list={said} />
        </div>
        <Plane side="left" style={{ top: 132 }} />
      </section>}
    </>
  );
}
