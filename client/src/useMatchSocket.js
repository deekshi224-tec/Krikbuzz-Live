import { useEffect, useRef, useState } from 'react';

/**
 * Manages the live WebSocket link for a match with automatic reconnect,
 * exponential backoff, seq tracking, and zero-gap replay (?matchId=&since=<seq>).
 */
export function useMatchSocket({ matchId, initialSeq = 0, onEvent }) {
  const [status, setStatus] = useState('connecting'); // 'live' | 'connecting' | 'reconnecting' | 'offline'
  const [connectedFans, setConnectedFans] = useState(0);
  const [replayedCount, setReplayedCount] = useState(0);
  const lastSeqRef = useRef(initialSeq);
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  useEffect(() => {
    lastSeqRef.current = initialSeq;
  }, [matchId]);

  useEffect(() => {
    if (initialSeq > lastSeqRef.current) {
      lastSeqRef.current = initialSeq;
    }
  }, [initialSeq]);

  useEffect(() => {
    if (!matchId) return undefined;

    let ws = null;
    let closed = false;
    let retryTimer = null;
    let attempt = 0;

    function buildUrl() {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const since = Math.max(0, lastSeqRef.current || 0);
      return `${protocol}//${window.location.host}/ws?matchId=${encodeURIComponent(matchId)}&since=${since}`;
    }

    function connect() {
      if (closed) return;
      if (!navigator.onLine) {
        setStatus('offline');
        retryTimer = setTimeout(connect, 2500);
        return;
      }

      setStatus(attempt === 0 ? 'connecting' : 'reconnecting');
      try {
        ws = new WebSocket(buildUrl());
      } catch {
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        setStatus('live');
      };

      ws.onmessage = (evt) => {
        let msg;
        try {
          msg = JSON.parse(evt.data);
        } catch {
          return;
        }
        if (msg.type === 'ball' && Number.isInteger(msg.seq)) {
          if (msg.seq <= lastSeqRef.current) {
            return; // strict client-side dedup
          }
          lastSeqRef.current = msg.seq;
        }
        if (msg.type === 'caught_up') {
          if (Number.isInteger(msg.lastSeq) && msg.lastSeq > lastSeqRef.current) {
            lastSeqRef.current = msg.lastSeq;
          }
          if (typeof msg.connectedFans === 'number') setConnectedFans(msg.connectedFans);
          if (msg.replayedCount > 0) setReplayedCount(msg.replayedCount);
          setStatus('live');
        }
        onEventRef.current?.(msg);
      };

      ws.onclose = () => {
        if (!closed) {
          scheduleReconnect();
        }
      };

      ws.onerror = () => {
        try {
          ws?.close();
        } catch {}
      };
    }

    function scheduleReconnect() {
      if (closed) return;
      attempt += 1;
      setStatus(navigator.onLine ? 'reconnecting' : 'offline');
      const delay = Math.min(8000, 700 * Math.pow(1.6, Math.min(attempt, 6)));
      retryTimer = setTimeout(connect, delay);
    }

    const handleOnline = () => {
      if (retryTimer) clearTimeout(retryTimer);
      attempt = 1;
      if (!ws || ws.readyState !== WebSocket.OPEN) connect();
    };
    const handleOffline = () => setStatus('offline');

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    connect();

    return () => {
      closed = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      if (retryTimer) clearTimeout(retryTimer);
      if (ws) {
        try {
          ws.close();
        } catch {}
      }
    };
  }, [matchId]);

  return { status, connectedFans, replayedCount, lastSeqRef };
}
