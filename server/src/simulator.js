import { config } from './config.js';
import { buildMatchScorecard, calcRunRate, computeInningsState, formatOvers } from './cricket.js';
import { scoreCompletedOver } from './predictions.js';
import {
  generateAiBallCommentary,
  generateGroundedBallCommentary,
  generateInningsSummary,
} from './ai.js';

function weightedPick(entries) {
  const total = entries.reduce((s, e) => s + e.weight, 0);
  let r = Math.random() * total;
  for (const e of entries) {
    r -= e.weight;
    if (r <= 0) return e.value;
  }
  return entries[entries.length - 1].value;
}

function chooseOutcome({ over, totalOvers, forcedOutcome }) {
  if (forcedOutcome) {
    const f = String(forcedOutcome).toUpperCase();
    if (f === 'W' || f === 'WICKET') return { type: 'wicket' };
    if (f === 'WD' || f === 'WIDE') return { type: 'wide', extras: 1 };
    if (f === 'NB' || f === 'NOBALL') return { type: 'noball', runsBatter: 0, extras: 1 };
    if (f === 'B' || f === 'BYE') return { type: 'bye', extras: 1 };
    if (f === 'LB' || f === 'LEGBYE') return { type: 'legbye', extras: 1 };
    const n = Number.parseInt(f, 10);
    if ([0, 1, 2, 3, 4, 6].includes(n)) return { type: 'runs', runsBatter: n };
  }

  const isDeath = over >= totalOvers - 1;
  return weightedPick([
    { value: { type: 'runs', runsBatter: 0 }, weight: isDeath ? 16 : 24 },
    { value: { type: 'runs', runsBatter: 1 }, weight: 29 },
    { value: { type: 'runs', runsBatter: 2 }, weight: 10 },
    { value: { type: 'runs', runsBatter: 3 }, weight: 2 },
    { value: { type: 'runs', runsBatter: 4 }, weight: isDeath ? 18 : 14 },
    { value: { type: 'runs', runsBatter: 6 }, weight: isDeath ? 13 : 7 },
    { value: { type: 'wicket' }, weight: isDeath ? 8 : 6 },
    { value: { type: 'wide', extras: 1 }, weight: 4 },
    { value: { type: 'noball', runsBatter: Math.random() < 0.35 ? 4 : Math.random() < 0.5 ? 1 : 0, extras: 1 }, weight: 2 },
    { value: { type: 'legbye', extras: 1 }, weight: 2 },
  ]);
}

function getCurrentLineup(match, innBalls, battingTeamObj, bowlingTeamObj) {
  const batters = battingTeamObj.batters;
  const bowlers = bowlingTeamObj.bowlers;

  let strikerIdx = 0;
  let nonStrikerIdx = 1;
  let nextIdx = 2;

  let legalBalls = 0;
  for (const b of innBalls) {
    if (b.legal) legalBalls += 1;

    if (b.wicket) {
      // Replace dismissed batter with next in lineup
      const dismissedName = b.dismissedBatter || b.batsman;
      if (batters[strikerIdx] === dismissedName) {
        strikerIdx = Math.min(nextIdx, batters.length - 1);
      } else {
        nonStrikerIdx = Math.min(nextIdx, batters.length - 1);
      }
      nextIdx += 1;
    } else if (b.runsBatter % 2 === 1) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }

    // Rotate strike at end of every legal over
    if (b.legal && legalBalls % 6 === 0) {
      [strikerIdx, nonStrikerIdx] = [nonStrikerIdx, strikerIdx];
    }
  }

  const currentOver = Math.floor(legalBalls / 6) + 1;
  const bowler = bowlers[(currentOver - 1) % bowlers.length];

  return {
    batsman: batters[strikerIdx] || batters[0],
    nonStriker: batters[nonStrikerIdx] || batters[1],
    bowler,
    legalBalls,
    currentOver,
  };
}

export class MatchSimulator {
  constructor({ repo, bus }) {
    this.repo = repo;
    this.bus = bus;
    this.timers = new Map();
    this.stepping = new Set();
    this.pausedUntil = new Map();
    this.stopped = false;
  }

  startAll() {
    this.stopped = false;
    const matches = this.repo.listMatches();
    for (const m of matches) {
      if (m.autoSimulate && config.simEnabled) {
        this.startAutoLoop(m.id);
      }
    }
  }

