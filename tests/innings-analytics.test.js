import test from "node:test";
import assert from "node:assert/strict";
import { calculateInningsAnalytics } from "../server/src/inningsAnalytics.js";

test("calculates boundary and dot ball analytics", () => {
  const balls = [
    { legal: true, runs: 0, runsBatter: 0 },
    { legal: true, runs: 4, runsBatter: 4 },
    { legal: true, runs: 6, runsBatter: 6 },
    { legal: false, runs: 1, runsBatter: 0 }
  ];

  const result = calculateInningsAnalytics(balls);

  assert.equal(result.dotBalls, 1);
  assert.equal(result.dotBallPercentage, 33.3);
  assert.equal(result.boundaryRuns, 10);
  assert.equal(result.boundaryPercentage, 90.9);
});

test("handles an empty innings", () => {
  const result = calculateInningsAnalytics([]);

  assert.equal(result.dotBalls, 0);
  assert.equal(result.dotBallPercentage, 0);
  assert.equal(result.boundaryRuns, 0);
  assert.equal(result.boundaryPercentage, 0);
});

test("handles innings with only extras", () => {
  const balls = [
    { legal: false, runs: 1, runsBatter: 0 },
    { legal: false, runs: 2, runsBatter: 0 }
  ];

  const result = calculateInningsAnalytics(balls);

  assert.equal(result.dotBalls, 0);
  assert.equal(result.dotBallPercentage, 0);
  assert.equal(result.boundaryRuns, 0);
  assert.equal(result.boundaryPercentage, 0);
});

test("handles innings without boundaries", () => {
  const balls = [
    { legal: true, runs: 0, runsBatter: 0 },
    { legal: true, runs: 1, runsBatter: 1 },
    { legal: true, runs: 2, runsBatter: 2 }
  ];

  const result = calculateInningsAnalytics(balls);

  assert.equal(result.dotBalls, 1);
  assert.equal(result.dotBallPercentage, 33.3);
  assert.equal(result.boundaryRuns, 0);
  assert.equal(result.boundaryPercentage, 0);
});