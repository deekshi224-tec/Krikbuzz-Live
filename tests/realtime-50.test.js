import assert from 'node:assert/strict';
import WebSocket from '../server/node_modules/ws/index.js';
import { createServer } from '../server/src/index.js';
import { config } from '../server/src/config.js';

const CLIENT_COUNT = 50;
const LIVE_BALLS = 5;
const MAX_LATENCY_MS = 1000;

function connectClient(wsUrl, since = 0) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsUrl}?matchId=demo&since=${since}`);
    const state = { ws, balls: [], latencies: [], caughtUp: false };
    ws.on('message', (raw) => {
      const msg = JSON.parse(String(raw));
      if (msg.type === 'ball') {
        state.balls.push(msg);
        if (state.caughtUp && msg._sentAt) {
          state.latencies.push(Date.now() - msg._sentAt);
        }
      } else if (msg.type === 'caught_up') {
        state.caughtUp = true;
        resolve(state);
      }
    });
    ws.on('error', reject);
  });
}

async function run() {
  const ctx = await createServer({ dbPath: ':memory:', enableSimulator: false, enableRedis: false });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  try {
    // Login as admin to drive deterministic balls
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: config.adminEmail, password: config.adminPassword }),
    });
    const { token: adminToken } = await loginRes.json();

    // 1. Connect 50 concurrent WebSocket clients
    const clients = await Promise.all(
      Array.from({ length: CLIENT_COUNT }, () => connectClient(wsUrl, 0))
    );
    console.log(`Connected ${clients.length} concurrent WS clients.`);

    const expectedSeqs = [];
    const latencies = [];

    for (let i = 1; i <= LIVE_BALLS; i++) {
      const sentAt = Date.now();
      const waiters = clients.map(
        (c) =>
          new Promise((resolve, reject) => {
            const timer = setTimeout(
              () => reject(new Error(`Client missed ball ${i} within ${MAX_LATENCY_MS}ms`)),
              MAX_LATENCY_MS
            );
            const onMsg = (raw) => {
              const msg = JSON.parse(String(raw));
              if (msg.type === 'ball' && msg.seq === i) {
                clearTimeout(timer);
                c.ws.off('message', onMsg);
                resolve(Date.now() - sentAt);
              }
            };
            c.ws.on('message', onMsg);
          })
      );

      const simRes = await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({}),
      });
      assert.equal(simRes.status, 201);
      expectedSeqs.push(i);

      const ballLatencies = await Promise.all(waiters);
      latencies.push(...ballLatencies);
    }

    // Verify every single client got every ball in strictly increasing order
    for (const [idx, c] of clients.entries()) {
      const gotSeqs = c.balls.map((b) => b.seq);
      assert.deepEqual(gotSeqs, expectedSeqs, `Client #${idx} seq mismatch`);
    }

    latencies.sort((a, b) => a - b);
    const maxLat = latencies[latencies.length - 1];
    const p95Lat = latencies[Math.floor(latencies.length * 0.95)];
    const avgLat = (latencies.reduce((s, x) => s + x, 0) / latencies.length).toFixed(1);
    assert.ok(maxLat <= MAX_LATENCY_MS, `Max latency ${maxLat}ms exceeded ${MAX_LATENCY_MS}ms`);

    console.log(
      `PASS: All ${CLIENT_COUNT} clients received ${LIVE_BALLS} balls (${latencies.length} deliveries). ` +
        `avg=${avgLat}ms, p95=${p95Lat}ms, max=${maxLat}ms (limit ${MAX_LATENCY_MS}ms)`
    );

    // 2. Reconnect replay test: disconnect 10 clients, emit 5 missed balls, reconnect with since=5
    const dropped = clients.slice(0, 10);
    await Promise.all(
      dropped.map(
        (c) =>
          new Promise((resolve) => {
            c.ws.once('close', resolve);
            c.ws.close();
          })
      )
    );

    for (let i = 0; i < 5; i++) {
      await fetch(`${baseUrl}/api/matches/demo/simulate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({}),
      });
    }

    const reconnected = await Promise.all(dropped.map(() => connectClient(wsUrl, 5)));
    for (const [idx, c] of reconnected.entries()) {
      const seqs = c.balls.map((b) => b.seq);
      assert.deepEqual(seqs, [6, 7, 8, 9, 10], `Reconnected client #${idx} missed balls`);
    }
    console.log(`PASS: All 10 reconnected clients replayed missed balls [6,7,8,9,10] in exact order.`);

    for (const c of [...clients.slice(10), ...reconnected]) {
      c.ws.close();
    }
  } finally {
    await ctx.shutdown();
  }
}

run().catch((err) => {
  console.error('REALTIME TEST FAILED:', err);
  process.exit(1);
});
