import React from 'react';
import { BarChart3, Sparkles } from 'lucide-react';

function InningsBlock({ title, inn, summary }) {
  if (!inn || (inn.legalBalls === 0 && inn.batting.length === 0)) {
    return null;
  }

  const maxOverRuns = Math.max(12, ...inn.oversSummary.map((o) => o.runs));

  return (
    <section className="card">
      <div className="card-header">
        <div>
          <div className="card-title">{title}</div>
          <div className="card-subtitle">
            {inn.runs}/{inn.wickets} in {inn.overs} ov · RR {inn.runRate} · Extras {inn.extras.total} (wd{' '}
            {inn.extras.wides}, nb {inn.extras.noballs}, b {inn.extras.byes}, lb {inn.extras.legbyes})
          </div>
        </div>
        <span className="sb-badge">
          {inn.fours}×4 · {inn.sixes}×6
        </span>
      </div>

      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {summary && (
          <div className="summary-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', fontWeight: 700, color: '#ddd6fe' }}>
              <Sparkles size={13} aria-hidden="true" /> AI Innings Highlights
            </div>
            <ul>
              {summary.highlights.map((h, idx) => (
                <li key={idx}>{h}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Batting table */}
        <div className="table-wrap">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Batter</th>
                <th className="num">R</th>
                <th className="num">B</th>
                <th className="num">4s</th>
                <th className="num">6s</th>
                <th className="num">SR</th>
              </tr>
            </thead>
            <tbody>
              {inn.batting.map((b) => (
                <tr key={b.name}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{b.name}</div>
                    <div style={{ fontSize: '0.7rem', color: b.out ? 'var(--text-dim)' : 'var(--emerald)' }}>
                      {b.dismissal}
                    </div>
                  </td>
                  <td className="num" style={{ fontWeight: 700 }}>
                    {b.runs}
                  </td>
                  <td className="num">{b.balls}</td>
                  <td className="num">{b.fours}</td>
                  <td className="num">{b.sixes}</td>
                  <td className="num">{b.strikeRate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Bowling table */}
        <div className="table-wrap">
          <table className="stats-table">
            <thead>
              <tr>
                <th>Bowler</th>
                <th className="num">O</th>
                <th className="num">R</th>
                <th className="num">W</th>
                <th className="num">Dots</th>
                <th className="num">Econ</th>
              </tr>
            </thead>
            <tbody>
              {inn.bowling.map((bw) => (
                <tr key={bw.name}>
                  <td style={{ fontWeight: 600 }}>{bw.name}</td>
                  <td className="num">{bw.overs}</td>
                  <td className="num">{bw.runs}</td>
                  <td className="num" style={{ fontWeight: 700, color: bw.wickets > 0 ? 'var(--amber)' : undefined }}>
                    {bw.wickets}
                  </td>
                  <td className="num">{bw.dots}</td>
                  <td className="num">{bw.economy}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Over-by-over mini bar chart */}
        {inn.oversSummary.length > 0 && (
          <div>
            <div className="crease-title" style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
              <BarChart3 size={12} aria-hidden="true" /> Runs per over
            </div>
            <div className="over-bars" role="img" aria-label="Bar chart of runs scored in each over">
              {inn.oversSummary.map((o) => {
                const pct = Math.max(8, Math.round((o.runs / maxOverRuns) * 100));
                return (
                  <div className="over-bar-col" key={o.over}>
                    <span style={{ fontSize: '0.7rem', fontWeight: 700, color: 'var(--text-muted)' }}>
                      {o.runs}
                      {o.wickets > 0 ? `/${o.wickets}w` : ''}
                    </span>
                    <div
                      className={`over-bar ${o.wickets > 0 ? 'has-wkt' : ''}`}
                      style={{ height: `${pct}%` }}
                      title={`Over ${o.over}: ${o.runs} runs, ${o.wickets} wickets`}
                    />
                    <span style={{ fontSize: '0.68rem', color: 'var(--text-dim)' }}>Ov {o.over}</span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Fall of wickets */}
        {inn.fallOfWickets.length > 0 && (
          <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', lineHeight: 1.55 }}>
            <strong style={{ color: 'var(--text)' }}>Fall of wickets: </strong>
            {inn.fallOfWickets
              .map((f) => `${f.wicketNumber}-${f.score} (${f.batter}, ${f.overs})`)
              .join(' · ')}
          </div>
        )}
      </div>
    </section>
  );
}

export default function ScorecardTab({ scorecard, summaries }) {
  if (!scorecard) return null;
  const s1 = summaries?.find((s) => s.innings === 1);
  const s2 = summaries?.find((s) => s.innings === 2);
  const hasAny = scorecard.innings1?.batting?.length > 0 || scorecard.innings2?.batting?.length > 0;

  if (!hasAny) {
    return (
      <section className="card">
        <div className="empty-state">Scorecard populates as soon as the first delivery is bowled.</div>
      </section>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <InningsBlock
        title={`${scorecard.innings2?.battingTeam || 'Innings 2'} — 2nd Innings`}
        inn={scorecard.innings2}
        summary={s2}
      />
      <InningsBlock
        title={`${scorecard.innings1?.battingTeam || 'Innings 1'} — 1st Innings`}
        inn={scorecard.innings1}
        summary={s1}
      />
    </div>
  );
}
