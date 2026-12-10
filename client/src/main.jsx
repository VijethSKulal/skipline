import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link, Route, Routes } from 'react-router-dom';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';
import Home from './pages/Home.jsx';
import Login from './pages/Login.jsx';
import Queues from './pages/Queues.jsx';
import Staff from './pages/Staff.jsx';
import Stats from './pages/Stats.jsx';
import Visitor from './pages/Visitor.jsx';

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/q/:code" element={<Visitor />} />
      <Route path="/login" element={<Login />} />
      <Route path="/staff" element={<Queues />} />
      <Route path="/staff/:id" element={<Staff />} />
      <Route path="/staff/:id/stats" element={<Stats />} />
      <Route path="*" element={<main className="narrow"><h1>Page not found</h1><Link to="/">Go to the start page</Link></main>} />
    </Routes>
  </BrowserRouter>,
);
