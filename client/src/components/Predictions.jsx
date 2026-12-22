import React, { useState } from 'react';
import { Award, Lock, Target, Trophy } from 'lucide-react';
import { api } from '../api.js';

const BUCKETS = [
  { value: '0-5', label: 'Tight over' },
  { value: '6-10', label: 'Steady' },
  { value: '11+', label: 'Big over!' },
];

export default function Predictions({
  matchId,
  scorecard,
  user,
  onRequireAuth,
  myPredictions,
  leaderboard,
  onPredictionCreated,
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const nextOver = scorecard?.nextPredictableOver || null;
  const activeCycle = scorecard?.cycle;

  const existingForNext = nextOver
    ? myPredictions.find(
        (p) =>
          p.cycle === activeCycle &&
          p.innings === nextOver.innings &&
          p.over === nextOver.over
      )
    : null;

  async function handlePredict(bucket) {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (!nextOver) return;
    setError('');
    setSuccess('');
    setSubmitting(true);
    try {
      const res = await api.submitPrediction(matchId, {
        innings: nextOver.innings,
        over: nextOver.over,
        bucket,
      });
      setSuccess(`Locked! Predicted ${bucket} runs for Inn ${nextOver.innings}, Over ${nextOver.over}.`);
      onPredictionCreated?.(res.prediction);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Predictor card */}
      <section className="card" aria-label="Over runs prediction">
        <div className="card-header">
          <div>
            <div className="card-title">
              <Target size={15} color="#f59e0b" aria-hidden="true" />
              Predict Next Over
            </div>
            <div className="card-subtitle">10 pts exact · 3 pts adjacent bucket</div>
          </div>
          {nextOver && (
            <span className="sb-badge" style={{ color: '#fcd34d', borderColor: 'rgba(245,158,11,0.4)' }}>
              Inn {nextOver.innings} · Over {nextOver.over}
            </span>
          )}
        </div>
        <div className="card-body">
          {error && (
            <div className="alert-error" role="alert">
              {error}
            </div>
          )}
          {success && (
            <div className="alert-success" role="status">
              {success}
            </div>
          )}

          {!nextOver ? (
            <div className="empty-state" style={{ padding: '14px 8px' }}>
              <Lock size={18} style={{ marginBottom: 6 }} aria-hidden="true" />
              <div>No upcoming overs open right now. Next match starts shortly!</div>
            </div>
          ) : existingForNext ? (
            <div
              style={{
                padding: '12px',
                borderRadius: 10,
                background: 'var(--emerald-soft)',
                border: '1px solid rgba(16,185,129,0.35)',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <span>
                Your pick for Inn {nextOver.innings}, Over {nextOver.over}:{' '}
                <strong>{existingForNext.bucket} runs</strong>
              </span>
              <span className="sb-badge" style={{ color: '#6ee7b7' }}>
                {existingForNext.status === 'scored' ? `+${existingForNext.points} pts` : 'Pending'}
              </span>
            </div>
          ) : (
            <>
              <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                How many total runs will be scored in{' '}
                <strong style={{ color: 'var(--text)' }}>
                  Innings {nextOver.innings}, Over {nextOver.over}
                </strong>
                ?
              </div>
              <div className="bucket-grid">
                {BUCKETS.map((b) => (
                  <button
                    key={b.value}
                    type="button"
                    className="bucket-btn"
                    disabled={submitting}
                    onClick={() => handlePredict(b.value)}
                  >
                    <span className="bucket-range">{b.value}</span>
                    <span className="bucket-label">{b.label}</span>
                  </button>
                ))}
              </div>
              {!user && (
                <div style={{ marginTop: 8, fontSize: '0.75rem', color: 'var(--text-dim)', textAlign: 'center' }}>
                  Sign in to lock your prediction and climb the leaderboard.
                </div>
              )}
            </>
          )}

          {/* Recent picks */}
          {user && myPredictions.length > 0 && (
            <div style={{ marginTop: 14, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              <div className="crease-title" style={{ marginBottom: 6 }}>
                Your Recent Picks
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                {myPredictions.slice(0, 4).map((p) => (
                  <div
                    key={p.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: '0.78rem',
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span>
                      Inn {p.innings} · Ov {p.over} — <strong style={{ color: 'var(--text)' }}>{p.bucket}</strong>
                      {p.status === 'scored' && ` (actual: ${p.actualRuns})`}
                    </span>
                    <span
                      style={{
                        fontWeight: 700,
                        color:
                          p.status !== 'scored'
                            ? 'var(--text-dim)'
                            : p.points === 10
                              ? 'var(--emerald)'
                              : p.points === 3
                                ? 'var(--amber)'
                                : 'var(--crimson)',
                      }}
                    >
                      {p.status === 'scored' ? `+${p.points} pts` : 'Open'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Leaderboard card */}
      <section className="card" aria-label="Live prediction leaderboard">
        <div className="card-header">
          <div className="card-title">
            <Trophy size={15} color="#f59e0b" aria-hidden="true" />
            Live Leaderboard
          </div>
          <span className="card-subtitle">
            <Award size={12} style={{ verticalAlign: -2, marginRight: 3 }} aria-hidden="true" />
            Top Predictors
          </span>
        </div>
        <div className="card-body" style={{ padding: 10 }}>
          {leaderboard.length === 0 ? (
            <div className="empty-state" style={{ padding: '16px 8px' }}>
              No predictions scored yet. Be the first on the board!
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {leaderboard.slice(0, 10).map((entry) => {
                const isMe = user && entry.userId === user.id;
                const rankClass = entry.rank === 1 ? 'r1' : entry.rank === 2 ? 'r2' : entry.rank === 3 ? 'r3' : '';
                return (
                  <div key={entry.userId} className={`leaderboard-row ${isMe ? 'me' : ''}`}>
                    <span className={`rank-badge ${rankClass}`}>{entry.rank}</span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {entry.name}
                        {isMe ? ' (You)' : ''}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>
                        {entry.exactHits} exact · {entry.closeHits} close · {entry.totalPredictions} picks
                      </div>
                    </div>
                    <span className="pts">{entry.points} pts</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
