export const VALID_BUCKETS = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs) {
  const n = Number(runs) || 0;
  if (n <= 5) return '0-5';
  if (n <= 10) return '6-10';
  return '11+';
}

export function scorePredictionBucket(predictedBucket, actualRuns) {
  const actualBucket = bucketForRuns(actualRuns);
  const pIdx = VALID_BUCKETS.indexOf(predictedBucket);
  const aIdx = VALID_BUCKETS.indexOf(actualBucket);
  if (pIdx === -1 || aIdx === -1) {
    return { actualBucket, points: 0 };
  }
  const diff = Math.abs(pIdx - aIdx);
  if (diff === 0) return { actualBucket, points: 10 };
  if (diff === 1) return { actualBucket, points: 3 };
  return { actualBucket, points: 0 };
}

export function validatePredictionInput({ innings, over, bucket }, match) {
  const innNum = Number(innings);
  const overNum = Number(over);

  if (!Number.isInteger(innNum) || (innNum !== 1 && innNum !== 2)) {
    return { valid: false, status: 400, error: 'innings must be 1 or 2.' };
  }
  if (!Number.isInteger(overNum) || overNum < 1 || overNum > match.totalOvers) {
    return { valid: false, status: 400, error: `over must be an integer between 1 and ${match.totalOvers}.` };
  }
  if (!VALID_BUCKETS.includes(bucket)) {
    return { valid: false, status: 400, error: 'bucket must be one of "0-5", "6-10", or "11+".' };
  }
  return { valid: true, innings: innNum, over: overNum, bucket };
}

export function isOverLocked({ match, repo, innings, over }) {
  // If match is already in innings 2, innings 1 overs are all locked
  if (match.currentInnings === 2 && innings === 1) {
    return { locked: true, reason: `Innings 1 over ${over} is already completed.` };
  }
  if (match.status === 'completed') {
    return { locked: true, reason: 'Match is completed; wait for the next match cycle.' };
  }
  if (repo.hasOverStarted(match.id, match.currentCycle, innings, over)) {
    return { locked: true, reason: `Innings ${innings}, over ${over} has already started and is locked.` };
  }
  return { locked: false };
}

export function scoreCompletedOver({ repo, matchId, cycle, innings, over, actualRuns }) {
  const pending = repo.getPendingPredictionsForOver(matchId, cycle, innings, over);
  if (pending.length === 0) return [];

  const results = [];
  repo.transaction(() => {
    for (const p of pending) {
      const { actualBucket, points } = scorePredictionBucket(p.bucket, actualRuns);
      repo.scorePrediction(p.id, actualRuns, actualBucket, points);
      results.push({
        id: p.id,
        userId: p.user_id,
        userName: p.user_name,
        innings,
        over,
        bucket: p.bucket,
        actualRuns,
        actualBucket,
        points,
      });
    }
  });
  return results;
}
