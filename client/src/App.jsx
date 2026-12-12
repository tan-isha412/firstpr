
import { Routes, Route } from 'react-router-dom';
import Navbar from './components/Navbar';
import FeedPage from './pages/FeedPage';
import CoachPage from './pages/CoachPage';
import MyIssuesPage from './pages/MyIssuesPage';
function App() {

  return (
    <>
     <Navbar/>
      <main>
        <Routes>
          <Route path="/" element={<FeedPage/>} />
          <Route path="/my" element={<MyIssuesPage/>} />
          <Route path="/my/:id" element={<CoachPage/>} />
          <Route path="*" element={<p>Page not found.</p>} />
        </Routes>
      </main>
    </>
  )
}

export default App
