import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useTitle } from '../lib.js';

export default function Home() {
  useTitle('SkipLine');
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  return (
    <main className="home">
      <p className="brand">SkipLine</p>
      <h1>Keep your place.<br />Skip the standing.</h1>
      <form onSubmit={(e) => { e.preventDefault(); navigate(`/q/${code.trim().toUpperCase()}`); }}>
        <label htmlFor="code">Scan the QR code at the counter, or type the queue code</label>
        <div className="row">
          <input id="code" className="code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={6}
            placeholder="ABC234" autoComplete="off" autoCapitalize="characters" required />
          <button className="primary">Find queue</button>
        </div>
      </form>
      <p>Running a clinic, salon or office? <Link to="/staff">Open the staff desk</Link></p>
    </main>
  );
}
