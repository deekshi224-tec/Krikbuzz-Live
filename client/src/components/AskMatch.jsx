import React, { useRef, useState } from 'react';
import { Mic, MicOff, Send, ShieldCheck, Sparkles, Volume2, VolumeX } from 'lucide-react';
import { api } from '../api.js';

const SUGGESTED = [
  'Who is the top scorer?',
  'Who took the most wickets?',
  'What is the current run rate?',
  'How many sixes and fours so far?',
  'What happened in over 1?',
  'What is the weather forecast?',
];

export default function AskMatch({ matchId }) {
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const [listening, setListening] = useState(false);
  const [speakOut, setSpeakOut] = useState(false);
  const recognitionRef = useRef(null);

  const SpeechRecognition =
    typeof window !== 'undefined'
      ? window.SpeechRecognition || window.webkitSpeechRecognition
      : null;

  function speak(text) {
    if (!speakOut || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1.04;
      window.speechSynthesis.speak(utter);
    } catch {}
  }

  async function ask(raw) {
    const clean = raw.trim();
    if (!clean || loading) return;
    setError('');
    setLoading(true);
    setQuestion('');
    setHistory((prev) => [...prev, { id: `q-${Date.now()}`, role: 'q', text: clean }]);

    try {
      const res = await api.askMatch(matchId, clean);
      setHistory((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'a',
          text: res.answer,
          refused: res.refused,
          source: res.source,
          verifiedNumbers: res.verifiedNumbers,
          snapshot: res.snapshot,
        },
      ]);
      speak(res.answer);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function toggleVoice() {
    if (!SpeechRecognition) {
      setError('Voice input is not supported in this browser. Try Chrome or Edge.');
      return;
    }
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    setError('');
    const rec = new SpeechRecognition();
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const transcript = Array.from(event.results)
        .map((r) => r[0]?.transcript || '')
        .join('');
      setQuestion(transcript);
      if (event.results[event.results.length - 1]?.isFinal) {
        setListening(false);
        if (transcript.trim()) ask(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setError('Could not capture voice input. Please try again.');
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }

  return (
    <section className="card" aria-label="Ask the match AI analyst">
      <div className="card-header">
        <div>
          <div className="card-title">
            <Sparkles size={15} color="#a78bfa" aria-hidden="true" />
            Ask the Match
          </div>
          <div className="card-subtitle">
            Grounded strictly in stored ball data · refuses unanswerable questions
          </div>
        </div>
        <button
          type="button"
          className={`icon-btn ${speakOut ? 'active' : ''}`}
          onClick={() => setSpeakOut((s) => !s)}
          title={speakOut ? 'Read answers aloud: ON' : 'Read answers aloud: OFF'}
          aria-pressed={speakOut}
          aria-label="Toggle voice read-aloud"
        >
          {speakOut ? <Volume2 size={15} /> : <VolumeX size={15} />}
        </button>
      </div>

      <div className="card-body">
        <div className="reaction-strip" style={{ padding: 0, marginBottom: 12 }}>
          {SUGGESTED.map((s) => (
            <button key={s} type="button" className="chip" disabled={loading} onClick={() => ask(s)}>
              {s}
            </button>
          ))}
        </div>

        <div className="ask-thread" role="log" aria-live="polite">
          {history.length === 0 ? (
            <div className="empty-state" style={{ padding: '18px 8px' }}>
              <ShieldCheck size={22} color="#10b981" style={{ marginBottom: 6 }} aria-hidden="true" />
              <div>
                Ask any stat question by text or voice — every number is verified against the live
                SQLite ball ledger, and out-of-scope questions are honestly refused.
              </div>
            </div>
          ) : (
            history.map((item) => (
              <div
                key={item.id}
                className={`ask-bubble ${item.role} ${item.refused ? 'refused' : ''}`}
              >
                <div>{item.text}</div>
                {item.role === 'a' && (
                  <div className="ask-footer">
                    <span className="ai-tag">
                      <ShieldCheck size={10} aria-hidden="true" />
                      {item.refused ? 'Grounded refusal' : 'Verified data'}
                    </span>
                    <span>{item.source}</span>
                    {item.snapshot?.score && <span>at {item.snapshot.score}</span>}
                  </div>
                )}
              </div>
            ))
          )}
          {loading && (
            <div className="ask-bubble a" style={{ width: '65%' }}>
              <div className="skeleton" style={{ height: 14, width: '90%' }} />
            </div>
          )}
        </div>

        {error && (
          <div className="alert-error" role="alert">
            {error}
          </div>
        )}

        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask(question);
          }}
          style={{ display: 'flex', gap: 8 }}
        >
          <button
            type="button"
            className={`icon-btn ${listening ? 'active' : ''}`}
            style={{ width: 40, height: 40, flexShrink: 0 }}
            onClick={toggleVoice}
            title="Voice Ask the match"
            aria-label={listening ? 'Stop voice input' : 'Ask using voice'}
            aria-pressed={listening}
          >
            {listening ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
          <label htmlFor="ask-match-input" className="sr-only">
            Ask a question about the match
          </label>
          <input
            id="ask-match-input"
            type="text"
            className="text-input"
            value={question}
            maxLength={300}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder={listening ? 'Listening... speak your question' : 'Ask who scored most, best bowler, over 2...'}
          />
          <button type="submit" className="btn btn-primary" disabled={loading || !question.trim()}>
            <Send size={14} aria-hidden="true" />
            Ask
          </button>
        </form>
      </div>
    </section>
  );
}
