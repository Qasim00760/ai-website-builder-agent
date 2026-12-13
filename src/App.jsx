import { useEffect, useState } from 'react';
import { Link, Route, Routes, useLocation } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { api } from './lib/api';
import { LogoMark } from './components/ui';
import Home from './pages/Home';
import NewSite from './pages/NewSite';
import SitePage from './pages/SitePage';
import SignIn from './pages/SignIn';

export default function App() {
  const [session, setSession] = useState(null);
  const location = useLocation();
  const inWorkspace = location.pathname.startsWith('/sites/');

  const loadSession = () => api.get('/session').then(setSession).catch(() => setSession({ owner: false }));
  useEffect(() => {
    loadSession();
  }, []);

  return (
    <div className="flex h-full flex-col">
      <header className="shrink-0 border-b border-line bg-white">
        <div className={`mx-auto flex h-14 items-center justify-between gap-4 px-4 sm:px-6 ${inWorkspace ? '' : 'max-w-6xl'}`}>
          <Link to="/" className="flex items-center gap-2.5">
            <LogoMark />
            <span className="leading-tight">
              <span className="block text-[15px] font-semibold">Website Builder Agent</span>
              <span className="hidden text-xs text-muted sm:block">Plans, designs and codes a landing page. Asks before it runs anything.</span>
            </span>
          </Link>
          <nav className="flex items-center gap-2">
            {session?.passwordSet && !session.owner && (
              <Link to="/sign-in" className="btn-ghost">
                Owner sign in
              </Link>
            )}
            {!inWorkspace && (
              <Link to="/new" className="btn-primary">
                <Plus className="h-4 w-4" aria-hidden="true" /> New site
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main className="min-h-0 flex-1">
        <Routes>
          <Route path="/" element={<Home session={session} />} />
          <Route path="/new" element={<NewSite session={session} />} />
          <Route path="/sites/:id" element={<SitePage session={session} />} />
          <Route path="/sign-in" element={<SignIn onDone={loadSession} />} />
          <Route path="*" element={<Home session={session} />} />
        </Routes>
      </main>
    </div>
  );
}
