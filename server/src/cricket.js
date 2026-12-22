import { calculateInningsAnalytics } from "./inningsAnalytics.js";
export function formatOvers(legalBalls) {
  const safe = Math.max(0, Number(legalBalls) || 0);
  const completed = Math.floor(safe / 6);
  const rem = safe % 6;
  return `${completed}.${rem}`;
}

export function calcRunRate(runs, legalBalls) {
  const safeBalls = Math.max(0, Number(legalBalls) || 0);
  if (safeBalls === 0) return 0;
  return Number(((runs * 6) / safeBalls).toFixed(2));
}

export function computeInningsState(balls, { battingTeam, bowlingTeam, totalOvers, maxWickets, target = null }) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  const extras = { wides: 0, noballs: 0, byes: 0, legbyes: 0, total: 0 };
  const battingMap = new Map();
  const bowlingMap = new Map();
  const oversMap = new Map();
  const fallOfWickets = [];

  const ensureBatter = (name) => {
    if (!battingMap.has(name)) {
      battingMap.set(name, {
        name,
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        out: false,
        dismissal: 'not out',
      });
    }
    return battingMap.get(name);
  };

  const ensureBowler = (name) => {
    if (!bowlingMap.has(name)) {
      bowlingMap.set(name, {
        name,
        legalBalls: 0,
        overs: '0.0',
        runs: 0,
        wickets: 0,
        wides: 0,
        noballs: 0,
        dots: 0,
        economy: 0,
      });
    }
    return bowlingMap.get(name);
  };

  let lastBall = null;
  for (const ball of balls) {
    lastBall = ball;
    runs += ball.runs;
    if (ball.legal) legalBalls += 1;

    if (ball.extraType === 'wide') {
      extras.wides += ball.extras;
      extras.total += ball.extras;
    } else if (ball.extraType === 'noball') {
      extras.noballs += ball.extras;
      extras.total += ball.extras;
    } else if (ball.extraType === 'bye') {
      extras.byes += ball.extras;
      extras.total += ball.extras;
    } else if (ball.extraType === 'legbye') {
      extras.legbyes += ball.extras;
      extras.total += ball.extras;
    }

    const batter = ensureBatter(ball.batsman);
    ensureBatter(ball.nonStriker);
    // Wides do not count as balls faced by batter; no-balls do
    if (ball.extraType !== 'wide') {
      batter.balls += 1;
    }
    batter.runs += ball.runsBatter;
    if (ball.runsBatter === 4) batter.fours += 1;
    if (ball.runsBatter === 6) batter.sixes += 1;
    batter.strikeRate = batter.balls > 0 ? Number(((batter.runs * 100) / batter.balls).toFixed(1)) : 0;

    const bowler = ensureBowler(ball.bowler);
    if (ball.legal) bowler.legalBalls += 1;
    if (ball.extraType === 'wide') bowler.wides += 1;
    if (ball.extraType === 'noball') bowler.noballs += 1;
    // Byes and leg-byes are not debited to the bowler
    const bowlerRuns = ball.extraType === 'bye' || ball.extraType === 'legbye' ? 0 : ball.runs;
    bowler.runs += bowlerRuns;
    if (ball.legal && ball.runs === 0 && !ball.wicket) bowler.dots += 1;
    bowler.overs = formatOvers(bowler.legalBalls);
    bowler.economy = calcRunRate(bowler.runs, bowler.legalBalls);

    if (ball.wicket) {
      wickets += 1;
      const dismissedName = ball.dismissedBatter || ball.batsman;
      const outBatter = ensureBatter(dismissedName);
      outBatter.out = true;
      outBatter.dismissal =
        ball.wicketType === 'run out'
          ? 'run out'
          : ball.wicketType === 'caught'
            ? `c & b ${ball.bowler}`
            : ball.wicketType === 'lbw'
              ? `lbw b ${ball.bowler}`
              : `b ${ball.bowler}`;
      if (ball.wicketType !== 'run out') {
        bowler.wickets += 1;
      }
      fallOfWickets.push({
        wicketNumber: wickets,
        score: runs,
        overs: formatOvers(legalBalls),
        batter: dismissedName,
        bowler: ball.bowler,
        wicketType: ball.wicketType || 'bowled',
      });
    }

    if (!oversMap.has(ball.over)) {
      oversMap.set(ball.over, {
        over: ball.over,
        bowler: ball.bowler,
        runs: 0,
        wickets: 0,
        legalBalls: 0,
        balls: [],
      });
    }
    const overRec = oversMap.get(ball.over);
    overRec.runs += ball.runs;
    if (ball.wicket) overRec.wickets += 1;
    if (ball.legal) overRec.legalBalls += 1;
    overRec.balls.push({
      seq: ball.seq,
      label: formatBallBadge(ball),
      runs: ball.runs,
      legal: ball.legal,
      wicket: ball.wicket,
      extraType: ball.extraType,
      runsBatter: ball.runsBatter,
    });
  }

  const maxLegalBalls = totalOvers * 6;
  const completed =
    wickets >= maxWickets ||
    legalBalls >= maxLegalBalls ||
    (target !== null && runs >= target);

  const ballsRemaining = Math.max(0, maxLegalBalls - legalBalls);
  const runsNeeded = target !== null ? Math.max(0, target - runs) : null;
  const requiredRunRate =
    target !== null && runsNeeded > 0 && ballsRemaining > 0
      ? calcRunRate(runsNeeded, ballsRemaining)
      : null;

  const overSummaries = Array.from(oversMap.values()).sort((a, b) => a.over - b.over);
  const currentOverNumber = completed
    ? Math.max(1, Math.ceil(legalBalls / 6))
    : Math.floor(legalBalls / 6) + 1;

  const batting = Array.from(battingMap.values());
  const bowling = Array.from(bowlingMap.values());

  return {
    battingTeam,
    bowlingTeam,
    runs,
    wickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    maxOvers: totalOvers,
    runRate: calcRunRate(runs, legalBalls),
    target,
    runsNeeded,
    ballsRemaining,
    requiredRunRate,
    extras,
    completed,
    currentOver: currentOverNumber,
    batting,
    bowling,
    fallOfWickets,
    oversSummary: overSummaries,
    fours: batting.reduce((s, b) => s + b.fours, 0),
    sixes: batting.reduce((s, b) => s + b.sixes, 0),
    analytics: calculateInningsAnalytics(balls),
    lastBall,
  };
}

