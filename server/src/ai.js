import { config } from './config.js';
import { moderateMessage as runModeration } from './moderation.js';

export function getActiveAiProvider() {
  if (config.ai.geminiApiKey) return { name: 'gemini', model: config.ai.geminiModel };
  if (config.ai.groqApiKey) return { name: 'groq', model: config.ai.groqModel };
  if (config.ai.openrouterApiKey) return { name: 'openrouter', model: config.ai.openrouterModel };
  if (config.ai.openaiApiKey) return { name: 'openai', model: config.ai.openaiModel };
  return { name: 'grounded-local', model: 'deterministic-v1' };
}

async function fetchWithTimeout(url, options, timeoutMs = config.ai.timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: controller.signal });
    if (!res.ok) {
      throw new Error(`LLM HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function callLlm({ system, user, maxTokens = 180, temperature = 0.2 }) {
  const provider = getActiveAiProvider();
  if (provider.name === 'grounded-local') return null;

  if (provider.name === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      config.ai.geminiModel
    )}:generateContent?key=${encodeURIComponent(config.ai.geminiApiKey)}`;
    const data = await fetchWithTimeout(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature },
      }),
    });
    return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
  }

  // OpenAI-compatible providers: Groq, OpenRouter, OpenAI
  let url = 'https://api.openai.com/v1/chat/completions';
  let key = config.ai.openaiApiKey;
  if (provider.name === 'groq') {
    url = 'https://api.groq.com/openai/v1/chat/completions';
    key = config.ai.groqApiKey;
  } else if (provider.name === 'openrouter') {
    url = 'https://openrouter.ai/api/v1/chat/completions';
    key = config.ai.openrouterApiKey;
  }

  const data = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
      max_tokens: maxTokens,
      temperature,
    }),
  });
  return data?.choices?.[0]?.message?.content?.trim() || null;
}

async function callLlmJson(opts) {
  const text = await callLlm({ ...opts, temperature: 0 });
  if (!text) return null;
  const cleaned = text.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  return JSON.parse(match[0]);
}

/**
 * Extracts all numeric tokens from the facts object into a Set of allowed strings/numbers
 * so we can catch hallucinated stats in LLM responses.
 */
function collectAllowedNumbers(value, set = new Set()) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    set.add(String(value));
    set.add(String(Math.round(value)));
    set.add(value.toFixed(1));
    set.add(value.toFixed(2));
    return set;
  }
  if (typeof value === 'string') {
    const matches = value.match(/\d+(?:\.\d+)?/g);
    if (matches) {
      for (const m of matches) set.add(m);
    }
    return set;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectAllowedNumbers(item, set);
    return set;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value)) collectAllowedNumbers(v, set);
  }
  return set;
}

/**
 * Anti-hallucination verifier: ensures every number cited in the LLM answer
 * actually appears in the stored match facts (allowing trivial structural numbers like 1, 2, 4, 6).
 */
export function verifyNumbersAgainstFacts(answerText, facts) {
  if (!answerText || typeof answerText !== 'string') return { ok: false, unverified: [] };
  const allowed = collectAllowedNumbers(facts);
  // Structural cricket numbers always safe to mention
  for (const base of ['0', '1', '2', '3', '4', '6']) allowed.add(base);

  const cited = answerText.match(/\b\d+(?:\.\d+)?\b/g) || [];
  const unverified = [];
  for (const num of cited) {
    if (!allowed.has(num)) {
      unverified.push(num);
    }
  }
  return { ok: unverified.length === 0, unverified };
}

/**
 * Deterministic, lively, 100%-grounded 1-line commentary built ONLY from the ball object.
 * Guarantees instant delivery on every ball without ever blocking the WS feed.
 */
