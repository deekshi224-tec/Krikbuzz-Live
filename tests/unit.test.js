import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVerifiedFacts,
  calcRunRate,
  computeInningsState,
  formatOvers,
} from '../server/src/cricket.js';
import {
  bucketForRuns,
  scorePredictionBucket,
  validatePredictionInput,
} from '../server/src/predictions.js';
import { moderateDeterministic } from '../server/src/moderation.js';
import {
  answerQuestionDeterministic,
  generateGroundedBallCommentary,
  verifyNumbersAgainstFacts,
} from '../server/src/ai.js';
import { hashPassword, signToken, verifyPassword, verifyToken } from '../server/src/auth.js';

test('overs count legal balls only and run rate is exact', () => {
  assert.equal(formatOvers(0), '0.0');
  assert.equal(formatOvers(5), '0.5');
  assert.equal(formatOvers(6), '1.0');
  assert.equal(formatOvers(14), '2.2');
  assert.equal(calcRunRate(12, 6), 12);
  assert.equal(calcRunRate(15, 12), 7.5);
  assert.equal(calcRunRate(0, 0), 0);

  const balls = [
    { seq: 1, over: 1, legal: true, runsBatter: 4, extras: 0, extraType: 'none', runs: 4, wicket: false, batsman: 'Rohit', nonStriker: 'Gill', bowler: 'Starc' },
    { seq: 2, over: 1, legal: false, runsBatter: 0, extras: 1, extraType: 'wide', runs: 1, wicket: false, batsman: 'Rohit', nonStriker: 'Gill', bowler: 'Starc' },
    { seq: 3, over: 1, legal: false, runsBatter: 4, extras: 1, extraType: 'noball', runs: 5, wicket: false, batsman: 'Rohit', nonStriker: 'Gill', bowler: 'Starc' },
    { seq: 4, over: 1, legal: true, runsBatter: 6, extras: 0, extraType: 'none', runs: 6, wicket: false, batsman: 'Rohit', nonStriker: 'Gill', bowler: 'Starc' },
    { seq: 5, over: 1, legal: true, runsBatter: 0, extras: 0, extraType: 'none', runs: 0, wicket: true, wicketType: 'bowled', dismissedBatter: 'Rohit', batsman: 'Rohit', nonStriker: 'Gill', bowler: 'Starc' },
  ];

  const state = computeInningsState(balls, {
    battingTeam: 'IND',
    bowlingTeam: 'AUS',
    totalOvers: 6,
    maxWickets: 10,
  });

  // Only 3 legal balls (4, 6, W); wide & noball do NOT advance overs
  assert.equal(state.legalBalls, 3);
  assert.equal(state.overs, '0.3');
  assert.equal(state.runs, 16);
  assert.equal(state.wickets, 1);
  assert.equal(state.runRate, 32); // 16 runs * 6 / 3 legal balls
  assert.equal(state.extras.wides, 1);
  assert.equal(state.extras.noballs, 1);
  assert.equal(state.extras.total, 2);

  const rohit = state.batting.find((b) => b.name === 'Rohit');
  assert.equal(rohit.runs, 14); // 4 + 4 (off nb) + 6
  assert.equal(rohit.balls, 4); // wide excluded, noball counted
  assert.equal(rohit.fours, 2);
  assert.equal(rohit.sixes, 1);
  assert.equal(rohit.out, true);
});

test('prediction buckets and scoring award 10 exact, 3 adjacent, 0 miss', () => {
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
  assert.equal(bucketForRuns(24), '11+');

  assert.deepEqual(scorePredictionBucket('0-5', 4), { actualBucket: '0-5', points: 10 });
  assert.deepEqual(scorePredictionBucket('0-5', 8), { actualBucket: '6-10', points: 3 });
  assert.deepEqual(scorePredictionBucket('0-5', 14), { actualBucket: '11+', points: 0 });
  assert.deepEqual(scorePredictionBucket('6-10', 12), { actualBucket: '11+', points: 3 });
  assert.deepEqual(scorePredictionBucket('11+', 18), { actualBucket: '11+', points: 10 });

  assert.equal(validatePredictionInput({ innings: 1, over: 1, bucket: '6-10' }, { totalOvers: 6 }).valid, true);
  assert.equal(validatePredictionInput({ innings: 1, over: 7, bucket: '6-10' }, { totalOvers: 6 }).valid, false);
  assert.equal(validatePredictionInput({ innings: 1, over: 1, bucket: '99+' }, { totalOvers: 6 }).valid, false);
});

