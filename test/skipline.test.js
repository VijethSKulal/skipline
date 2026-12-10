import assert from 'node:assert/strict';
import { rm } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { io } from 'socket.io-client';
import { createApp } from '../server/app.js';
import { createPool, migrate } from '../server/db.js';
import { startLocalDatabase } from '../server/local-db.js';
import { estimateWait } from '../server/queues.js';

const folder = new URL('../.pgdata-test', import.meta.url);
let db, pool, app, base;
let accounts = 0;

before(async () => {
  await rm(folder, { recursive: true, force: true });
  db = await startLocalDatabase({ folder: '.pgdata-test', port: 5545, persistent: true });
  pool = createPool(db.url);
  await migrate(pool);
  app = createApp({ pool, jwtSecret: 'test', limits: false });
  await new Promise((done) => app.server.listen(0, done));
  base = `http://localhost:${app.server.address().port}`;
});

after(async () => {
  await app?.io.close();
  await pool?.end();
  await db?.stop();
  await rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
});

async function call(method, path, body, cookie) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
    body: body && JSON.stringify(body),
  });
  return { status: res.status, data: await res.json(), cookie: res.headers.get('set-cookie')?.split(';')[0] };
}

async function newShop(defaultMinutes = 10) {
  const email = `shop${++accounts}@example.com`;
  const { cookie } = await call('POST', '/api/auth/register', { business: 'City Clinic', email, password: 'password123' });
  const { data: queue } = await call('POST', '/api/queues', { name: 'Doctor', defaultMinutes }, cookie);
  return {
    cookie, email, ...queue,
    join: async (name) => (await call('POST', `/api/public/${queue.code}/join`, { name })).data.secret,
    view: async () => (await call('GET', `/api/queues/${queue.id}`, null, cookie)).data,
    advance: (expectedServingId, outcome = 'done') =>
      call('POST', `/api/queues/${queue.id}/advance`, { expectedServingId, outcome }, cookie),
  };
}
const ticket = async (secret) => (await call('GET', `/api/tickets/${secret}`)).data;

test('visitors are called in order and see their position change', async () => {
  const shop = await newShop();
  const [a, b, c] = [await shop.join('Asha'), await shop.join('ವಿಜಯ್'), await shop.join('Chitra')];
  assert.deepEqual([(await ticket(a)).position, (await ticket(b)).position, (await ticket(c)).position], [1, 2, 3]);
  assert.equal((await ticket(b)).name, 'ವಿಜಯ್');

  await shop.advance(null);
  assert.equal((await ticket(a)).status, 'serving');
  assert.equal((await ticket(b)).position, 1);

  await shop.advance((await shop.view()).serving.id, 'skipped');
  assert.equal((await ticket(a)).status, 'skipped');
  assert.equal((await ticket(b)).status, 'serving');
});

test('20 simultaneous Next presses move the line exactly once', async () => {
  const shop = await newShop();
  for (let i = 0; i < 5; i++) await shop.join(`Visitor ${i}`);
  await shop.advance(null);
  const before = (await shop.view()).serving;

  const results = await Promise.all(Array.from({ length: 20 }, () => shop.advance(before.id)));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal(results.filter((r) => r.status === 409).length, 19);
  const now = await shop.view();
  assert.equal(now.serving.number, before.number + 1);
  assert.equal(now.waiting.length, 3);
});

test('50 people joining together get 50 different numbers', async () => {
  const shop = await newShop();
  const secrets = await Promise.all(Array.from({ length: 50 }, (_, i) => shop.join(`P${i}`)));
  const numbers = (await Promise.all(secrets.map(ticket))).map((t) => t.number).sort((x, y) => x - y);
  assert.deepEqual(numbers, Array.from({ length: 50 }, (_, i) => i + 1));
});

test('someone who leaves as Next is pressed is never both left and called', async () => {
  for (let round = 0; round < 15; round++) {
    const shop = await newShop();
    const [first, second] = [await shop.join('First'), await shop.join('Second')];
    const [left] = await Promise.all([call('POST', `/api/tickets/${first}/leave`), shop.advance(null)]);
    const status = (await ticket(first)).status;
    assert.equal(status, left.status === 200 ? 'left' : 'serving');
    assert.equal((await ticket(second)).status, left.status === 200 ? 'serving' : 'waiting');
  }
});