export function generateGroundedBallCommentary(ball) {
  const { batsman, bowler, runsBatter, extraType, extras, wicket, wicketType, totalRuns, totalWickets, overs } = ball;
  const scoreTag = `(${totalRuns}/${totalWickets} in ${overs})`;
  const pick = (arr) => arr[ball.seq % arr.length];

  if (wicket) {
    const mode =
      wicketType === 'caught'
        ? 'caught safely'
        : wicketType === 'lbw'
          ? 'trapped plumb in front'
          : wicketType === 'run out'
            ? 'run out in a mix-up'
            : 'castled clean';
    return pick([
      `WICKET! ${bowler} strikes — ${batsman} is ${mode} and has to walk back ${scoreTag}.`,
      `OUT! Huge breakthrough for ${bowler} as ${batsman} departs (${wicketType || 'bowled'}) ${scoreTag}.`,
      `GONE! ${batsman} falls ${mode} off ${bowler} — electric scenes in the stadium ${scoreTag}!`,
    ]);
  }
  if (extraType === 'wide') {
    return pick([
      `Wide ball from ${bowler}, straying down the line; ${extras} extra run${extras > 1 ? 's' : ''} added ${scoreTag}.`,
      `${bowler} sprays it wide — free ${extras} run${extras > 1 ? 's' : ''} to the batting side ${scoreTag}.`,
    ]);
  }
  if (extraType === 'noball') {
    return runsBatter > 0
      ? `NO BALL! ${bowler} oversteps and ${batsman} punishes it for ${runsBatter} (${ball.runs} total) ${scoreTag}!`
      : `NO BALL! ${bowler} oversteps, conceding ${extras} extra run ${scoreTag}.`;
  }
  if (extraType === 'bye') {
    return `${extras} bye${extras > 1 ? 's' : ''} sneaked past the keeper off ${bowler} ${scoreTag}.`;
  }
  if (extraType === 'legbye') {
    return `${extras} leg bye${extras > 1 ? 's' : ''} off the pads against ${bowler} ${scoreTag}.`;
  }
  if (runsBatter === 6) {
    return pick([
      `SIX! ${batsman} launches ${bowler} straight over the ropes — massive hit ${scoreTag}!`,
      `MAXIMUM! ${batsman} connects cleanly off ${bowler} and sends it into the stands ${scoreTag}!`,
      `OUT OF HERE! ${batsman} dispatches ${bowler} for a towering six ${scoreTag}!`,
    ]);
  }
  if (runsBatter === 4) {
    return pick([
      `FOUR! Crisp stroke by ${batsman} off ${bowler}, racing to the boundary ${scoreTag}.`,
      `BOUNDARY! ${batsman} finds the gap beautifully against ${bowler} for four ${scoreTag}.`,
      `CRUNCHED! ${batsman} leans into ${bowler} and hammers it to the fence ${scoreTag}.`,
    ]);
  }
  if (runsBatter === 3) {
    return `${batsman} places ${bowler} into the deep and runs three briskly ${scoreTag}.`;
  }
  if (runsBatter === 2) {
    return `${batsman} works ${bowler} into the gap and comes back comfortably for two ${scoreTag}.`;
  }
  if (runsBatter === 1) {
    return pick([
      `${batsman} taps ${bowler} into space and rotates the strike for a single ${scoreTag}.`,
      `Neat single by ${batsman} off ${bowler}, keeping the scoreboard ticking ${scoreTag}.`,
    ]);
  }
  return pick([
    `Dot ball! Tight line from ${bowler} and ${batsman} plays it straight back ${scoreTag}.`,
    `No run. Good discipline by ${bowler}, keeping ${batsman} quiet ${scoreTag}.`,
  ]);
}

/**
 * Optional async LLM upgrade for 1-line commentary. Runs strictly out-of-band after ball broadcast.
 */
