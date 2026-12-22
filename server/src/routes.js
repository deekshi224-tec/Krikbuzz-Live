import express from 'express';
import { config } from './config.js';
import { createAuthMiddleware, hashPassword, sanitizeUser, signToken, verifyPassword } from './auth.js';
import { buildMatchScorecard, buildVerifiedFacts } from './cricket.js';
import { isOverLocked, validatePredictionInput } from './predictions.js';
import { askTheMatch, getActiveAiProvider, moderateChatText } from './ai.js';
import { SlidingWindowLimiter } from './rateLimit.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function createApiRouter({ repo, bus, simulator, wsHub }) {
  const router = express.Router();
  const auth = createAuthMiddleware((id) => repo.getUserById(id));
  const chatLimiter = new SlidingWindowLimiter({ maxRequests: 5, windowMs: 10_000 });
  const askLimiter = new SlidingWindowLimiter({ maxRequests: 25, windowMs: 60_000 });

  const pruneTimer = setInterval(() => {
    chatLimiter.prune();
    askLimiter.prune();
  }, 60_000);
  pruneTimer.unref?.();

  // ---- Health ----
  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'krikbuzz-live',
      aiProvider: getActiveAiProvider(),
      redisConnected: bus.redisConnected,
      connectedFans: wsHub.getClientCount(),
      instanceId: config.instanceId,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  // ---- Auth ----
  router.post('/auth/signup', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const name = String(req.body?.name || '').trim();

    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid email address.' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters.' });
    }
    if (name.length < 2 || name.length > 60) {
      return res.status(400).json({ error: 'Name must be between 2 and 60 characters.' });
    }
    if (repo.getUserByEmail(email)) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    // Security: public signup ALWAYS creates role "fan"; ignore any client-provided role!
    const user = repo.createUser({
      email,
      passwordHash: hashPassword(password),
      name,
      role: 'fan',
    });

    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    res.status(201).json({
      token,
      user: sanitizeUser(user),
    });
  });

  router.post('/auth/login', (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const user = repo.getUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = signToken({ sub: user.id, email: user.email, role: user.role });
    res.json({
      token,
      user: sanitizeUser(user),
    });
  });

  router.get('/auth/me', auth.requireAuth, (req, res) => {
    res.json({ user: sanitizeUser(req.user) });
  });

  // ---- Matches ----
  router.get('/matches', (_req, res) => {
    const matches = repo.listMatches().map((match) => {
      const cycleBalls = repo.getBallsForCycle(match.id, match.currentCycle);
      const summaries = repo.getInningsSummaries(match.id, match.currentCycle);
      const scorecard = buildMatchScorecard(match, cycleBalls, summaries);
      return {
        id: match.id,
        title: match.title,
        shortTitle: match.shortTitle,
        venue: match.venue,
        format: match.format,
        status: match.status,
        autoSimulate: match.autoSimulate,
        cycle: match.currentCycle,
        totalOvers: match.totalOvers,
        currentInnings: match.currentInnings,
        lastSeq: match.lastSeq,
        tossText: match.tossText,
        resultText: match.resultText,
        teamA: scorecard.teamA,
        teamB: scorecard.teamB,
        battingTeam: scorecard.battingTeam,
        bowlingTeam: scorecard.bowlingTeam,
        runs: scorecard.runs,
        wickets: scorecard.wickets,
        overs: scorecard.overs,
        runRate: scorecard.runRate,
        target: scorecard.target,
        connectedFans: wsHub.getClientCount(match.id),
      };
    });
    res.json({ matches });
  });

  router.get('/matches/:id', (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const cycleBalls = repo.getBallsForCycle(match.id, match.currentCycle);
    const summaries = repo.getInningsSummaries(match.id, match.currentCycle);
    const scorecard = buildMatchScorecard(match, cycleBalls, summaries);

    res.json({
      match: {
        id: match.id,
        title: match.title,
        shortTitle: match.shortTitle,
        venue: match.venue,
        format: match.format,
        status: match.status,
        autoSimulate: match.autoSimulate,
        cycle: match.currentCycle,
        totalOvers: match.totalOvers,
        currentInnings: match.currentInnings,
        lastSeq: match.lastSeq,
        tossText: match.tossText,
        resultText: match.resultText,
        connectedFans: wsHub.getClientCount(match.id),
      },
      scorecard,
      summaries,
    });
  });

  router.get('/matches/:id/balls', (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const sinceRaw = req.query.since;
    let since = 0;
    if (sinceRaw !== undefined && sinceRaw !== '') {
      const parsed = Number.parseInt(String(sinceRaw), 10);
      if (!Number.isFinite(parsed) || parsed < 0) {
        return res.status(400).json({ error: 'Query param "since" must be a non-negative integer.' });
      }
      since = parsed;
    }

    const balls = repo.getBallsSince(match.id, since);
    res.json({
      matchId: match.id,
      since,
      lastSeq: match.lastSeq,
      count: balls.length,
      balls,
    });
  });

  // ---- Predictions & Leaderboard ----
  router.get('/matches/:id/predictions/me', auth.requireAuth, (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const rows = repo.getUserPredictions(match.id, req.user.id).map((r) => ({
      id: r.id,
      matchId: r.match_id,
      cycle: r.cycle,
      innings: r.innings,
      over: r.over,
      bucket: r.bucket,
      actualRuns: r.actual_runs,
      actualBucket: r.actual_bucket,
      points: r.points,
      status: r.status,
      createdAt: r.created_at,
      scoredAt: r.scored_at,
    }));

    const cycleBalls = repo.getBallsForCycle(match.id, match.currentCycle);
    const scorecard = buildMatchScorecard(match, cycleBalls);
    res.json({
      predictions: rows,
      nextPredictableOver: scorecard.nextPredictableOver,
      cycle: match.currentCycle,
    });
  });

  router.post('/matches/:id/predictions', auth.requireAuth, (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const validation = validatePredictionInput(req.body || {}, match);
    if (!validation.valid) {
      return res.status(validation.status).json({ error: validation.error });
    }

    const { innings, over, bucket } = validation;

    const lockState = isOverLocked({ match, repo, innings, over });
    if (lockState.locked) {
      return res.status(409).json({
        error: lockState.reason,
        code: 'OVER_LOCKED',
      });
    }

    const existing = repo.getPrediction(match.id, match.currentCycle, req.user.id, innings, over);
    if (existing) {
      return res.status(409).json({
        error: `You have already predicted innings ${innings}, over ${over} (${existing.bucket}).`,
        code: 'DUPLICATE_PREDICTION',
      });
    }

    try {
      const prediction = repo.insertPrediction({
        matchId: match.id,
        cycle: match.currentCycle,
        userId: req.user.id,
        userName: req.user.name,
        innings,
        over,
        bucket,
      });

      res.status(201).json({
        prediction,
        scoring: { exact: 10, adjacent: 3, miss: 0 },
      });
    } catch (err) {
      if (String(err.message).includes('UNIQUE')) {
        return res.status(409).json({
          error: 'You have already submitted a prediction for this over.',
          code: 'DUPLICATE_PREDICTION',
        });
      }
      throw err;
    }
  });

  router.get('/matches/:id/leaderboard', (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const leaderboard = repo.getLeaderboard(match.id);
    res.json({
      matchId: match.id,
      scoring: { exact: 10, adjacent: 3, miss: 0 },
      leaderboard,
    });
  });

  // ---- Fan Chat ----
  router.get('/matches/:id/chat', (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const limit = Math.min(100, Math.max(1, Number.parseInt(String(req.query.limit || '50'), 10) || 50));
    res.json({ messages: repo.getRecentChat(match.id, limit) });
  });

  router.post('/matches/:id/chat', auth.requireAuth, async (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'Chat message text is required.' });
    }
    if (text.length > 280) {
      return res.status(400).json({ error: 'Message must be 280 characters or fewer.' });
    }

    // Rate limit: 5 messages per 10 seconds per user per match
    const rate = chatLimiter.check(`${match.id}:${req.user.id}`);
    if (!rate.allowed) {
      res.set('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({
        error: `Rate limit exceeded: max 5 messages per 10 seconds. Try again in ${rate.retryAfterSeconds}s.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
    }

    // AI + deterministic moderation (HTTP 422 when blocked)
    const mod = await moderateChatText(text);
    if (!mod.allowed) {
      return res.status(422).json({
        error: 'Message blocked by moderation.',
        reason: mod.reason,
        source: mod.source,
        flagged: true,
      });
    }

    const message = repo.insertChat({
      matchId: match.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
    });

    bus.publish(match.id, {
      type: 'chat',
      matchId: match.id,
      message,
    });

    res.status(201).json({
      message,
      rateLimitRemaining: rate.remaining,
    });
  });

  // ---- AI: Ask the match ----
  router.post('/matches/:id/ask', auth.optionalAuth, async (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'Question is required.' });
    }
    if (question.length > 300) {
      return res.status(400).json({ error: 'Question must be 300 characters or fewer.' });
    }

    const rlKey = req.user ? `ask:${req.user.id}` : `ask:ip:${req.ip}`;
    const rate = askLimiter.check(rlKey);
    if (!rate.allowed) {
      res.set('Retry-After', String(rate.retryAfterSeconds));
      return res.status(429).json({ error: 'Too many questions. Please wait a moment.' });
    }

    const cycleBalls = repo.getBallsForCycle(match.id, match.currentCycle);
    const summaries = repo.getInningsSummaries(match.id, match.currentCycle);
    const scorecard = buildMatchScorecard(match, cycleBalls, summaries);
    const facts = buildVerifiedFacts(match, scorecard);

    const result = await askTheMatch(question, facts);

    res.json({
      matchId: match.id,
      question,
      answer: result.answer,
      grounded: result.grounded,
      refused: Boolean(result.refused),
      verifiedNumbers: result.verifiedNumbers,
      source: result.source,
      guardrailTriggered: result.guardrailTriggered || null,
      snapshot: {
        score: `${facts.liveScore.battingTeam} ${facts.liveScore.runs}/${facts.liveScore.wickets} (${facts.liveScore.overs})`,
        lastSeq: match.lastSeq,
      },
    });
  });

  // ---- Admin-only simulator control ----
  router.post('/matches/:id/simulate', auth.requireAuth, auth.requireRole('admin'), (req, res) => {
    const match = repo.getMatch(req.params.id);
    if (!match) return res.status(404).json({ error: 'Match not found.' });

    const action = String(req.body?.action || 'step').toLowerCase();
    const outcome = req.body?.outcome || undefined;

    if (action === 'pause') {
      const updated = simulator.pause(match.id);
      return res.json({ status: 'paused', match: updated });
    }
    if (action === 'resume' || action === 'start') {
      const updated = simulator.resume(match.id);
      return res.json({ status: 'live', match: updated });
    }
    if (action === 'reset') {
      const result = simulator.resetCycle(match.id);
      return res.json({ status: 'reset', ...result });
    }

    const count = Math.min(12, Math.max(1, Number.parseInt(String(req.body?.count || '1'), 10) || 1));
    const balls = [];
    let lastScorecard = null;
    for (let i = 0; i < count; i++) {
      const stepResult = simulator.stepBall(match.id, { forcedOutcome: i === 0 ? outcome : undefined });
      if (stepResult) {
        balls.push(stepResult.ball);
        lastScorecard = stepResult.scorecard;
      }
    }

    res.status(201).json({
      simulatedCount: balls.length,
      ball: balls[balls.length - 1] || null,
      balls,
      scorecard: lastScorecard,
    });
  });

  return router;
}
