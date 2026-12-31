import { useLayoutEffect } from 'react';
import { Routes, Route } from 'react-router-dom';
import { Navigate, useLocation, useNavigationType } from 'react-router-dom';
import { useAuth } from './context/AuthContext';
import WelcomePage from './pages/WelcomePage';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import VisitCounter from './components/VisitCounter';
import SearchTags from './components/SearchTags';
import HomePage from './pages/HomePage';
import FeedPage from './pages/FeedPage';
import ReadPage from './pages/ReadPage';
import CoachPage from './pages/CoachPage';
import MyIssuesPage from './pages/MyIssuesPage';
import SettingsPage from './pages/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';
import PrivacyPage from './pages/PrivacyPage';
function OnboardingGate({ children })
{
    const { user, loading } = useAuth();      // who is this?
    const { pathname } = useLocation();       // which page are they on?

    if (!loading && user && !user.onBoarded && pathname !== '/welcome' && pathname !== '/privacy')
        return <Navigate to="/welcome" replace />;   // not through: go to welcome

    return children;                                  // through: show the page they asked for
}
// A new page starts at its top. Back and Forward keep the browser's own place.
function ScrollToTop()
{
    const { pathname, hash } = useLocation();
    const type = useNavigationType();
    useLayoutEffect(() => { if (type !== 'POP' && !hash) window.scrollTo({ top: 0, behavior: 'instant' }); }, [pathname]);   // eslint-disable-line react-hooks/exhaustive-deps -- only when the page changes
    return null;
}
function App() {

  return (
    <>
      <ScrollToTop />
      <SearchTags />
      <a className="skip-link" href="#main">Skip to content</a>
      <Navbar/>
      <main id="main">
        <OnboardingGate>
          <Routes>
              <Route path="/"        element={<HomePage />} />
              <Route path="/issues"  element={<FeedPage />} />
              <Route path="/issues/:id" element={<ReadPage />} />
              <Route path="/my"      element={<MyIssuesPage />} />
              <Route path="/my/:id"  element={<CoachPage />} />
              <Route path="/settings" element={<SettingsPage />} />
              <Route path="/welcome" element={<WelcomePage />} />
              <Route path="/privacy" element={<PrivacyPage />} />
              <Route path="*"        element={<NotFoundPage />} />
          </Routes>
      </OnboardingGate>
      </main>
      <Footer />
      <VisitCounter />
    </>
  )
}

export default App
