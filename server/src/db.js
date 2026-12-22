import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { config } from './config.js';
import { hashPassword } from './auth.js';

export const DEFAULT_MATCH_CONFIGS = [
  {
    id: 'demo',
    title: 'IND vs AUS · Live T6 Clash',
    shortTitle: 'IND vs AUS',
    venue: 'Wankhede Stadium, Mumbai',
    format: 'T6 Demo (Live Loop)',
    totalOvers: config.demoOvers,
    maxWickets: 10,
    teamA: {
      code: 'IND',
      name: 'India',
      color: '#1e6fff',
      accent: '#ff9933',
      batters: [
        'Rohit Sharma',
        'Shubman Gill',
        'Virat Kohli',
        'Suryakumar Yadav',
        'Rishabh Pant',
        'Hardik Pandya',
        'Ravindra Jadeja',
        'Axar Patel',
        'Jasprit Bumrah',
        'Mohammed Siraj',
        'Arshdeep Singh',
      ],
      bowlers: [
        'Jasprit Bumrah',
        'Arshdeep Singh',
        'Hardik Pandya',
        'Mohammed Siraj',
        'Axar Patel',
        'Ravindra Jadeja',
      ],
    },
    teamB: {
      code: 'AUS',
      name: 'Australia',
      color: '#eab308',
      accent: '#15803d',
      batters: [
        'Travis Head',
        'David Warner',
        'Mitchell Marsh',
        'Glenn Maxwell',
        'Marcus Stoinis',
        'Tim David',
        'Matthew Wade',
        'Pat Cummins',
        'Mitchell Starc',
        'Adam Zampa',
        'Josh Hazlewood',
      ],
      bowlers: [
        'Mitchell Starc',
        'Josh Hazlewood',
        'Pat Cummins',
        'Adam Zampa',
        'Glenn Maxwell',
        'Marcus Stoinis',
      ],
    },
    autoSimulate: true,
  },
  {
    id: 'classic',
    title: 'MI vs CSK · Rivalry Encore',
    shortTitle: 'MI vs CSK',
    venue: 'M. A. Chidambaram Stadium, Chennai',
    format: 'T6 Admin Control',
    totalOvers: 6,
    maxWickets: 10,
    teamA: {
      code: 'MI',
      name: 'Mumbai Indians',
      color: '#004ba0',
      accent: '#d1ab3e',
      batters: [
        'Ishan Kishan',
        'Rohit Sharma',
        'Suryakumar Yadav',
        'Tilak Varma',
        'Hardik Pandya',
        'Tim David',
        'Mohammad Nabi',
        'Gerald Coetzee',
        'Jasprit Bumrah',
        'Piyush Chawla',
        'Akash Madhwal',
      ],
      bowlers: [
        'Jasprit Bumrah',
        'Gerald Coetzee',
        'Hardik Pandya',
        'Piyush Chawla',
        'Akash Madhwal',
        'Mohammad Nabi',
      ],
    },
    teamB: {
      code: 'CSK',
      name: 'Chennai Super Kings',
      color: '#facc15',
      accent: '#1d4ed8',
      batters: [
        'Ruturaj Gaikwad',
        'Rachin Ravindra',
        'Ajinkya Rahane',
        'Shivam Dube',
        'Ravindra Jadeja',
        'MS Dhoni',
        'Sameer Rizvi',
        'Shardul Thakur',
        'Deepak Chahar',
        'Tushar Deshpande',
        'Matheesha Pathirana',
      ],
      bowlers: [
        'Deepak Chahar',
        'Tushar Deshpande',
        'Matheesha Pathirana',
        'Ravindra Jadeja',
        'Shardul Thakur',
        'Rachin Ravindra',
      ],
    },
    autoSimulate: false,
  },
];

