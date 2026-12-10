import { randomBytes, randomInt } from 'node:crypto';
import { transaction } from './db.js';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I/L
const newCode = () => Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

const RECENT_VISITS = 10;

/** Seconds one visit takes: the median of recent real visits, or the owner's guess until there are any. */
async function visitSeconds(db, queue) {
  const { rows } = await db.query(
    `SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds) AS median, count(*) AS visits
     FROM (SELECT extract(epoch FROM finished_at - called_at)::float8 AS seconds
           FROM tokens WHERE queue_id = $1 AND status = 'done'
           ORDER BY finished_at DESC LIMIT ${RECENT_VISITS}) recent`,
    [queue.id],
  );
  const measured = rows[0].visits > 0;
  return { seconds: measured ? rows[0].median : queue.default_minutes * 60, basedOn: rows[0].visits };
}

/** Time left for the person being served, plus one visit for everyone else ahead. */
export function estimateWait({ peopleWaitingAhead, visitSeconds: perVisit, servingForSeconds }) {
  const currentVisitLeft = servingForSeconds === null ? 0 : Math.max(0, perVisit - servingForSeconds);
  return Math.round(currentVisitLeft + peopleWaitingAhead * perVisit);
}

export async function createQueue(pool, ownerId, { name, defaultMinutes }) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await pool.query(
      `INSERT INTO queues (owner_id, name, code, default_minutes) VALUES ($1, $2, $3, $4)
       ON CONFLICT (code) DO NOTHING RETURNING *`,
      [ownerId, name, newCode(), defaultMinutes],
    );
    if (rows[0]) return rows[0];
  }
  throw new Error('Could not generate a unique queue code');
}

export async function ownedQueue(db, ownerId, queueId, { lock = false } = {}) {
  const { rows } = await db.query(
    `SELECT * FROM queues WHERE id = $1 AND owner_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [queueId, ownerId],
  );
  if (!rows[0]) throw new HttpError(404, 'Queue not found.');
  return rows[0];
}

export async function staffView(pool, ownerId, queueId) {
  const queue = await ownedQueue(pool, ownerId, queueId);
  const { rows } = await pool.query(
    `SELECT id, number, name, status, joined_at, called_at FROM tokens
     WHERE queue_id = $1 AND status IN ('waiting', 'serving') ORDER BY number`,
    [queue.id],
  );
  const visit = await visitSeconds(pool, queue);
  return {
    id: queue.id,
    name: queue.name,
    code: queue.code,
    isOpen: queue.is_open,
    defaultMinutes: queue.default_minutes,
    visitSeconds: Math.round(visit.seconds),
    estimateBasedOn: visit.basedOn,
    serving: rows.find((t) => t.status === 'serving') ?? null,
    waiting: rows.filter((t) => t.status === 'waiting'),
  };
}

/**
 * Finish whoever is being served and call the next person.
 *
 * expectedServingId is the person the staff member saw on screen when they pressed the button.
 * The queue row is locked, so two presses run one after the other. The second one then finds
 * that the line has already moved and changes nothing, so nobody is called twice or passed over.
 */
export async function advance(pool, ownerId, queueId, { expectedServingId, outcome }) {
  return transaction(pool, async (db) => {
    const queue = await ownedQueue(db, ownerId, queueId, { lock: true });
    const { rows: current } = await db.query(
      `SELECT id FROM tokens WHERE queue_id = $1 AND status = 'serving'`, [queue.id]);
    const servingId = current[0]?.id ?? null;
    if (servingId !== expectedServingId) {
      throw new HttpError(409, 'Someone else already moved the queue. Your screen is now up to date.');
    }
    if (servingId !== null) {
      await db.query(`UPDATE tokens SET status = $2, finished_at = now() WHERE id = $1`, [servingId, outcome]);
    }
    const { rows: called } = await db.query(
      `UPDATE tokens SET status = 'serving', called_at = now()
       WHERE id = (SELECT id FROM tokens WHERE queue_id = $1 AND status = 'waiting' ORDER BY number LIMIT 1)
       RETURNING id, number`,
      [queue.id],
    );
    return { code: queue.code, called: called[0] ?? null };
  });
}

export async function removeWaiting(pool, ownerId, queueId, tokenId) {
  return transaction(pool, async (db) => {
    const queue = await ownedQueue(db, ownerId, queueId, { lock: true });
    const { rowCount } = await db.query(
      `UPDATE tokens SET status = 'removed', finished_at = now()
       WHERE id = $1 AND queue_id = $2 AND status = 'waiting'`,
      [tokenId, queue.id],
    );
    if (!rowCount) throw new HttpError(409, 'That person is no longer waiting.');
    return { code: queue.code };
  });
}

/** The state of the line right now: who is being served, how many wait, how long a visit takes. */
async function lineState(db, queue) {
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE status = 'waiting') AS waiting,
            max(number) FILTER (WHERE status = 'serving') AS "servingNumber",
            extract(epoch FROM now() - max(called_at) FILTER (WHERE status = 'serving'))::float8 AS "servingForSeconds"
     FROM tokens WHERE queue_id = $1 AND status IN ('waiting', 'serving')`,
    [queue.id],
  );
  return { ...rows[0], visitSeconds: (await visitSeconds(db, queue)).seconds };
}

