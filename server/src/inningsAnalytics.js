export function calculateInningsAnalytics(balls) {
  const legalBalls = balls.filter(b => b.legal);
  const dotBalls = legalBalls.filter(
    b => b.runs === 0
  ).length;

  const boundaryRuns = balls.reduce((sum, b) => {
    return sum + (
      b.runsBatter === 4 || b.runsBatter === 6
        ? b.runsBatter
        : 0
    );
  }, 0);

  const totalRuns = balls.reduce(
    (sum, b) => sum + b.runs, 0
  );

  return {
    dotBalls,
    dotBallPercentage: legalBalls.length
      ? Number((dotBalls * 100 / legalBalls.length).toFixed(1))
      : 0,
    boundaryRuns,
    boundaryPercentage: totalRuns
      ? Number((boundaryRuns * 100 / totalRuns).toFixed(1))
      : 0
  };
}