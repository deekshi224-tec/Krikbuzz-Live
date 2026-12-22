import React from 'react';
import { Radio, Sparkles } from 'lucide-react';
import { formatBallLabel, getBallPillClass } from './Scoreboard.jsx';

export default function BallFeed({ balls, replayedCount }) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  return (
    <section className="card" aria-label="Ball-by-ball commentary feed">
      <div className="card-header">
        <div>
          <div className="card-title">
            <Radio size={15} color="#10b981" aria-hidden="true" />
            Ball-by-Ball Commentary
          </div>
          <div className="card-subtitle">
            Grounded commentary streamed live in under 1 second
          </div>
        </div>
        {replayedCount > 0 && (
          <span className="sb-badge" style={{ color: '#6ee7b7', borderColor: 'rgba(16,185,129,0.4)' }}>
            Synced {replayedCount} missed
          </span>
        )}
      </div>

      {ordered.length === 0 ? (
        <div className="empty-state">
          Waiting for the first delivery to land... Every ball will appear here instantaneously.
        </div>
      ) : (
        <div className="feed-list" role="log" aria-live="polite" aria-relevant="additions">
          {ordered.map((ball) => {
            const isBoundary = ball.runsBatter === 4 || ball.runsBatter === 6;
            const rowClass = ball.wicket ? 'wicket' : isBoundary ? 'boundary' : '';
            const overLabel =
              ball.ballInOver !== undefined ? `${Math.max(0, ball.over - 1)}.${ball.ballInOver}` : ball.overs;

            return (
              <article key={ball.seq} className={`feed-item ${rowClass}`}>
                <div className="feed-over" aria-label={`Over ${overLabel}`}>
                  {overLabel}
                </div>
                <span className={`ball-pill ${getBallPillClass(ball)}`} aria-label={`Result ${formatBallLabel(ball)}`}>
                  {formatBallLabel(ball)}
                </span>
                <div>
                  <div className="feed-text">{ball.commentary}</div>
                  <div className="feed-meta">
                    <span>
                      {ball.bowler} to {ball.batsman}
                    </span>
                    <span>
                      {ball.battingTeam} {ball.totalRuns}/{ball.totalWickets}
                    </span>
                    <span>#{ball.seq}</span>
                    {ball.commentarySource === 'ai' && (
                      <span className="ai-tag">
                        <Sparkles size={10} aria-hidden="true" /> AI
                      </span>
                    )}
                    {ball.replay && <span className="replay-tag">replayed</span>}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
