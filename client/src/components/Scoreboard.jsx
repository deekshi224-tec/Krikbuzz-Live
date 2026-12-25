import React from 'react';
import { MapPin, Sparkles, Trophy, Users } from 'lucide-react';

export function getBallPillClass(ball) {
  if (ball.wicket) return 'b-W';
  if (ball.extraType && ball.extraType !== 'none') return 'b-extra';
  const r = ball.runsBatter ?? ball.runs ?? 0;
  if (r === 6) return 'b-6';
  if (r === 4) return 'b-4';
  if (r === 0) return 'b-0';
  return 'b-1';
}

export function formatBallLabel(ball) {
  if (ball.label) return ball.label;
  if (ball.wicket) return 'W';
  if (ball.extraType === 'wide') return ball.extras > 1 ? `${ball.extras}WD` : 'WD';
  if (ball.extraType === 'noball') return ball.runsBatter > 0 ? `${ball.runsBatter}+NB` : 'NB';
  if (ball.extraType === 'bye') return `${ball.extras}B`;
  if (ball.extraType === 'legbye') return `${ball.extras}LB`;
  return String(ball.runsBatter ?? ball.runs ?? 0);
}

export default function Scoreboard({ scorecard, connectedFans, flashKind, summaries }) {
  if (!scorecard) {
    return (
      <section className="scoreboard-card" aria-label="Live scoreboard loading">
        <div className="skeleton" style={{ width: '40%', marginBottom: 14 }} />
        <div className="skeleton" style={{ width: '65%', height: 42, marginBottom: 14 }} />
        <div className="skeleton" style={{ width: '90%' }} />
      </section>
    );
  }

  const battingTeamObj =
    scorecard.battingTeam === scorecard.teamA?.code ? scorecard.teamA : scorecard.teamB;
  const bowlingTeamObj =
    scorecard.battingTeam === scorecard.teamA?.code ? scorecard.teamB : scorecard.teamA;

  const isChase = scorecard.currentInnings === 2 && scorecard.target !== null;
  const hasResult = Boolean(scorecard.resultText);
  const latestSummary = summaries && summaries.length > 0 ? summaries[summaries.length - 1] : null;

  return (
    <section
      className={`scoreboard-card ${flashKind === 'six' ? 'flash-six' : ''} ${
        flashKind === 'wicket' ? 'flash-wicket' : ''
      }`}
      aria-label="Live scoreboard"
      aria-live="polite"
    >
      <div className="sb-meta">
        <div className="sb-meta-left">
          <span className="sb-badge">
            {scorecard.status === 'completed'
              ? 'FINAL'
              : `INN ${scorecard.currentInnings} · ${scorecard.format}`}
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <MapPin size={12} aria-hidden="true" />
            {scorecard.venue}
          </span>
          {scorecard.cycle > 1 && <span className="sb-badge">Match #{scorecard.cycle}</span>}
        </div>
        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          {connectedFans > 0 && (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Users size={12} aria-hidden="true" />
              {connectedFans} watching
            </span>
          )}
          <span className="sb-badge" title="Latest monotonic ball sequence number">
            seq #{scorecard.lastSeq}
          </span>
        </div>
      </div>

      <div className="sb-main">
        <div className="sb-team-row">
          <div
            className="team-monogram"
            style={{
              background: `linear-gradient(135deg, ${battingTeamObj?.color || '#10b981'}, #0b1914)`,
            }}
            aria-hidden="true"
          >
            {battingTeamObj?.code}
          </div>
          <div>
            <div className="sb-team-name">
              {battingTeamObj?.name} vs {bowlingTeamObj?.code}
              {scorecard.currentInnings === 2 && scorecard.innings1 && (
                <span style={{ color: 'var(--text-dim)', marginLeft: 8 }}>
                  ({scorecard.innings1.battingTeam} {scorecard.innings1.runs}/
                  {scorecard.innings1.wickets})
                </span>
              )}
            </div>
            <div className="sb-score">
              <span>
                {scorecard.runs}/{scorecard.wickets}
              </span>
              <span className="sb-overs">
                ({scorecard.overs} / {scorecard.totalOvers} ov)
              </span>
            </div>
          </div>
        </div>

        <div className="sb-rates">
          <div className="rate-box">
            <div className="rate-label">CRR</div>
            <div className="rate-val">{Number(scorecard.runRate || 0).toFixed(2)}</div>
          </div>
          {isChase && !hasResult && (
            <>
              <div className="rate-box">
                <div className="rate-label">Target</div>
                <div className="rate-val" style={{ color: 'var(--amber)' }}>
                  {scorecard.target}
                </div>
              </div>
              <div className="rate-box">
                <div className="rate-label">RRR</div>
                <div className="rate-val" style={{ color: 'var(--sky)' }}>
                  {Number(scorecard.requiredRunRate || 0).toFixed(2)}
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {hasResult ? (
        <div className="sb-status-line result">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Trophy size={15} aria-hidden="true" />
            {scorecard.resultText}
          </span>
          <span style={{ fontSize: '0.74rem', opacity: 0.9 }}>Next demo match starts shortly</span>
        </div>
      ) : isChase ? (
        <div className="sb-status-line">
          <span>
            {battingTeamObj?.code} needs <strong>{scorecard.runsNeeded}</strong> runs from{' '}
            <strong>{scorecard.ballsRemaining}</strong> legal balls
          </span>
        </div>
      ) : (
        <div className="sb-status-line" style={{ background: 'rgba(255,255,255,0.03)', color: 'var(--text-muted)', borderColor: 'var(--border)' }}>
          <span>{scorecard.tossText}</span>
        </div>
      )}

      {/* Crease */}
      {(scorecard.activeBatters?.length > 0 || scorecard.currentBowler) && (
        <div className="sb-crease">
          <div className="crease-group">
            <div className="crease-title">At the Crease</div>
            {scorecard.activeBatters?.length > 0 ? (
              scorecard.activeBatters.map((b) => (
                <div className="crease-row" key={b.name}>
                  <span className="crease-name">
                    {b.name}
                    {b.name === scorecard.strikerName ? ' *' : ''}
                  </span>
                  <span className="crease-stat">
                    <strong>{b.runs}</strong> ({b.balls}) · {b.fours}×4 {b.sixes}×6
                  </span>
                </div>
              ))
            ) : (
              <div className="crease-stat">Waiting for first delivery...</div>
            )}
          </div>
          <div className="crease-group">
            <div className="crease-title">Current Bowler</div>
            {scorecard.currentBowler ? (
              <div className="crease-row">
                <span className="crease-name">{scorecard.currentBowler.name}</span>
                <span className="crease-stat">
                  <strong>
                    {scorecard.currentBowler.wickets}-{scorecard.currentBowler.runs}
                  </strong>{' '}
                  ({scorecard.currentBowler.overs}) · Econ {scorecard.currentBowler.economy}
                </span>
              </div>
            ) : (
              <div className="crease-stat">—</div>
            )}
          </div>
        </div>
      )}

      {/* This over */}
            {/* Innings Analytics */}
      {scorecard[scorecard.currentInnings === 2 ? 'innings2' : 'innings1']?.analytics && (
        <div className="sb-rates">
          <div className="rate-box">
            <div className="rate-label">Dot Ball %</div>
            <div className="rate-val">
              {scorecard[scorecard.currentInnings === 2 ? 'innings2' : 'innings1'].analytics.dotBallPercentage}%
            </div>
          </div>

          <div className="rate-box">
            <div className="rate-label">Boundary %</div>
            <div className="rate-val">
              {scorecard[scorecard.currentInnings === 2 ? 'innings2' : 'innings1'].analytics.boundaryPercentage}%
            </div>
          </div>

          <div className="rate-box">
            <div className="rate-label">Dot Balls</div>
            <div className="rate-val">
              {scorecard[scorecard.currentInnings === 2 ? 'innings2' : 'innings1'].analytics.dotBalls}
            </div>
          </div>

          <div className="rate-box">
            <div className="rate-label">Boundary Runs</div>
            <div className="rate-val">
              {scorecard[scorecard.currentInnings === 2 ? 'innings2' : 'innings1'].analytics.boundaryRuns}
            </div>
          </div>
        </div>
      )} 

       <div className="this-over-row">
        <span className="this-over-label">Over {scorecard.currentOver}</span>
        <div className="ball-strip" aria-label="Deliveries in current over">
          {scorecard.thisOver?.length > 0 ? (
            scorecard.thisOver.map((b) => (
              <span
                key={b.seq}
                className={`ball-pill ${getBallPillClass(b)}`}
                title={`Seq #${b.seq}`}
              >
                {formatBallLabel(b)}
              </span>
            ))
          ) : (
            <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
              New over ready — place your prediction!
            </span>
          )}
        </div>
      </div>

      {/* Latest AI Innings Summary (G2) */}
      {latestSummary && (
        <div className="summary-card" style={{ marginTop: 12 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              fontSize: '0.78rem',
              fontWeight: 700,
              color: '#ddd6fe',
            }}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Sparkles size={13} aria-hidden="true" />
              Innings {latestSummary.innings} AI Summary · {latestSummary.battingTeam}{' '}
              {latestSummary.scoreStr}
            </span>
            <span className="ai-tag">{latestSummary.source}</span>
          </div>
          <ul>
            {latestSummary.highlights.map((h, i) => (
              <li key={i}>{h}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
