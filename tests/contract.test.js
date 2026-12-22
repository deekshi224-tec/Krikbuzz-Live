import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from '../server/node_modules/ws/index.js';
import { createServer } from '../server/src/index.js';
import { config } from '../server/src/config.js';

function waitForWsMessages(ws, predicate, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const messages = [];
    const timer = setTimeout(() => {
      reject(new Error(`Timed out waiting for WS messages. Received: ${messages.length}`));
    }, timeoutMs);

    const onMsg = (raw) => {
      const msg = JSON.parse(String(raw));
      messages.push(msg);
      if (predicate(messages, msg)) {
        clearTimeout(timer);
        ws.off('message', onMsg);
        resolve(messages);
      }
    };
    ws.on('message', onMsg);
    ws.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

test('full HTTP + WebSocket API contract', async (t) => {
  const ctx = await createServer({ dbPath: ':memory:', enableSimulator: false, enableRedis: false });
  await new Promise((resolve) => ctx.server.listen(0, '127.0.0.1', resolve));
  const { port } = ctx.server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const wsUrl = `ws://127.0.0.1:${port}/ws`;

  t.after(async () => {
    await ctx.shutdown();
  });

  const api = async (path, { method = 'GET', body, token } = {}) => {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  };

  // 1. Health
  const health = await api('/api/health');
  assert.equal(health.status, 200);
  assert.equal(health.data.status, 'ok');

  // 2. Signup (attempt privilege escalation -> server must force role: 'fan')
  const signup = await api('/api/auth/signup', {
    method: 'POST',
    body: {
      email: 'alice@test.local',
      password: 'Password123!',
      name: 'Alice Fan',
      role: 'admin',
    },
  });
  assert.equal(signup.status, 201);
  assert.ok(signup.data.token);
  assert.equal(signup.data.user.role, 'fan');
  const fanToken = signup.data.token;

  // Duplicate signup blocked
  const dupSignup = await api('/api/auth/signup', {
    method: 'POST',
    body: { email: 'alice@test.local', password: 'Password123!', name: 'Alice' },
  });
  assert.equal(dupSignup.status, 409);

  // 3. Login as fan & admin
  const fanLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: 'alice@test.local', password: 'Password123!' },
  });
  assert.equal(fanLogin.status, 200);
  assert.ok(fanLogin.data.token);

  const adminLogin = await api('/api/auth/login', {
    method: 'POST',
    body: { email: config.adminEmail, password: config.adminPassword },
  });
  assert.equal(adminLogin.status, 200);
  assert.equal(adminLogin.data.user.role, 'admin');
  const adminToken = adminLogin.data.token;

  // 4. Role enforcement on POST /api/matches/demo/simulate
  assert.equal((await api('/api/matches/demo/simulate', { method: 'POST', body: {} })).status, 401);
  assert.equal(
    (await api('/api/matches/demo/simulate', { method: 'POST', body: {}, token: fanToken })).status,
    403
  );

  // 5. List matches
  const matches = await api('/api/matches');
  assert.equal(matches.status, 200);
  assert.ok(matches.data.matches.some((m) => m.id === 'demo'));

  // 6. Predictions: submit BEFORE over 1 starts
  const pred = await api('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '6-10' },
  });
  assert.equal(pred.status, 201);

  // Duplicate prediction blocked
  const dupPred = await api('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '0-5' },
  });
  assert.equal(dupPred.status, 409);

  // 7. Admin simulates 6 legal balls (force runs so over 1 = exactly 8 runs -> '6-10' exact hit = 10 pts!)
  const outcomes = ['1', '2', '4', '0', '1', '0']; // total 8 runs
  for (const outcome of outcomes) {
    const sim = await api('/api/matches/demo/simulate', {
      method: 'POST',
      token: adminToken,
      body: { outcome },
    });
    assert.equal(sim.status, 201);
    assert.equal(sim.data.ball.seq >= 1, true);
  }

  // Over 1 is now locked!
  const lockedPred = await api('/api/matches/demo/predictions', {
    method: 'POST',
    token: fanToken,
    body: { innings: 1, over: 1, bucket: '6-10' },
  });
  assert.equal(lockedPred.status, 409);

  // 8. Leaderboard scored automatically!
  const lb = await api('/api/matches/demo/leaderboard');
  assert.equal(lb.status, 200);
  assert.equal(lb.data.leaderboard[0].name, 'Alice Fan');
  assert.equal(lb.data.leaderboard[0].points, 10);
  assert.equal(lb.data.leaderboard[0].exactHits, 1);

  // 9. GET /api/matches/demo/balls?since=3 returns balls 4, 5, 6 strictly
  const since3 = await api('/api/matches/demo/balls?since=3');
  assert.equal(since3.status, 200);
  assert.deepEqual(
    since3.data.balls.map((b) => b.seq),
    [4, 5, 6]
  );

  // 10. WebSocket reconnect replay: connect with since=2, verify balls 3,4,5,6 replayed in order BEFORE live ball 7
  const ws = new WebSocket(`${wsUrl}?matchId=demo&since=2`);
  const replayMsgs = await waitForWsMessages(ws, (_all, m) => m.type === 'caught_up');
  const replayedBalls = replayMsgs.filter((m) => m.type === 'ball');
  assert.deepEqual(
    replayedBalls.map((b) => b.seq),
    [3, 4, 5, 6]
  );

  const liveBallPromise = waitForWsMessages(ws, (_all, m) => m.type === 'ball' && m.seq === 7);
  await api('/api/matches/demo/simulate', {
    method: 'POST',
    token: adminToken,
    body: { outcome: '6' },
  });
  const liveMsgs = await liveBallPromise;
  const ball7 = liveMsgs.find((m) => m.type === 'ball' && m.seq === 7);
  assert.equal(ball7.runsBatter, 6);
  ws.close();

  // 11. Chat moderation (422) — separate user so rate-limit budget below tests exact 5-allowed / 6th-429
  const modUser = await api('/api/auth/signup', {
    method: 'POST',
    body: { email: 'bob@test.local', password: 'Password123!', name: 'Bob Fan' },
  });
  const abusive = await api('/api/matches/demo/chat', {
    method: 'POST',
    token: modUser.data.token,
    body: { text: 'you are an idiot f*ck off' },
  });
  assert.equal(abusive.status, 422);

  // Valid chat + rate limit (5 per 10s -> 6th returns 429)
  for (let i = 1; i <= 5; i++) {
    const ok = await api('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: `Great match cheer #${i}!` },
    });
    assert.equal(ok.status, 201);
  }
  const rateLimited = await api('/api/matches/demo/chat', {
    method: 'POST',
    token: fanToken,
    body: { text: 'One message too fast!' },
  });
  assert.equal(rateLimited.status, 429);

  // 12. Ask the match: grounded answer + refusal
  const askScore = await api('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the current score?' },
  });
  assert.equal(askScore.status, 200);
  assert.match(askScore.data.answer, /14\/0/); // 8 runs in over 1 + 6 on ball 7 = 14/0

  const askRefuse = await api('/api/matches/demo/ask', {
    method: 'POST',
    body: { question: 'What is the weather forecast tomorrow?' },
  });
  assert.equal(askRefuse.status, 200);
  assert.equal(askRefuse.data.refused, true);
});
