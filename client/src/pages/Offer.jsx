// The page shared at the end of a webinar: one course, the webinar price and when it ends.
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { FaCheck } from 'react-icons/fa6';
import { money, useApi } from '../api.js';
import { site } from '../site.js';
import { Dashes, Loading, Problem } from '../ui.jsx';
import { when } from '../webinar.js';

const STEPS = [
  ['Create your account', 'Use the mobile number you registered for the webinar with.'],
  ['Send the money', 'Pay by bKash or Nagad and enter the Transaction ID.'],
  ['Start learning', 'We check your payment and unlock the course for you.'],
];

function timeLeft(ms) {
  const min = Math.max(1, Math.ceil(ms / 60_000));
  const [d, h, m] = [Math.floor(min / 1440), Math.floor(min / 60) % 24, min % 60];
  const say = (n, word) => (n ? [`${n} ${word}${n > 1 ? 's' : ''}`] : []);
  return [...say(d, 'day'), ...say(h, 'hour'), ...(d ? [] : say(m, 'minute'))].join(' ');
}

export default function Offer() {
  const { slug } = useParams();
  const { data: o, error } = useApi(`/offers/${encodeURIComponent(slug)}`);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    if (!o) return undefined;
    const before = document.title;
    document.title = `${o.title} | ${site.name}`;
    return () => { document.title = before; };
  }, [o]);
  // The visitor's clock may be wrong, so the time left is counted from the server's.
  const [offset, setOffset] = useState(0);
  useEffect(() => { if (o) setOffset(o.now - Date.now()); }, [o]);

  if (error) return <Problem error={error} />;
  if (!o) return <Loading />;
  const left = o.ends_at - (now + offset);
  const open = left > 0;
  const at = when({ startsAt: o.ends_at });
  const { course } = o;
  const facts = [course.modules > 0 && `${course.modules} modules`, course.lessons > 0 && `${course.lessons} lessons`, course.instructor && `Instructor: ${course.instructor}`].filter(Boolean);

  return (
    <div className="webinar">
      <section className="offer">
        <div className="wrap">
          <div>
            <h1>{open ? o.title : 'This offer has ended'}</h1>
            <Dashes />
            <p>{open ? o.note || course.summary : 'You can still join the course at its normal price.'}</p>
            <ul>{facts.map((f) => <li key={f}><FaCheck aria-hidden="true" />{f}</li>)}</ul>
          </div>
          <div className="panel">
            {course.image && <img src={course.image} alt="" />}
            <h2>{course.title}</h2>
            {open ? (
              <>
                <p className="offer-price"><b>{money(o.price)}</b>{course.price > o.price && <s><span className="sr">Normal price </span>{money(course.price)}</s>}</p>
                <Link to={`/checkout/${course.slug}?offer=${encodeURIComponent(o.slug)}`} className="btn red wide">Join at this price</Link>
                <p className="offer-end"><b>{timeLeft(left)} left</b> Ends {at.day}, {at.time} (Bangladesh time)</p>
              </>
            ) : (
              <>
                <p className="offer-price"><b>{money(course.price)}</b></p>
                <Link to={`/courses/${course.slug}`} className="btn red wide">See the course</Link>
              </>
            )}
          </div>
        </div>
      </section>
      {open && (
        <section className="w-how">
          <div className="wrap">
            <h2>How to join</h2>
            <Dashes />
            <ol>{STEPS.map(([title, body]) => <li key={title}><h3>{title}</h3><p>{body}</p></li>)}</ol>
          </div>
        </section>
      )}
    </div>
  );
}
