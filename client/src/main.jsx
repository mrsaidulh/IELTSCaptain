import { StrictMode, Suspense, lazy, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import '@fontsource/rubik/latin-400.css';
import '@fontsource/rubik/latin-500.css';
import '@fontsource/rubik/latin-600.css';
import '@fontsource/rubik/latin-700.css';
import '@fontsource/rubik/latin-800.css';
import './style.css';
import { api } from './api.js';
import { PAGES, PRIVATE } from './pageInfo.js';
import { site } from './site.js';
import { UserContext, useUser } from './user.js';
import { Footer, Header, Loading, SlimFooter, WhatsApp } from './ui.jsx';
import { rememberAd } from './adClick.js';
import { trackPage } from './metaPixel.js';
import Home from './pages/Home.jsx';
import Webinar from './pages/Webinar.jsx';
import Offer from './pages/Offer.jsx';
import { CrashGuard } from './CrashGuard.jsx';
import Auth, { AdminLogin, Forgot } from './pages/Auth.jsx';
import Course from './pages/Course.jsx';
import { Checkout, Courses, Dashboard, StudentDashboard } from './pages/Learning.jsx';
import { Blogs, Contact, Gallery, NotFound, Post, Vocabulary } from './pages/Content.jsx';

const Policy = lazy(() => import('./pages/Policy.jsx'));
const Receipt = lazy(() => import('./pages/Receipt.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));


function Private({ children }) {
  const { user } = useUser();
  const { pathname, search } = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: pathname + search }} />;
  return children;
}

/** /admin is one address for the owner: the login when logged out, the admin area after it. */
function AdminArea({ children }) {
  const { user } = useUser();
  return user?.role === 'admin' ? children : <AdminLogin />;
}

function ScrollManager() {
  const { pathname, hash } = useLocation();
  // The tab title. Courses and blog posts set their own when they have loaded.
  useEffect(() => {
    const path = pathname.replace(/\/+$/, '') || '/';
    document.title = PAGES[path]?.[0] || PRIVATE[path] || (path.startsWith('/admin') ? PRIVATE['/admin'] : site.name);
    trackPage(path);
  }, [pathname]);
  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function App() {
  // The webinar and offer pages have one job each: only the logo, so nothing distracts from it.
  // The admin area is not part of the student website, so it has no menu either.
  const slim = /^\/(webinar|admin(\/.*)?|offer\/[^/]+)\/?$/i.test(useLocation().pathname);
  const [user, setUser] = useState(undefined);
  useEffect(() => { api('/me').then((r) => setUser(r.user), () => setUser(null)); }, []);

  return (
    <UserContext value={{ user, setUser }}>
      <ScrollManager />
      <Header slim={slim} />
      <main>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/courses" element={<Courses />} />
            <Route path="/courses/:slug" element={<Course />} />
            <Route path="/webinar" element={<Webinar />} />
            <Route path="/offer/:slug" element={<Offer />} />
            <Route path="/vocabulary" element={<Vocabulary />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/blogs" element={<Blogs />} />
            <Route path="/blogs/:slug" element={<Post />} />
            <Route path="/receipt/:id" element={<Private><Receipt /></Private>} />
            {['refund', 'terms', 'privacy'].map((slug) => <Route key={slug} path={`/${slug}`} element={<Policy key={slug} slug={slug} />} />)}
            {user === undefined ? <Route path="*" element={<Loading />} /> : (
              <>
                <Route path="/login" element={<Auth key="login" mode="login" />} />
                <Route path="/register" element={<Auth key="register" mode="register" />} />
                <Route path="/forgot" element={<Forgot />} />
                <Route path="/checkout/:slug" element={<Checkout />} />
                <Route path="/dashboard" element={<Private><Dashboard /></Private>} />
                <Route path="/admin" element={<AdminArea><Admin /></AdminArea>} />
                <Route path="/administrator" element={<Navigate to="/admin" replace />} />
                <Route path="/admin/students/:id" element={<AdminArea><StudentDashboard /></AdminArea>} />
                <Route path="*" element={<NotFound />} />
              </>
            )}
          </Routes>
        </Suspense>
      </main>
      {slim ? <SlimFooter /> : <Footer />}
      <WhatsApp />
    </UserContext>
  );
}

rememberAd();
createRoot(document.getElementById('root')).render(
  <StrictMode><CrashGuard><BrowserRouter><App /></BrowserRouter></CrashGuard></StrictMode>,
);
