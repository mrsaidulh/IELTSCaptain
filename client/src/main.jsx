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
import { UserContext, useUser } from './user.js';
import { Footer, Header, Loading, SlimFooter } from './ui.jsx';
import { rememberAd } from './LeadForm.jsx';
import Home from './pages/Home.jsx';
import Webinar from './pages/Webinar.jsx';
import Auth from './pages/Auth.jsx';
import { Checkout, Course, Courses, Dashboard } from './pages/Learning.jsx';
import { Blogs, Contact, Gallery, NotFound, Post, Vocabulary } from './pages/Content.jsx';

const Admin = lazy(() => import('./pages/Admin.jsx'));


function Private({ admin, children }) {
  const { user } = useUser();
  const { pathname } = useLocation();
  if (!user) return <Navigate to="/login" replace state={{ from: pathname }} />;
  return admin && user.role !== 'admin' ? <Navigate to="/dashboard" replace /> : children;
}

function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    const target = hash && document.getElementById(hash.slice(1));
    if (target) target.scrollIntoView();
    else window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

function App() {
  // The webinar page is where ads lead: only the logo, so nothing distracts from registering.
  const slim = /^\/webinar\/?$/.test(useLocation().pathname);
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
            <Route path="/vocabulary" element={<Vocabulary />} />
            <Route path="/contact" element={<Contact />} />
            <Route path="/gallery" element={<Gallery />} />
            <Route path="/blogs" element={<Blogs />} />
            <Route path="/blogs/:slug" element={<Post />} />
            {user === undefined ? <Route path="*" element={<Loading />} /> : (
              <>
                <Route path="/login" element={<Auth key="login" mode="login" />} />
                <Route path="/register" element={<Auth key="register" mode="register" />} />
                <Route path="/checkout/:slug" element={<Private><Checkout /></Private>} />
                <Route path="/dashboard" element={<Private><Dashboard /></Private>} />
                <Route path="/admin" element={<Private admin><Admin /></Private>} />
                <Route path="*" element={<NotFound />} />
              </>
            )}
          </Routes>
        </Suspense>
      </main>
      {slim ? <SlimFooter /> : <Footer />}
    </UserContext>
  );
}

rememberAd();
createRoot(document.getElementById('root')).render(
  <StrictMode><BrowserRouter><App /></BrowserRouter></StrictMode>,
);
