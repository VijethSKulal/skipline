import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { api, useTitle } from '../lib.js';

export default function Queues() {
  useTitle('Your queues · SkipLine');
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [problem, setProblem] = useState(null);

  useEffect(() => {
    Promise.all([api('/auth/me'), api('/queues')]).then(([me, queues]) => setState({ me, queues }), setError);
  }, []);

  if (error?.status === 401) return <Navigate to="/login" replace />;
  if (!state) return <main className="narrow"><p role="status">{error ? error.message : 'Loading…'}</p></main>;

  async function create(e) {
    e.preventDefault();
    setProblem(null);
    const form = new FormData(e.target);
    try {
      const queue = await api('/queues', { name: form.get('name'), defaultMinutes: Number(form.get('minutes')) });
      navigate(`/staff/${queue.id}`);
    } catch (err) {
      setProblem(err.message);
    }
  }

  async function logout() {
    try {
      await api('/auth/logout', {});
      navigate('/login');
    } catch (err) {
      setProblem(err.message);
    }
  }

  return (
    <main className="desk">
      <header className="bar">
        <p className="brand">SkipLine</p>
        <button className="link" onClick={logout}>Log out</button>
      </header>
      <h1>{state.me.business}</h1>
      {problem && <p className="error" role="alert">{problem}</p>}
      {state.queues.length > 0 && (
        <ul className="queue-list">
          {state.queues.map((q) => (
            <li key={q.id}>
              <Link to={`/staff/${q.id}`}>
                <b>{q.name}</b>
                <span>{q.isOpen ? `${q.waiting} waiting` : `Closed, ${q.waiting} waiting`}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <section className="panel">
        <h2>{state.queues.length ? 'Add another queue' : 'Create your first queue'}</h2>
        <form onSubmit={create}>
          <label htmlFor="name">Queue name</label>
          <input id="name" name="name" maxLength={60} placeholder="Dr. Rao, Haircuts, Fee counter" required />
          <label htmlFor="minutes">Minutes per visit</label>
          <input id="minutes" name="minutes" type="number" min="1" max="240" defaultValue="10" required />
          <p className="hint">A rough guess is fine. SkipLine switches to your real visit times as you serve people.</p>
          <button className="primary">Create queue</button>
        </form>
      </section>
    </main>
  );
}