export async function publicView(pool, code) {
  const { rows } = await pool.query(
    `SELECT q.*, u.business FROM queues q JOIN users u ON u.id = q.owner_id WHERE q.code = $1`,
    [code.toUpperCase()],
  );
  const queue = rows[0];
  if (!queue) throw new HttpError(404, 'We could not find that queue. Check the code or scan again.');
  const line = await lineState(pool, queue);
  return {
    code: queue.code,
    name: queue.name,
    business: queue.business,
    isOpen: queue.is_open,
    waiting: line.waiting,
    servingNumber: line.servingNumber,
    waitSeconds: estimateWait({ ...line, peopleWaitingAhead: line.waiting }),
  };
}

export async function join(pool, code, name) {
  return transaction(pool, async (db) => {
    // The UPDATE locks the queue row, so two people joining together get different numbers.
    const { rows } = await db.query(
      `UPDATE queues SET last_number = last_number + 1 WHERE code = $1 AND is_open RETURNING id, code, last_number`,
      [code.toUpperCase()],
    );
    if (!rows[0]) throw new HttpError(409, 'This queue is not taking new visitors right now.');
    const secret = randomBytes(16).toString('hex');
    await db.query(
      `INSERT INTO tokens (queue_id, number, name, secret) VALUES ($1, $2, $3, $4)`,
      [rows[0].id, rows[0].last_number, name, secret],
    );
    return { code: rows[0].code, secret };
  });
}

/** What one visitor sees. The secret is only known to the phone that joined. */
export async function ticketView(pool, secret) {
  const { rows } = await pool.query(
    `SELECT t.number, t.name AS visitor, t.status, q.*, u.business,
            (SELECT count(*) FROM tokens a
              WHERE a.queue_id = t.queue_id AND a.status = 'waiting' AND a.number < t.number) AS ahead
     FROM tokens t JOIN queues q ON q.id = t.queue_id JOIN users u ON u.id = q.owner_id
     WHERE t.secret = $1`,
    [secret],
  );
  const row = rows[0];
  if (!row) throw new HttpError(404, 'We could not find your place in this queue.');
  const line = await lineState(pool, row);
  const waiting = row.status === 'waiting';
  return {
    number: row.number,
    name: row.visitor,
    status: row.status,
    position: waiting ? row.ahead + 1 : null,
    waitSeconds: waiting ? estimateWait({ ...line, peopleWaitingAhead: row.ahead }) : null,
    queue: { code: row.code, name: row.name, business: row.business, servingNumber: line.servingNumber },
  };
}

export async function leave(pool, secret) {
  return transaction(pool, async (db) => {
    // Same queue lock as advance(), so someone who leaves as Next is pressed is never called.
    const { rows } = await db.query(
      `SELECT id, code FROM queues WHERE id = (SELECT queue_id FROM tokens WHERE secret = $1) FOR UPDATE`, [secret]);
    const { rowCount } = await db.query(
      `UPDATE tokens SET status = 'left', finished_at = now() WHERE secret = $1 AND status = 'waiting'`, [secret]);
    if (!rowCount) throw new HttpError(409, 'You are no longer waiting in this queue.');
    return { code: rows[0].code };
  });
}

/** Today's numbers, where "today" is midnight to now in the owner's own time zone. */
export async function stats(pool, ownerId, queueId, timeZone) {
  const queue = await ownedQueue(pool, ownerId, queueId);
  const { rows: today } = await pool.query(
    `SELECT extract(hour FROM joined_at AT TIME ZONE $2)::int AS hour, status,
            extract(epoch FROM called_at - joined_at)::float8 AS waited
     FROM tokens
     WHERE queue_id = $1
       AND joined_at >= date_trunc('day', now() AT TIME ZONE $2) AT TIME ZONE $2`,
    [queue.id, timeZone],
  );
  const hours = Array(24).fill(0);
  for (const t of today) hours[t.hour]++;
  const waits = today.filter((t) => t.waited !== null).map((t) => t.waited);
  const peak = Math.max(...hours);
  return {
    queueName: queue.name,
    visitors: today.length,
    served: today.filter((t) => t.status === 'done').length,
    noShows: today.filter((t) => t.status === 'skipped').length,
    averageWaitSeconds: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null,
    busiestHour: peak > 0 ? hours.indexOf(peak) : null,
    hours,
  };
}
