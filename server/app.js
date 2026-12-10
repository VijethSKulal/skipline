import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import jwt from 'jsonwebtoken';
import { Server } from 'socket.io';
import * as queues from './queues.js';

const { HttpError } = queues;
const COOKIE = 'skipline_session';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

function text(value, label, max) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) throw new HttpError(400, `${label} is required.`);
  if (clean.length > max) throw new HttpError(400, `${label} must be ${max} characters or fewer.`);
  return clean;
}

function id(value) {
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 1) throw new HttpError(404, 'Not found.');
  return n;
}

function minutes(value) {
  if (!Number.isInteger(value) || value < 1 || value > 240) {
    throw new HttpError(400, 'Minutes per visit must be a whole number from 1 to 240.');
  }
  return value;
}

export function createApp({ pool, jwtSecret, production = false, limits = true }) {
  const app = express();
  const server = createServer(app);
  const io = new Server(server);

  app.disable('x-powered-by');
  if (production) app.set('trust proxy', 1); // the host's proxy, so limits apply per visitor
  app.use(express.json({ limit: '10kb' }));
  app.use(cookieParser());

  const limiter = (limit) =>
    rateLimit({
      windowMs: 15 * 60 * 1000,
      limit,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => !limits,
      message: { error: 'Too many attempts. Please wait a few minutes and try again.' },
    });
  const authLimit = limiter(20);
  const joinLimit = limiter(60); // generous: everyone on a clinic's Wi-Fi shares one address

  // Screens get a "something changed" signal with no personal data, then fetch what they may see.
  io.on('connection', (socket) => {
    socket.on('watch', (code) => {
      if (typeof code === 'string' && code.length <= 12) socket.join(code.toUpperCase());
    });
  });
  const changed = (code) => io.to(code).emit('changed');

  const cookieOptions = { httpOnly: true, sameSite: 'lax', secure: production, path: '/' };
  const signIn = (res, user) => {
    const session = jwt.sign({ sub: String(user.id) }, jwtSecret, { expiresIn: '7d' });
    res.cookie(COOKIE, session, { ...cookieOptions, maxAge: WEEK_MS });
    res.json({ business: user.business, email: user.email });
  };
  const requireStaff = (req, _res, next) => {
    try {
      req.userId = Number(jwt.verify(req.cookies[COOKIE] ?? '', jwtSecret, { algorithms: ['HS256'] }).sub);
    } catch {
      throw new HttpError(401, 'Please log in.');
    }
    next();
  };

  const api = express.Router();

  api.post('/auth/register', authLimit, async (req, res) => {
    const business = text(req.body?.business, 'Business name', 80);
    const email = text(req.body?.email, 'Email', 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Enter a valid email address.');
    const password = req.body?.password;
    if (typeof password !== 'string' || password.length < 8) {
      throw new HttpError(400, 'Password must be at least 8 characters.');
    }
    if (Buffer.byteLength(password) > 72) throw new HttpError(400, 'Password is too long.'); // bcrypt's limit
    const { rows } = await pool.query(
      `INSERT INTO users (business, email, password_hash) VALUES ($1, $2, $3)
       ON CONFLICT (email) DO NOTHING RETURNING *`,
      [business, email, await bcrypt.hash(password, 10)],
    );
    if (!rows[0]) throw new HttpError(409, 'An account with that email already exists. Log in instead.');
    res.status(201);
    signIn(res, rows[0]);
  });

  api.post('/auth/login', authLimit, async (req, res) => {
    const { email, password } = req.body ?? {};
    const { rows } = await pool.query('SELECT * FROM users WHERE email = $1', [String(email ?? '').trim().toLowerCase()]);
    const ok = rows[0] && (await bcrypt.compare(String(password ?? ''), rows[0].password_hash));
    if (!ok) throw new HttpError(401, 'Email or password is incorrect.');
    signIn(res, rows[0]);
  });

  api.post('/auth/logout', (_req, res) => {
    res.clearCookie(COOKIE, cookieOptions).json({ ok: true });
  });

  api.get('/auth/me', requireStaff, async (req, res) => {
    const { rows } = await pool.query('SELECT business, email FROM users WHERE id = $1', [req.userId]);
    if (!rows[0]) throw new HttpError(401, 'Please log in.');
    res.json(rows[0]);
  });

  api.get('/queues', requireStaff, async (req, res) => {
    const { rows } = await pool.query(
      `SELECT q.id, q.name, q.code, q.is_open AS "isOpen",
              (SELECT count(*) FROM tokens t WHERE t.queue_id = q.id AND t.status = 'waiting') AS waiting
       FROM queues q WHERE q.owner_id = $1 ORDER BY q.id`,
      [req.userId],
    );
    res.json(rows);
  });

  api.post('/queues', requireStaff, async (req, res) => {
    const name = text(req.body?.name, 'Queue name', 60);
    const defaultMinutes = minutes(req.body?.defaultMinutes);
    const queue = await queues.createQueue(pool, req.userId, { name, defaultMinutes });
    res.status(201).json({ id: queue.id, code: queue.code });
  });

  api.get('/queues/:id', requireStaff, async (req, res) => {
    res.json(await queues.staffView(pool, req.userId, id(req.params.id)));
  });

  api.patch('/queues/:id', requireStaff, async (req, res) => {
    if (typeof req.body?.isOpen !== 'boolean') throw new HttpError(400, 'isOpen must be true or false.');
    const queue = await queues.ownedQueue(pool, req.userId, id(req.params.id));
    await pool.query('UPDATE queues SET is_open = $2 WHERE id = $1', [queue.id, req.body.isOpen]);
    changed(queue.code);
    res.json({ ok: true });
  });

  api.post('/queues/:id/advance', requireStaff, async (req, res) => {
    const { expectedServingId, outcome } = req.body ?? {};
    if (!['done', 'skipped'].includes(outcome)) throw new HttpError(400, 'Outcome must be done or skipped.');
    if (expectedServingId !== null && !Number.isSafeInteger(expectedServingId)) {
      throw new HttpError(400, 'expectedServingId must be a token id or null.');
    }
    const result = await queues.advance(pool, req.userId, id(req.params.id), { expectedServingId, outcome });
    changed(result.code);
    res.json({ called: result.called });
  });

  api.post('/queues/:id/tokens/:tokenId/remove', requireStaff, async (req, res) => {
    const { code } = await queues.removeWaiting(pool, req.userId, id(req.params.id), id(req.params.tokenId));
    changed(code);
    res.json({ ok: true });
  });

  api.get('/queues/:id/stats', requireStaff, async (req, res) => {
    let timeZone = 'UTC';
    try {
      timeZone = new Intl.DateTimeFormat('en', { timeZone: String(req.query.tz ?? 'UTC') }).resolvedOptions().timeZone;
    } catch { /* unknown time zone: stay on UTC */ }
    res.json(await queues.stats(pool, req.userId, id(req.params.id), timeZone));
  });

  api.get('/public/:code', async (req, res) => {
    res.json(await queues.publicView(pool, req.params.code));
  });

  api.post('/public/:code/join', joinLimit, async (req, res) => {
    const name = text(req.body?.name, 'Your name', 40);
    await queues.publicView(pool, req.params.code); // a clear 404 for a mistyped code
    const { code, secret } = await queues.join(pool, req.params.code, name);
    changed(code);
    res.status(201).json({ secret });
  });

  api.get('/tickets/:secret', async (req, res) => {
    res.json(await queues.ticketView(pool, req.params.secret));
  });

  api.post('/tickets/:secret/leave', async (req, res) => {
    const { code } = await queues.leave(pool, req.params.secret);
    changed(code);
    res.json({ ok: true });
  });

  api.use((_req, _res, next) => next(new HttpError(404, 'Not found.')));
  app.use('/api', api);

  const dist = fileURLToPath(new URL('../dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile('index.html', { root: dist }));
  }

  app.use((err, _req, res, _next) => {
    const status = err.status ?? 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Something went wrong on our side. Please try again.' : err.message });
  });

  return { app, server, io };
}