test('moderation blocks abuse/obfuscation and allows normal cricket banter', () => {
  assert.equal(moderateDeterministic('What a massive six by Kohli!').allowed, true);
  assert.equal(moderateDeterministic('Terrible bowling that over, come on IND!').allowed, true);

  assert.equal(moderateDeterministic('you are an idiot and loser').allowed, false);
  assert.equal(moderateDeterministic('f*ck this umpire').allowed, false);
  assert.equal(moderateDeterministic('f u c k you').allowed, false);
  assert.equal(moderateDeterministic('kill yourself').allowed, false);
  assert.equal(moderateDeterministic('dm for fixed betting tips').allowed, false);
});

test('grounded Ask the match answers accurately and refuses unanswerable questions', () => {
  const match = {
    id: 'demo',
    title: 'IND vs AUS',
    venue: 'Wankhede',
    status: 'live',
    tossText: 'IND won toss',
    resultText: '',
    totalOvers: 6,
  };
  const inn1 = computeInningsState(
    [
      { seq: 1, over: 1, legal: true, runsBatter: 6, extras: 0, extraType: 'none', runs: 6, wicket: false, batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc' },
      { seq: 2, over: 1, legal: true, runsBatter: 4, extras: 0, extraType: 'none', runs: 4, wicket: false, batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc' },
      { seq: 3, over: 1, legal: true, runsBatter: 0, extras: 0, extraType: 'none', runs: 0, wicket: true, wicketType: 'caught', dismissedBatter: 'Virat Kohli', batsman: 'Virat Kohli', nonStriker: 'Rohit Sharma', bowler: 'Mitchell Starc' },
    ],
    { battingTeam: 'IND', bowlingTeam: 'AUS', totalOvers: 6, maxWickets: 10 }
  );
  const inn2 = computeInningsState([], { battingTeam: 'AUS', bowlingTeam: 'IND', totalOvers: 6, maxWickets: 10 });
  const scorecard = {
    cycle: 1,
    currentInnings: 1,
    battingTeam: 'IND',
    bowlingTeam: 'AUS',
    runs: 10,
    wickets: 1,
    overs: '0.3',
    legalBalls: 3,
    runRate: 20,
    target: null,
    runsNeeded: null,
    ballsRemaining: 33,
    requiredRunRate: null,
    innings1: inn1,
    innings2: inn2,
    lastBall: null,
  };
  const facts = buildVerifiedFacts(match, scorecard);

  const topAns = answerQuestionDeterministic('Who is the top scorer?', facts);
  assert.equal(topAns.refused, false);
  assert.match(topAns.answer, /Virat Kohli/);
  assert.match(topAns.answer, /10 runs/);

  const wktAns = answerQuestionDeterministic('Who took the most wickets?', facts);
  assert.equal(wktAns.refused, false);
  assert.match(wktAns.answer, /Mitchell Starc/);

  const weatherAns = answerQuestionDeterministic('What is the weather forecast today?', facts);
  assert.equal(weatherAns.refused, true);
  assert.match(weatherAns.answer, /can't answer/i);

  const careerAns = answerQuestionDeterministic('How many career ODI hundreds does Kohli have?', facts);
  assert.equal(careerAns.refused, true);

  // Anti-hallucination numeric verifier
  assert.equal(verifyNumbersAgainstFacts('Virat Kohli has 10 runs off 3 balls.', facts).ok, true);
  const bad = verifyNumbersAgainstFacts('Virat Kohli smashed 87 runs off 42 balls.', facts);
  assert.equal(bad.ok, false);
  assert.ok(bad.unverified.includes('87'));
  assert.ok(bad.unverified.includes('42'));
});

test('grounded ball commentary uses only ball facts', () => {
  const line = generateGroundedBallCommentary({
    seq: 7,
    batsman: 'Suryakumar Yadav',
    bowler: 'Pat Cummins',
    runsBatter: 6,
    extras: 0,
    extraType: 'none',
    runs: 6,
    wicket: false,
    totalRuns: 45,
    totalWickets: 2,
    overs: '3.2',
  });
  assert.match(line, /Suryakumar Yadav/);
  assert.match(line, /Pat Cummins/);
  assert.match(line, /45\/2/);
});

test('auth hashes passwords safely and rejects tampered or expired tokens', () => {
  const hash = hashPassword('SecretPass123');
  assert.equal(verifyPassword('SecretPass123', hash), true);
  assert.equal(verifyPassword('WrongPass', hash), false);

  const token = signToken({ sub: 'usr_1', role: 'fan' }, 60);
  const payload = verifyToken(token);
  assert.equal(payload.sub, 'usr_1');
  assert.equal(payload.role, 'fan');

  // Tamper payload
  const [h, b, s] = token.split('.');
  const fakeBody = Buffer.from(JSON.stringify({ sub: 'usr_1', role: 'admin', exp: payload.exp }))
    .toString('base64url');
  assert.equal(verifyToken(`${h}.${fakeBody}.${s}`), null);

  // Expired token
  const expired = signToken({ sub: 'usr_1' }, -10);
  assert.equal(verifyToken(expired), null);
});
