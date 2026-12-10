import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { api, roughly, useLive, useTitle } from '../lib.js';

export default function Staff() {
  const { id } = useParams();
  const [code, setCode] = useState(null);
  const { data: queue, error, online, reload } = useLive(`/queues/${id}`, code);
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (queue) setCode(queue.code); }, [queue]);
  useTitle(queue ? `${queue.name} · SkipLine` : 'SkipLine');

  if (error?.status === 401) return <Navigate to="/login" replace />;
  if (!queue) return <main className="narrow"><p role="status">{error ? error.message : 'Loading…'}</p></main>;

  async function act(path, body, method) {
    setBusy(true);
    setProblem(null);
    try {
      await api(`/queues/${id}${path}`, body, method);
    } catch (err) {
      setProblem(err.message);
    }
    await reload();
    setBusy(false);
  }
  const { serving, waiting } = queue;
  const advance = (outcome) => act('/advance', { expectedServingId: serving?.id ?? null, outcome });
  const nextLabel = waiting.length ? `Next: call ${waiting[0].number}` : serving ? 'Finish visit' : 'Waiting for visitors';

  return (
    <main className="desk">
      <header className="bar">
        <Link to="/staff">All queues</Link>
        <Link to={`/staff/${id}/stats`}>Today’s stats</Link>
      </header>
      <div className="title-row">
        <h1>{queue.name}</h1>
        <button onClick={() => act('', { isOpen: !queue.isOpen }, 'PATCH')} disabled={busy}>
          {queue.isOpen ? 'Close to new visitors' : 'Open to new visitors'}
        </button>
      </div>
      {!online && <p className="notice" role="status">Connection lost. Reconnecting…</p>}
      {!queue.isOpen && <p className="notice">New visitors can’t join. You can still serve everyone in line.</p>}
      {problem && <p className="error" role="alert">{problem}</p>}

      <div className="desk-grid">
        <div>
          <section className="serving-panel" aria-live="polite">
            <p>Now serving</p>
            {serving
              ? <><p className="now-number">{serving.number}</p><p className="now-name">{serving.name}</p></>
              : <p className="now-empty">{waiting.length ? 'Ready when you are' : 'No one in line'}</p>}
            <div className="now-actions">
              <button className="call" onClick={() => advance('done')} disabled={busy || (!serving && !waiting.length)}>{nextLabel}</button>
              {serving && <button className="on-dark plain" onClick={() => advance('skipped')} disabled={busy}>Didn’t show up</button>}
            </div>
          </section>

          <h2>{waiting.length ? `${waiting.length} waiting` : 'Nobody waiting'}</h2>
          <p className="hint">
            {queue.estimateBasedOn
              ? `A visit takes ${roughly(queue.visitSeconds)}, from your last ${queue.estimateBasedOn === 1 ? 'visit' : `${queue.estimateBasedOn} visits`}.`
              : `Using your guess of ${queue.defaultMinutes} min per visit until the first visit finishes.`}
          </p>
          <ol className="line">
            {waiting.map((t) => (
              <li key={t.id}>
                <b>{t.number}</b>
                <span className="line-name">{t.name}</span>
                <span className="muted">{new Date(t.joined_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                <button onClick={() => act(`/tokens/${t.id}/remove`, {})} disabled={busy} aria-label={`Remove ${t.name}, number ${t.number}`}>Remove</button>
              </li>
            ))}
          </ol>
        </div>
        <Poster queue={queue} />
      </div>
    </main>
  );
}

function Poster({ queue }) {
  const link = `${window.location.origin}/q/${queue.code}`;
  const [image, setImage] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(link, { width: 480, margin: 1, color: { dark: '#17352d' } }).then(setImage);
  }, [link]);
  const local = ['localhost', '127.0.0.1'].includes(window.location.hostname);
  return (
    <aside className="poster">
      <h2>Scan to join</h2>
      <p>{queue.name}</p>
      {image && <img src={image} alt={`QR code to join ${queue.name}`} width="240" height="240" />}
      <p>or enter code <b className="code">{queue.code}</b></p>
      <div className="poster-tools">
        <button onClick={() => window.print()}>Print poster</button>
        <a href={link} target="_blank" rel="noreferrer">Open visitor page</a>
        {local && <p className="hint">Phones can’t open “localhost”. To scan this, open the staff desk using your computer’s network address.</p>}
      </div>
    </aside>
  );
}
