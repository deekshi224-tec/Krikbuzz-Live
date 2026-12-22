import React, { useEffect, useRef, useState } from 'react';
import { MessageSquare, Send, ShieldAlert } from 'lucide-react';
import { api } from '../api.js';

const QUICK_CHIPS = ['What a shot! 🔥', 'SIX incoming! 💥', 'Huge wicket! 🎯', 'Tight bowling 👏'];

export default function FanChat({ matchId, messages, user, onRequireAuth, onMessageSent }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [errorKind, setErrorKind] = useState('');
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages.length]);

  async function sendText(raw) {
    const clean = raw.trim();
    if (!clean) return;
    if (!user) {
      onRequireAuth();
      return;
    }

    setError('');
    setErrorKind('');
    setSending(true);
    try {
      const res = await api.sendChat(matchId, clean);
      setText('');
      onMessageSent?.(res.message);
    } catch (err) {
      if (err.status === 422) {
        setErrorKind('moderation');
        setError(`Blocked by AI moderation: ${err.data?.reason || 'Abusive content is not allowed.'}`);
      } else if (err.status === 429) {
        setErrorKind('ratelimit');
        setError(err.message);
      } else {
        setErrorKind('generic');
        setError(err.message);
      }
    } finally {
      setSending(false);
    }
  }

  function handleSubmit(e) {
    e.preventDefault();
    sendText(text);
  }

  return (
    <section className="card" aria-label="Live fan chat">
      <div className="card-header">
        <div>
          <div className="card-title">
            <MessageSquare size={15} color="#38bdf8" aria-hidden="true" />
            Fan Chat
          </div>
          <div className="card-subtitle">AI moderated · 5 msgs / 10s limit</div>
        </div>
        <span className="sb-badge">{messages.length}</span>
      </div>

      <div className="chat-messages" role="log" aria-live="polite">
        {messages.length === 0 ? (
          <div className="empty-state" style={{ padding: '24px 10px' }}>
            Quiet in the stands! Kick off the match banter.
          </div>
        ) : (
          messages.map((m) => {
            const mine = user && m.userId === user.id;
            const time = new Date(m.createdAt).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            });
            return (
              <div key={m.id} className={`chat-msg ${mine ? 'mine' : ''}`}>
                <div className="chat-msg-head">
                  <span className="chat-author">{m.userName}</span>
                  {m.userRole === 'admin' && <span className="role-badge">Admin</span>}
                  <span className="chat-time">{time}</span>
                </div>
                <div>{m.text}</div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div style={{ padding: '0 12px 6px' }}>
          <div className="alert-error" role="alert" style={{ marginBottom: 0, display: 'flex', gap: 6, alignItems: 'center' }}>
            <ShieldAlert size={14} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span>
              {errorKind === 'moderation' && <strong>Moderation: </strong>}
              {error}
            </span>
          </div>
        </div>
      )}

      <div className="reaction-strip">
        {QUICK_CHIPS.map((chip) => (
          <button
            key={chip}
            type="button"
            className="chip"
            disabled={sending}
            onClick={() => sendText(chip)}
          >
            {chip}
          </button>
        ))}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <label htmlFor={`chat-input-${matchId}`} className="sr-only">
          Send a chat message
        </label>
        <input
          id={`chat-input-${matchId}`}
          type="text"
          className="text-input"
          value={text}
          maxLength={280}
          onChange={(e) => setText(e.target.value)}
          placeholder={user ? 'Cheer, react, banter...' : 'Sign in to join fan chat...'}
        />
        <button type="submit" className="btn btn-primary btn-sm" disabled={sending} aria-label="Send message">
          <Send size={14} aria-hidden="true" />
        </button>
      </form>
    </section>
  );
}