export function initDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA busy_timeout = 5000;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan' CHECK(role IN ('fan', 'admin')),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      short_title TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL,
      total_overs INTEGER NOT NULL DEFAULT 6,
      max_wickets INTEGER NOT NULL DEFAULT 10,
      team_a_json TEXT NOT NULL,
      team_b_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'live',
      auto_simulate INTEGER NOT NULL DEFAULT 0,
      current_cycle INTEGER NOT NULL DEFAULT 1,
      current_innings INTEGER NOT NULL DEFAULT 1,
      last_seq INTEGER NOT NULL DEFAULT 0,
      toss_text TEXT NOT NULL DEFAULT '',
      result_text TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL,
      seq INTEGER NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      legal INTEGER NOT NULL,
      runs_batter INTEGER NOT NULL,
      extras INTEGER NOT NULL,
      extra_type TEXT NOT NULL DEFAULT 'none',
      total_ball_runs INTEGER NOT NULL,
      wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_batter TEXT,
      batsman TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      batting_team TEXT NOT NULL,
      bowling_team TEXT NOT NULL,
      total_runs INTEGER NOT NULL,
      total_wickets INTEGER NOT NULL,
      legal_balls INTEGER NOT NULL,
      overs_str TEXT NOT NULL,
      run_rate REAL NOT NULL,
      target INTEGER,
      commentary TEXT NOT NULL,
      commentary_source TEXT NOT NULL DEFAULT 'grounded',
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_cycle_innings ON balls(match_id, cycle, innings, over);

    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      innings INTEGER NOT NULL,
      over INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
      actual_runs INTEGER,
      actual_bucket TEXT,
      points INTEGER,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'scored')),
      created_at TEXT NOT NULL,
      scored_at TEXT,
      UNIQUE(match_id, cycle, user_id, innings, over),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_predictions_match_lookup ON predictions(match_id, cycle, innings, over, status);
    CREATE INDEX IF NOT EXISTS idx_predictions_user ON predictions(match_id, user_id);

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL DEFAULT 'fan',
      text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_time ON chat_messages(match_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS innings_summaries (
      id TEXT PRIMARY KEY,
      match_id TEXT NOT NULL,
      cycle INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      batting_team TEXT NOT NULL,
      score_str TEXT NOT NULL,
      highlights_json TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'grounded',
      created_at TEXT NOT NULL,
      UNIQUE(match_id, cycle, innings),
      FOREIGN KEY (match_id) REFERENCES matches(id) ON DELETE CASCADE
    );
  `);

  const now = new Date().toISOString();

  // Seed default matches if missing
  const insertMatch = db.prepare(`
    INSERT OR IGNORE INTO matches (
      id, title, short_title, venue, format, total_overs, max_wickets,
      team_a_json, team_b_json, status, auto_simulate, current_cycle,
      current_innings, last_seq, toss_text, result_text, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 1, 0, ?, '', ?, ?)
  `);

  for (const m of DEFAULT_MATCH_CONFIGS) {
    insertMatch.run(
      m.id,
      m.title,
      m.shortTitle,
      m.venue,
      m.format,
      m.totalOvers,
      m.maxWickets,
      JSON.stringify(m.teamA),
      JSON.stringify(m.teamB),
      m.autoSimulate ? 'live' : 'paused',
      m.autoSimulate ? 1 : 0,
      `${m.teamA.name} won the toss and elected to bat first`,
      now,
      now
    );
  }

  // Seed admin and demo fan accounts if missing
  const findUserByEmail = db.prepare('SELECT id FROM users WHERE email = ?');
  const insertUser = db.prepare(`
    INSERT INTO users (id, email, password_hash, name, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  if (!findUserByEmail.get(config.adminEmail)) {
    insertUser.run(
      `usr_${crypto.randomUUID().slice(0, 12)}`,
      config.adminEmail,
      hashPassword(config.adminPassword),
      'Match Admin',
      'admin',
      now
    );
  }

  if (!findUserByEmail.get(config.demoFanEmail)) {
    insertUser.run(
      `usr_${crypto.randomUUID().slice(0, 12)}`,
      config.demoFanEmail,
      hashPassword(config.demoFanPassword),
      'Aarav Sharma',
      'fan',
      now
    );
  }

  return db;
}

export function createRepository(db) {
  const stmts = {
    getUserByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    getUserById: db.prepare('SELECT id, email, name, role, created_at FROM users WHERE id = ?'),
    createUser: db.prepare(`
      INSERT INTO users (id, email, password_hash, name, role, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `),

    listMatches: db.prepare('SELECT * FROM matches ORDER BY auto_simulate DESC, id ASC'),
    getMatch: db.prepare('SELECT * FROM matches WHERE id = ?'),
    updateMatchState: db.prepare(`
      UPDATE matches
      SET status = ?, current_cycle = ?, current_innings = ?, last_seq = ?,
          toss_text = ?, result_text = ?, updated_at = ?
      WHERE id = ?
    `),
    setMatchAutoSimulate: db.prepare(`
      UPDATE matches SET auto_simulate = ?, status = ?, updated_at = ? WHERE id = ?
    `),

    insertBall: db.prepare(`
      INSERT INTO balls (
        match_id, seq, cycle, innings, over, ball_in_over, legal,
        runs_batter, extras, extra_type, total_ball_runs,
        wicket, wicket_type, dismissed_batter,
        batsman, non_striker, bowler, batting_team, bowling_team,
        total_runs, total_wickets, legal_balls, overs_str, run_rate, target,
        commentary, commentary_source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    updateBallCommentary: db.prepare(`
      UPDATE balls SET commentary = ?, commentary_source = ? WHERE match_id = ? AND seq = ?
    `),
    getBallsSince: db.prepare(`
      SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC
    `),
    getBallsForCycle: db.prepare(`
      SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq ASC
    `),
    getRecentBalls: db.prepare(`
      SELECT * FROM balls WHERE match_id = ? AND cycle = ? ORDER BY seq DESC LIMIT ?
    `),
    getBallCountForCycleInnings: db.prepare(`
      SELECT COUNT(*) AS cnt FROM balls WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ?
    `),

    insertPrediction: db.prepare(`
      INSERT INTO predictions (
        id, match_id, cycle, user_id, user_name, innings, over, bucket, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `),
    getPrediction: db.prepare(`
      SELECT * FROM predictions
      WHERE match_id = ? AND cycle = ? AND user_id = ? AND innings = ? AND over = ?
    `),
    getPendingPredictionsForOver: db.prepare(`
      SELECT * FROM predictions
      WHERE match_id = ? AND cycle = ? AND innings = ? AND over = ? AND status = 'pending'
    `),
    scorePrediction: db.prepare(`
      UPDATE predictions
      SET actual_runs = ?, actual_bucket = ?, points = ?, status = 'scored', scored_at = ?
      WHERE id = ?
    `),
    getUserPredictions: db.prepare(`
      SELECT * FROM predictions
      WHERE match_id = ? AND user_id = ?
      ORDER BY cycle DESC, innings DESC, over DESC
      LIMIT 50
    `),
    getLeaderboard: db.prepare(`
      SELECT
        user_id AS userId,
        MAX(user_name) AS name,
        COALESCE(SUM(CASE WHEN status = 'scored' THEN points ELSE 0 END), 0) AS points,
        COALESCE(SUM(CASE WHEN status = 'scored' AND points = 10 THEN 1 ELSE 0 END), 0) AS exactHits,
        COALESCE(SUM(CASE WHEN status = 'scored' AND points = 3 THEN 1 ELSE 0 END), 0) AS closeHits,
        COUNT(*) AS totalPredictions,
        COALESCE(SUM(CASE WHEN status = 'scored' THEN 1 ELSE 0 END), 0) AS scoredPredictions
      FROM predictions
      WHERE match_id = ?
      GROUP BY user_id
      ORDER BY points DESC, exactHits DESC, closeHits DESC, MAX(created_at) ASC
      LIMIT 50
    `),

    insertChat: db.prepare(`
      INSERT INTO chat_messages (id, match_id, user_id, user_name, user_role, text, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `),
    getRecentChat: db.prepare(`
      SELECT * FROM chat_messages WHERE match_id = ? ORDER BY created_at DESC, rowid DESC LIMIT ?
    `),

    upsertInningsSummary: db.prepare(`
      INSERT OR REPLACE INTO innings_summaries (
        id, match_id, cycle, innings, batting_team, score_str, highlights_json, source, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `),
    getInningsSummaries: db.prepare(`
      SELECT * FROM innings_summaries WHERE match_id = ? AND cycle = ? ORDER BY innings ASC
    `),
  };

  function hydrateMatch(row) {
    if (!row) return null;
    return {
      id: row.id,
      title: row.title,
      shortTitle: row.short_title,
      venue: row.venue,
      format: row.format,
      totalOvers: row.total_overs,
      maxWickets: row.max_wickets,
      teamA: JSON.parse(row.team_a_json),
      teamB: JSON.parse(row.team_b_json),
      status: row.status,
      autoSimulate: Boolean(row.auto_simulate),
      currentCycle: row.current_cycle,
      currentInnings: row.current_innings,
      lastSeq: row.last_seq,
      tossText: row.toss_text,
      resultText: row.result_text,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  function hydrateBall(row) {
    if (!row) return null;
    return {
      seq: row.seq,
      matchId: row.match_id,
      cycle: row.cycle,
      innings: row.innings,
      over: row.over,
      ballInOver: row.ball_in_over,
      legal: Boolean(row.legal),
      runsBatter: row.runs_batter,
      extras: row.extras,
      extraType: row.extra_type,
      runs: row.total_ball_runs,
      wicket: Boolean(row.wicket),
      wicketType: row.wicket_type,
      dismissedBatter: row.dismissed_batter,
      batsman: row.batsman,
      nonStriker: row.non_striker,
      bowler: row.bowler,
      battingTeam: row.batting_team,
      bowlingTeam: row.bowling_team,
      totalRuns: row.total_runs,
      totalWickets: row.total_wickets,
      legalBalls: row.legal_balls,
      overs: row.overs_str,
      runRate: row.run_rate,
      target: row.target,
      commentary: row.commentary,
      commentarySource: row.commentary_source,
      createdAt: row.created_at,
    };
  }

  return {
    db,
    getUserByEmail: (email) => stmts.getUserByEmail.get(String(email).toLowerCase()),
    getUserById: (id) => stmts.getUserById.get(id),
    createUser: ({ email, passwordHash, name, role = 'fan' }) => {
      const id = `usr_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      stmts.createUser.run(id, String(email).toLowerCase(), passwordHash, name.trim(), role, now);
      return stmts.getUserById.get(id);
    },

    listMatches: () => stmts.listMatches.all().map(hydrateMatch),
    getMatch: (id) => hydrateMatch(stmts.getMatch.get(id)),
    updateMatchState: ({ id, status, currentCycle, currentInnings, lastSeq, tossText, resultText }) => {
      stmts.updateMatchState.run(
        status,
        currentCycle,
        currentInnings,
        lastSeq,
        tossText,
        resultText,
        new Date().toISOString(),
        id
      );
    },
    setMatchAutoSimulate: (id, autoSimulate, status) => {
      stmts.setMatchAutoSimulate.run(autoSimulate ? 1 : 0, status, new Date().toISOString(), id);
    },

    insertBall: (ball) => {
      stmts.insertBall.run(
        ball.matchId,
        ball.seq,
        ball.cycle,
        ball.innings,
        ball.over,
        ball.ballInOver,
        ball.legal ? 1 : 0,
        ball.runsBatter,
        ball.extras,
        ball.extraType,
        ball.runs,
        ball.wicket ? 1 : 0,
        ball.wicketType || null,
        ball.dismissedBatter || null,
        ball.batsman,
        ball.nonStriker,
        ball.bowler,
        ball.battingTeam,
        ball.bowlingTeam,
        ball.totalRuns,
        ball.totalWickets,
        ball.legalBalls,
        ball.overs,
        ball.runRate,
        ball.target ?? null,
        ball.commentary,
        ball.commentarySource || 'grounded',
        ball.createdAt
      );
    },
    updateBallCommentary: (matchId, seq, commentary, source = 'ai') => {
      stmts.updateBallCommentary.run(commentary, source, matchId, seq);
    },
    getBallsSince: (matchId, since = 0) => stmts.getBallsSince.all(matchId, since).map(hydrateBall),
    getBallsForCycle: (matchId, cycle) => stmts.getBallsForCycle.all(matchId, cycle).map(hydrateBall),
    getRecentBalls: (matchId, cycle, limit = 30) =>
      stmts.getRecentBalls.all(matchId, cycle, limit).map(hydrateBall),
    hasOverStarted: (matchId, cycle, innings, over) => {
      const row = stmts.getBallCountForCycleInnings.get(matchId, cycle, innings, over);
      return (row?.cnt ?? 0) > 0;
    },

    insertPrediction: ({ matchId, cycle, userId, userName, innings, over, bucket }) => {
      const id = `prd_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      stmts.insertPrediction.run(id, matchId, cycle, userId, userName, innings, over, bucket, now);
      return {
        id,
        matchId,
        cycle,
        userId,
        userName,
        innings,
        over,
        bucket,
        status: 'pending',
        points: null,
        actualRuns: null,
        actualBucket: null,
        createdAt: now,
      };
    },
    getPrediction: (matchId, cycle, userId, innings, over) =>
      stmts.getPrediction.get(matchId, cycle, userId, innings, over),
    getPendingPredictionsForOver: (matchId, cycle, innings, over) =>
      stmts.getPendingPredictionsForOver.all(matchId, cycle, innings, over),
    scorePrediction: (id, actualRuns, actualBucket, points) => {
      stmts.scorePrediction.run(actualRuns, actualBucket, points, new Date().toISOString(), id);
    },
    getUserPredictions: (matchId, userId) => stmts.getUserPredictions.all(matchId, userId),
    getLeaderboard: (matchId) =>
      stmts.getLeaderboard.all(matchId).map((row, idx) => ({
        rank: idx + 1,
        userId: row.userId,
        name: row.name,
        points: Number(row.points || 0),
        exactHits: Number(row.exactHits || 0),
        closeHits: Number(row.closeHits || 0),
        totalPredictions: Number(row.totalPredictions || 0),
        scoredPredictions: Number(row.scoredPredictions || 0),
        accuracy:
          row.scoredPredictions > 0
            ? Math.round((Number(row.exactHits || 0) / Number(row.scoredPredictions)) * 100)
            : 0,
      })),

    insertChat: ({ matchId, userId, userName, userRole, text }) => {
      const id = `msg_${crypto.randomUUID().slice(0, 12)}`;
      const now = new Date().toISOString();
      stmts.insertChat.run(id, matchId, userId, userName, userRole, text, now);
      return { id, matchId, userId, userName, userRole, text, createdAt: now };
    },
    getRecentChat: (matchId, limit = 50) =>
      stmts.getRecentChat
        .all(matchId, limit)
        .reverse()
        .map((r) => ({
          id: r.id,
          matchId: r.match_id,
          userId: r.user_id,
          userName: r.user_name,
          userRole: r.user_role,
          text: r.text,
          createdAt: r.created_at,
        })),

    saveInningsSummary: ({ matchId, cycle, innings, battingTeam, scoreStr, highlights, source }) => {
      const id = `sum_${matchId}_${cycle}_${innings}`;
      const now = new Date().toISOString();
      stmts.upsertInningsSummary.run(
        id,
        matchId,
        cycle,
        innings,
        battingTeam,
        scoreStr,
        JSON.stringify(highlights),
        source || 'grounded',
        now
      );
      return { id, matchId, cycle, innings, battingTeam, scoreStr, highlights, source, createdAt: now };
    },
    getInningsSummaries: (matchId, cycle) =>
      stmts.getInningsSummaries.all(matchId, cycle).map((r) => ({
        id: r.id,
        matchId: r.match_id,
        cycle: r.cycle,
        innings: r.innings,
        battingTeam: r.batting_team,
        scoreStr: r.score_str,
        highlights: JSON.parse(r.highlights_json),
        source: r.source,
        createdAt: r.created_at,
      })),

    transaction: (fn) => {
      db.exec('BEGIN IMMEDIATE;');
      try {
        const result = fn();
        db.exec('COMMIT;');
        return result;
      } catch (err) {
        db.exec('ROLLBACK;');
        throw err;
      }
    },
  };
}
