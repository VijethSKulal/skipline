import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api, chime, duration, roughly, unlockSound, useLive, useTitle } from '../lib.js';

export default function Visitor() {
  const code = useParams().code.toUpperCase();
  const key = `skipline:${code}`;
  const [secret, setSecret] = useState(() => localStorage.getItem(key));
  const save = (value) => {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
    setSecret(value);
  };
  return secret
    ? <Ticket key={secret} secret={secret} code={code} onForget={() => save(null)} />
    : <Join code={code} onJoined={save} />;
}

function Join({ code, onJoined }) {
  const { data: queue, error } = useLive(`/public/${code}`, code);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState(null);
  const [busy, setBusy] = useState(false);
  useTitle(queue ? `${queue.name} at ${queue.business}` : 'SkipLine');

  if (!queue) return <main className="narrow"><p role="status">{error ? error.message : 'Finding the queue…'}</p></main>;

  async function submit(e) {
    e.preventDefault();
    unlockSound();
    setBusy(true);
    setProblem(null);
    try {
      onJoined((await api(`/public/${code}/join`, { name })).secret);
    } catch (err) {
      setProblem(err.message);
      setBusy(false);
    }
  }

  return (
    <main className="narrow">
      <p className="muted">{queue.business}</p>
      <h1>{queue.name}</h1>
      <dl className="facts">
        <div><dt>Waiting now</dt><dd>{queue.waiting}</dd></div>
        <div><dt>Estimated wait</dt><dd>{queue.waitSeconds ? duration(queue.waitSeconds) : 'No wait'}</dd></div>
      </dl>
      {queue.isOpen ? (
        <form onSubmit={submit}>
          <label htmlFor="name">Your name</label>
          <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoComplete="name" required />
          <p className="hint">Only the staff can see your name.</p>
          {problem && <p className="error" role="alert">{problem}</p>}
          <button className="primary wide" disabled={busy}>{busy ? 'Joining…' : 'Join the queue'}</button>
        </form>
      ) : <p className="notice">This queue is closed right now. Please ask the staff when it opens.</p>}
    </main>
  );
}

const ENDED = {
  done: ['All done', 'Thanks for visiting.'],
  skipped: ['You missed your turn', 'Please speak to the staff, or join the queue again.'],
  removed: ['You were taken off the queue', 'Please speak to the staff if this is a mistake.'],
  left: ['You left the queue', 'You can join again whenever you like.'],
};

function Ticket({ secret, code, onForget }) {
  const { data: ticket, error, online, reload } = useLive(`/tickets/${secret}`, code);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState(null);
  const stage = !ticket ? null
    : ticket.status === 'serving' ? 'now'
    : ticket.status !== 'waiting' ? 'ended'
    : ticket.position <= 2 ? 'soon' : 'waiting';

  const lastStage = useRef(null);
  useEffect(() => {
    const moved = lastStage.current && lastStage.current !== stage;
    if (moved && (stage === 'soon' || stage === 'now')) {
      chime();
      navigator.vibrate?.([200, 100, 200]);
    }
    if (stage) lastStage.current = stage;
  }, [stage]);

  const headline = {
    now: 'It’s your turn',
    soon: ticket?.position === 1 ? 'You’re next' : 'Almost your turn',
    waiting: `${ticket?.position - 1} people ahead of you`,
    ended: ENDED[ticket?.status]?.[0],
  }[stage];
  useTitle(ticket ? `${headline} · ${ticket.number}` : 'SkipLine');

  if (!ticket) {
    return (
      <main className="narrow">
        <p role="status">{error ? error.message : 'Finding your place…'}</p>
        {error?.status === 404 && <button className="primary" onClick={onForget}>Join the queue</button>}
      </main>
    );
  }

  async function leave() {
    setProblem(null);
    try {
      await api(`/tickets/${secret}/leave`, {});
    } catch (err) {
      setProblem(err.message);
    }
    setConfirming(false);
    reload();
  }

  const inLine = stage === 'soon' || stage === 'waiting';
  return (
    <main className={`ticket-page ${stage}`} onClick={unlockSound}>
      <div className="ticket">
        <p className="ticket-place">{ticket.queue.name}<span>{ticket.queue.business}</span></p>
        <p className="ticket-label">Your number</p>
        <p className="ticket-number">{ticket.number}</p>
        <div className="ticket-tear" />
        <div aria-live="polite">
          <h1>{headline}</h1>
          {stage === 'now' && <p>Please go to the counter now, {ticket.name}.</p>}
          {inLine && <p>{ticket.waitSeconds ? `Your wait is ${roughly(ticket.waitSeconds)}` : 'You should be called any moment'}</p>}
          {stage === 'ended' && <p>{ENDED[ticket.status][1]}</p>}
        </div>
        {inLine && (
          <p className="now-serving">
            {ticket.queue.servingNumber ? <>Now serving <b>{ticket.queue.servingNumber}</b></> : 'Nobody is being served yet'}
          </p>
        )}
      </div>

      {!online && <p className="offline" role="status">Connection lost. Reconnecting…</p>}
      {problem && <p className="offline" role="alert">{problem}</p>}
      {stage === 'ended' && <button className="on-dark" onClick={onForget}>Join again</button>}
      {inLine && (confirming ? (
        <div className="confirm">
          <p>Leave the queue? You’ll lose your place.</p>
          <button className="on-dark" onClick={leave}>Leave queue</button>
          <button className="on-dark plain" onClick={() => setConfirming(false)}>Stay in line</button>
        </div>
      ) : (
        <>
          <p className="keep-open">Keep this page open to hear when your turn is close.</p>
          <button className="on-dark plain" onClick={() => setConfirming(true)}>Leave queue</button>
        </>
      ))}
    </main>
  );
}