export function formatBallBadge(ball) {
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}WD` : 'WD';
  if (ball.extraType === 'noball') return ball.runsBatter > 0 ? `${ball.runsBatter}+NB` : 'NB';
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'legbye') return `${ball.extras}LB`;
  return String(ball.runsBatter ?? ball.runs ?? 0);
}

export function buildMatchScorecard(match, cycleBalls, summaries = []) {
  const inn1Balls = cycleBalls.filter((b) => b.innings === 1);
  const inn2Balls = cycleBalls.filter((b) => b.innings === 2);

  const innings1 = computeInningsState(inn1Balls, {
    battingTeam: match.teamA.code,
    bowlingTeam: match.teamB.code,
    totalOvers: match.totalOvers,
    maxWickets: match.maxWickets,
    target: null,
  });

  const target = innings1.completed ? innings1.runs + 1 : null;
  const innings2 = computeInningsState(inn2Balls, {
    battingTeam: match.teamB.code,
    bowlingTeam: match.teamA.code,
    totalOvers: match.totalOvers,
    maxWickets: match.maxWickets,
    target,
  });

  const activeInningsNum = match.currentInnings === 2 ? 2 : 1;
  const active = activeInningsNum === 2 ? innings2 : innings1;
  const recentBalls = cycleBalls.slice(-12);
  const currentOverObj = active.oversSummary.find((o) => o.over === active.currentOver) || null;
  const lastBall = cycleBalls.length > 0 ? cycleBalls[cycleBalls.length - 1] : null;

  // Next open over for predictions
  const nextPredictableOver = getNextPredictableOver(match, cycleBalls);

  // Determine active striker/non-striker & bowler from recent ball
  const lastActiveBall = active.lastBall;
  const strikerName = lastActiveBall
    ? lastActiveBall.wicket
      ? null
      : lastActiveBall.batsman
    : activeInningsNum === 1
      ? match.teamA.batters[0]
      : match.teamB.batters[0];
  const bowlerName = lastActiveBall
    ? lastActiveBall.bowler
    : activeInningsNum === 1
      ? match.teamB.bowlers[0]
      : match.teamA.bowlers[0];

  const activeBatters = active.batting.filter((b) => !b.out).slice(-2);
  const currentBowler = active.bowling.find((b) => b.name === bowlerName) || null;

  return {
    matchId: match.id,
    title: match.title,
    shortTitle: match.shortTitle,
    venue: match.venue,
    format: match.format,
    status: match.status,
    autoSimulate: match.autoSimulate,
    cycle: match.currentCycle,
    totalOvers: match.totalOvers,
    currentInnings: activeInningsNum,
    lastSeq: match.lastSeq,
    tossText: match.tossText,
    resultText: match.resultText,
    teamA: { code: match.teamA.code, name: match.teamA.name, color: match.teamA.color, accent: match.teamA.accent },
    teamB: { code: match.teamB.code, name: match.teamB.name, color: match.teamB.color, accent: match.teamB.accent },
    // Top-level live fields for easy consumption
    battingTeam: active.battingTeam,
    bowlingTeam: active.bowlingTeam,
    runs: active.runs,
    wickets: active.wickets,
    legalBalls: active.legalBalls,
    overs: active.overs,
    runRate: active.runRate,
    target: active.target,
    runsNeeded: active.runsNeeded,
    ballsRemaining: active.ballsRemaining,
    requiredRunRate: active.requiredRunRate,
    currentOver: active.currentOver,
    nextPredictableOver,
    thisOver: currentOverObj ? currentOverObj.balls : [],
    activeBatters,
    strikerName,
    currentBowler,
    lastBall,
    recentBalls,
    innings1,
    innings2,
    summaries,
  };
}

export function getNextPredictableOver(match, cycleBalls) {
  const inn = match.currentInnings === 2 ? 2 : 1;
  const innBalls = cycleBalls.filter((b) => b.innings === inn);
  const maxOverStarted = innBalls.reduce((m, b) => Math.max(m, b.over), 0);
  const legalInInn = innBalls.filter((b) => b.legal).length;
  const completedOvers = Math.floor(legalInInn / 6);

  // If current innings hasn't finished and there's an unstarted over left
  const candidate = Math.max(maxOverStarted + 1, completedOvers + 1);
  if (candidate <= match.totalOvers && match.status !== 'completed') {
    return { innings: inn, over: candidate };
  }
  // If innings 1 is finished or on its final over, allow predicting innings 2 over 1
  if (inn === 1 && match.status !== 'completed') {
    return { innings: 2, over: 1 };
  }
  return null;
}

/**
 * Builds a complete, verified JSON facts packet solely from stored ball rows.
 * Used as the ONLY source of truth for AI commentary, Q&A, and innings summaries.
 */
export function buildVerifiedFacts(match, scorecard) {
  const combineBatters = [];
  for (const [innNum, inn] of [
    [1, scorecard.innings1],
    [2, scorecard.innings2],
  ]) {
    for (const b of inn.batting) {
      combineBatters.push({
        innings: innNum,
        team: inn.battingTeam,
        name: b.name,
        runs: b.runs,
        balls: b.balls,
        fours: b.fours,
        sixes: b.sixes,
        strikeRate: b.strikeRate,
        out: b.out,
        dismissal: b.dismissal,
      });
    }
  }

  const combineBowlers = [];
  for (const [innNum, inn] of [
    [1, scorecard.innings1],
    [2, scorecard.innings2],
  ]) {
    for (const bw of inn.bowling) {
      combineBowlers.push({
        innings: innNum,
        team: inn.bowlingTeam,
        name: bw.name,
        overs: bw.overs,
        legalBalls: bw.legalBalls,
        runs: bw.runs,
        wickets: bw.wickets,
        economy: bw.economy,
        wides: bw.wides,
        noballs: bw.noballs,
        dots: bw.dots,
      });
    }
  }

  const topScorers = [...combineBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topBowlers = [...combineBowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runs - b.runs || b.legalBalls - a.legalBalls
  );

  return {
    matchId: match.id,
    title: match.title,
    venue: match.venue,
    status: match.status,
    toss: match.tossText,
    result: match.resultText || null,
    totalOversPerInnings: match.totalOvers,
    currentInnings: scorecard.currentInnings,
    cycle: scorecard.cycle,
    liveScore: {
      battingTeam: scorecard.battingTeam,
      bowlingTeam: scorecard.bowlingTeam,
      runs: scorecard.runs,
      wickets: scorecard.wickets,
      overs: scorecard.overs,
      legalBalls: scorecard.legalBalls,
      runRate: scorecard.runRate,
      target: scorecard.target,
      runsNeeded: scorecard.runsNeeded,
      ballsRemaining: scorecard.ballsRemaining,
      requiredRunRate: scorecard.requiredRunRate,
    },
    innings1: {
      team: scorecard.innings1.battingTeam,
      runs: scorecard.innings1.runs,
      wickets: scorecard.innings1.wickets,
      overs: scorecard.innings1.overs,
      runRate: scorecard.innings1.runRate,
      fours: scorecard.innings1.fours,
      sixes: scorecard.innings1.sixes,
      extras: scorecard.innings1.extras,
      completed: scorecard.innings1.completed,
      fallOfWickets: scorecard.innings1.fallOfWickets,
      oversSummary: scorecard.innings1.oversSummary.map((o) => ({
        over: o.over,
        bowler: o.bowler,
        runs: o.runs,
        wickets: o.wickets,
        balls: o.balls.map((b) => b.label),
      })),
    },
    innings2: {
      team: scorecard.innings2.battingTeam,
      runs: scorecard.innings2.runs,
      wickets: scorecard.innings2.wickets,
      overs: scorecard.innings2.overs,
      runRate: scorecard.innings2.runRate,
      fours: scorecard.innings2.fours,
      sixes: scorecard.innings2.sixes,
      extras: scorecard.innings2.extras,
      target: scorecard.innings2.target,
      runsNeeded: scorecard.innings2.runsNeeded,
      ballsRemaining: scorecard.innings2.ballsRemaining,
      requiredRunRate: scorecard.innings2.requiredRunRate,
      completed: scorecard.innings2.completed,
      fallOfWickets: scorecard.innings2.fallOfWickets,
      oversSummary: scorecard.innings2.oversSummary.map((o) => ({
        over: o.over,
        bowler: o.bowler,
        runs: o.runs,
        wickets: o.wickets,
        balls: o.balls.map((b) => b.label),
      })),
    },
    topScorers: topScorers.slice(0, 5),
    topBowlers: topBowlers.slice(0, 5),
    batters: combineBatters,
    bowlers: combineBowlers,
    lastBall: scorecard.lastBall
      ? {
          seq: scorecard.lastBall.seq,
          innings: scorecard.lastBall.innings,
          over: scorecard.lastBall.over,
          batsman: scorecard.lastBall.batsman,
          bowler: scorecard.lastBall.bowler,
          runs: scorecard.lastBall.runs,
          runsBatter: scorecard.lastBall.runsBatter,
          extras: scorecard.lastBall.extras,
          extraType: scorecard.lastBall.extraType,
          wicket: scorecard.lastBall.wicket,
          wicketType: scorecard.lastBall.wicketType,
          commentary: scorecard.lastBall.commentary,
        }
      : null,
  };
}
