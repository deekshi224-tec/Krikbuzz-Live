import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BellOff,
  ClipboardList,
  LogOut,
  MessageSquare,
  Radio,
  Sparkles,
  Target,
  WifiOff,
  X,
} from 'lucide-react';
import {
  api,
  cacheMatchSnapshot,
  clearAuth,
  getStoredToken,
  getStoredUser,
  readCachedMatchSnapshot,
} from './api.js';
import { useMatchSocket } from './useMatchSocket.js';
import Scoreboard from './components/Scoreboard.jsx';
import BallFeed from './components/BallFeed.jsx';
import Predictions from './components/Predictions.jsx';
import FanChat from './components/FanChat.jsx';
import AskMatch from './components/AskMatch.jsx';
import ScorecardTab from './components/ScorecardTab.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import AuthModal from './components/AuthModal.jsx';

function playWicketTone() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(220, ctx.currentTime + 0.25);
    gain.gain.setValueAtTime(0.12, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.35);
  } catch {}
}

export default function App() {
  const [matches, setMatches] = useState([]);
  const [matchId, setMatchId] = useState('demo');
  const [scorecard, setScorecard] = useState(null);
  const [balls, setBalls] = useState([]);
  const [summaries, setSummaries] = useState([]);
  const [chatMessages, setChatMessages] = useState([]);
  const [leaderboard, setLeaderboard] = useState([]);
  const [myPredictions, setMyPredictions] = useState([]);
  const [activeTab, setActiveTab] = useState('feed'); // 'feed' | 'scorecard' | 'ask' | 'predict' | 'chat'
  const [user, setUser] = useState(() => getStoredUser());
  const [showAuth, setShowAuth] = useState(false);
  const [offlineFallback, setOfflineFallback] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [flashKind, setFlashKind] = useState('');
  const [wicketBanner, setWicketBanner] = useState(null);
  const [wicketAlerts, setWicketAlerts] = useState(() => {
    try {
      return localStorage.getItem('krikbuzz_wicket_alerts') === '1';
    } catch {
      return false;
    }
  });
  const [initialSeq, setInitialSeq] = useState(0);
  const flashTimerRef = useRef(null);
  const wicketTimerRef = useRef(null);

  // Validate saved session on load
  useEffect(() => {
    if (!getStoredToken()) return;
    api
      .me()
      .then((res) => setUser(res.user))
      .catch(() => {
        clearAuth();
        setUser(null);
      });
  }, []);

  // Load match list
  const loadMatches = useCallback(async () => {
    try {
      const data = await api.listMatches();
      setMatches(data.matches || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadMatches();
    const id = setInterval(loadMatches, 15_000);
    return () => clearInterval(id);
  }, [loadMatches]);

  // Load selected match snapshot + balls + chat + leaderboard
  useEffect(() => {
    let cancelled = false;
    setLoadError('');
    setOfflineFallback(false);

    async function load() {
      try {
        const [matchData, ballsData, chatData, lbData] = await Promise.all([
          api.getMatch(matchId),
          api.getBalls(matchId, 0),
          api.getChat(matchId, 50),
          api.getLeaderboard(matchId),
        ]);
        if (cancelled) return;

        const latestBalls = (ballsData.balls || []).slice(-60);
        setScorecard(matchData.scorecard);
        setBalls(latestBalls);
        setSummaries(matchData.summaries || []);
        setChatMessages(chatData.messages || []);
        setLeaderboard(lbData.leaderboard || []);
        setInitialSeq(matchData.match?.lastSeq || 0);

        cacheMatchSnapshot(matchId, {
          scorecard: matchData.scorecard,
          balls: latestBalls,
          summaries: matchData.summaries || [],
          leaderboard: lbData.leaderboard || [],
        });
      } catch (err) {
        if (cancelled) return;
        const cached = readCachedMatchSnapshot(matchId);
        if (cached) {
          setScorecard(cached.scorecard);
          setBalls(cached.balls || []);
          setSummaries(cached.summaries || []);
          setLeaderboard(cached.leaderboard || []);
          setOfflineFallback(true);
        } else {
          setLoadError(err.message || 'Unable to connect to match server.');
        }
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [matchId]);

  // Load user's predictions
  const refreshMyPredictions = useCallback(async () => {
    if (!user) {
      setMyPredictions([]);
      return;
    }
    try {
      const data = await api.getMyPredictions(matchId);
      setMyPredictions(data.predictions || []);
    } catch {}
  }, [matchId, user]);

  useEffect(() => {
    refreshMyPredictions();
  }, [refreshMyPredictions]);

  const fireWicketNotification = useCallback(
    (event) => {
      setWicketBanner(event);
      if (wicketTimerRef.current) clearTimeout(wicketTimerRef.current);
      wicketTimerRef.current = setTimeout(() => setWicketBanner(null), 5500);

      if (!wicketAlerts) return;
      playWicketTone();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        const title = `WICKET! ${event.battingTeam} ${event.score}`;
        const body = `${event.batsman} out (${event.wicketType}) b ${event.bowler} in ${event.overs} ov`;
        if (navigator.serviceWorker?.controller) {
          navigator.serviceWorker.ready
            .then((reg) =>
              reg.showNotification(title, {
                body,
                icon: '/icon.svg',
                tag: `wicket-${event.seq}`,
              })
            )
            .catch(() => {});
        } else {
          try {
            new Notification(title, { body, icon: '/icon.svg' });
          } catch {}
        }
      }
    },
    [wicketAlerts]
  );

  // Real-time WebSocket event handler
  const handleSocketEvent = useCallback(
    (msg) => {
      if (msg.type === 'ball') {
        setOfflineFallback(false);
        setBalls((prev) => {
          if (prev.some((b) => b.seq === msg.seq)) return prev;
          const next = [...prev, msg].slice(-80);
          return next;
        });
        if (msg.scorecard) {
          setScorecard(msg.scorecard);
          cacheMatchSnapshot(matchId, {
            scorecard: msg.scorecard,
            summaries: msg.scorecard.summaries || [],
          });
        }
        // Keep match chip scores fresh
        setMatches((prev) =>
          prev.map((m) =>
            m.id === msg.matchId
              ? {
                  ...m,
                  runs: msg.totalRuns,
                  wickets: msg.totalWickets,
                  overs: msg.overs,
                  battingTeam: msg.battingTeam,
                  lastSeq: msg.seq,
                }
              : m
          )
        );
        if (!msg.replay && (msg.runsBatter === 6 || msg.wicket)) {
          setFlashKind(msg.wicket ? 'wicket' : 'six');
          if (flashTimerRef.current) clearTimeout(flashTimerRef.current);
          flashTimerRef.current = setTimeout(() => setFlashKind(''), 850);
        }
      } else if (msg.type === 'ball_commentary') {
        setBalls((prev) =>
          prev.map((b) =>
            b.seq === msg.seq
              ? { ...b, commentary: msg.commentary, commentarySource: msg.commentarySource || 'ai' }
              : b
          )
        );
      } else if (msg.type === 'chat' && msg.message) {
        setChatMessages((prev) => {
          if (prev.some((c) => c.id === msg.message.id)) return prev;
          return [...prev.slice(-99), msg.message];
        });
      } else if (msg.type === 'leaderboard') {
        if (Array.isArray(msg.leaderboard)) {
          setLeaderboard(msg.leaderboard);
        }
        refreshMyPredictions();
      } else if (msg.type === 'wicket') {
        fireWicketNotification(msg);
      } else if (msg.type === 'innings_summary' && msg.summary) {
        setSummaries((prev) => {
          const filtered = prev.filter((s) => s.id !== msg.summary.id);
          return [...filtered, msg.summary].sort((a, b) => a.innings - b.innings);
        });
      } else if (msg.type === 'match_reset') {
        setScorecard(msg.scorecard);
        setSummaries([]);
        refreshMyPredictions();
      } else if (msg.type === 'status') {
        setScorecard((prev) =>
          prev ? { ...prev, status: msg.status, autoSimulate: msg.autoSimulate } : prev
        );
      }
    },
    [matchId, fireWicketNotification, refreshMyPredictions]
  );

  const { status: wsStatus, connectedFans, replayedCount } = useMatchSocket({
    matchId,
    initialSeq,
    onEvent: handleSocketEvent,
  });

  async function toggleWicketAlerts() {
    const next = !wicketAlerts;
    if (next && typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        await Notification.requestPermission();
      } catch {}
    }
    setWicketAlerts(next);
    try {
      localStorage.setItem('krikbuzz_wicket_alerts', next ? '1' : '0');
    } catch {}
  }

  function handleLogout() {
    clearAuth();
    setUser(null);
    setMyPredictions([]);
  }

  const statusPillClass =
    wsStatus === 'live' ? 'live' : wsStatus === 'offline' ? 'offline' : 'reconnecting';
  const statusLabel =
    wsStatus === 'live'
      ? 'Live'
      : wsStatus === 'offline'
        ? 'Offline'
        : wsStatus === 'reconnecting'
          ? 'Syncing'
          : 'Connecting';

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              <Activity size={19} color="#ecfdf5" strokeWidth={2.5} />
            </div>
            <div>
              <div className="brand-title">
                Krikbuzz <span>Live</span>
              </div>
            </div>
            <span className={`status-pill ${statusPillClass}`} aria-live="polite">
              <span className="pulse-dot" aria-hidden="true" />
              {statusLabel}
            </span>
          </div>

          <div className="topbar-actions">
            <button
              type="button"
              className={`icon-btn ${wicketAlerts ? 'active' : ''}`}
              onClick={toggleWicketAlerts}
              title={wicketAlerts ? 'Wicket push alerts enabled' : 'Enable wicket push alerts'}
              aria-label={wicketAlerts ? 'Disable wicket alerts' : 'Enable wicket alerts'}
              aria-pressed={wicketAlerts}
            >
              {wicketAlerts ? <Bell size={16} /> : <BellOff size={16} />}
            </button>

            {user ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div className="user-chip">
                  <span className="avatar" aria-hidden="true">
                    {user.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="hide-xs">{user.name.split(' ')[0]}</span>
                  {user.role === 'admin' && <span className="role-badge">Admin</span>}
                </div>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={handleLogout}
                  title="Log out"
                  aria-label="Log out"
                >
                  <LogOut size={15} />
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setShowAuth(true)}>
                Sign in
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="container">
        {/* Match Switcher */}
        {matches.length > 0 && (
          <nav className="match-strip" aria-label="Live matches">
            {matches.map((m) => (
              <button
                key={m.id}
                type="button"
                className={`match-chip ${m.id === matchId ? 'selected' : ''}`}
                onClick={() => setMatchId(m.id)}
              >
                <span style={{ fontWeight: 700 }}>{m.shortTitle}</span>
                <span className="match-chip-score">
                  {m.battingTeam} {m.runs}/{m.wickets} ({m.overs})
                </span>
              </button>
            ))}
          </nav>
        )}

        {/* Offline Cached Banner (PWA bonus) */}
        {(offlineFallback || wsStatus === 'offline') && (
          <div className="banner offline" role="status">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <WifiOff size={15} aria-hidden="true" />
              You&apos;re offline — showing cached scorecard. Missed balls will auto-replay when back online.
            </span>
          </div>
        )}

        {/* Load Error */}
        {loadError && (
          <div className="banner offline" role="alert">
            <span>{loadError}</span>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => window.location.reload()}>
              Retry
            </button>
          </div>
        )}

        {/* Live Wicket Alert Toast */}
        {wicketBanner && (
          <div className="banner wicket" role="alert">
            <span>
              <strong>WICKET!</strong> {wicketBanner.batsman} ({wicketBanner.wicketType}) b{' '}
              {wicketBanner.bowler} — {wicketBanner.battingTeam} {wicketBanner.score} ({wicketBanner.overs} ov)
            </span>
            <button
              type="button"
              className="icon-btn"
              style={{ width: 26, height: 26, background: 'transparent', borderColor: 'rgba(255,255,255,0.25)' }}
              onClick={() => setWicketBanner(null)}
              aria-label="Dismiss wicket alert"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {/* Live Scoreboard Hero */}
        <Scoreboard
          scorecard={scorecard}
          connectedFans={connectedFans}
          flashKind={flashKind}
          summaries={summaries}
        />

        {/* Admin Controls (only visible to admin role; strictly enforced server-side too) */}
        {user?.role === 'admin' && (
          <AdminPanel matchId={matchId} autoSimulate={scorecard?.autoSimulate} />
        )}

        {/* Main Workspace Grid (Desktop Split / Mobile Tabs) */}
        <div className="workspace-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
            {/* Tab Bar */}
            <div className="tabs" role="tablist" aria-label="Match centre sections">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'feed'}
                className={`tab-btn ${activeTab === 'feed' ? 'active' : ''}`}
                onClick={() => setActiveTab('feed')}
              >
                <Radio size={14} aria-hidden="true" /> Live Feed
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'ask'}
                className={`tab-btn ${activeTab === 'ask' ? 'active' : ''}`}
                onClick={() => setActiveTab('ask')}
              >
                <Sparkles size={14} aria-hidden="true" /> Ask Match AI
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'scorecard'}
                className={`tab-btn ${activeTab === 'scorecard' ? 'active' : ''}`}
                onClick={() => setActiveTab('scorecard')}
              >
                <ClipboardList size={14} aria-hidden="true" /> Scorecard
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'predict'}
                className={`tab-btn ${activeTab === 'predict' ? 'active' : ''}`}
                onClick={() => setActiveTab('predict')}
              >
                <Target size={14} aria-hidden="true" /> Predict
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'chat'}
                className={`tab-btn ${activeTab === 'chat' ? 'active' : ''}`}
                onClick={() => setActiveTab('chat')}
              >
                <MessageSquare size={14} aria-hidden="true" /> Chat
              </button>
            </div>

            {activeTab === 'feed' && <BallFeed balls={balls} replayedCount={replayedCount} />}
            {activeTab === 'ask' && <AskMatch matchId={matchId} />}
            {activeTab === 'scorecard' && <ScorecardTab scorecard={scorecard} summaries={summaries} />}
            {activeTab === 'predict' && (
              <Predictions
                matchId={matchId}
                scorecard={scorecard}
                user={user}
                onRequireAuth={() => setShowAuth(true)}
                myPredictions={myPredictions}
                leaderboard={leaderboard}
                onPredictionCreated={(p) => setMyPredictions((prev) => [p, ...prev])}
              />
            )}
            {activeTab === 'chat' && (
              <FanChat
                matchId={matchId}
                messages={chatMessages}
                user={user}
                onRequireAuth={() => setShowAuth(true)}
                onMessageSent={(m) =>
                  setChatMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))
                }
              />
            )}
          </div>

          {/* Desktop Persistent Right Rail */}
          <aside className="right-rail" aria-label="Predictions and live fan chat">
            <Predictions
              matchId={matchId}
              scorecard={scorecard}
              user={user}
              onRequireAuth={() => setShowAuth(true)}
              myPredictions={myPredictions}
              leaderboard={leaderboard}
              onPredictionCreated={(p) => setMyPredictions((prev) => [p, ...prev])}
            />
            <FanChat
              matchId={matchId}
              messages={chatMessages}
              user={user}
              onRequireAuth={() => setShowAuth(true)}
              onMessageSent={(m) =>
                setChatMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]))
              }
            />
          </aside>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="mobile-bottom-nav" aria-label="Mobile match centre navigation">
        {[
          { key: 'feed', label: 'Feed', Icon: Radio },
          { key: 'predict', label: 'Predict', Icon: Target },
          { key: 'chat', label: 'Chat', Icon: MessageSquare },
          { key: 'ask', label: 'Ask AI', Icon: Sparkles },
          { key: 'scorecard', label: 'Card', Icon: ClipboardList },
        ].map(({ key, label, Icon }) => (
          <button
            key={key}
            type="button"
            className={`mob-nav-btn ${activeTab === key ? 'active' : ''}`}
            onClick={() => setActiveTab(key)}
            aria-current={activeTab === key ? 'page' : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      {showAuth && (
        <AuthModal onClose={() => setShowAuth(false)} onAuthenticated={(u) => setUser(u)} />
      )}
    </div>
  );
}