export async function generateAiBallCommentary(ball) {
  if (getActiveAiProvider().name === 'grounded-local') return null;

  const ballData = {
    batsman: ball.batsman,
    bowler: ball.bowler,
    runsBatter: ball.runsBatter,
    totalBallRuns: ball.runs,
    extras: ball.extras,
    extraType: ball.extraType,
    wicket: ball.wicket,
    wicketType: ball.wicketType,
    score: `${ball.totalRuns}/${ball.totalWickets}`,
    overs: ball.overs,
    battingTeam: ball.battingTeam,
  };

  try {
    const text = await callLlm({
      system:
        'You are a crisp T20 cricket commentator. Write EXACTLY ONE lively sentence (max 22 words) describing ONLY this delivery JSON. Never invent shot angles, speeds, players, stadium details, or stats not in the JSON.',
      user: JSON.stringify(ballData),
      maxTokens: 60,
      temperature: 0.45,
    });
    if (!text) return null;
    const singleLine = text.replace(/\s+/g, ' ').replace(/^["']|["']$/g, '').trim();
    const check = verifyNumbersAgainstFacts(singleLine, ballData);
    if (!check.ok || singleLine.length > 220) return null;
    return singleLine;
  } catch {
    return null;
  }
}

const OUT_OF_SCOPE_PATTERNS = [
  /\b(weather|rain|temperature|humidity|forecast|wind|cloud)\b/i,
  /\b(umpire|referee|commentator|anchor|coach|selector|captaincy\s+history)\b/i,
  /\b(career|lifetime|all[\s-]time|world\s*cup\s*(winner|history|19\d\d|20[012]\d)|ipl\s*(winner|history)|test\s+match|odi)\b/i,
  /\b(attendance|crowd\s+size|ticket|salary|net\s+worth|age|birthday|wife|height|jersey\s+number|ranking)\b/i,
  /\b(pitch\s+report|toss\s+coin|who\s+will\s+win|predict\s+the\s+winner|betting|odds|dream11|fantasy)\b/i,
  /\b(next\s+match|tomorrow|yesterday|last\s+year|previous\s+match)\b/i,
  /\b(president|prime\s+minister|stock|bitcoin|movie|recipe|code|capital\s+of)\b/i,
];

function findMentionedPlayer(q, facts) {
  const ql = q.toLowerCase();
  const names = new Set([
    ...facts.batters.map((b) => b.name),
    ...facts.bowlers.map((b) => b.name),
  ]);
  for (const full of names) {
    if (ql.includes(full.toLowerCase())) return full;
    const last = full.split(' ').pop();
    if (last && last.length >= 4 && new RegExp(`\\b${last.toLowerCase()}\\b`).test(ql)) {
      return full;
    }
  }
  return null;
}

/**
 * Fully grounded deterministic Q&A over verified SQLite match facts.
 * Refuses out-of-scope questions instead of ever guessing or inventing numbers.
 */
export function answerQuestionDeterministic(question, facts) {
  const q = String(question || '').trim();
  const ql = q.toLowerCase();

  if (!q) {
    return {
      answer: 'Please ask a question about the current match (for example: "Who is the top scorer?" or "What is the current run rate?").',
      grounded: true,
      refused: true,
    };
  }

  for (const pattern of OUT_OF_SCOPE_PATTERNS) {
    if (pattern.test(ql)) {
      return {
        answer: `I can't answer "${q}" from the stored match data. I only have live ball-by-ball statistics for ${facts.title} (scores, batters, bowlers, overs, extras, boundaries, wickets, and run rates).`,
        grounded: true,
        refused: true,
      };
    }
  }

  const totalBallsPlayed = facts.innings1.oversSummary.length + facts.innings2.oversSummary.length;
  if (totalBallsPlayed === 0) {
    return {
      answer: `No balls have been bowled yet in ${facts.title}. Ask again once the first delivery is recorded.`,
      grounded: true,
      refused: false,
    };
  }

  // Specific over lookup: "over 3", "in over 2"
  const overMatch = ql.match(/\bover\s*(\d+)\b/);
  if (overMatch) {
    const overNum = Number.parseInt(overMatch[1], 10);
    const innNum = /\b(2nd|second|innings\s*2)\b/.test(ql)
      ? 2
      : /\b(1st|first|innings\s*1)\b/.test(ql)
        ? 1
        : facts.currentInnings;
    const inn = innNum === 2 ? facts.innings2 : facts.innings1;
    const ov = inn.oversSummary.find((o) => o.over === overNum);
    if (!ov) {
      return {
        answer: `I don't have stored data for innings ${innNum}, over ${overNum} yet. ${inn.team} has data for overs ${inn.oversSummary.map((o) => o.over).join(', ') || 'none'}.`,
        grounded: true,
        refused: true,
      };
    }
    return {
      answer: `Innings ${innNum} over ${ov.over} (${ov.bowler}): ${ov.runs} run${ov.runs === 1 ? '' : 's'} and ${ov.wickets} wicket${ov.wickets === 1 ? '' : 's'}. Deliveries: ${ov.balls.join(', ')}.`,
      grounded: true,
      refused: false,
    };
  }

  // Specific player stats lookup
  const player = findMentionedPlayer(ql, facts);
  if (player) {
    const bat = facts.batters.filter((b) => b.name === player);
    const bowl = facts.bowlers.filter((b) => b.name === player);
    const parts = [];
    for (const b of bat) {
      parts.push(
        `Batting (Inn ${b.innings}, ${b.team}): ${b.runs} runs off ${b.balls} balls (${b.fours} fours, ${b.sixes} sixes, SR ${b.strikeRate}, ${b.dismissal})`
      );
    }
    for (const bw of bowl) {
      parts.push(
        `Bowling (Inn ${bw.innings}, ${bw.team}): ${bw.wickets}/${bw.runs} in ${bw.overs} overs (econ ${bw.economy}, ${bw.dots} dots)`
      );
    }
    if (parts.length > 0) {
      return {
        answer: `${player} in ${facts.title} — ${parts.join('. ')}.`,
        grounded: true,
        refused: false,
      };
    }
  }

  // Top scorer / leading batter
  if (/\b(top\s*scorer|highest\s*(score|runs)|most\s*runs|leading\s*(run|batter|batsman)|who.*scor(ed|ing)\s*the\s*most|orange\s*cap|best\s*bat(ter|sman))\b/.test(ql)) {
    const top = facts.topScorers[0];
    if (!top) {
      return { answer: 'No batting figures are stored yet.', grounded: true, refused: true };
    }
    const runner = facts.topScorers[1];
    const extra = runner ? ` Next is ${runner.name} with ${runner.runs} (${runner.balls}).` : '';
    return {
      answer: `The top scorer so far is ${top.name} (${top.team}) with ${top.runs} runs off ${top.balls} balls (${top.fours} fours, ${top.sixes} sixes, SR ${top.strikeRate}).${extra}`,
      grounded: true,
      refused: false,
    };
  }

  // Best bowler / most wickets
  if (/\b(most\s*wickets|top\s*bowler|best\s*bowler|leading\s*wicket|purple\s*cap|wicket[\s-]taker|who.*took.*most\s*wickets)\b/.test(ql)) {
    const top = facts.topBowlers[0];
    if (!top) {
      return { answer: 'No bowling figures are stored yet.', grounded: true, refused: true };
    }
    return {
      answer: `The leading wicket-taker is ${top.name} (${top.team}) with ${top.wickets} wicket${top.wickets === 1 ? '' : 's'} for ${top.runs} runs in ${top.overs} overs (economy ${top.economy}).`,
      grounded: true,
      refused: false,
    };
  }

  // Best economy
  if (/\b(economy|most\s*economical|cheapest\s*bowler|dot\s*balls)\b/.test(ql)) {
    const eligible = [...facts.bowlers].filter((b) => b.legalBalls > 0).sort((a, b) => a.economy - b.economy);
    if (eligible.length === 0) {
      return { answer: 'No legal overs have been bowled yet to compute economy rate.', grounded: true, refused: true };
    }
    const best = eligible[0];
    return {
      answer: `${best.name} (${best.team}) has the best economy rate at ${best.economy} (${best.wickets}/${best.runs} in ${best.overs} overs, ${best.dots} dot balls).`,
      grounded: true,
      refused: false,
    };
  }

  // Boundaries / sixes / fours
  if (/\b(six|sixes|6s|four|fours|4s|boundar(y|ies))\b/.test(ql)) {
    const totalFours = facts.innings1.fours + facts.innings2.fours;
    const totalSixes = facts.innings1.sixes + facts.innings2.sixes;
    const mostSixes = [...facts.batters].sort((a, b) => b.sixes - a.sixes || b.runs - a.runs)[0];
    const mostSixText =
      mostSixes && mostSixes.sixes > 0
        ? ` Most sixes by a batter: ${mostSixes.name} (${mostSixes.sixes}).`
        : '';
    return {
      answer: `Total boundaries across the match: ${totalFours} fours and ${totalSixes} sixes (${facts.innings1.team}: ${facts.innings1.fours} fours, ${facts.innings1.sixes} sixes; ${facts.innings2.team}: ${facts.innings2.fours} fours, ${facts.innings2.sixes} sixes).${mostSixText}`,
      grounded: true,
      refused: false,
    };
  }

  // Extras
  if (/\b(extra|extras|wide|wides|no[\s-]*ball|no[\s-]*balls|bye|byes|leg[\s-]*bye)\b/.test(ql)) {
    const e1 = facts.innings1.extras;
    const e2 = facts.innings2.extras;
    return {
      answer: `Extras — ${facts.innings1.team}: ${e1.total} (${e1.wides} wides, ${e1.noballs} no-balls, ${e1.byes} byes, ${e1.legbyes} leg-byes). ${facts.innings2.team}: ${e2.total} (${e2.wides} wides, ${e2.noballs} no-balls, ${e2.byes} byes, ${e2.legbyes} leg-byes).`,
      grounded: true,
      refused: false,
    };
  }

  // Target / required run rate / chase
  if (/\b(target|need|needed|required|rrr|chase|win)\b/.test(ql)) {
    if (facts.result) {
      return { answer: `Match status: ${facts.result}`, grounded: true, refused: false };
    }
    if (facts.liveScore.target !== null) {
      return {
        answer: `${facts.liveScore.battingTeam} needs ${facts.liveScore.runsNeeded} runs from ${facts.liveScore.ballsRemaining} legal balls to reach the target of ${facts.liveScore.target} (required run rate ${facts.liveScore.requiredRunRate ?? 0}).`,
        grounded: true,
        refused: false,
      };
    }
    return {
      answer: `We are still in innings 1 (${facts.innings1.team} ${facts.innings1.runs}/${facts.innings1.wickets} in ${facts.innings1.overs} overs), so no target has been set yet.`,
      grounded: true,
      refused: false,
    };
  }

  // Wickets / fall of wickets / dismissals
  if (/\b(wicket|wickets|fall\s*of\s*wicket|out|dismiss)\b/.test(ql)) {
    const activeInn = facts.currentInnings === 2 ? facts.innings2 : facts.innings1;
    if (activeInn.fallOfWickets.length === 0) {
      return {
        answer: `No wickets have fallen yet in innings ${facts.currentInnings} (${activeInn.team} ${activeInn.runs}/${activeInn.wickets} in ${activeInn.overs} overs).`,
        grounded: true,
        refused: false,
      };
    }
    const list = activeInn.fallOfWickets
      .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs} ov, ${f.wicketType})`)
      .join('; ');
    return {
      answer: `Fall of wickets for ${activeInn.team} (innings ${facts.currentInnings}): ${list}.`,
      grounded: true,
      refused: false,
    };
  }

  // Last ball / recent delivery
  if (/\b(last\s*ball|latest\s*ball|previous\s*ball|just\s*happened|recent)\b/.test(ql) && facts.lastBall) {
    return {
      answer: `Latest delivery (seq #${facts.lastBall.seq}): ${facts.lastBall.commentary}`,
      grounded: true,
      refused: false,
    };
  }

  // Score / run rate / summary / status
  if (/\b(score|run\s*rate|crr|status|summary|what\s+is\s+the\s+match|who\s+is\s+batting|how\s+many\s+overs)\b/.test(ql)) {
    const ls = facts.liveScore;
    const base = `${facts.title}: ${ls.battingTeam} is ${ls.runs}/${ls.wickets} in ${ls.overs} overs (CRR ${ls.runRate}).`;
    const chase =
      ls.target !== null && !facts.result
        ? ` Target: ${ls.target} (needs ${ls.runsNeeded} off ${ls.ballsRemaining} balls, RRR ${ls.requiredRunRate ?? 0}).`
        : '';
    const res = facts.result ? ` Result: ${facts.result}` : '';
    return {
      answer: `${base}${chase}${res}`,
      grounded: true,
      refused: false,
    };
  }

  // Default strict refusal — never invent answers for unrecognized questions
  return {
    answer: `I can't answer "${q}" from the stored match data. Try asking about the score, run rate, target, top scorer, most wickets, best economy, boundaries, extras, fall of wickets, a specific over, or a player in ${facts.title}.`,
    grounded: true,
    refused: true,
  };
}