test('wait estimate uses the first guess, then real visit times', async () => {
  assert.equal(estimateWait({ peopleWaitingAhead: 2, visitSeconds: 600, servingForSeconds: 240 }), 1560);
  assert.equal(estimateWait({ peopleWaitingAhead: 1, visitSeconds: 600, servingForSeconds: 9000 }), 600);

  const shop = await newShop(10);
  const secrets = [];
  for (let i = 0; i < 6; i++) secrets.push(await shop.join(`P${i}`));
  assert.equal((await ticket(secrets[2])).waitSeconds, 1200);

  await pool.query(
    `UPDATE tokens SET status = 'done', called_at = now() - interval '4 minutes', finished_at = now()
     WHERE queue_id = $1 AND number <= 3`, [shop.id]);
  const last = await ticket(secrets[5]);
  assert.equal(last.position, 3);
  assert.equal(last.waitSeconds, 480); // two people ahead at the measured 4 minutes each
});

test('staff only see and control their own queues', async () => {
  const [mine, other] = [await newShop(), await newShop()];
  await mine.join('Asha');
  assert.equal((await call('GET', `/api/queues/${mine.id}`)).status, 401);
  assert.equal((await call('GET', `/api/queues/${mine.id}`, null, other.cookie)).status, 404);
  const body = { expectedServingId: null, outcome: 'done' };
  assert.equal((await call('POST', `/api/queues/${mine.id}/advance`, body, other.cookie)).status, 404);
  assert.equal((await mine.view()).serving, null);
});

test('the public page never shows visitor names', async () => {
  const shop = await newShop();
  await shop.join('Very Private Name');
  await shop.advance(null);
  const { data } = await call('GET', `/api/public/${shop.code}`);
  assert.ok(!JSON.stringify(data).includes('Private'));
});

test('closed queues and bad input are refused', async () => {
  const shop = await newShop();
  assert.equal((await call('POST', `/api/public/${shop.code}/join`, { name: '   ' })).status, 400);
  assert.equal((await call('POST', '/api/public/NOPE99/join', { name: 'A' })).status, 404);
  await call('PATCH', `/api/queues/${shop.id}`, { isOpen: false }, shop.cookie);
  assert.equal((await call('POST', `/api/public/${shop.code}/join`, { name: 'Late' })).status, 409);
  assert.equal((await call('POST', '/api/auth/login', { email: shop.email, password: 'wrong' })).status, 401);
  assert.equal((await call('POST', '/api/auth/login', { email: shop.email, password: 'password123' })).status, 200);
});

test('stats count today only, and stay empty when there is no data', async () => {
  const shop = await newShop();
  const get = async () => (await call('GET', `/api/queues/${shop.id}/stats?tz=Asia/Kolkata`, null, shop.cookie)).data;
  const empty = await get();
  assert.deepEqual([empty.visitors, empty.averageWaitSeconds, empty.busiestHour], [0, null, null]);

  for (const name of ['Old', 'A', 'B']) await shop.join(name);
  await pool.query(`UPDATE tokens SET joined_at = now() - interval '2 days' WHERE queue_id = $1 AND number = 1`, [shop.id]);
  await pool.query(
    `UPDATE tokens SET status = 'done', called_at = joined_at + interval '5 minutes', finished_at = joined_at + interval '9 minutes'
     WHERE queue_id = $1 AND number = 2`, [shop.id]);
  const today = await get();
  assert.deepEqual([today.visitors, today.served, today.averageWaitSeconds], [2, 1, 300]);
  assert.equal(today.hours.reduce((x, y) => x + y), 2);
});

test('open screens are told when the line changes', async () => {
  const shop = await newShop();
  const socket = io(base, { transports: ['websocket'] });
  try {
    await new Promise((done) => socket.on('connect', done));
    socket.emit('watch', shop.code);
    await new Promise((done) => setTimeout(done, 100));
    const signal = new Promise((done) => socket.once('changed', (...args) => done(args)));
    await shop.join('Asha');
    assert.deepEqual(await signal, []); // only a signal: no personal data
  } finally {
    socket.close();
  }
});