  startAutoLoop(matchId) {
    if (this.timers.has(matchId) || this.stopped) return;
    const tick = async () => {
      if (this.stopped) return;
      try {
        const match = this.repo.getMatch(matchId);
        if (!match || !match.autoSimulate) {
          this.stopAutoLoop(matchId);
          return;
        }
        const pauseAt = this.pausedUntil.get(matchId) || 0;
        if (Date.now() < pauseAt) {
          this.timers.set(matchId, setTimeout(tick, 400));
          return;
        }

        if (match.status === 'completed') {
          this.resetCycle(matchId);
        } else {
          this.stepBall(matchId);
        }
      } catch (err) {
        console.error(`[Simulator:${matchId}] error:`, err.message);
      }
      if (!this.stopped && this.timers.has(matchId)) {
        this.timers.set(matchId, setTimeout(tick, config.simIntervalMs));
      }
    };

    // Place placeholder so stopAutoLoop works cleanly
    this.timers.set(matchId, setTimeout(tick, 800));
  }

  stopAutoLoop(matchId) {
    const timer = this.timers.get(matchId);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(matchId);
    }
  }

  stopAll() {
    this.stopped = true;
    for (const id of Array.from(this.timers.keys())) {
      this.stopAutoLoop(id);
    }
  }

  pause(matchId) {
    this.repo.setMatchAutoSimulate(matchId, false, 'paused');
    this.stopAutoLoop(matchId);
    const match = this.repo.getMatch(matchId);
    this.bus.publish(matchId, { type: 'status', status: 'paused', autoSimulate: false, matchId });
    return match;
  }

  resume(matchId) {
    this.repo.setMatchAutoSimulate(matchId, true, 'live');
    this.pausedUntil.delete(matchId);
    this.startAutoLoop(matchId);
    const match = this.repo.getMatch(matchId);
    this.bus.publish(matchId, { type: 'status', status: 'live', autoSimulate: true, matchId });
    return match;
  }

  resetCycle(matchId) {
    const match = this.repo.getMatch(matchId);
    if (!match) return null;
    const nextCycle = match.currentCycle + 1;
    // Flip toss winner / batting first occasionally for variety
    const tossText = `${match.teamA.name} won the toss and elected to bat first (Match #${nextCycle})`;
    this.repo.updateMatchState({
      id: match.id,
      status: match.autoSimulate ? 'live' : 'paused',
      currentCycle: nextCycle,
      currentInnings: 1,
      lastSeq: match.lastSeq, // seq stays strictly monotonically increasing forever!
      tossText,
      resultText: '',
    });

    const updated = this.repo.getMatch(matchId);
    const scorecard = buildMatchScorecard(updated, [], []);
    this.bus.publish(matchId, {
      type: 'match_reset',
      matchId,
      cycle: nextCycle,
      lastSeq: updated.lastSeq,
      scorecard,
    });
    return { match: updated, scorecard };
  }

  stepBall(matchId, { forcedOutcome } = {}) {
    if (this.stepping.has(matchId)) return null;
    this.stepping.add(matchId);

    try {
      const match = this.repo.getMatch(matchId);
      if (!match) throw new Error(`Match ${matchId} not found`);

      if (match.status === 'completed') {
        this.resetCycle(matchId);
        return this.stepBallInternal(this.repo.getMatch(matchId), forcedOutcome);
      }
      return this.stepBallInternal(match, forcedOutcome);
    } finally {
      this.stepping.delete(matchId);
    }
  }

  stepBallInternal(match, forcedOutcome) {
    const cycleBalls = this.repo.getBallsForCycle(match.id, match.currentCycle);
    const innNum = match.currentInnings === 2 ? 2 : 1;
    const innBalls = cycleBalls.filter((b) => b.innings === innNum);
    const inn1Balls = cycleBalls.filter((b) => b.innings === 1);

    const battingTeamObj = innNum === 1 ? match.teamA : match.teamB;
    const bowlingTeamObj = innNum === 1 ? match.teamB : match.teamA;

    const inn1Runs = inn1Balls.reduce((s, b) => s + b.runs, 0);
    const target = innNum === 2 ? inn1Runs + 1 : null;

    const { batsman, nonStriker, bowler, legalBalls: prevLegal, currentOver } = getCurrentLineup(
      match,
      innBalls,
      battingTeamObj,
      bowlingTeamObj
    );

    const outcome = chooseOutcome({ over: currentOver, totalOvers: match.totalOvers, forcedOutcome });

    let legal = true;
    let runsBatter = 0;
    let extras = 0;
    let extraType = 'none';
    let wicket = false;
    let wicketType = null;
    let dismissedBatter = null;

    if (outcome.type === 'runs') {
      runsBatter = outcome.runsBatter;
    } else if (outcome.type === 'wicket') {
      wicket = true;
      wicketType = weightedPick([
        { value: 'caught', weight: 52 },
        { value: 'bowled', weight: 25 },
        { value: 'lbw', weight: 15 },
        { value: 'run out', weight: 8 },
      ]);
      dismissedBatter = batsman;
    } else if (outcome.type === 'wide') {
      legal = false;
      extras = outcome.extras || 1;
      extraType = 'wide';
    } else if (outcome.type === 'noball') {
      legal = false;
      runsBatter = outcome.runsBatter || 0;
      extras = outcome.extras || 1;
      extraType = 'noball';
    } else if (outcome.type === 'bye') {
      extras = outcome.extras || 1;
      extraType = 'bye';
    } else if (outcome.type === 'legbye') {
      extras = outcome.extras || 1;
      extraType = 'legbye';
    }

    const totalBallRuns = runsBatter + extras;
    const prevRuns = innBalls.reduce((s, b) => s + b.runs, 0);
    const prevWickets = innBalls.reduce((s, b) => s + (b.wicket ? 1 : 0), 0);

    const newTotalRuns = prevRuns + totalBallRuns;
    const newTotalWickets = prevWickets + (wicket ? 1 : 0);
    const newLegalBalls = prevLegal + (legal ? 1 : 0);
    const oversStr = formatOvers(newLegalBalls);
    const runRate = calcRunRate(newTotalRuns, newLegalBalls);

    const prevDeliveriesInOver = innBalls.filter((b) => b.over === currentOver && b.legal).length;
    const ballInOver = legal ? prevDeliveriesInOver + 1 : prevDeliveriesInOver;
    const nextSeq = match.lastSeq + 1;
    const createdAt = new Date().toISOString();

    const ball = {
      seq: nextSeq,
      matchId: match.id,
      cycle: match.currentCycle,
      innings: innNum,
      over: currentOver,
      ballInOver,
      legal,
      runsBatter,
      extras,
      extraType,
      runs: totalBallRuns,
      wicket,
      wicketType,
      dismissedBatter,
      batsman,
      nonStriker,
      bowler,
      battingTeam: battingTeamObj.code,
      bowlingTeam: bowlingTeamObj.code,
      totalRuns: newTotalRuns,
      totalWickets: newTotalWickets,
      legalBalls: newLegalBalls,
      overs: oversStr,
      runRate,
      target,
      commentary: '',
      commentarySource: 'grounded',
      createdAt,
    };

    ball.commentary = generateGroundedBallCommentary(ball);

    const maxLegal = match.totalOvers * 6;
    const inningsEnded =
      newTotalWickets >= match.maxWickets ||
      newLegalBalls >= maxLegal ||
      (target !== null && newTotalRuns >= target);
    const overCompleted = (legal && newLegalBalls % 6 === 0) || inningsEnded;

    let nextInnings = innNum;
    let nextStatus = match.autoSimulate ? 'live' : 'paused';
    let resultText = match.resultText;

    if (inningsEnded && innNum === 1) {
      nextInnings = 2;
      if (match.autoSimulate) {
        this.pausedUntil.set(match.id, Date.now() + config.simInningsBreakMs);
      }
    } else if (inningsEnded && innNum === 2) {
      nextStatus = 'completed';
      if (newTotalRuns >= target) {
        const wktsLeft = match.maxWickets - newTotalWickets;
        resultText = `${match.teamB.name} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}!`;
      } else if (newTotalRuns === inn1Runs) {
        resultText = `Match tied! Both teams scored ${newTotalRuns}.`;
      } else {
        const margin = inn1Runs - newTotalRuns;
        resultText = `${match.teamA.name} won by ${margin} run${margin === 1 ? '' : 's'}!`;
      }
      if (match.autoSimulate) {
        this.pausedUntil.set(match.id, Date.now() + config.simCyclePauseMs);
      }
    }

    // Atomic persistence of ball + match state
    this.repo.transaction(() => {
      this.repo.insertBall(ball);
      this.repo.updateMatchState({
        id: match.id,
        status: nextStatus,
        currentCycle: match.currentCycle,
        currentInnings: nextInnings,
        lastSeq: nextSeq,
        tossText: match.tossText,
        resultText,
      });
    });

    // Score predictions immediately if over ended
    let scoredPredictions = [];
    if (overCompleted) {
      const overRuns =
        innBalls.filter((b) => b.over === currentOver).reduce((s, b) => s + b.runs, 0) + totalBallRuns;
      scoredPredictions = scoreCompletedOver({
        repo: this.repo,
        matchId: match.id,
        cycle: match.currentCycle,
        innings: innNum,
        over: currentOver,
        actualRuns: overRuns,
      });
    }

    const updatedMatch = this.repo.getMatch(match.id);
    const updatedCycleBalls = [...cycleBalls, ball];
    const summaries = this.repo.getInningsSummaries(match.id, match.currentCycle);
    const scorecard = buildMatchScorecard(updatedMatch, updatedCycleBalls, summaries);

    // 1. IMMEDIATE sub-second WS fan-out — NEVER blocked by LLM!
    this.bus.publish(match.id, {
      type: 'ball',
      ...ball,
      replay: false,
      overCompleted,
      inningsEnded,
      scorecard,
    });

    if (wicket) {
      this.bus.publish(match.id, {
        type: 'wicket',
        matchId: match.id,
        seq: ball.seq,
        batsman: ball.batsman,
        bowler: ball.bowler,
        wicketType: ball.wicketType,
        score: `${ball.totalRuns}/${ball.totalWickets}`,
        overs: ball.overs,
        battingTeam: ball.battingTeam,
      });
    }

    if (scoredPredictions.length > 0) {
      this.bus.publish(match.id, {
        type: 'leaderboard',
        matchId: match.id,
        innings: innNum,
        over: currentOver,
        scored: scoredPredictions,
        leaderboard: this.repo.getLeaderboard(match.id),
      });
    }

    // 2. Async out-of-band AI commentary enhancement (non-blocking!)
    this.enhanceCommentaryAsync(ball);

    // 3. Async AI innings summary with 3 highlights when an innings ends (Good-to-have G2)
    if (inningsEnded) {
      const innState = computeInningsState(
        updatedCycleBalls.filter((b) => b.innings === innNum),
        {
          battingTeam: battingTeamObj.code,
          bowlingTeam: bowlingTeamObj.code,
          totalOvers: match.totalOvers,
          maxWickets: match.maxWickets,
          target,
        }
      );
      this.generateAndSaveSummaryAsync(updatedMatch, innNum, innState);
    }

    return { ball, scorecard, scoredPredictions };
  }

  enhanceCommentaryAsync(ball) {
    generateAiBallCommentary(ball)
      .then((aiLine) => {
        if (!aiLine) return;
        this.repo.updateBallCommentary(ball.matchId, ball.seq, aiLine, 'ai');
        this.bus.publish(ball.matchId, {
          type: 'ball_commentary',
          matchId: ball.matchId,
          seq: ball.seq,
          commentary: aiLine,
          commentarySource: 'ai',
        });
      })
      .catch(() => {});
  }

  generateAndSaveSummaryAsync(match, inningsNum, inningsState) {
    generateInningsSummary({ match, inningsNum, inningsState })
      .then((summary) => {
        const saved = this.repo.saveInningsSummary({
          matchId: match.id,
          cycle: match.currentCycle,
          innings: inningsNum,
          battingTeam: summary.battingTeam,
          scoreStr: summary.scoreStr,
          highlights: summary.highlights,
          source: summary.source,
        });
        this.bus.publish(match.id, {
          type: 'innings_summary',
          matchId: match.id,
          summary: saved,
        });
      })
      .catch((err) => console.error('[InningsSummary]', err.message));
  }
}