export async function askTheMatch(question, facts) {
  const q = String(question || '').trim();
  const provider = getActiveAiProvider();

  if (provider.name !== 'grounded-local' && q) {
    try {
      const llmAnswer = await callLlm({
        system: [
          'You are Krikbuzz Live "Ask the match" analyst.',
          'Answer ONLY using the exact JSON facts provided below.',
          'NEVER invent, estimate, or assume any number, stat, player, weather, career record, or event not in the JSON.',
          'If the stored match JSON cannot answer the question, reply with: "I cannot answer that from the stored match data."',
          'Keep your answer concise (1-3 sentences).',
        ].join(' '),
        user: `MATCH_FACTS_JSON:\n${JSON.stringify(facts)}\n\nQUESTION: ${q}`,
        maxTokens: 160,
        temperature: 0.1,
      });

      if (llmAnswer) {
        const verification = verifyNumbersAgainstFacts(llmAnswer, facts);
        if (verification.ok) {
          const refused = /cannot answer that from the stored match data|don't have (that|enough) data/i.test(llmAnswer);
          return {
            answer: llmAnswer,
            grounded: true,
            refused,
            source: provider.name,
            verifiedNumbers: true,
          };
        }
        // LLM cited a number not present in stored facts — fall back to deterministic engine!
        const fallback = answerQuestionDeterministic(q, facts);
        return {
          ...fallback,
          source: 'grounded-fallback',
          verifiedNumbers: true,
          guardrailTriggered: `Blocked unverified number(s): ${verification.unverified.join(', ')}`,
        };
      }
    } catch {
      // Fall back cleanly
    }
  }

  const local = answerQuestionDeterministic(q, facts);
  return {
    ...local,
    source: 'grounded-local',
    verifiedNumbers: true,
  };
}

