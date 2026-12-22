import React, { useState } from 'react';
import { FastForward, Pause, Play, RotateCcw, Shield } from 'lucide-react';
import { api } from '../api.js';

const OUTCOMES = ['0', '1', '2', '4', '6', 'W', 'WD', 'NB'];

export default function AdminPanel({ matchId, autoSimulate }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  async function run(payload, label) {
    setBusy(true);
    setMsg('');
    try {
      await api.simulate(matchId, payload);
      setMsg(label);
    } catch (err) {
      setMsg(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Admin simulator controls">
      <div className="card-header">
        <div className="card-title">
          <Shield size={15} color="#f59e0b" aria-hidden="true" />
          Admin Match Console
        </div>
        <span className="role-badge">Server-Enforced</span>
      </div>
      <div className="card-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={busy}
            onClick={() => run({ action: 'step' }, 'Simulated 1 ball')}
          >
            <FastForward size={13} /> +1 Ball
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => run({ count: 6 }, 'Simulated 6 balls')}
          >
            +6 Balls
          </button>
          {autoSimulate ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => run({ action: 'pause' }, 'Auto-simulator paused')}
            >
              <Pause size={13} /> Pause
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => run({ action: 'resume' }, 'Auto-simulator live')}
            >
              <Play size={13} /> Resume
            </button>
          )}
          <button
            type="button"
            className="btn btn-danger btn-sm"
            disabled={busy}
            onClick={() => run({ action: 'reset' }, 'Started new match cycle')}
          >
            <RotateCcw size={13} /> New Match
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)', marginRight: 4 }}>Force:</span>
          {OUTCOMES.map((o) => (
            <button
              key={o}
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => run({ outcome: o }, `Forced ${o}`)}
            >
              {o}
            </button>
          ))}
        </div>

        {msg && <div style={{ fontSize: '0.76rem', color: 'var(--emerald)' }}>{msg}</div>}
      </div>
    </section>
  );
}
