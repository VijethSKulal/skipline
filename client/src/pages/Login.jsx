import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, useTitle } from '../lib.js';

export default function Login() {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  useTitle(creating ? 'Create account · SkipLine' : 'Log in · SkipLine');

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await api(creating ? '/auth/register' : '/auth/login', Object.fromEntries(new FormData(e.target)));
      navigate('/staff');
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="narrow">
      <p className="brand">SkipLine</p>
      <h1>{creating ? 'Set up your desk' : 'Staff log in'}</h1>
      <form onSubmit={submit}>
        {creating && <><label htmlFor="business">Business name</label><input id="business" name="business" maxLength={80} required /></>}
        <label htmlFor="email">Email</label>
        <input id="email" name="email" type="email" autoComplete="email" required />
        <label htmlFor="password">Password</label>
        <input id="password" name="password" type="password" minLength={creating ? 8 : undefined}
          autoComplete={creating ? 'new-password' : 'current-password'} required />
        {creating && <p className="hint">At least 8 characters.</p>}
        {problem && <p className="error" role="alert">{problem}</p>}
        <button className="primary wide" disabled={busy}>{creating ? 'Create account' : 'Log in'}</button>
      </form>
      <button className="link" onClick={() => { setCreating(!creating); setProblem(null); }}>
        {creating ? 'I already have an account' : 'Create an account'}
      </button>
    </main>
  );
}