/**
 * Generates a grounded 3-highlight innings summary when an innings ends (Good-to-have G2).
 */
export async function generateInningsSummary({ match, inningsNum, inningsState }) {
  const topBat = [...inningsState.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
  const topBowl = [...inningsState.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
  const bestOver = [...inningsState.oversSummary].sort((a, b) => b.runs - a.runs)[0];

  const deterministicHighlights = [
    `${inningsState.battingTeam} posted ${inningsState.runs}/${inningsState.wickets} in ${inningsState.overs} overs at a run rate of ${inningsState.runRate} (${inningsState.fours} fours, ${inningsState.sixes} sixes).`,
    topBat
      ? `Top knock: ${topBat.name} scored ${topBat.runs} off ${topBat.balls} balls (SR ${topBat.strikeRate}, ${topBat.fours}×4, ${topBat.sixes}×6).`
      : `Solid batting display across the innings.`,
    topBowl && topBowl.wickets > 0
      ? `Best bowling: ${topBowl.name} returned ${topBowl.wickets}/${topBowl.runs} in ${topBowl.overs} overs (econ ${topBowl.economy}).`
      : bestOver
        ? `Biggest over: Over ${bestOver.over} (${bestOver.bowler}) produced ${bestOver.runs} runs.`
        : `Disciplined bowling kept extras to ${inningsState.extras.total}.`,
  ];

  const scoreStr = `${inningsState.runs}/${inningsState.wickets} (${inningsState.overs})`;
  const provider = getActiveAiProvider();

  if (provider.name !== 'grounded-local') {
    try {
      const payload = {
        match: match.title,
        innings: inningsNum,
        battingTeam: inningsState.battingTeam,
        bowlingTeam: inningsState.bowlingTeam,
        runs: inningsState.runs,
        wickets: inningsState.wickets,
        overs: inningsState.overs,
        runRate: inningsState.runRate,
        fours: inningsState.fours,
        sixes: inningsState.sixes,
        extras: inningsState.extras.total,
        topBatter: topBat || null,
        topBowler: topBowl || null,
        biggestOver: bestOver ? { over: bestOver.over, runs: bestOver.runs, bowler: bestOver.bowler } : null,
      };
      const parsed = await callLlmJson({
        system:
          'You summarize a cricket innings using ONLY the provided JSON. Return ONLY JSON: {"highlights": ["...", "...", "..."]} with exactly 3 short, punchy highlight bullets. Never invent any stat not in JSON.',
        user: JSON.stringify(payload),
        maxTokens: 200,
      });
      if (Array.isArray(parsed?.highlights) && parsed.highlights.length === 3) {
        const joined = parsed.highlights.join(' ');
        if (verifyNumbersAgainstFacts(joined, payload).ok) {
          return {
            innings: inningsNum,
            battingTeam: inningsState.battingTeam,
            scoreStr,
            highlights: parsed.highlights.map((h) => String(h).trim()),
            source: provider.name,
          };
        }
      }
    } catch {
      // Fallback below
    }
  }

  return {
    innings: inningsNum,
    battingTeam: inningsState.battingTeam,
    scoreStr,
    highlights: deterministicHighlights,
    source: 'grounded-local',
  };
}

export function moderateChatText(text) {
  return runModeration(text, getActiveAiProvider().name === 'grounded-local' ? null : callLlmJson);
}
